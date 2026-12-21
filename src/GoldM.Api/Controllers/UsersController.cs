using System.Globalization;
using GoldM.Api.Data;
using GoldM.Api.Models;
using GoldM.Api.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GoldM.Api.Controllers;

[Authorize]
[ApiController]
[Route("api/users")]
public class UsersController(GoldMDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<List<UserResponse>>> List(CancellationToken cancellationToken)
    {
        if (!await ActorIsAdmin(cancellationToken))
        {
            return Forbid();
        }

        var users = await db.Users.OrderBy(user => user.DisplayName).ToListAsync(cancellationToken);
        return Ok(users.Select(AuthController.ToResponse).ToList());
    }

    [HttpPost]
    public async Task<ActionResult<UserResponse>> Create([FromBody] CreateUserRequest request, CancellationToken cancellationToken)
    {
        if (!await ActorIsAdmin(cancellationToken))
        {
            return Forbid();
        }

        var userName = (request.UserName ?? "").Trim().ToLowerInvariant();
        var pin = (request.Pin ?? "").Trim();
        if (userName.Length is < 2 or > 50 || userName.Any(ch => !char.IsLetterOrDigit(ch)))
        {
            return BadRequest(new { message = "Username must be 2 to 50 letters or digits." });
        }

        if (pin.Length != 4 || pin.Any(ch => !char.IsDigit(ch)))
        {
            return BadRequest(new { message = "MPIN must be 4 digits." });
        }

        if (await db.Users.AnyAsync(user => user.UserName == userName, cancellationToken))
        {
            return BadRequest(new { message = "That username is already used." });
        }

        if (await AuthController.PinTaken(db, pin, 0, cancellationToken))
        {
            return BadRequest(new { message = "That MPIN is already used by another account." });
        }

        if (!TryReadExpiry(request.ExpiresOn, out var expires, out var expiryError))
        {
            return BadRequest(new { message = expiryError });
        }

        if (!request.AllowAngel && !request.AllowKotak)
        {
            return BadRequest(new { message = "Choose at least one platform." });
        }

        var role = NormalizeRole(request.Role);
        var user = new AppUser
        {
            UserName = userName,
            Role = role,
            IsActive = true,
            AllowMultipleDevices = role == "Admin" || request.AllowMultipleDevices,
            AllowAngel = request.AllowAngel,
            AllowKotak = request.AllowKotak,
            ExpiresOn = expires,
            CreatedAt = DateTime.UtcNow
        };
        ApplyLive(user, request.LiveAngel, request.LiveKotak, request.LiveTrading);

        var error = await AuthController.ApplyProfile(user, request.DisplayName, request.Email, request.Phone, pin, cancellationToken);
        if (error is not null)
        {
            return BadRequest(new { message = error });
        }

        db.Users.Add(user);
        await db.SaveChangesAsync(cancellationToken);
        return Ok(AuthController.ToResponse(user));
    }

    [HttpPut("{id:int}")]
    public async Task<ActionResult<UserResponse>> Update(int id, [FromBody] UpdateUserRequest request, CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var actorId) || !await ActorIsAdmin(cancellationToken))
        {
            return Forbid();
        }

        var user = await db.Users.FirstOrDefaultAsync(row => row.UserId == id, cancellationToken);
        if (user is null)
        {
            return NotFound(new { message = "That user was not found." });
        }

        if (user.UserId == actorId && request.IsActive == false)
        {
            return BadRequest(new { message = "You cannot turn off your own account." });
        }

        var error = await AuthController.ApplyProfile(user, request.DisplayName, request.Email, request.Phone, request.Pin, cancellationToken, db);
        if (error is not null)
        {
            return BadRequest(new { message = error });
        }

        if (request.IsActive is bool active)
        {
            user.IsActive = active;
        }

        if (request.ClearMachine || string.IsNullOrWhiteSpace(request.MachineId))
        {
            user.BoundMachineId = null;
        }
        else
        {
            var machine = MachineId.Normalize(request.MachineId);
            if (machine.Length == 0)
            {
                return BadRequest(new { message = "Enter a valid MAC address." });
            }

            user.BoundMachineId = machine;
        }

        if (!TryReadExpiry(request.ExpiresOn, out var expires, out var expiryError))
        {
            return BadRequest(new { message = expiryError });
        }

        if (user.UserId == actorId && expires is DateTime day && day.Date < DateTime.Today)
        {
            return BadRequest(new { message = "You cannot set your own account to an expired date." });
        }

        user.ExpiresOn = expires;
        if (user.UserId != actorId)
        {
            user.Role = NormalizeRole(request.Role);
        }

        if (MachineId.IsAdmin(user))
        {
            user.AllowMultipleDevices = true;
        }
        else if (request.AllowMultipleDevices is bool allow)
        {
            user.AllowMultipleDevices = allow;
        }

        var allowAngel = request.AllowAngel ?? user.AllowAngel;
        var allowKotak = request.AllowKotak ?? user.AllowKotak;
        if (!allowAngel && !allowKotak)
        {
            return BadRequest(new { message = "Choose at least one platform." });
        }

        user.AllowAngel = allowAngel;
        user.AllowKotak = allowKotak;
        ApplyLive(user, request.LiveAngel, request.LiveKotak, request.LiveTrading);

        await db.SaveChangesAsync(cancellationToken);
        return Ok(AuthController.ToResponse(user));
    }

    private async Task<bool> ActorIsAdmin(CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return false;
        }

        var actor = await db.Users.AsNoTracking().FirstOrDefaultAsync(user => user.UserId == userId && user.IsActive, cancellationToken);
        return actor is not null && MachineId.IsAdmin(actor);
    }

    private static void ApplyLive(AppUser user, bool? liveAngel, bool? liveKotak, bool? liveTrading)
    {
        if (liveAngel is bool angel)
        {
            user.LiveAngel = angel;
        }
        else if (liveTrading is bool live)
        {
            user.LiveAngel = live;
        }

        if (liveKotak is bool kotak)
        {
            user.LiveKotak = kotak;
        }
        else if (liveTrading is bool live)
        {
            user.LiveKotak = live;
        }

        if (!user.AllowAngel)
        {
            user.LiveAngel = false;
        }

        if (!user.AllowKotak)
        {
            user.LiveKotak = false;
        }

        user.LiveTrading = user.LiveAngel || user.LiveKotak;
    }

    private static string NormalizeRole(string? role) =>
        string.Equals(role, "Admin", StringComparison.OrdinalIgnoreCase) ? "Admin" : "User";

    private static bool TryReadExpiry(string? value, out DateTime? expires, out string? error)
    {
        expires = null;
        error = null;
        if (string.IsNullOrWhiteSpace(value))
        {
            return true;
        }

        if (!DateOnly.TryParseExact(value.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day))
        {
            error = "Enter a valid expiry date.";
            return false;
        }

        expires = day.ToDateTime(TimeOnly.MinValue);
        return true;
    }
}
