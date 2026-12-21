using System.Text.Json;
using GoldM.Api.Data;
using GoldM.Api.Models;
using GoldM.Api.Security;
using GoldM.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GoldM.Api.Controllers;

[Authorize]
[ApiController]
[Route("api/kotak")]
public class KotakController(
    GoldMDbContext db,
    KotakSessionStore sessions,
    IHttpClientFactory httpFactory) : ControllerBase
{
    [HttpGet("session")]
    public ActionResult<KotakSessionResponse> Session()
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        var connected = sessions.Get(userId) is not null;
        return Ok(new KotakSessionResponse(connected, connected ? "Connected" : "Signed out"));
    }

    [HttpPost("connect")]
    public async Task<ActionResult<KotakSessionResponse>> Connect([FromBody] KotakConnectRequest request, CancellationToken cancellationToken)
    {
        var user = await CurrentAsync(cancellationToken);
        if (user is null)
        {
            return Unauthorized();
        }

        var error = AuthController.ApplyKotak(user, request.Mobile, request.Ucc, request.AccessToken, request.Mpin);
        if (error is not null)
        {
            return BadRequest(new { message = error });
        }

        await db.SaveChangesAsync(cancellationToken);

        var totp = (request.Totp ?? "").Trim();
        if (totp.Length != 6 || totp.Any(ch => !char.IsDigit(ch)))
        {
            return BadRequest(new { message = "Enter the 6-digit Kotak Neo TOTP." });
        }

        if (string.IsNullOrWhiteSpace(user.KotakMobile) || string.IsNullOrWhiteSpace(user.KotakUcc)
            || string.IsNullOrWhiteSpace(user.KotakAccessToken) || string.IsNullOrWhiteSpace(user.KotakMpin))
        {
            return BadRequest(new { message = "Save the Kotak Neo mobile, UCC, access token, and MPIN first." });
        }

        try
        {
            var session = await KotakClient.ConnectAsync(
                httpFactory.CreateClient("kotak"),
                user.KotakAccessToken,
                user.KotakMobile,
                user.KotakUcc,
                totp,
                user.KotakMpin,
                cancellationToken);
            sessions.Set(user.UserId, session);
            return Ok(new KotakSessionResponse(true, "Connected"));
        }
        catch (Exception ex) when (ex is InvalidOperationException or HttpRequestException or TaskCanceledException)
        {
            sessions.Clear(user.UserId);
            return BadRequest(new { message = ex is InvalidOperationException ? ex.Message : "Kotak Neo login failed." });
        }
    }

    [HttpPost("disconnect")]
    public ActionResult<KotakSessionResponse> Disconnect()
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        sessions.Clear(userId);
        return Ok(new KotakSessionResponse(false, "Signed out"));
    }

    [HttpGet("positions")]
    public Task<ActionResult<JsonElement>> Positions(CancellationToken cancellationToken) =>
        TradeGet("/quick/user/positions", cancellationToken);

    [HttpGet("orders")]
    public Task<ActionResult<JsonElement>> Orders(CancellationToken cancellationToken) =>
        TradeGet("/quick/user/orders", cancellationToken);

    [HttpGet("trades")]
    public Task<ActionResult<JsonElement>> Trades(CancellationToken cancellationToken) =>
        TradeGet("/quick/user/trades", cancellationToken);

    [HttpGet("limits")]
    public async Task<ActionResult<JsonElement>> Limits(CancellationToken cancellationToken)
    {
        var session = CurrentSession();
        if (session is null)
        {
            return Unauthorized(new { message = "Connect to Kotak Neo first." });
        }

        try
        {
            var body = await KotakClient.PostFormAsync(
                httpFactory.CreateClient("kotak"),
                session,
                "/quick/user/limits",
                """{"seg":"ALL","exch":"ALL","prod":"ALL"}""",
                cancellationToken);
            return Ok(body);
        }
        catch (Exception ex) when (ex is InvalidOperationException or HttpRequestException or TaskCanceledException)
        {
            return BadRequest(new { message = ex is InvalidOperationException ? ex.Message : "Kotak Neo could not be reached." });
        }
    }

    [HttpGet("commodities")]
    public async Task<ActionResult<IReadOnlyList<CommodityResponse>>> Commodities(CancellationToken cancellationToken)
    {
        var session = CurrentSession();
        if (session is null)
        {
            return Unauthorized(new { message = "Connect to Kotak Neo first." });
        }

        try
        {
            return Ok(await KotakCatalog.ListAsync(httpFactory.CreateClient("kotak"), session, cancellationToken));
        }
        catch (Exception ex) when (ex is InvalidOperationException or HttpRequestException or TaskCanceledException)
        {
            return BadRequest(new { message = ex is InvalidOperationException ? ex.Message : "The Kotak Neo commodity list could not be loaded." });
        }
    }

    [HttpGet("chain")]
    public async Task<ActionResult<GoldMiniChainResponse>> Chain([FromQuery] string name, CancellationToken cancellationToken)
    {
        var session = CurrentSession();
        if (session is null)
        {
            return Unauthorized(new { message = "Connect to Kotak Neo first." });
        }

        if (string.IsNullOrWhiteSpace(name))
        {
            return BadRequest(new { message = "Choose a commodity." });
        }

        try
        {
            return Ok(await KotakCatalog.GetAsync(httpFactory.CreateClient("kotak"), session, name, cancellationToken));
        }
        catch (Exception ex) when (ex is InvalidOperationException or HttpRequestException or TaskCanceledException)
        {
            return BadRequest(new { message = ex is InvalidOperationException ? ex.Message : "The Kotak Neo option chain could not be loaded." });
        }
    }

    [HttpGet("quotes")]
    public async Task<ActionResult<JsonElement>> Quotes([FromQuery] string symbols, [FromQuery] string? quoteType, CancellationToken cancellationToken)
    {
        var session = CurrentSession();
        if (session is null)
        {
            return Unauthorized(new { message = "Connect to Kotak Neo first." });
        }

        if (string.IsNullOrWhiteSpace(symbols))
        {
            return BadRequest(new { message = "Choose at least one Kotak Neo symbol." });
        }

        try
        {
            var body = await KotakClient.QuotesAsync(
                httpFactory.CreateClient("kotak"),
                session,
                symbols,
                string.IsNullOrWhiteSpace(quoteType) ? "all" : quoteType.Trim(),
                cancellationToken);
            return Ok(body);
        }
        catch (Exception ex) when (ex is InvalidOperationException or HttpRequestException or TaskCanceledException)
        {
            return BadRequest(new { message = ex is InvalidOperationException ? ex.Message : "Kotak Neo quotes could not be loaded." });
        }
    }

    [HttpGet("candles")]
    public async Task<ActionResult<IReadOnlyList<KotakCandleResponse>>> Candles([FromQuery] string token, CancellationToken cancellationToken)
    {
        var session = CurrentSession();
        if (session is null)
        {
            return Unauthorized(new { message = "Connect to Kotak Neo first." });
        }

        token = (token ?? "").Trim();
        if (token.Length is < 1 or > 40 || token.Any(ch => !char.IsLetterOrDigit(ch)))
        {
            return BadRequest(new { message = "Choose a Kotak Neo contract." });
        }

        try
        {
            var india = TimeZoneInfo.FindSystemTimeZoneById("India Standard Time");
            var today = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, india).Date;
            var body = await KotakClient.HistoricalAsync(
                httpFactory.CreateClient("kotak"),
                session,
                "mcx_fo|" + token,
                "5min",
                today.AddDays(-5).ToString("yyyy-MM-dd"),
                today.ToString("yyyy-MM-dd"),
                cancellationToken);
            return Ok(ReadCandles(body));
        }
        catch (Exception ex) when (ex is InvalidOperationException or HttpRequestException or TaskCanceledException)
        {
            return BadRequest(new { message = ex is InvalidOperationException ? ex.Message : "Kotak Neo candles could not be loaded." });
        }
    }

    [HttpPost("order")]
    public async Task<ActionResult<JsonElement>> Place([FromBody] KotakOrderRequest request, CancellationToken cancellationToken)
    {
        var session = CurrentSession();
        if (session is null)
        {
            return Unauthorized(new { message = "Connect to Kotak Neo first." });
        }

        var exchange = (request.Exchange ?? "").Trim().ToLowerInvariant();
        var symbol = (request.Symbol ?? "").Trim();
        var side = (request.Side ?? "").Trim().ToUpperInvariant();
        var product = string.IsNullOrWhiteSpace(request.Product) ? "NRML" : request.Product.Trim().ToUpperInvariant();
        var orderType = string.IsNullOrWhiteSpace(request.OrderType) ? "MKT" : request.OrderType.Trim().ToUpperInvariant();
        var quantity = (request.Quantity ?? "").Trim();
        var price = string.IsNullOrWhiteSpace(request.Price) ? "0" : request.Price.Trim();
        var trigger = string.IsNullOrWhiteSpace(request.TriggerPrice) ? "0" : request.TriggerPrice.Trim();
        if (exchange is not ("nse_cm" or "bse_cm" or "nse_fo" or "bse_fo" or "mcx_fo" or "cde_fo" or "nse_com"))
        {
            return BadRequest(new { message = "Choose a Kotak Neo exchange segment." });
        }

        if (symbol.Length is < 1 or > 80 || side is not ("BUY" or "SELL" or "B" or "S") || !int.TryParse(quantity, out var qty) || qty < 1)
        {
            return BadRequest(new { message = "Enter a Kotak Neo symbol, side, and quantity." });
        }

        var payload = JsonSerializer.Serialize(new Dictionary<string, string>
        {
            ["am"] = "NO",
            ["dq"] = "0",
            ["es"] = exchange,
            ["mp"] = "0",
            ["pc"] = product,
            ["pf"] = "N",
            ["pr"] = orderType is "MKT" or "SL-M" ? "0" : price,
            ["pt"] = orderType,
            ["qt"] = qty.ToString(),
            ["rt"] = "DAY",
            ["tp"] = trigger,
            ["ts"] = symbol,
            ["tt"] = side is "SELL" or "S" ? "S" : "B"
        });

        try
        {
            var body = await KotakClient.PostFormAsync(
                httpFactory.CreateClient("kotak"),
                session,
                "/quick/order/rule/ms/place",
                payload,
                cancellationToken);
            return Ok(body);
        }
        catch (Exception ex) when (ex is InvalidOperationException or HttpRequestException or TaskCanceledException)
        {
            return BadRequest(new { message = ex is InvalidOperationException ? ex.Message : "The Kotak Neo order could not be sent." });
        }
    }

    private async Task<ActionResult<JsonElement>> TradeGet(string path, CancellationToken cancellationToken)
    {
        var session = CurrentSession();
        if (session is null)
        {
            return Unauthorized(new { message = "Connect to Kotak Neo first." });
        }

        try
        {
            return Ok(await KotakClient.GetTradeAsync(httpFactory.CreateClient("kotak"), session, path, cancellationToken));
        }
        catch (Exception ex) when (ex is InvalidOperationException or HttpRequestException or TaskCanceledException)
        {
            return BadRequest(new { message = ex is InvalidOperationException ? ex.Message : "Kotak Neo could not be reached." });
        }
    }

    private static List<KotakCandleResponse> ReadCandles(JsonElement body)
    {
        var rows = CandleRows(body);
        var bars = new List<KotakCandleResponse>();
        foreach (var row in rows)
        {
            var bar = ReadCandle(row);
            if (bar is not null)
            {
                bars.Add(bar);
            }
        }

        return bars
            .GroupBy(bar => bar.Time)
            .Select(group => group.Last())
            .OrderBy(bar => bar.Time)
            .ToList();
    }

    private static IEnumerable<JsonElement> CandleRows(JsonElement body)
    {
        if (body.ValueKind == JsonValueKind.Array)
        {
            return body.EnumerateArray();
        }

        if (body.ValueKind != JsonValueKind.Object)
        {
            return [];
        }

        if (body.TryGetProperty("data", out var data))
        {
            if (data.ValueKind == JsonValueKind.Array)
            {
                return data.EnumerateArray();
            }

            if (data.ValueKind == JsonValueKind.Object && data.TryGetProperty("candles", out var nested) && nested.ValueKind == JsonValueKind.Array)
            {
                return nested.EnumerateArray();
            }
        }

        if (body.TryGetProperty("candles", out var candles) && candles.ValueKind == JsonValueKind.Array)
        {
            return candles.EnumerateArray();
        }

        return [];
    }

    private static KotakCandleResponse? ReadCandle(JsonElement row)
    {
        if (row.ValueKind == JsonValueKind.Array && row.GetArrayLength() >= 5)
        {
            return CandleOf(row[0], row[1], row[2], row[3], row[4]);
        }

        if (row.ValueKind == JsonValueKind.Object)
        {
            return CandleOf(
                Prop(row, "time", "timestamp", "datetime"),
                Prop(row, "open"),
                Prop(row, "high"),
                Prop(row, "low"),
                Prop(row, "close"));
        }

        return null;
    }

    private static JsonElement Prop(JsonElement row, params string[] names)
    {
        foreach (var name in names)
        {
            if (row.TryGetProperty(name, out var value))
            {
                return value;
            }
        }

        return default;
    }

    private static KotakCandleResponse? CandleOf(JsonElement timeValue, JsonElement openValue, JsonElement highValue, JsonElement lowValue, JsonElement closeValue)
    {
        if (!TryTime(timeValue, out var time))
        {
            return null;
        }

        var open = Number(openValue);
        var high = Number(highValue);
        var low = Number(lowValue);
        var close = Number(closeValue);
        if (open is null || high is null || low is null || close is null)
        {
            return null;
        }

        return new KotakCandleResponse(time, open.Value, high.Value, low.Value, close.Value);
    }

    private static bool TryTime(JsonElement value, out long time)
    {
        time = 0;
        if (value.ValueKind == JsonValueKind.Number && value.TryGetInt64(out var unix))
        {
            time = unix > 10_000_000_000 ? unix / 1000 : unix;
            return time > 0;
        }

        if (value.ValueKind == JsonValueKind.String && DateTimeOffset.TryParse(value.GetString(), out var stamp))
        {
            time = stamp.ToUnixTimeSeconds();
            return true;
        }

        return false;
    }

    private static decimal? Number(JsonElement value)
    {
        if (value.ValueKind == JsonValueKind.Number && value.TryGetDecimal(out var number))
        {
            return number;
        }

        if (value.ValueKind == JsonValueKind.String && decimal.TryParse(value.GetString(), out var parsed))
        {
            return parsed;
        }

        return null;
    }

    private KotakSession? CurrentSession() =>
        CurrentUser.TryGetId(User, out var userId) ? sessions.Get(userId) : null;

    private async Task<AppUser?> CurrentAsync(CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return null;
        }

        return await db.Users.FirstOrDefaultAsync(row => row.UserId == userId && row.IsActive, cancellationToken);
    }
}
