using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace GoldM.Api.Services;

public static class KotakClient
{
    public const string LoginHost = "https://mis.kotaksecurities.com";
    public const string FinKey = "neotradeapi";

    public static string NormalizeMobile(string? mobile)
    {
        var raw = (mobile ?? "").Trim();
        var digits = new string(raw.Where(char.IsDigit).ToArray());
        if (digits.Length == 10)
        {
            return "+91" + digits;
        }

        if (digits.Length == 12 && digits.StartsWith("91", StringComparison.Ordinal))
        {
            return "+" + digits;
        }

        return raw.StartsWith('+') ? raw : digits.Length > 0 ? "+" + digits : raw;
    }

    public static async Task<KotakSession> ConnectAsync(
        HttpClient http,
        string accessToken,
        string mobile,
        string ucc,
        string totp,
        string mpin,
        CancellationToken cancellationToken)
    {
        var login = await SendJsonAsync(
            http,
            HttpMethod.Post,
            LoginHost + "/login/1.0/tradeApiLogin",
            accessToken,
            null,
            null,
            new { mobileNumber = NormalizeMobile(mobile), ucc = ucc.Trim().ToUpperInvariant(), totp = totp.Trim() },
            cancellationToken);
        var viewToken = Text(login, "data", "token");
        var viewSid = Text(login, "data", "sid");
        if (string.IsNullOrWhiteSpace(viewToken) || string.IsNullOrWhiteSpace(viewSid))
        {
            throw new InvalidOperationException(MessageOf(login) ?? "Kotak Neo rejected the TOTP login.");
        }

        var trade = await SendJsonAsync(
            http,
            HttpMethod.Post,
            LoginHost + "/login/1.0/tradeApiValidate",
            accessToken,
            viewSid,
            viewToken,
            new { mpin = mpin.Trim() },
            cancellationToken);
        var tradingToken = Text(trade, "data", "token");
        var tradingSid = Text(trade, "data", "sid");
        var baseUrl = Text(trade, "data", "baseUrl").TrimEnd('/');
        if (string.IsNullOrWhiteSpace(tradingToken) || string.IsNullOrWhiteSpace(tradingSid) || string.IsNullOrWhiteSpace(baseUrl))
        {
            throw new InvalidOperationException(MessageOf(trade) ?? "Kotak Neo rejected the MPIN.");
        }

        return new KotakSession
        {
            AccessToken = accessToken,
            TradingToken = tradingToken,
            Sid = tradingSid,
            BaseUrl = baseUrl
        };
    }

    public static Task<JsonElement> GetTradeAsync(HttpClient http, KotakSession session, string path, CancellationToken cancellationToken) =>
        SendAsync(http, HttpMethod.Get, session.BaseUrl + path, session, null, cancellationToken);

    public static Task<JsonElement> PostFormAsync(HttpClient http, KotakSession session, string path, string jData, CancellationToken cancellationToken) =>
        SendAsync(http, HttpMethod.Post, session.BaseUrl + path, session, jData, cancellationToken);

    public static async Task<JsonElement> QuotesAsync(
        HttpClient http,
        KotakSession session,
        string symbols,
        string quoteType,
        CancellationToken cancellationToken)
    {
        var encoded = string.Join(",", symbols.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Select(symbol => Uri.EscapeDataString(symbol).Replace("%7C", "|")));
        var url = $"{session.BaseUrl}/script-details/1.0/quotes/neosymbol/{encoded}/{Uri.EscapeDataString(quoteType)}";
        using var request = new HttpRequestMessage(HttpMethod.Get, url);
        request.Headers.TryAddWithoutValidation("Authorization", session.AccessToken);
        request.Headers.TryAddWithoutValidation("Content-Type", "application/json");
        return await ReadAsync(http, request, cancellationToken);
    }

    public static async Task<JsonElement> HistoricalAsync(
        HttpClient http,
        KotakSession session,
        string neosymbol,
        string interval,
        string fromDate,
        string toDate,
        CancellationToken cancellationToken)
    {
        var query = string.Join("&", new[]
        {
            "neosymbol=" + Uri.EscapeDataString(neosymbol),
            "interval=" + Uri.EscapeDataString(interval),
            "fromdate=" + Uri.EscapeDataString(fromDate),
            "todate=" + Uri.EscapeDataString(toDate)
        });
        var url = $"{session.BaseUrl}/market-data/1.0/historical/details?{query}";
        using var request = new HttpRequestMessage(HttpMethod.Get, url);
        request.Headers.TryAddWithoutValidation("Authorization", session.AccessToken);
        request.Headers.TryAddWithoutValidation("neo-fin-key", FinKey);
        request.Headers.TryAddWithoutValidation("Content-Type", "application/json");
        return await ReadAsync(http, request, cancellationToken);
    }

    public static string? MessageOf(JsonElement body)
    {
        foreach (var name in new[] { "emsg", "message", "errMsg", "error" })
        {
            if (body.ValueKind == JsonValueKind.Object && body.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String)
            {
                var text = value.GetString();
                if (!string.IsNullOrWhiteSpace(text))
                {
                    return text;
                }
            }
        }

        if (body.ValueKind == JsonValueKind.Object && body.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.Object)
        {
            return MessageOf(data);
        }

        return null;
    }

    public static bool Failed(JsonElement body)
    {
        if (body.ValueKind != JsonValueKind.Object)
        {
            return false;
        }

        if (body.TryGetProperty("stat", out var stat) && stat.ValueKind == JsonValueKind.String)
        {
            var value = stat.GetString() ?? "";
            if (value.Equals("Not_Ok", StringComparison.OrdinalIgnoreCase) || value.Equals("not_ok", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
        }

        if (body.TryGetProperty("stCode", out var code) && code.TryGetInt32(out var number) && number is not 200 and not 0)
        {
            return number >= 400 || number is 1003 or 1004 or 1006 or 1009;
        }

        return false;
    }

    private static bool EmptyBook(JsonElement body)
    {
        var message = MessageOf(body) ?? "";
        return message.Contains("no data", StringComparison.OrdinalIgnoreCase)
            || message.Contains("no order", StringComparison.OrdinalIgnoreCase)
            || message.Contains("no trade", StringComparison.OrdinalIgnoreCase)
            || message.Contains("no position", StringComparison.OrdinalIgnoreCase);
    }

    private static async Task<JsonElement> SendJsonAsync(
        HttpClient http,
        HttpMethod method,
        string url,
        string accessToken,
        string? sid,
        string? auth,
        object body,
        CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(method, url);
        request.Headers.TryAddWithoutValidation("Authorization", accessToken);
        request.Headers.TryAddWithoutValidation("neo-fin-key", FinKey);
        if (!string.IsNullOrWhiteSpace(sid))
        {
            request.Headers.TryAddWithoutValidation("sid", sid);
        }

        if (!string.IsNullOrWhiteSpace(auth))
        {
            request.Headers.TryAddWithoutValidation("Auth", auth);
        }

        request.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
        return await ReadAsync(http, request, cancellationToken);
    }

    private static async Task<JsonElement> SendAsync(
        HttpClient http,
        HttpMethod method,
        string url,
        KotakSession session,
        string? jData,
        CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(method, url);
        request.Headers.TryAddWithoutValidation("Auth", session.TradingToken);
        request.Headers.TryAddWithoutValidation("Sid", session.Sid);
        request.Headers.TryAddWithoutValidation("neo-fin-key", FinKey);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        if (jData is not null)
        {
            request.Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["jData"] = jData });
        }
        else
        {
            request.Headers.TryAddWithoutValidation("Content-Type", "application/x-www-form-urlencoded");
        }

        return await ReadAsync(http, request, cancellationToken);
    }

    private static async Task<JsonElement> ReadAsync(HttpClient http, HttpRequestMessage request, CancellationToken cancellationToken)
    {
        using var response = await http.SendAsync(request, cancellationToken);
        var text = await response.Content.ReadAsStringAsync(cancellationToken);
        if (string.IsNullOrWhiteSpace(text))
        {
            if (!response.IsSuccessStatusCode)
            {
                throw new InvalidOperationException("Kotak Neo did not answer.");
            }

            return JsonDocument.Parse("{}").RootElement.Clone();
        }

        JsonElement body;
        try
        {
            body = JsonDocument.Parse(text).RootElement.Clone();
        }
        catch (JsonException)
        {
            throw new InvalidOperationException("Kotak Neo returned an unreadable reply.");
        }

        if ((!response.IsSuccessStatusCode || Failed(body)) && !EmptyBook(body))
        {
            throw new InvalidOperationException(MessageOf(body) ?? "Kotak Neo rejected the request.");
        }

        return body;
    }

    private static string Text(JsonElement body, string parent, string name)
    {
        if (body.ValueKind == JsonValueKind.Object && body.TryGetProperty(parent, out var data) && data.ValueKind == JsonValueKind.Object
            && data.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String)
        {
            return value.GetString() ?? "";
        }

        return "";
    }
}
