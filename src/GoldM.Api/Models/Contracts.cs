using GoldM.Api.Data;

namespace GoldM.Api.Models;

public record LoginRequest(string? Pin, string? MachineId, string? Account);

public record UserResponse(
    int UserId,
    string DisplayName,
    string UserName,
    string? Email,
    string? Phone,
    string Role,
    bool AllowMultipleDevices,
    bool LiveTrading,
    string? BoundMachineId,
    bool IsActive,
    string? ExpiresOn);

public record SaveProfileRequest(string? DisplayName, string? Email, string? Phone, string? Pin);

public record AngelSettingsResponse(string ClientCode, string ApiKey, string Pin);

public record SaveAngelSettingsRequest(string? ClientCode, string? ApiKey, string? Pin);

public record TradeSettingsResponse(
    bool Saved,
    decimal LotSize,
    decimal ProfitPercent,
    decimal LossPercent,
    decimal Minutes,
    decimal LotSize2,
    decimal Profit2Percent,
    decimal Loss2Percent,
    decimal Minutes2,
    decimal LotSize3,
    decimal Profit3Percent,
    decimal Loss3Percent,
    decimal Minutes3)
{
    public static TradeSettingsResponse Empty { get; } = new(false, 1, 2.5m, 2.5m, 0, 1, 2.5m, 2.5m, 0, 1, 2.5m, 2.5m, 0);

    public static TradeSettingsResponse From(UserTradeSetting row) => new(
        true,
        row.LotSize,
        row.ProfitPercent,
        row.LossPercent,
        row.Minutes,
        row.LotSize2,
        row.Profit2Percent,
        row.Loss2Percent,
        row.Minutes2,
        row.LotSize3,
        row.Profit3Percent,
        row.Loss3Percent,
        row.Minutes3);
}

public record SaveTradeSettingsRequest(
    decimal LotSize,
    decimal ProfitPercent,
    decimal LossPercent,
    decimal Minutes,
    decimal LotSize2,
    decimal Profit2Percent,
    decimal Loss2Percent,
    decimal Minutes2,
    decimal LotSize3,
    decimal Profit3Percent,
    decimal Loss3Percent,
    decimal Minutes3);

public record CreateUserRequest(
    string? DisplayName,
    string? UserName,
    string? Email,
    string? Phone,
    string? Pin,
    bool AllowMultipleDevices,
    bool LiveTrading,
    string? Role,
    string? ExpiresOn);

public record UpdateUserRequest(
    string? DisplayName,
    string? Email,
    string? Phone,
    string? Pin,
    bool? AllowMultipleDevices,
    bool? LiveTrading,
    bool? IsActive,
    bool ClearMachine,
    string? Role,
    string? ExpiresOn,
    string? MachineId);

public record LoginResponse(string Token, UserResponse User);

public record RegionResponse(
    int RegionId,
    string RegionType,
    int ScreenX,
    int ScreenY,
    int Width,
    int Height,
    double ScaleFactor,
    DateTime UpdatedAt);

public record SaveRegionRequest(
    string? RegionType,
    int ScreenX,
    int ScreenY,
    int Width,
    int Height,
    double ScaleFactor);

public record TickResponse(long PriceTickId, DateTime CapturedAt, decimal? Price, string? RawText, string Direction);

public record SaveTickRequest(DateTime CapturedAt, decimal? Price, string? RawText, string? Direction);

public record CandleResponse(
    long CandleLogId,
    DateTime OpenedAt,
    DateTime ClosedAt,
    int IntervalSeconds,
    decimal Open,
    decimal High,
    decimal Low,
    decimal Close,
    string Direction,
    string Source);

public record SaveCandleRequest(
    DateTime OpenedAt,
    DateTime ClosedAt,
    int IntervalSeconds,
    decimal Open,
    decimal High,
    decimal Low,
    decimal Close,
    string? Direction);

public record DashboardResponse(
    decimal? LastPrice,
    string? LastDirection,
    DateTime? LastCapturedAt,
    int TicksToday,
    int CandlesToday,
    CandleResponse? LastCandle);

public record LotTradeResponse(
    long LotTradeId,
    DateTime BoughtAt,
    DateTime? SoldAt,
    decimal BuyPrice,
    decimal? SellPrice,
    decimal Lots,
    decimal? Profit,
    string Status,
    string Scenario);

public record OpenLotRequest(DateTime BoughtAt, decimal BuyPrice, decimal? SellPrice, string? Scenario);

public record MarkLotRequest(decimal SellPrice);

public record CloseLotRequest(DateTime SoldAt, decimal SellPrice, string? Scenario);

public record GoldMiniContract(string Token, string Symbol, string Expiry, decimal Strike, int LotSize, string Right);

public record GoldMiniChainResponse(GoldMiniContract? Future, List<GoldMiniContract> Options);

public record CommodityResponse(string Code, string Name);
