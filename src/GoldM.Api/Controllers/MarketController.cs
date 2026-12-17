using GoldM.Api.Data;
using GoldM.Api.Models;
using GoldM.Api.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GoldM.Api.Controllers;

[Authorize]
[ApiController]
[Route("api/market")]
public class MarketController(GoldMDbContext db) : ControllerBase
{
    [HttpGet("commodities")]
    public async Task<ActionResult<IReadOnlyList<CommodityResponse>>> Commodities(CancellationToken cancellationToken)
    {
        try
        {
            return Ok(await GoldMiniCatalog.ListAsync(cancellationToken));
        }
        catch (Exception)
        {
            return StatusCode(StatusCodes.Status502BadGateway, new { message = "The commodity list could not be loaded." });
        }
    }

    [HttpGet("chain")]
    public async Task<ActionResult<GoldMiniChainResponse>> Chain([FromQuery] string name, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(name))
        {
            return BadRequest(new { message = "Choose a commodity." });
        }

        try
        {
            return Ok(await GoldMiniCatalog.GetAsync(name, cancellationToken));
        }
        catch (Exception)
        {
            return StatusCode(StatusCodes.Status502BadGateway, new { message = "The option chain could not be loaded." });
        }
    }

    [HttpGet("gold-mini")]
    public Task<ActionResult<GoldMiniChainResponse>> GoldMini(CancellationToken cancellationToken) =>
        Chain("GOLDM", cancellationToken);

    [HttpGet("summary")]
    public async Task<ActionResult<DashboardResponse>> Summary(CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        var start = DateTime.UtcNow.Date;
        var ticksToday = await db.PriceTicks.CountAsync(tick => tick.UserId == userId && tick.CapturedAt >= start, cancellationToken);
        var candlesToday = await db.CandleLogs.CountAsync(candle => candle.UserId == userId && candle.OpenedAt >= start, cancellationToken);
        var lastTick = await db.PriceTicks
            .Where(tick => tick.UserId == userId)
            .OrderByDescending(tick => tick.CapturedAt)
            .FirstOrDefaultAsync(cancellationToken);
        var lastCandle = await db.CandleLogs
            .Where(candle => candle.UserId == userId)
            .OrderByDescending(candle => candle.OpenedAt)
            .FirstOrDefaultAsync(cancellationToken);

        return Ok(new DashboardResponse(
            lastTick?.Price,
            lastTick?.Direction,
            lastTick?.CapturedAt,
            ticksToday,
            candlesToday,
            lastCandle is null ? null : ToResponse(lastCandle)));
    }

    [HttpGet("ticks")]
    public async Task<ActionResult<List<TickResponse>>> Ticks([FromQuery] int take = 100, CancellationToken cancellationToken = default)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        take = Math.Clamp(take, 1, 500);
        var rows = await db.PriceTicks
            .Where(tick => tick.UserId == userId)
            .OrderByDescending(tick => tick.CapturedAt)
            .Take(take)
            .ToListAsync(cancellationToken);
        rows.Reverse();
        return Ok(rows.Select(ToResponse).ToList());
    }

    [HttpPost("ticks")]
    public async Task<ActionResult<TickResponse>> SaveTick([FromBody] SaveTickRequest request, CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        if (request.Price is null or <= 0)
        {
            return BadRequest(new { message = "A positive price is required." });
        }

        var tick = new PriceTick
        {
            UserId = userId,
            CapturedAt = ToUtc(request.CapturedAt == default ? DateTime.UtcNow : request.CapturedAt),
            Price = decimal.Round(request.Price.Value, 4),
            RawText = Trim(request.RawText, 80),
            Direction = NormalizeDirection(request.Direction, request.Price.Value, request.Price.Value)
        };
        db.PriceTicks.Add(tick);
        await db.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(tick));
    }

    [HttpGet("candles")]
    public async Task<ActionResult<List<CandleResponse>>> Candles([FromQuery] int take = 300, CancellationToken cancellationToken = default)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        take = Math.Clamp(take, 1, 1000);
        var rows = await db.CandleLogs
            .Where(candle => candle.UserId == userId)
            .OrderByDescending(candle => candle.OpenedAt)
            .Take(take)
            .ToListAsync(cancellationToken);
        rows.Reverse();
        return Ok(rows.Select(ToResponse).ToList());
    }

    [HttpPost("candles")]
    public async Task<ActionResult<CandleResponse>> SaveCandle([FromBody] SaveCandleRequest request, CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        if (request.IntervalSeconds is < 5 or > 86_400)
        {
            return BadRequest(new { message = "Candle interval must be between 5 seconds and 1 day." });
        }

        var prices = new[] { request.Open, request.High, request.Low, request.Close };
        if (prices.Any(price => price <= 0))
        {
            return BadRequest(new { message = "Candle prices must be positive." });
        }

        var openedAt = ToUtc(request.OpenedAt);
        var row = await db.CandleLogs.FirstOrDefaultAsync(
            candle => candle.UserId == userId && candle.OpenedAt == openedAt && candle.IntervalSeconds == request.IntervalSeconds,
            cancellationToken);
        if (row is null)
        {
            row = new CandleLog
            {
                UserId = userId,
                OpenedAt = openedAt,
                IntervalSeconds = request.IntervalSeconds,
                Source = "Screen"
            };
            db.CandleLogs.Add(row);
        }

        row.ClosedAt = ToUtc(request.ClosedAt == default ? DateTime.UtcNow : request.ClosedAt);
        row.OpenPrice = decimal.Round(request.Open, 4);
        row.HighPrice = decimal.Round(prices.Max(), 4);
        row.LowPrice = decimal.Round(prices.Min(), 4);
        row.ClosePrice = decimal.Round(request.Close, 4);
        row.Direction = NormalizeDirection(request.Direction, row.OpenPrice, row.ClosePrice);
        await db.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(row));
    }

    [HttpGet("lot-trades")]
    public async Task<ActionResult<List<LotTradeResponse>>> LotTrades([FromQuery] int take = 500, CancellationToken cancellationToken = default)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        take = Math.Clamp(take, 1, 2000);
        var rows = await db.LotTrades
            .Where(trade => trade.UserId == userId)
            .OrderByDescending(trade => trade.BoughtAt)
            .Take(take)
            .ToListAsync(cancellationToken);
        rows.Reverse();
        return Ok(rows.Select(ToResponse).ToList());
    }

    [HttpPost("lot-trades/buy")]
    public async Task<ActionResult<LotTradeResponse>> OpenLot([FromBody] OpenLotRequest request, CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        if (request.BuyPrice <= 0)
        {
            return BadRequest(new { message = "Buy price must be positive." });
        }

        var open = await db.LotTrades
            .Where(trade => trade.UserId == userId && trade.SoldAt == null)
            .OrderByDescending(trade => trade.BoughtAt)
            .FirstOrDefaultAsync(cancellationToken);
        if (open is not null)
        {
            return Ok(ToResponse(open));
        }

        var buyPrice = decimal.Round(request.BuyPrice, 4);
        var sellPrice = request.SellPrice is > 0 ? decimal.Round(request.SellPrice.Value, 4) : (decimal?)null;
        var row = new LotTrade
        {
            UserId = userId,
            BoughtAt = ToUtc(request.BoughtAt == default ? DateTime.UtcNow : request.BoughtAt),
            BuyPrice = buyPrice,
            SellPrice = sellPrice,
            Lots = 1,
            Profit = sellPrice is null ? null : decimal.Round(sellPrice.Value - buyPrice, 4),
            Status = "Hold",
            Scenario = Trim(request.Scenario, 10) ?? ""
        };
        db.LotTrades.Add(row);
        await db.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(row));
    }

    [HttpPost("lot-trades/hold")]
    public async Task<ActionResult<LotTradeResponse>> MarkLot([FromBody] MarkLotRequest request, CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        if (request.SellPrice <= 0)
        {
            return BadRequest(new { message = "Sell price must be positive." });
        }

        var open = await db.LotTrades
            .Where(trade => trade.UserId == userId && trade.SoldAt == null)
            .OrderByDescending(trade => trade.BoughtAt)
            .FirstOrDefaultAsync(cancellationToken);
        if (open is null)
        {
            return BadRequest(new { message = "No open lot to update." });
        }

        var sell = decimal.Round(request.SellPrice, 4);
        open.SellPrice = sell;
        open.Profit = decimal.Round(sell - open.BuyPrice, 4);
        open.Status = "Hold";
        await db.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(open));
    }

    [HttpPost("lot-trades/sell")]
    public async Task<ActionResult<LotTradeResponse>> CloseLot([FromBody] CloseLotRequest request, CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        if (request.SellPrice <= 0)
        {
            return BadRequest(new { message = "Sell price must be positive." });
        }

        var open = await db.LotTrades
            .Where(trade => trade.UserId == userId && trade.SoldAt == null)
            .OrderByDescending(trade => trade.BoughtAt)
            .FirstOrDefaultAsync(cancellationToken);
        if (open is null)
        {
            return BadRequest(new { message = "No open lot to sell." });
        }

        var sell = decimal.Round(request.SellPrice, 4);
        open.SoldAt = ToUtc(request.SoldAt == default ? DateTime.UtcNow : request.SoldAt);
        open.SellPrice = sell;
        open.Profit = decimal.Round(sell - open.BuyPrice, 4);
        open.Status = "Sold";
        open.Scenario = Trim(request.Scenario, 10) ?? open.Scenario;
        await db.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(open));
    }

    private static TickResponse ToResponse(PriceTick tick) =>
        new(tick.PriceTickId, tick.CapturedAt, tick.Price, tick.RawText, tick.Direction);

    private static CandleResponse ToResponse(CandleLog candle) =>
        new(candle.CandleLogId, candle.OpenedAt, candle.ClosedAt, candle.IntervalSeconds, candle.OpenPrice, candle.HighPrice, candle.LowPrice, candle.ClosePrice, candle.Direction, candle.Source);

    private static LotTradeResponse ToResponse(LotTrade trade) =>
        new(trade.LotTradeId, trade.BoughtAt, trade.SoldAt, trade.BuyPrice, trade.SellPrice, trade.Lots, trade.Profit, string.IsNullOrWhiteSpace(trade.Status) ? (trade.SoldAt == null ? "Hold" : "Sold") : trade.Status, trade.Scenario);

    private static DateTime ToUtc(DateTime value) => value.Kind switch
    {
        DateTimeKind.Utc => value,
        DateTimeKind.Local => value.ToUniversalTime(),
        _ => DateTime.SpecifyKind(value, DateTimeKind.Utc)
    };

    private static string NormalizeDirection(string? direction, decimal open, decimal close)
    {
        if (string.Equals(direction, "Bull", StringComparison.OrdinalIgnoreCase)) return "Bull";
        if (string.Equals(direction, "Bear", StringComparison.OrdinalIgnoreCase)) return "Bear";
        if (string.Equals(direction, "Unknown", StringComparison.OrdinalIgnoreCase)) return close >= open ? "Bull" : "Bear";
        return close >= open ? "Bull" : "Bear";
    }

    private static string? Trim(string? value, int max)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var trimmed = value.Trim();
        return trimmed.Length <= max ? trimmed : trimmed[..max];
    }
}
