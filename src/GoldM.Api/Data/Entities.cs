namespace GoldM.Api.Data;

public class AppUser
{
    public int UserId { get; set; }
    public string DisplayName { get; set; } = "";
    public string UserName { get; set; } = "";
    public string? Email { get; set; }
    public string? Phone { get; set; }
    public string PinHash { get; set; } = "";
    public string PinSalt { get; set; } = "";
    public string Role { get; set; } = "User";
    public bool AllowMultipleDevices { get; set; }
    public bool LiveTrading { get; set; }
    public bool LiveAngel { get; set; }
    public bool LiveKotak { get; set; }
    public bool AllowAngel { get; set; } = true;
    public bool AllowKotak { get; set; } = true;
    public string? BoundMachineId { get; set; }
    public string? AngelClientCode { get; set; }
    public string? AngelApiKey { get; set; }
    public string? AngelPin { get; set; }
    public string? KotakMobile { get; set; }
    public string? KotakUcc { get; set; }
    public string? KotakAccessToken { get; set; }
    public string? KotakMpin { get; set; }
    public bool IsActive { get; set; }
    public DateTime? ExpiresOn { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class UserTradeSetting
{
    public int UserId { get; set; }
    public decimal LotSize { get; set; }
    public decimal ProfitPercent { get; set; }
    public decimal LossPercent { get; set; }
    public decimal Minutes { get; set; }
    public decimal LotSize2 { get; set; }
    public decimal Profit2Percent { get; set; }
    public decimal Loss2Percent { get; set; }
    public decimal Minutes2 { get; set; }
    public decimal LotSize3 { get; set; }
    public decimal Profit3Percent { get; set; }
    public decimal Loss3Percent { get; set; }
    public decimal Minutes3 { get; set; }
    public int SellFirst { get; set; } = 15;
    public int SellLater { get; set; } = 30;
    public int SellAfterLoss { get; set; } = 50;
    public AppUser? User { get; set; }
}

public class CaptureRegion
{
    public int RegionId { get; set; }
    public int UserId { get; set; }
    public string RegionType { get; set; } = "";
    public int ScreenX { get; set; }
    public int ScreenY { get; set; }
    public int Width { get; set; }
    public int Height { get; set; }
    public double ScaleFactor { get; set; }
    public DateTime UpdatedAt { get; set; }
    public AppUser? User { get; set; }
}

public class PriceTick
{
    public long PriceTickId { get; set; }
    public int UserId { get; set; }
    public DateTime CapturedAt { get; set; }
    public decimal? Price { get; set; }
    public string? RawText { get; set; }
    public string Direction { get; set; } = "Unknown";
    public AppUser? User { get; set; }
}

public class CandleLog
{
    public long CandleLogId { get; set; }
    public int UserId { get; set; }
    public DateTime OpenedAt { get; set; }
    public DateTime ClosedAt { get; set; }
    public int IntervalSeconds { get; set; }
    public decimal OpenPrice { get; set; }
    public decimal HighPrice { get; set; }
    public decimal LowPrice { get; set; }
    public decimal ClosePrice { get; set; }
    public string Direction { get; set; } = "Bull";
    public string Source { get; set; } = "Screen";
    public AppUser? User { get; set; }
}

public class LotTrade
{
    public long LotTradeId { get; set; }
    public int UserId { get; set; }
    public DateTime BoughtAt { get; set; }
    public DateTime? SoldAt { get; set; }
    public decimal BuyPrice { get; set; }
    public decimal? SellPrice { get; set; }
    public decimal Lots { get; set; } = 1;
    public decimal? Profit { get; set; }
    public string Status { get; set; } = "Hold";
    public string Scenario { get; set; } = "";
    public AppUser? User { get; set; }
}

public class MarketLot
{
    public long MarketLotId { get; set; }
    public int UserId { get; set; }
    public string ClientKey { get; set; } = "";
    public string Symbol { get; set; } = "";
    public string Token { get; set; } = "";
    public string Expiry { get; set; } = "";
    public decimal Strike { get; set; }
    public string Side { get; set; } = "";
    public decimal Lots { get; set; } = 1;
    public int LotSize { get; set; } = 1;
    public DateTime BoughtAt { get; set; }
    public DateTime? SoldAt { get; set; }
    public decimal BuyPrice { get; set; }
    public decimal? SellPrice { get; set; }
    public decimal? Profit { get; set; }
    public string Status { get; set; } = "Hold";
    public string Scenario { get; set; } = "";
    public bool Live { get; set; }
    public string Platform { get; set; } = "Angel";
    public string BuyOrderId { get; set; } = "";
    public string SellOrderId { get; set; } = "";
    public AppUser? User { get; set; }
}

public class AngelOrder
{
    public long AngelOrderId { get; set; }
    public int UserId { get; set; }
    public string OrderId { get; set; } = "";
    public string UniqueOrderId { get; set; } = "";
    public string Symbol { get; set; } = "";
    public string Token { get; set; } = "";
    public string Exchange { get; set; } = "";
    public string Side { get; set; } = "";
    public string OrderType { get; set; } = "";
    public string Product { get; set; } = "";
    public decimal Quantity { get; set; }
    public decimal FilledQty { get; set; }
    public decimal Price { get; set; }
    public decimal AveragePrice { get; set; }
    public string Status { get; set; } = "";
    public DateTime OrderedAt { get; set; }
    public decimal? Strike { get; set; }
    public string OptionType { get; set; } = "";
    public string Expiry { get; set; } = "";
    public int? LotSize { get; set; }
    public string Note { get; set; } = "";
    public string Platform { get; set; } = "Angel";
    public AppUser? User { get; set; }
}

public class AngelFill
{
    public long AngelFillId { get; set; }
    public int UserId { get; set; }
    public string OrderId { get; set; } = "";
    public string FillId { get; set; } = "";
    public string Symbol { get; set; } = "";
    public string Side { get; set; } = "";
    public decimal FillPrice { get; set; }
    public decimal FillSize { get; set; }
    public DateTime FilledAt { get; set; }
    public string Platform { get; set; } = "Angel";
    public AppUser? User { get; set; }
}
