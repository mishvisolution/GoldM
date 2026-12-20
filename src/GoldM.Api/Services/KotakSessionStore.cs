using System.Collections.Concurrent;

namespace GoldM.Api.Services;

public sealed class KotakSession
{
    public required string AccessToken { get; init; }
    public required string TradingToken { get; init; }
    public required string Sid { get; init; }
    public required string BaseUrl { get; init; }
}

public sealed class KotakSessionStore
{
    private readonly ConcurrentDictionary<int, KotakSession> sessions = new();

    public KotakSession? Get(int userId) => sessions.TryGetValue(userId, out var session) ? session : null;

    public void Set(int userId, KotakSession session) => sessions[userId] = session;

    public void Clear(int userId) => sessions.TryRemove(userId, out _);
}
