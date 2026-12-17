using GoldM.Api.Data;

namespace GoldM.Api.Security;

public static class MachineId
{
    public static string Normalize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return "";
        }

        var id = new string(value.Where(char.IsLetterOrDigit).Select(char.ToLowerInvariant).ToArray());
        return id.Length is < 6 or > 64 ? "" : id;
    }

    public static bool IsAdmin(AppUser user) =>
        string.Equals(user.Role, "Admin", StringComparison.OrdinalIgnoreCase);

    public static bool Allows(AppUser user, string machine)
    {
        if (IsAdmin(user) || user.AllowMultipleDevices)
        {
            return true;
        }

        return string.IsNullOrWhiteSpace(user.BoundMachineId)
            || string.Equals(user.BoundMachineId, machine, StringComparison.OrdinalIgnoreCase);
    }
}
