using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using GoldM.Api.Data;
using Microsoft.IdentityModel.Tokens;

namespace GoldM.Api.Security;

public class JwtTokenService(IConfiguration configuration)
{
    public string Create(AppUser user)
    {
        var key = configuration["Jwt:Key"] ?? throw new InvalidOperationException("Jwt:Key is missing.");
        var expiresHours = double.TryParse(configuration["Jwt:ExpiresHours"], out var hours) ? hours : 12;
        var credentials = new SigningCredentials(
            new SymmetricSecurityKey(Encoding.UTF8.GetBytes(key)),
            SecurityAlgorithms.HmacSha256);

        var token = new JwtSecurityToken(
            issuer: configuration["Jwt:Issuer"],
            audience: configuration["Jwt:Audience"],
            claims:
            [
                new Claim(JwtRegisteredClaimNames.Sub, user.UserId.ToString()),
                new Claim(ClaimTypes.NameIdentifier, user.UserId.ToString()),
                new Claim(ClaimTypes.Name, user.DisplayName),
                new Claim("username", user.UserName),
                new Claim("role", string.IsNullOrWhiteSpace(user.Role) ? "User" : user.Role)
            ],
            expires: DateTime.UtcNow.AddHours(expiresHours),
            signingCredentials: credentials);

        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}
