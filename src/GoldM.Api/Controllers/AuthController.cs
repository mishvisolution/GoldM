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
        var pin = (request.Pin ?? "").Trim();
        if (pin.Length != 4 || pin.Any(ch => !char.IsDigit(ch)))
        {
            return BadRequest(new { message = "Enter a 4-digit PIN." });
        }

        var key = HttpContext.Connection.RemoteIpAddress?.ToString() ?? "local";
        if (!attempts.IsAllowed(key))
        {
            return StatusCode(StatusCodes.Status429TooManyRequests, new { message = "Too many attempts. Wait a minute and try again." });
        }

        var users = await db.Users.Where(user => user.IsActive).ToListAsync(cancellationToken);
        var match = users.FirstOrDefault(user => PinHasher.Verify(pin, user.PinHash, user.PinSalt));
        if (match is null)
        {
            attempts.RecordFailure(key);
            return Unauthorized(new { message = "Invalid PIN." });
        }

        attempts.Reset(key);
        return Ok(new LoginResponse(tokens.Create(match), ToResponse(match)));
    }

    [Authorize]
    [HttpGet("me")]
    public async Task<ActionResult<UserResponse>> Me(CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        var user = await db.Users.FirstOrDefaultAsync(row => row.UserId == userId && row.IsActive, cancellationToken);
        return user is null ? Unauthorized() : Ok(ToResponse(user));
    }

    private static UserResponse ToResponse(AppUser user) =>
        new(user.UserId, user.DisplayName, user.UserName, user.Email, user.Phone);
}
