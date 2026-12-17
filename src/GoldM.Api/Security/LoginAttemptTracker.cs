namespace GoldM.Api.Security;

public sealed class LoginAttemptTracker
{
    private readonly object _gate = new();
    private readonly Dictionary<string, AttemptWindow> _attempts = new();

    public bool IsAllowed(string key)
    {
        lock (_gate)
        {
            return !TryGetActive(key, out var state) || state.Count < 8;
        }
    }

    public void RecordFailure(string key)
    {
        lock (_gate)
        {
            if (!TryGetActive(key, out var state))
            {
                _attempts[key] = new AttemptWindow(1, DateTime.UtcNow);
                return;
            }

            _attempts[key] = state with { Count = state.Count + 1 };
        }
    }

    public void Reset(string key)
    {
        lock (_gate)
        {
            _attempts.Remove(key);
        }
    }

    private bool TryGetActive(string key, out AttemptWindow state)
    {
        if (!_attempts.TryGetValue(key, out state))
        {
            return false;
        }

        if (DateTime.UtcNow - state.WindowStart <= TimeSpan.FromMinutes(1))
        {
            return true;
        }

        _attempts.Remove(key);
        state = default;
        return false;
    }

    private readonly record struct AttemptWindow(int Count, DateTime WindowStart);
}
