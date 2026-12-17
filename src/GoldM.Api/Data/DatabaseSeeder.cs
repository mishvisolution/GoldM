using GoldM.Api.Security;
using Microsoft.EntityFrameworkCore;

namespace GoldM.Api.Data;

public static class DatabaseSeeder
{
    public const string SeedPin = "2525";

    public static async Task SeedAsync(GoldMDbContext db, ILogger logger, CancellationToken cancellationToken = default)
    {
        if (await db.Users.AnyAsync(cancellationToken))
        {
            return;
        }

        var (hash, salt) = PinHasher.Hash(SeedPin);
        db.Users.Add(new AppUser
        {
            DisplayName = "Admin",
            UserName = "admin",
            Email = "admin@goldm.local",
            Phone = null,
            PinHash = hash,
            PinSalt = salt,
            Role = "Admin",
            AllowMultipleDevices = true,
            IsActive = true,
            CreatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync(cancellationToken);
        logger.LogInformation("Seeded GoldM admin user. Sign in with PIN {Pin}.", SeedPin);
    }
}
