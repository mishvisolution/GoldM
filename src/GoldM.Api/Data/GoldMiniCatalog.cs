using System.Globalization;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.Json.Serialization;
using GoldM.Api.Models;

namespace GoldM.Api.Data;

public static class GoldMiniCatalog
{
    private const string ScripUrl = "https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json";
    private static readonly HttpClient Http = CreateClient();
    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static Dictionary<string, GoldMiniChainResponse>? chains;
    private static List<CommodityResponse>? commodities;
    private static DateTime cachedAt;

    public static Task<GoldMiniChainResponse> GetAsync(CancellationToken cancellationToken) =>
        GetAsync("GOLDM", cancellationToken);

    public static async Task<IReadOnlyList<CommodityResponse>> ListAsync(CancellationToken cancellationToken)
    {
        await EnsureAsync(cancellationToken);
        return commodities ?? [];
    }

    public static async Task<GoldMiniChainResponse> GetAsync(string name, CancellationToken cancellationToken)
    {
        await EnsureAsync(cancellationToken);
        var code = (name ?? "").Trim().ToUpperInvariant();
        if (chains != null && chains.TryGetValue(code, out var chain)) return chain;
        return new GoldMiniChainResponse(null, []);
    }

    private static async Task EnsureAsync(CancellationToken cancellationToken)
    {
        if (chains != null && DateTime.UtcNow - cachedAt < TimeSpan.FromHours(6)) return;

        await Gate.WaitAsync(cancellationToken);
        try
        {
            if (chains != null && DateTime.UtcNow - cachedAt < TimeSpan.FromHours(6)) return;

            using var response = await Http.GetAsync(ScripUrl, cancellationToken);
            response.EnsureSuccessStatusCode();
            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            var rows = await JsonSerializer.DeserializeAsync<List<ScripRow>>(stream, cancellationToken: cancellationToken) ?? [];
            var today = DateTime.Today;
            var options = new Dictionary<string, List<GoldMiniContract>>(StringComparer.OrdinalIgnoreCase);
            var futures = new Dictionary<string, (GoldMiniContract Contract, DateTime Expiry)>(StringComparer.OrdinalIgnoreCase);

            foreach (var row in rows)
            {
                if (!string.Equals(row.Exchange, "MCX", StringComparison.OrdinalIgnoreCase)) continue;
                if (string.IsNullOrWhiteSpace(row.Name) || string.IsNullOrWhiteSpace(row.Token) || string.IsNullOrWhiteSpace(row.Symbol) || string.IsNullOrWhiteSpace(row.Expiry)) continue;
                if (!TryExpiry(row.Expiry, out var expiry) || expiry.Date < today) continue;
                var code = row.Name.Trim().ToUpperInvariant();
                var lotSize = int.TryParse(row.LotSize, out var lots) && lots > 0 ? lots : 1;

                if (string.Equals(row.InstrumentType, "OPTFUT", StringComparison.OrdinalIgnoreCase))
                {
                    var right = row.Symbol.EndsWith("CE", StringComparison.Ordinal) ? "CE"
                        : row.Symbol.EndsWith("PE", StringComparison.Ordinal) ? "PE"
                        : "";
                    if (right.Length == 0 || !decimal.TryParse(row.Strike, NumberStyles.Float, CultureInfo.InvariantCulture, out var strike)) continue;
                    if (!options.TryGetValue(code, out var list))
                    {
                        list = [];
                        options[code] = list;
                    }
                    list.Add(new GoldMiniContract(row.Token, row.Symbol, row.Expiry, decimal.Round(strike / 100m, 2), lotSize, right));
                }
                else if (string.Equals(row.InstrumentType, "FUTCOM", StringComparison.OrdinalIgnoreCase)
                    && (!futures.TryGetValue(code, out var current) || expiry < current.Expiry))
                {
                    futures[code] = (new GoldMiniContract(row.Token, row.Symbol, row.Expiry, 0, lotSize, "FUT"), expiry);
                }
            }

            var built = new Dictionary<string, GoldMiniChainResponse>(StringComparer.OrdinalIgnoreCase);
            foreach (var (code, list) in options)
            {
                list.Sort(static (left, right) =>
                {
                    var expiry = string.CompareOrdinal(left.Expiry, right.Expiry);
                    return expiry != 0 ? expiry : left.Strike.CompareTo(right.Strike);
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
            cachedAt = DateTime.UtcNow;
        }
        finally
        {
            Gate.Release();
        }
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

    private static bool TryExpiry(string value, out DateTime expiry) =>
        DateTime.TryParseExact(value, "ddMMMyyyy", CultureInfo.InvariantCulture, DateTimeStyles.None, out expiry);

    private static HttpClient CreateClient()
    {
        var client = new HttpClient { Timeout = TimeSpan.FromSeconds(90) };
        client.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("GoldM", "1"));
        return client;
    }

    private sealed class ScripRow
    {
        [JsonPropertyName("token")] public string? Token { get; set; }
        [JsonPropertyName("symbol")] public string? Symbol { get; set; }
        [JsonPropertyName("name")] public string? Name { get; set; }
        [JsonPropertyName("expiry")] public string? Expiry { get; set; }
        [JsonPropertyName("strike")] public string? Strike { get; set; }
        [JsonPropertyName("lotsize")] public string? LotSize { get; set; }
        [JsonPropertyName("instrumenttype")] public string? InstrumentType { get; set; }
        [JsonPropertyName("exch_seg")] public string? Exchange { get; set; }
    }
}
