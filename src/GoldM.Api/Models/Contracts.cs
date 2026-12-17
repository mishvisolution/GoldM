namespace GoldM.Api.Models;

public record LoginRequest(string? Pin);

public record UserResponse(int UserId, string DisplayName, string UserName, string? Email, string? Phone);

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
