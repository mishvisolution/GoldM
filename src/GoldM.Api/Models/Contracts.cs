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
    bool LiveAngel,
    bool LiveKotak,
    bool AllowAngel,
    bool AllowKotak,
    string? BoundMachineId,
    bool IsActive,
    string? ExpiresOn);

public record SaveProfileRequest(string? DisplayName, string? Email, string? Phone, string? Pin);

public record AngelSettingsResponse(string ClientCode, string ApiKey, string Pin);

public record SaveAngelSettingsRequest(string? ClientCode, string? ApiKey, string? Pin);

public record KotakSettingsResponse(string Mobile, string Ucc, string AccessToken, string Mpin);

public record SaveKotakSettingsRequest(string? Mobile, string? Ucc, string? AccessToken, string? Mpin);

public record KotakConnectRequest(string? Mobile, string? Ucc, string? AccessToken, string? Mpin, string? Totp);

public record KotakSessionResponse(bool Connected, string Status);

public record KotakOrderRequest(
    string? Exchange,
    string? Symbol,
    string? Side,
    string? Product,
    string? OrderType,
    string? Quantity,
    string? Price,
    string? TriggerPrice);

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
    decimal Minutes3,
    int SellFirst,
    int SellLater,
    int SellAfterLoss)
{
    public static TradeSettingsResponse Empty { get; } = new(false, 1, 2.5m, 2.5m, 0, 1, 2.5m, 2.5m, 0, 1, 2.5m, 2.5m, 0, 15, 30, 50);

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
        row.Minutes3,
        row.SellFirst,
        row.SellLater,
        row.SellAfterLoss);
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
    decimal Minutes3,
    int SellFirst = 15,
    int SellLater = 30,
    int SellAfterLoss = 50);

public record CreateUserRequest(
    string? DisplayName,
    string? UserName,
    string? Email,
    string? Phone,
    string? Pin,
    bool AllowMultipleDevices,
    bool LiveTrading,
    bool? LiveAngel,
    bool? LiveKotak,
    bool AllowAngel,
    bool AllowKotak,
    string? Role,
    string? ExpiresOn);

public record UpdateUserRequest(
    string? DisplayName,
    string? Email,
    string? Phone,
    string? Pin,
    bool? AllowMultipleDevices,
    bool? LiveTrading,
    bool? LiveAngel,
    bool? LiveKotak,
    bool? AllowAngel,
    bool? AllowKotak,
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

public record MarketLotRequest(
    string ClientKey,
    string Symbol,
    string Token,
    string Expiry,
    decimal Strike,
    string Side,
    decimal Lots,
    int LotSize,
    DateTime BoughtAt,
    DateTime? SoldAt,
    decimal BuyPrice,
    decimal? SellPrice,
    decimal? Profit,
    string Status,
    string? Scenario,
    bool Live,
    string? Platform = null,
    string? BuyOrderId = null,
    string? SellOrderId = null);

public record MarketLotResponse(
    long MarketLotId,
    string ClientKey,
    string Symbol,
    string Token,
    string Expiry,
    decimal Strike,
    string Side,
    decimal Lots,
    int LotSize,
    DateTime BoughtAt,
    DateTime? SoldAt,
    decimal BuyPrice,
    decimal? SellPrice,
    decimal? Profit,
    string Status,
    string Scenario,
    bool Live,
    string Platform,
    string BuyOrderId,
    string SellOrderId);

public record AngelOrderSave(
    string OrderId,
    string? UniqueOrderId,
    string Symbol,
    string? Token,
    string? Exchange,
    string Side,
    string? OrderType,
    string? Product,
    decimal Quantity,
    decimal FilledQty,
    decimal Price,
    decimal AveragePrice,
    string Status,
    DateTime OrderedAt,
    decimal? Strike,
    string? OptionType,
    string? Expiry,
    int? LotSize,
    string? Note);

public record AngelFillSave(
    string OrderId,
    string FillId,
    string Symbol,
    string Side,
    decimal FillPrice,
    decimal FillSize,
    DateTime FilledAt);

public record AngelBookSave(List<AngelOrderSave>? Orders, List<AngelFillSave>? Fills);

public record GoldmReportRow(
    string Id,
    string Source,
    DateTime BoughtAt,
    DateTime? SoldAt,
    string Symbol,
    string Expiry,
    decimal? Strike,
    string Side,
    decimal Lots,
    decimal BuyPrice,
    decimal? SellPrice,
    string Status,
    string Scenario,
    decimal? Profit,
    bool Live,
    string Platform,
    string BuyOrderId,
    string SellOrderId);

public record AngelOrderResponse(
    string OrderId,
    string Symbol,
    string Exchange,
    string Side,
    string OrderType,
    string Product,
    decimal Quantity,
    decimal FilledQty,
    decimal Price,
    decimal AveragePrice,
    string Status,
    DateTime OrderedAt,
    decimal? Strike,
    string OptionType,
    string Expiry,
    string Note);

public record AngelFillResponse(
    string OrderId,
    string FillId,
    string Symbol,
    string Side,
    decimal FillPrice,
    decimal FillSize,
    DateTime FilledAt,
    decimal? Profit);

public record ReportSide(decimal Profit, decimal Loss, decimal Net, int Count);

public record GoldmReport(ReportSide Totals, List<GoldmReportRow> Rows);

public record AngelReport(ReportSide Totals, List<AngelOrderResponse> Orders, List<AngelFillResponse> Fills);

public record TradeReportResponse(DateTime From, DateTime To, GoldmReport Goldm, AngelReport Angel);

public record GoldMiniContract(string Token, string Symbol, string Expiry, decimal Strike, int LotSize, string Right);

public record KotakCandleResponse(long Time, decimal Open, decimal High, decimal Low, decimal Close);

public record GoldMiniChainResponse(GoldMiniContract? Future, List<GoldMiniContract> Options);

public record CommodityResponse(string Code, string Name);
