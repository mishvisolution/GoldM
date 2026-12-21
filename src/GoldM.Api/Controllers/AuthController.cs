using GoldM.Api.Data;
using GoldM.Api.Models;
using GoldM.Api.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GoldM.Api.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController(
    GoldMDbContext db,
    JwtTokenService tokens,
    LoginAttemptTracker attempts,
    ILogger<AuthController> logger,
    IHostEnvironment environment) : ControllerBase
{
    private static readonly Lock LoginLogGate = new();

    [HttpPost("login")]
    public async Task<ActionResult<LoginResponse>> Login([FromBody] LoginRequest request, CancellationToken cancellationToken)
    {
        var account = (request.Account ?? "").Trim();
        var pin = (request.Pin ?? "").Trim();
        var rawMachine = request.MachineId ?? "";
        var machine = MachineId.Normalize(rawMachine);
        if (account.Length < 2)
        {
            LogLogin("rejected", account, machine, rawMachine, "account-missing");
            return BadRequest(new { message = "Enter your username or email." });
        }

        if (pin.Length != 4 || pin.Any(ch => !char.IsDigit(ch)))
        {
            LogLogin("rejected", account, machine, rawMachine, "pin-format");
            return BadRequest(new { message = "Enter a 4-digit PIN." });
        }

        if (machine.Length == 0)
        {
            LogLogin("rejected", account, machine, rawMachine, "machine-missing");
            return BadRequest(new { message = "Sign in from the GoldM app on this computer." });
        }

        var key = HttpContext.Connection.RemoteIpAddress?.ToString() ?? "local";
        if (!attempts.IsAllowed(key))
        {
            LogLogin("rejected", account, machine, rawMachine, "rate-limited");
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
            var reason = named.Count == 0 ? "account-not-found" : "pin-rejected";
            LogLogin("rejected", account, machine, rawMachine, reason);
            return Unauthorized(new { message = "That username, email, or MPIN is not valid." });
        }

        if (match.ExpiresOn is DateTime expires && expires.Date < DateTime.Today)
        {
            LogLogin("rejected", account, machine, rawMachine, $"expired userId={match.UserId} expires={expires:yyyy-MM-dd}");
            return StatusCode(StatusCodes.Status403Forbidden, new { message = "This account has expired. An admin can extend the expiry date." });
        }

        if (!MachineId.Allows(match, machine))
        {
            LogLogin("rejected", account, machine, rawMachine, $"machine-mismatch userId={match.UserId} bound={match.BoundMachineId} allowMultiple={match.AllowMultipleDevices}");
            return StatusCode(StatusCodes.Status403Forbidden, new { message = "This account is linked to another computer. An admin can clear the MAC address or allow more than one computer." });
        }

        attempts.Reset(key);
        LogLogin("accepted", account, machine, rawMachine, $"userId={match.UserId} role={match.Role} allowMultiple={match.AllowMultipleDevices} bound={match.BoundMachineId}");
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

    [Authorize]
    [HttpGet("angel")]
    public async Task<ActionResult<AngelSettingsResponse>> Angel(CancellationToken cancellationToken)
    {
        var user = await CurrentAsync(cancellationToken);
        return user is null ? Unauthorized() : Ok(AngelOf(user));
    }

    [Authorize]
    [HttpPut("angel")]
    public async Task<ActionResult<AngelSettingsResponse>> SaveAngel([FromBody] SaveAngelSettingsRequest request, CancellationToken cancellationToken)
    {
        var user = await CurrentAsync(cancellationToken);
        if (user is null)
        {
            return Unauthorized();
        }

        var client = (request.ClientCode ?? "").Trim();
        var key = (request.ApiKey ?? "").Trim();
        var pin = (request.Pin ?? "").Trim();
        if (client.Length > 40 || key.Length > 80 || pin.Length > 40)
        {
            return BadRequest(new { message = "Angel One details are too long." });
        }

        user.AngelClientCode = client;
        user.AngelApiKey = key;
        user.AngelPin = pin;
        await db.SaveChangesAsync(cancellationToken);
        return Ok(AngelOf(user));
    }

    [Authorize]
    [HttpGet("kotak")]
    public async Task<ActionResult<KotakSettingsResponse>> Kotak(CancellationToken cancellationToken)
    {
        var user = await CurrentAsync(cancellationToken);
        return user is null ? Unauthorized() : Ok(KotakOf(user));
    }

    [Authorize]
    [HttpPut("kotak")]
    public async Task<ActionResult<KotakSettingsResponse>> SaveKotak([FromBody] SaveKotakSettingsRequest request, CancellationToken cancellationToken)
    {
        var user = await CurrentAsync(cancellationToken);
        if (user is null)
        {
            return Unauthorized();
        }

        var error = ApplyKotak(user, request.Mobile, request.Ucc, request.AccessToken, request.Mpin);
        if (error is not null)
        {
            return BadRequest(new { message = error });
        }

        await db.SaveChangesAsync(cancellationToken);
        return Ok(KotakOf(user));
    }

    [Authorize]
    [HttpGet("trade")]
    public async Task<ActionResult<TradeSettingsResponse>> Trade(CancellationToken cancellationToken)
    {
        var user = await CurrentAsync(cancellationToken);
        if (user is null)
        {
            return Unauthorized();
        }

        var row = await db.UserTradeSettings.AsNoTracking()
            .FirstOrDefaultAsync(item => item.UserId == user.UserId, cancellationToken);
        return Ok(row is null ? TradeSettingsResponse.Empty : TradeSettingsResponse.From(row));
    }

    [Authorize]
    [HttpPut("trade")]
    public async Task<ActionResult<TradeSettingsResponse>> SaveTrade([FromBody] SaveTradeSettingsRequest request, CancellationToken cancellationToken)
    {
        var user = await CurrentAsync(cancellationToken);
        if (user is null)
        {
            return Unauthorized();
        }

        if (!TradeValuesOk(request))
        {
            return BadRequest(new { message = "Use zero or a positive number. Profit and loss stay at 100% or less." });
        }

        var row = await db.UserTradeSettings.FirstOrDefaultAsync(item => item.UserId == user.UserId, cancellationToken);
        if (row is null)
        {
            row = new UserTradeSetting { UserId = user.UserId };
            db.UserTradeSettings.Add(row);
        }

        row.LotSize = request.LotSize;
        row.ProfitPercent = request.ProfitPercent;
        row.LossPercent = request.LossPercent;
        row.Minutes = request.Minutes;
        row.LotSize2 = request.LotSize2;
        row.Profit2Percent = request.Profit2Percent;
        row.Loss2Percent = request.Loss2Percent;
        row.Minutes2 = request.Minutes2;
        row.LotSize3 = request.LotSize3;
        row.Profit3Percent = request.Profit3Percent;
        row.Loss3Percent = request.Loss3Percent;
        row.Minutes3 = request.Minutes3;
        row.SellFirst = request.SellFirst;
        row.SellLater = request.SellLater;
        row.SellAfterLoss = request.SellAfterLoss;
        await db.SaveChangesAsync(cancellationToken);
        return Ok(TradeSettingsResponse.From(row));
    }

    private static bool TradeValuesOk(SaveTradeSettingsRequest request)
    {
        return Fits(request.LotSize, 100000)
            && Fits(request.LotSize2, 100000)
            && Fits(request.LotSize3, 100000)
            && Fits(request.ProfitPercent, 100)
            && Fits(request.Profit2Percent, 100)
            && Fits(request.Profit3Percent, 100)
            && Fits(request.LossPercent, 100)
            && Fits(request.Loss2Percent, 100)
            && Fits(request.Loss3Percent, 100)
            && Fits(request.Minutes, 10000)
            && Fits(request.Minutes2, 10000)
            && Fits(request.Minutes3, 10000)
            && request.SellFirst >= 2 && request.SellFirst <= 200
            && request.SellLater >= 2 && request.SellLater <= 200
            && request.SellAfterLoss >= 2 && request.SellAfterLoss <= 200;
    }

    private static bool Fits(decimal value, decimal max) => value >= 0 && value <= max;

    private static AngelSettingsResponse AngelOf(AppUser user) =>
        new(user.AngelClientCode ?? "", user.AngelApiKey ?? "", user.AngelPin ?? "");

    internal static KotakSettingsResponse KotakOf(AppUser user) =>
        new(user.KotakMobile ?? "", user.KotakUcc ?? "", user.KotakAccessToken ?? "", user.KotakMpin ?? "");

    internal static string? ApplyKotak(AppUser user, string? mobile, string? ucc, string? accessToken, string? mpin)
    {
        var nextMobile = (mobile ?? "").Trim();
        var nextUcc = (ucc ?? "").Trim().ToUpperInvariant();
        var nextToken = (accessToken ?? "").Trim();
        var nextMpin = (mpin ?? "").Trim();
        if (nextMobile.Length > 20 || nextUcc.Length > 20 || nextToken.Length > 400 || nextMpin.Length > 20)
        {
            return "Kotak Neo details are too long.";
        }

        user.KotakMobile = nextMobile;
        user.KotakUcc = nextUcc;
        user.KotakAccessToken = nextToken;
        user.KotakMpin = nextMpin;
        return null;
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

    private void LogLogin(string result, string account, string machine, string rawMachine, string detail)
    {
        var remote = HttpContext.Connection.RemoteIpAddress?.ToString() ?? "local";
        var client = Request.Headers["CF-Connecting-IP"].FirstOrDefault()
            ?? Request.Headers["X-Forwarded-For"].FirstOrDefault()
            ?? "";
        logger.LogInformation(
            "Login {Result} account {Account} machine {Machine} rawLength {RawLength} remote {Remote} client {Client} detail {Detail}",
            result,
            account,
            machine,
            rawMachine.Length,
            remote,
            client,
            detail);

        try
        {
            var dir = Path.Combine(environment.ContentRootPath, "logs");
            Directory.CreateDirectory(dir);
            var line = string.Join('\t',
                DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"),
                result,
                "account=" + account,
                "machine=" + machine,
                "rawLength=" + rawMachine.Length,
                "remote=" + remote,
                "client=" + client,
                detail);
            lock (LoginLogGate)
            {
                System.IO.File.AppendAllText(Path.Combine(dir, "login.log"), line + Environment.NewLine);
            }
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Login log file could not be written.");
        }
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
            user.LiveAngel || user.LiveKotak,
            user.LiveAngel,
            user.LiveKotak,
            user.AllowAngel,
            user.AllowKotak,
            user.BoundMachineId,
            user.IsActive,
            user.ExpiresOn?.ToString("yyyy-MM-dd"));
}
