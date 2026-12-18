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
    public string? BoundMachineId { get; set; }
    public string? AngelClientCode { get; set; }
    public string? AngelApiKey { get; set; }
    public string? AngelPin { get; set; }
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
