using Microsoft.EntityFrameworkCore;

namespace GoldM.Api.Data;

public class GoldMDbContext(DbContextOptions<GoldMDbContext> options) : DbContext(options)
{
    public DbSet<AppUser> Users => Set<AppUser>();
    public DbSet<UserTradeSetting> UserTradeSettings => Set<UserTradeSetting>();
    public DbSet<CaptureRegion> CaptureRegions => Set<CaptureRegion>();
    public DbSet<PriceTick> PriceTicks => Set<PriceTick>();
    public DbSet<CandleLog> CandleLogs => Set<CandleLog>();
    public DbSet<LotTrade> LotTrades => Set<LotTrade>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<AppUser>(entity =>
        {
            entity.ToTable("Users");
            entity.HasKey(x => x.UserId);
            entity.Property(x => x.DisplayName).HasMaxLength(100);
            entity.Property(x => x.UserName).HasMaxLength(50);
            entity.HasIndex(x => x.UserName).IsUnique();
            entity.Property(x => x.Email).HasMaxLength(150);
            entity.Property(x => x.Phone).HasMaxLength(30);
            entity.Property(x => x.PinHash).HasMaxLength(200);
            entity.Property(x => x.PinSalt).HasMaxLength(100);
            entity.Property(x => x.Role).HasMaxLength(20);
            entity.Property(x => x.BoundMachineId).HasMaxLength(80);
            entity.Property(x => x.AngelClientCode).HasMaxLength(40);
            entity.Property(x => x.AngelApiKey).HasMaxLength(80);
            entity.Property(x => x.AngelPin).HasMaxLength(40);
            entity.Property(x => x.ExpiresOn).HasColumnType("date");
        });

        modelBuilder.Entity<UserTradeSetting>(entity =>
        {
            entity.ToTable("UserTradeSettings");
            entity.HasKey(x => x.UserId);
            entity.Property(x => x.LotSize).HasPrecision(18, 4);
            entity.Property(x => x.ProfitPercent).HasPrecision(9, 4);
            entity.Property(x => x.LossPercent).HasPrecision(9, 4);
            entity.Property(x => x.Minutes).HasPrecision(9, 4);
            entity.Property(x => x.LotSize2).HasPrecision(18, 4);
            entity.Property(x => x.Profit2Percent).HasPrecision(9, 4);
            entity.Property(x => x.Loss2Percent).HasPrecision(9, 4);
            entity.Property(x => x.Minutes2).HasPrecision(9, 4);
            entity.Property(x => x.LotSize3).HasPrecision(18, 4);
            entity.Property(x => x.Profit3Percent).HasPrecision(9, 4);
            entity.Property(x => x.Loss3Percent).HasPrecision(9, 4);
            entity.Property(x => x.Minutes3).HasPrecision(9, 4);
            entity.HasOne(x => x.User)
                .WithMany()
                .HasForeignKey(x => x.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<CaptureRegion>(entity =>
        {
            entity.ToTable("CaptureRegions");
            entity.HasKey(x => x.RegionId);
            entity.Property(x => x.RegionType).HasMaxLength(20);
            entity.HasIndex(x => new { x.UserId, x.RegionType }).IsUnique();
            entity.HasOne(x => x.User)
                .WithMany()
                .HasForeignKey(x => x.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<PriceTick>(entity =>
        {
            entity.ToTable("PriceTicks");
            entity.HasKey(x => x.PriceTickId);
            entity.Property(x => x.Price).HasPrecision(18, 4);
            entity.Property(x => x.RawText).HasMaxLength(80);
            entity.Property(x => x.Direction).HasMaxLength(10);
            entity.HasIndex(x => new { x.UserId, x.CapturedAt });
            entity.HasOne(x => x.User)
                .WithMany()
                .HasForeignKey(x => x.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<CandleLog>(entity =>
        {
            entity.ToTable("CandleLogs");
            entity.HasKey(x => x.CandleLogId);
            entity.Property(x => x.OpenPrice).HasPrecision(18, 4);
            entity.Property(x => x.HighPrice).HasPrecision(18, 4);
            entity.Property(x => x.LowPrice).HasPrecision(18, 4);
            entity.Property(x => x.ClosePrice).HasPrecision(18, 4);
            entity.Property(x => x.Direction).HasMaxLength(10);
            entity.Property(x => x.Source).HasMaxLength(20);
            entity.HasIndex(x => new { x.UserId, x.OpenedAt, x.IntervalSeconds }).IsUnique();
            entity.HasOne(x => x.User)
                .WithMany()
                .HasForeignKey(x => x.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<LotTrade>(entity =>
        {
            entity.ToTable("LotTrades");
            entity.HasKey(x => x.LotTradeId);
            entity.Property(x => x.BuyPrice).HasPrecision(18, 4);
            entity.Property(x => x.SellPrice).HasPrecision(18, 4);
            entity.Property(x => x.Lots).HasPrecision(18, 4);
            entity.Property(x => x.Profit).HasPrecision(18, 4);
            entity.Property(x => x.Status).HasMaxLength(10);
            entity.Property(x => x.Scenario).HasMaxLength(10);
            entity.HasIndex(x => new { x.UserId, x.BoughtAt });
            entity.HasOne(x => x.User)
                .WithMany()
                .HasForeignKey(x => x.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }
}
