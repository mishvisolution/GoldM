using System.Globalization;
using System.Text.Json;
using GoldM.Api.Models;

namespace GoldM.Api.Services;

public static class KotakCatalog
{
    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static Dictionary<string, GoldMiniChainResponse>? chains;
    private static List<CommodityResponse>? commodities;
    private static DateTime cachedAt;
    private static string cachedBase = "";

    public static async Task<IReadOnlyList<CommodityResponse>> ListAsync(HttpClient http, KotakSession session, CancellationToken cancellationToken)
    {
        await EnsureAsync(http, session, cancellationToken);
        return commodities ?? [];
    }

    public static async Task<GoldMiniChainResponse> GetAsync(HttpClient http, KotakSession session, string name, CancellationToken cancellationToken)
    {
        await EnsureAsync(http, session, cancellationToken);
        var code = (name ?? "").Trim().ToUpperInvariant();
        if (chains != null && chains.TryGetValue(code, out var chain)) return chain;
        return new GoldMiniChainResponse(null, []);
    }

    private static async Task EnsureAsync(HttpClient http, KotakSession session, CancellationToken cancellationToken)
    {
        if (chains != null && cachedBase == session.BaseUrl && DateTime.UtcNow - cachedAt < TimeSpan.FromHours(6)) return;

        await Gate.WaitAsync(cancellationToken);
        try
        {
            if (chains != null && cachedBase == session.BaseUrl && DateTime.UtcNow - cachedAt < TimeSpan.FromHours(6)) return;

            var paths = await FilePathsAsync(http, session, cancellationToken);
            var mcx = paths.FirstOrDefault(path => path.Contains("mcx_fo", StringComparison.OrdinalIgnoreCase))
                ?? throw new InvalidOperationException("Kotak Neo did not return the MCX scrip master.");
            var csv = await http.GetStringAsync(mcx, cancellationToken);
            Build(csv);
            cachedBase = session.BaseUrl;
            cachedAt = DateTime.UtcNow;
        }
        finally
        {
            Gate.Release();
        }
    }

    private static async Task<List<string>> FilePathsAsync(HttpClient http, KotakSession session, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, session.BaseUrl.TrimEnd('/') + "/script-details/1.0/masterscrip/file-paths");
        request.Headers.TryAddWithoutValidation("Authorization", session.AccessToken);
        using var response = await http.SendAsync(request, cancellationToken);
        var text = await response.Content.ReadAsStringAsync(cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException("Kotak Neo scrip master could not be loaded.");
        }

        using var document = JsonDocument.Parse(string.IsNullOrWhiteSpace(text) ? "{}" : text);
        var root = document.RootElement;
        var data = root.ValueKind == JsonValueKind.Object && root.TryGetProperty("data", out var nested) ? nested : root;
        if (data.ValueKind == JsonValueKind.Object && data.TryGetProperty("filesPaths", out var files) && files.ValueKind == JsonValueKind.Array)
        {
            return files.EnumerateArray().Select(item => item.GetString() ?? "").Where(item => item.Length > 0).ToList();
        }

        if (root.ValueKind == JsonValueKind.Object && root.TryGetProperty("filesPaths", out var top) && top.ValueKind == JsonValueKind.Array)
        {
            return top.EnumerateArray().Select(item => item.GetString() ?? "").Where(item => item.Length > 0).ToList();
        }

        throw new InvalidOperationException("Kotak Neo scrip master paths were missing.");
    }

    private static void Build(string csv)
    {
        var lines = csv.Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries);
        if (lines.Length < 2) throw new InvalidOperationException("Kotak Neo scrip master was empty.");
        var header = Split(lines[0]).Select(Normalize).ToList();
        var symbol = Index(header, "psymbol");
        var name = Index(header, "psymbolname");
        var trade = Index(header, "ptrdsymbol");
        var option = Index(header, "poptiontype");
        var lot = Index(header, "llotsize");
        var strike = Index(header, "dstrikeprice");
        var expiry = header.FindIndex(item => item is "pexpirydate" or "lexpirydate");
        var inst = header.FindIndex(item => item is "pinsttype" or "pinstrumenttype");
        if (symbol < 0 || name < 0 || trade < 0 || option < 0 || lot < 0 || strike < 0 || expiry < 0)
        {
            throw new InvalidOperationException("Kotak Neo scrip master columns were not recognised.");
        }

        var today = DateTime.Today;
        var options = new Dictionary<string, List<GoldMiniContract>>(StringComparer.OrdinalIgnoreCase);
        var futures = new Dictionary<string, (GoldMiniContract Contract, DateTime Expiry)>(StringComparer.OrdinalIgnoreCase);

        for (var i = 1; i < lines.Length; i++)
        {
            var cols = Split(lines[i]);
            if (cols.Count <= Math.Max(Math.Max(symbol, trade), Math.Max(expiry, strike))) continue;
            var code = cols[name].Trim().ToUpperInvariant();
            var token = cols[symbol].Trim();
            var trading = cols[trade].Trim();
            if (code.Length == 0 || token.Length == 0 || trading.Length == 0) continue;
            if (!TryExpiry(cols[expiry], out var expiryDate) || expiryDate.Date < today) continue;
            var expiryText = expiryDate.ToString("ddMMMyyyy", CultureInfo.InvariantCulture).ToUpperInvariant();
            var lotSize = int.TryParse(cols[lot], NumberStyles.Integer, CultureInfo.InvariantCulture, out var lots) && lots > 0 ? lots : 1;
            var right = cols[option].Trim().ToUpperInvariant();
            var kind = inst >= 0 && inst < cols.Count ? cols[inst].Trim().ToUpperInvariant() : "";

            if (right is "CE" or "PE")
            {
                if (!decimal.TryParse(cols[strike], NumberStyles.Float, CultureInfo.InvariantCulture, out var rawStrike)) continue;
                var strikeValue = rawStrike >= 1_000_000m ? decimal.Round(rawStrike / 100m, 2) : rawStrike;
                if (!options.TryGetValue(code, out var list))
                {
                    list = [];
                    options[code] = list;
                }

                list.Add(new GoldMiniContract(token, trading, expiryText, strikeValue, lotSize, right));
            }
            else if ((right is "XX" or "FUT" || kind.Contains("FUT"))
                && (!futures.TryGetValue(code, out var current) || expiryDate < current.Expiry))
            {
                futures[code] = (new GoldMiniContract(token, trading, expiryText, 0, lotSize, "FUT"), expiryDate);
            }
        }

        var built = new Dictionary<string, GoldMiniChainResponse>(StringComparer.OrdinalIgnoreCase);
        foreach (var (code, list) in options)
        {
            list.Sort(static (left, right) =>
            {
                var expiryCompare = string.CompareOrdinal(left.Expiry, right.Expiry);
                return expiryCompare != 0 ? expiryCompare : left.Strike.CompareTo(right.Strike);
            });
            built[code] = new GoldMiniChainResponse(
                futures.TryGetValue(code, out var future) ? future.Contract : null,
                list);
        }

        chains = built;
        commodities = built.Keys
            .Select(code => new CommodityResponse(code, Label(code)))
            .OrderBy(item => item.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    private static bool TryExpiry(string value, out DateTime expiry)
    {
        expiry = default;
        var text = value.Trim();
        if (long.TryParse(text, NumberStyles.Integer, CultureInfo.InvariantCulture, out var epoch) && epoch > 0)
        {
            expiry = DateTimeOffset.FromUnixTimeSeconds(epoch).LocalDateTime.Date;
            return true;
        }

        return DateTime.TryParseExact(text, ["ddMMMyyyy", "dd-MMM-yyyy", "yyyy-MM-dd"], CultureInfo.InvariantCulture, DateTimeStyles.None, out expiry);
    }

    private static int Index(List<string> header, string name) => header.FindIndex(item => item == name);

    private static string Normalize(string value) =>
        new string(value.Trim().Trim(';').Where(char.IsLetterOrDigit).ToArray()).ToLowerInvariant();

    private static List<string> Split(string line)
    {
        var values = new List<string>();
        var current = new System.Text.StringBuilder();
        var quoted = false;
        foreach (var ch in line)
        {
            if (ch == '"')
            {
                quoted = !quoted;
                continue;
            }

            if (ch == ',' && !quoted)
            {
                values.Add(current.ToString());
                current.Clear();
                continue;
            }

            current.Append(ch);
        }

        values.Add(current.ToString());
        return values;
    }

    private static string Label(string code) => code switch
    {
        "GOLD" => "Gold",
        "GOLDM" => "Gold Mini",
        "GOLDGUINEA" => "Gold Guinea",
        "GOLDPETAL" => "Gold Petal",
        "SILVER" => "Silver",
        "SILVERM" => "Silver Mini",
        "SILVERMIC" => "Silver Micro",
        "CRUDEOIL" => "Crude Oil",
        "CRUDEOILM" => "Crude Oil Mini",
        "NATURALGAS" => "Natural Gas",
        "NATGASMINI" => "Natural Gas Mini",
        "COPPER" => "Copper",
        "ZINC" => "Zinc",
        "ZINCMINI" => "Zinc Mini",
        "LEAD" => "Lead",
        "LEADMINI" => "Lead Mini",
        "ALUMINIUM" => "Aluminium",
        "ALUMINI" => "Aluminium Mini",
        "NICKEL" => "Nickel",
        "COTTONCNDY" => "Cotton",
        "MENTHAOIL" => "Mentha Oil",
        _ => code
    };
}
