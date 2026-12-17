using GoldM.Api.Data;
using GoldM.Api.Models;
using GoldM.Api.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GoldM.Api.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController(GoldMDbContext db, JwtTokenService tokens, LoginAttemptTracker attempts) : ControllerBase
{
    [HttpPost("login")]
    public async Task<ActionResult<LoginResponse>> Login([FromBody] LoginRequest request, CancellationToken cancellationToken)
    {
        var account = (request.Account ?? "").Trim();
        var pin = (request.Pin ?? "").Trim();
        if (account.Length < 2)
        {
            return BadRequest(new { message = "Enter your username or email." });
        }

        if (pin.Length != 4 || pin.Any(ch => !char.IsDigit(ch)))
        {
            return BadRequest(new { message = "Enter a 4-digit PIN." });
        }

        var machine = MachineId.Normalize(request.MachineId);
        if (machine.Length == 0)
        {
            return BadRequest(new { message = "Sign in from the GoldM app on this computer." });
        }

        var key = HttpContext.Connection.RemoteIpAddress?.ToString() ?? "local";
        if (!attempts.IsAllowed(key))
        {
            return StatusCode(StatusCodes.Status429TooManyRequests, new { message = "Too many attempts. Wait a minute and try again." });
        }

        var users = await db.Users.Where(user => user.IsActive).ToListAsync(cancellationToken);
        var named = users.Where(user =>
            string.Equals(user.UserName, account, StringComparison.OrdinalIgnoreCase)
            || string.Equals(user.Email, account, StringComparison.OrdinalIgnoreCase)).ToList();
        var match = named.FirstOrDefault(user => PinHasher.Verify(pin, user.PinHash, user.PinSalt));
        if (match is null)
        {
            attempts.RecordFailure(key);
            return Unauthorized(new { message = "That username, email, or MPIN is not valid." });
        }

        if (match.ExpiresOn is DateTime expires && expires.Date < DateTime.Today)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new { message = "This account has expired. An admin can extend the expiry date." });
        }

        if (!MachineId.Allows(match, machine))
        {
            return StatusCode(StatusCodes.Status403Forbidden, new { message = "This account is linked to another computer. An admin can allow another computer." });
        }

        if (string.IsNullOrWhiteSpace(match.BoundMachineId) && !match.AllowMultipleDevices && !MachineId.IsAdmin(match))
        {
            match.BoundMachineId = machine;
            await db.SaveChangesAsync(cancellationToken);
        }

        attempts.Reset(key);
        return Ok(new LoginResponse(tokens.Create(match), ToResponse(match)));
    }

    [Authorize]
    [HttpGet("me")]
    public async Task<ActionResult<UserResponse>> Me(CancellationToken cancellationToken)
    {
        var user = await CurrentAsync(cancellationToken);
        return user is null ? Unauthorized() : Ok(ToResponse(user));
    }

    [Authorize]
    [HttpPut("me")]
    public async Task<ActionResult<UserResponse>> SaveMe([FromBody] SaveProfileRequest request, CancellationToken cancellationToken)
    {
        var user = await CurrentAsync(cancellationToken);
        if (user is null)
        {
            return Unauthorized();
        }

        var error = await ApplyProfile(user, request.DisplayName, request.Email, request.Phone, request.Pin, cancellationToken, db);
        if (error is not null)
        {
            return BadRequest(new { message = error });
        }

        await db.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(user));
    }

    internal static async Task<string?> ApplyProfile(
        AppUser user,
        string? displayName,
        string? email,
        string? phone,
        string? pin,
        CancellationToken cancellationToken,
        GoldMDbContext? db = null)
    {
        var name = (displayName ?? user.DisplayName).Trim();
        if (name.Length is < 1 or > 100)
        {
            return "Enter a name.";
        }

        var nextEmail = string.IsNullOrWhiteSpace(email) ? null : email.Trim();
        var nextPhone = string.IsNullOrWhiteSpace(phone) ? null : phone.Trim();
        if (nextEmail is { Length: > 150 } || nextPhone is { Length: > 30 })
        {
            return "Email or phone is too long.";
        }

        if (!string.IsNullOrWhiteSpace(pin))
        {
            var nextPin = pin.Trim();
            if (nextPin.Length != 4 || nextPin.Any(ch => !char.IsDigit(ch)))
            {
                return "MPIN must be 4 digits.";
            }

            if (db is not null && await PinTaken(db, nextPin, user.UserId, cancellationToken))
            {
                return "That MPIN is already used by another account.";
            }

            var (hash, salt) = PinHasher.Hash(nextPin);
            user.PinHash = hash;
            user.PinSalt = salt;
        }

        user.DisplayName = name;
        user.Email = nextEmail;
        user.Phone = nextPhone;
        return null;
    }

    internal static async Task<bool> PinTaken(GoldMDbContext db, string pin, int exceptUserId, CancellationToken cancellationToken)
    {
        var users = await db.Users.Where(user => user.UserId != exceptUserId).ToListAsync(cancellationToken);
        return users.Any(user => PinHasher.Verify(pin, user.PinHash, user.PinSalt));
    }

    private async Task<AppUser?> CurrentAsync(CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return null;
        }

        return await db.Users.FirstOrDefaultAsync(row => row.UserId == userId && row.IsActive, cancellationToken);
    }

    internal static UserResponse ToResponse(AppUser user) =>
        new(
            user.UserId,
            user.DisplayName,
            user.UserName,
            user.Email,
            user.Phone,
            string.IsNullOrWhiteSpace(user.Role) ? "User" : user.Role,
            user.AllowMultipleDevices || MachineId.IsAdmin(user),
            user.LiveTrading,
            user.BoundMachineId,
            user.IsActive,
            user.ExpiresOn?.ToString("yyyy-MM-dd"));
}
