using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;

namespace GoldM.Api.Security;

public static class CurrentUser
{
    public static bool TryGetId(ClaimsPrincipal principal, out int userId)
    {
        var value = principal.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? principal.FindFirstValue(JwtRegisteredClaimNames.Sub);
        return int.TryParse(value, out userId);
    }

    public static bool IsAdmin(ClaimsPrincipal principal) =>
        string.Equals(principal.FindFirstValue("role"), "Admin", StringComparison.OrdinalIgnoreCase);
}
