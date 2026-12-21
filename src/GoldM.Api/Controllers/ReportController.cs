using GoldM.Api.Data;
using GoldM.Api.Models;
using GoldM.Api.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GoldM.Api.Controllers;

[Authorize]
[ApiController]
[Route("api/report")]
public class ReportController(GoldMDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<TradeReportResponse>> Get([FromQuery] DateTime from, [FromQuery] DateTime to, [FromQuery] string? platform, CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        var start = ToUtc(from == default ? DateTime.UtcNow.Date : from);
        var end = ToUtc(to == default ? start.AddDays(1) : to);
        if (end <= start)
        {
            return BadRequest(new { message = "Choose a valid date range." });
        }

        if (end - start > TimeSpan.FromDays(366))
        {
            return BadRequest(new { message = "Choose a date range of one year or less." });
        }

        var name = NormalizePlatform(platform);
        if (!string.IsNullOrEmpty(name))
        {
            await LinkLots(userId, name, cancellationToken);
            await db.SaveChangesAsync(cancellationToken);
        }
        var capture = await db.LotTrades
            .Where(trade => trade.UserId == userId && (
                (trade.BoughtAt >= start && trade.BoughtAt < end) ||
                (trade.SoldAt != null && trade.SoldAt >= start && trade.SoldAt < end) ||
                (trade.SoldAt == null && trade.BoughtAt < end)))
            .ToListAsync(cancellationToken);
        var market = await db.MarketLots
            .Where(trade => trade.UserId == userId && (name == "" || trade.Platform == name) && (
                (trade.BoughtAt >= start && trade.BoughtAt < end) ||
                (trade.SoldAt != null && trade.SoldAt >= start && trade.SoldAt < end) ||
                (trade.SoldAt == null && trade.BoughtAt < end)))
            .ToListAsync(cancellationToken);

        var goldmRows = (name == "" ? capture.Select(trade => new GoldmReportRow(
                $"capture-{trade.LotTradeId}",
                "Capture",
                trade.BoughtAt,
                trade.SoldAt,
                "Capture",
                "",
                null,
                "",
                trade.Lots,
                trade.BuyPrice,
                trade.SellPrice,
                string.IsNullOrWhiteSpace(trade.Status) ? (trade.SoldAt == null ? "Hold" : "Sold") : trade.Status,
                trade.Scenario,
                trade.Profit,
                false,
                "",
                "",
                "")) : Enumerable.Empty<GoldmReportRow>())
            .Concat(market.Select(trade => new GoldmReportRow(
                $"market-{trade.MarketLotId}",
                trade.Platform,
                trade.BoughtAt,
                trade.SoldAt,
                trade.Symbol,
                trade.Expiry,
                trade.Strike,
                trade.Side,
                trade.Lots,
                trade.BuyPrice,
                trade.SellPrice,
                trade.Status,
                trade.Scenario,
                trade.Profit,
                trade.Live,
                trade.Platform,
                trade.BuyOrderId,
                trade.SellOrderId)))
            .OrderByDescending(row => row.SoldAt ?? row.BoughtAt)
            .ToList();

        var orders = await db.AngelOrders
            .Where(order => order.UserId == userId && (name == "" || order.Platform == name) && order.OrderedAt >= start && order.OrderedAt < end)
            .OrderByDescending(order => order.OrderedAt)
            .ToListAsync(cancellationToken);
        var fills = await db.AngelFills
            .Where(fill => fill.UserId == userId && (name == "" || fill.Platform == name) && fill.FilledAt < end)
            .OrderBy(fill => fill.FilledAt)
            .ThenBy(fill => fill.AngelFillId)
            .ToListAsync(cancellationToken);
        var fillRows = MatchFills(fills, start, end);

        return Ok(new TradeReportResponse(
            start,
            end,
            new GoldmReport(Totals(goldmRows.Select(row => row.Profit)), goldmRows),
            new AngelReport(
                Totals(fillRows.Select(row => row.Profit)) with { Count = orders.Count },
                orders.Select(ToOrder).ToList(),
                fillRows)));
    }

    [HttpPut("lots")]
    public async Task<ActionResult<MarketLotResponse>> SaveLot([FromBody] MarketLotRequest request, CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        var clientKey = Trim(request.ClientKey, 80);
        var symbol = Trim(request.Symbol, 80);
        var side = Trim(request.Side, 4)?.ToUpperInvariant();
        if (clientKey is null || symbol is null || side is not ("CE" or "PE") || request.BuyPrice <= 0 || request.Strike <= 0)
        {
            return BadRequest(new { message = "The market lot is incomplete." });
        }

        var status = string.Equals(request.Status, "Sold", StringComparison.OrdinalIgnoreCase) ? "Sold" : "Hold";
        var boughtAt = ToUtc(request.BoughtAt == default ? DateTime.UtcNow : request.BoughtAt);
        var soldAt = status == "Sold" ? ToUtc(request.SoldAt ?? DateTime.UtcNow) : (DateTime?)null;
        var sellPrice = request.SellPrice is > 0 ? decimal.Round(request.SellPrice.Value, 4) : (decimal?)null;
        var buyPrice = decimal.Round(request.BuyPrice, 4);
        var profit = request.Profit ?? (sellPrice is null ? null : decimal.Round(sellPrice.Value - buyPrice, 4));

        var row = await db.MarketLots.FirstOrDefaultAsync(lot => lot.UserId == userId && lot.ClientKey == clientKey, cancellationToken);
        if (row is null)
        {
            row = new MarketLot { UserId = userId, ClientKey = clientKey };
            db.MarketLots.Add(row);
        }

        row.Symbol = symbol;
        row.Token = Trim(request.Token, 40) ?? "";
        row.Expiry = Trim(request.Expiry, 40) ?? "";
        row.Strike = decimal.Round(request.Strike, 4);
        row.Side = side;
        row.Lots = request.Lots > 0 ? decimal.Round(request.Lots, 4) : 1;
        row.LotSize = request.LotSize > 0 ? request.LotSize : 1;
        row.BoughtAt = boughtAt;
        row.SoldAt = soldAt;
        row.BuyPrice = buyPrice;
        row.SellPrice = sellPrice;
        row.Profit = profit is null ? null : decimal.Round(profit.Value, 4);
        row.Status = status;
        row.Scenario = Trim(request.Scenario, 20) ?? "";
        row.Platform = NormalizePlatform(request.Platform) is { Length: > 0 } name ? name : (string.IsNullOrWhiteSpace(row.Platform) ? "Angel" : row.Platform);
        var buyOrder = Trim(request.BuyOrderId, 40);
        var sellOrder = Trim(request.SellOrderId, 40);
        if (buyOrder is not null) row.BuyOrderId = buyOrder;
        if (sellOrder is not null) row.SellOrderId = sellOrder;
        if (request.Live || row.MarketLotId == 0) row.Live = request.Live;
        await db.SaveChangesAsync(cancellationToken);
        return Ok(ToLot(row));
    }

    [HttpPut("book")]
    public Task<IActionResult> SaveBook([FromQuery] string? platform, [FromBody] AngelBookSave request, CancellationToken cancellationToken) =>
        SaveBrokerBook(platform, request, cancellationToken);

    [HttpPut("angel")]
    public Task<IActionResult> SaveAngel([FromBody] AngelBookSave request, CancellationToken cancellationToken) =>
        SaveBrokerBook("Angel", request, cancellationToken);

    private async Task<IActionResult> SaveBrokerBook(string? platform, AngelBookSave request, CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        var name = NormalizePlatform(platform) is { Length: > 0 } known ? known : "Angel";

        foreach (var item in request.Orders ?? [])
        {
            var orderId = Trim(item.OrderId, 40);
            var symbol = Trim(item.Symbol, 80);
            var side = Trim(item.Side, 8)?.ToUpperInvariant();
            if (orderId is null || symbol is null || side is not ("BUY" or "SELL"))
            {
                continue;
            }

            var row = await db.AngelOrders.FirstOrDefaultAsync(order => order.UserId == userId && order.Platform == name && order.OrderId == orderId, cancellationToken);
            if (row is null)
            {
                row = new AngelOrder { UserId = userId, OrderId = orderId, Platform = name };
                db.AngelOrders.Add(row);
            }

            row.UniqueOrderId = Trim(item.UniqueOrderId, 80) ?? "";
            row.Symbol = symbol;
            row.Token = Trim(item.Token, 40) ?? "";
            row.Exchange = Trim(item.Exchange, 20) ?? "";
            row.Side = side;
            row.OrderType = Trim(item.OrderType, 20) ?? "";
            row.Product = Trim(item.Product, 20) ?? "";
            row.Quantity = decimal.Round(item.Quantity, 4);
            row.FilledQty = decimal.Round(item.FilledQty, 4);
            row.Price = decimal.Round(item.Price, 4);
            row.AveragePrice = decimal.Round(item.AveragePrice, 4);
            row.Status = Trim(item.Status, 30) ?? "";
            row.OrderedAt = ToUtc(item.OrderedAt == default ? DateTime.UtcNow : item.OrderedAt);
            row.Strike = item.Strike is > 0 ? decimal.Round(item.Strike.Value, 4) : null;
            row.OptionType = Trim(item.OptionType, 8) ?? "";
            row.Expiry = Trim(item.Expiry, 40) ?? "";
            row.LotSize = item.LotSize is > 0 ? item.LotSize : null;
            row.Note = Trim(item.Note, 300) ?? "";
            row.Platform = name;
        }

        foreach (var item in request.Fills ?? [])
        {
            var orderId = Trim(item.OrderId, 40);
            var fillId = Trim(item.FillId, 40);
            var symbol = Trim(item.Symbol, 80);
            var side = Trim(item.Side, 8)?.ToUpperInvariant();
            if (orderId is null || fillId is null || symbol is null || side is not ("BUY" or "SELL") || item.FillPrice <= 0 || item.FillSize <= 0)
            {
                continue;
            }

            var row = await db.AngelFills.FirstOrDefaultAsync(
                fill => fill.UserId == userId && fill.Platform == name && fill.OrderId == orderId && fill.FillId == fillId,
                cancellationToken);
            if (row is null)
            {
                row = new AngelFill { UserId = userId, OrderId = orderId, FillId = fillId, Platform = name };
                db.AngelFills.Add(row);
            }

            row.Symbol = symbol;
            row.Side = side;
            row.FillPrice = decimal.Round(item.FillPrice, 4);
            row.FillSize = decimal.Round(item.FillSize, 4);
            row.FilledAt = ToUtc(item.FilledAt == default ? DateTime.UtcNow : item.FilledAt);
            row.Platform = name;
        }

        await LinkLots(userId, name, cancellationToken);
        await db.SaveChangesAsync(cancellationToken);
        return Ok(new { saved = true });
    }

    private static List<AngelFillResponse> MatchFills(List<AngelFill> fills, DateTime start, DateTime end)
    {
        var open = new Dictionary<string, Queue<(decimal Price, decimal Qty)>>(StringComparer.OrdinalIgnoreCase);
        var rows = new List<AngelFillResponse>();
        foreach (var fill in fills)
        {
            decimal? profit = null;
            if (fill.Side == "BUY")
            {
                if (!open.TryGetValue(fill.Symbol, out var queue))
                {
                    queue = new Queue<(decimal Price, decimal Qty)>();
                    open[fill.Symbol] = queue;
                }

                queue.Enqueue((fill.FillPrice, fill.FillSize));
            }
            else if (fill.Side == "SELL")
            {
                var left = fill.FillSize;
                var realized = 0m;
                var matched = 0m;
                if (open.TryGetValue(fill.Symbol, out var queue))
                {
                    while (left > 0 && queue.Count > 0)
                    {
                        var buy = queue.Dequeue();
                        var take = Math.Min(left, buy.Qty);
                        realized += (fill.FillPrice - buy.Price) * take;
                        matched += take;
                        left -= take;
                        if (buy.Qty > take)
                        {
                            var rest = queue.ToList();
                            queue.Clear();
                            queue.Enqueue((buy.Price, buy.Qty - take));
                            foreach (var item in rest) queue.Enqueue(item);
                        }
                    }
                }

                if (matched > 0) profit = decimal.Round(realized, 4);
            }

            if (fill.FilledAt >= start && fill.FilledAt < end)
            {
                rows.Add(new AngelFillResponse(fill.OrderId, fill.FillId, fill.Symbol, fill.Side, fill.FillPrice, fill.FillSize, fill.FilledAt, profit));
            }
        }

        rows.Reverse();
        return rows;
    }

    private static ReportSide Totals(IEnumerable<decimal?> values)
    {
        decimal profit = 0;
        decimal loss = 0;
        var count = 0;
        foreach (var value in values)
        {
            count += 1;
            if (value is > 0) profit += value.Value;
            else if (value is < 0) loss += value.Value;
        }

        return new ReportSide(decimal.Round(profit, 4), decimal.Round(loss, 4), decimal.Round(profit + loss, 4), count);
    }

    private static AngelOrderResponse ToOrder(AngelOrder order) =>
        new(order.OrderId, order.Symbol, order.Exchange, order.Side, order.OrderType, order.Product, order.Quantity, order.FilledQty, order.Price, order.AveragePrice, order.Status, order.OrderedAt, order.Strike, order.OptionType, order.Expiry, order.Note);

    private async Task LinkLots(int userId, string platform, CancellationToken cancellationToken)
    {
        var lots = await db.MarketLots.Where(lot => lot.UserId == userId && lot.Platform == platform && lot.Live).ToListAsync(cancellationToken);
        if (lots.Count == 0) return;
        var orders = await db.AngelOrders.Where(order => order.UserId == userId && order.Platform == platform).ToListAsync(cancellationToken);
        foreach (var lot in lots)
        {
            if (string.IsNullOrWhiteSpace(lot.BuyOrderId))
            {
                var buy = Closest(orders, lot.Symbol, lot.Token, "BUY", lot.BoughtAt);
                if (buy is not null) lot.BuyOrderId = buy.OrderId;
            }
            if (lot.SoldAt is not null && string.IsNullOrWhiteSpace(lot.SellOrderId))
            {
                var sell = Closest(orders, lot.Symbol, lot.Token, "SELL", lot.SoldAt.Value);
                if (sell is not null) lot.SellOrderId = sell.OrderId;
            }
        }
    }

    private static AngelOrder? Closest(List<AngelOrder> orders, string symbol, string token, string side, DateTime at)
    {
        AngelOrder? best = null;
        var gap = TimeSpan.FromMinutes(5);
        foreach (var order in orders)
        {
            if (!string.Equals(order.Side, side, StringComparison.OrdinalIgnoreCase)) continue;
            var symbolHit = string.Equals(order.Symbol, symbol, StringComparison.OrdinalIgnoreCase);
            var tokenHit = !string.IsNullOrWhiteSpace(token) && string.Equals(order.Token, token, StringComparison.OrdinalIgnoreCase);
            if (!symbolHit && !tokenHit) continue;
            var next = (order.OrderedAt - at).Duration();
            if (next > gap) continue;
            gap = next;
            best = order;
        }
        return best;
    }

    private static string NormalizePlatform(string? platform)
    {
        if (string.Equals(platform, "Kotak", StringComparison.OrdinalIgnoreCase)) return "Kotak";
        if (string.Equals(platform, "Angel", StringComparison.OrdinalIgnoreCase)) return "Angel";
        return "";
    }

    private static MarketLotResponse ToLot(MarketLot lot) =>
        new(lot.MarketLotId, lot.ClientKey, lot.Symbol, lot.Token, lot.Expiry, lot.Strike, lot.Side, lot.Lots, lot.LotSize, lot.BoughtAt, lot.SoldAt, lot.BuyPrice, lot.SellPrice, lot.Profit, lot.Status, lot.Scenario, lot.Live, lot.Platform, lot.BuyOrderId, lot.SellOrderId);

    private static DateTime ToUtc(DateTime value) => value.Kind switch
    {
        DateTimeKind.Utc => value,
        DateTimeKind.Local => value.ToUniversalTime(),
        _ => DateTime.SpecifyKind(value, DateTimeKind.Utc)
    };

    private static string? Trim(string? value, int max)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var trimmed = value.Trim();
        return trimmed.Length <= max ? trimmed : trimmed[..max];
    }
}
