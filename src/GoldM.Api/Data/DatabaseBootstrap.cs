using Microsoft.Data.SqlClient;

namespace GoldM.Api.Data;

public static class DatabaseBootstrap
{
    public const string SchemaSql = """
        IF OBJECT_ID(N'dbo.Users', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.Users (
                UserId INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Users PRIMARY KEY,
                DisplayName NVARCHAR(100) NOT NULL,
                UserName NVARCHAR(50) NOT NULL,
                Email NVARCHAR(150) NULL,
                Phone NVARCHAR(30) NULL,
                PinHash NVARCHAR(200) NOT NULL,
                PinSalt NVARCHAR(100) NOT NULL,
                IsActive BIT NOT NULL CONSTRAINT DF_Users_IsActive DEFAULT (1),
                CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_Users_CreatedAt DEFAULT (SYSUTCDATETIME()),
                CONSTRAINT UQ_Users_UserName UNIQUE (UserName)
            );
        END;

        IF OBJECT_ID(N'dbo.CaptureRegions', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.CaptureRegions (
                RegionId INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_CaptureRegions PRIMARY KEY,
                UserId INT NOT NULL,
                RegionType NVARCHAR(20) NOT NULL,
                ScreenX INT NOT NULL,
                ScreenY INT NOT NULL,
                Width INT NOT NULL,
                Height INT NOT NULL,
                ScaleFactor FLOAT NOT NULL CONSTRAINT DF_CaptureRegions_Scale DEFAULT (1),
                UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_CaptureRegions_UpdatedAt DEFAULT (SYSUTCDATETIME()),
                CONSTRAINT FK_CaptureRegions_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId),
                CONSTRAINT UQ_CaptureRegions_User_Type UNIQUE (UserId, RegionType)
            );
        END;

        IF OBJECT_ID(N'dbo.PriceTicks', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.PriceTicks (
                PriceTickId BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_PriceTicks PRIMARY KEY,
                UserId INT NOT NULL,
                CapturedAt DATETIME2 NOT NULL,
                Price DECIMAL(18,4) NULL,
                RawText NVARCHAR(80) NULL,
                Direction NVARCHAR(10) NOT NULL,
                CONSTRAINT FK_PriceTicks_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId)
            );
            CREATE INDEX IX_PriceTicks_User_CapturedAt ON dbo.PriceTicks(UserId, CapturedAt DESC);
        END;

        IF OBJECT_ID(N'dbo.CandleLogs', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.CandleLogs (
                CandleLogId BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_CandleLogs PRIMARY KEY,
                UserId INT NOT NULL,
                OpenedAt DATETIME2 NOT NULL,
                ClosedAt DATETIME2 NOT NULL,
                IntervalSeconds INT NOT NULL,
                OpenPrice DECIMAL(18,4) NOT NULL,
                HighPrice DECIMAL(18,4) NOT NULL,
                LowPrice DECIMAL(18,4) NOT NULL,
                ClosePrice DECIMAL(18,4) NOT NULL,
                Direction NVARCHAR(10) NOT NULL,
                Source NVARCHAR(20) NOT NULL CONSTRAINT DF_CandleLogs_Source DEFAULT (N'Screen'),
                CONSTRAINT FK_CandleLogs_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId),
                CONSTRAINT UQ_CandleLogs_Bucket UNIQUE (UserId, OpenedAt, IntervalSeconds)
            );
        END;

        IF OBJECT_ID(N'dbo.LotTrades', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.LotTrades (
                LotTradeId BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_LotTrades PRIMARY KEY,
                UserId INT NOT NULL,
                BoughtAt DATETIME2 NOT NULL,
                SoldAt DATETIME2 NULL,
                BuyPrice DECIMAL(18,4) NOT NULL,
                SellPrice DECIMAL(18,4) NULL,
                Lots DECIMAL(18,4) NOT NULL CONSTRAINT DF_LotTrades_Lots DEFAULT (1),
                Profit DECIMAL(18,4) NULL,
                Status NVARCHAR(10) NOT NULL CONSTRAINT DF_LotTrades_Status DEFAULT (N'Hold'),
                Scenario NVARCHAR(10) NOT NULL CONSTRAINT DF_LotTrades_Scenario DEFAULT (N''),
                CONSTRAINT FK_LotTrades_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId)
            );
            CREATE INDEX IX_LotTrades_User_BoughtAt ON dbo.LotTrades(UserId, BoughtAt DESC);
        END;

        IF COL_LENGTH(N'dbo.Users', N'Role') IS NULL
            ALTER TABLE dbo.Users ADD Role NVARCHAR(20) NOT NULL CONSTRAINT DF_Users_Role DEFAULT (N'User');

        IF COL_LENGTH(N'dbo.Users', N'AllowMultipleDevices') IS NULL
            ALTER TABLE dbo.Users ADD AllowMultipleDevices BIT NOT NULL CONSTRAINT DF_Users_AllowMultiple DEFAULT (0);

        IF COL_LENGTH(N'dbo.Users', N'LiveTrading') IS NULL
            ALTER TABLE dbo.Users ADD LiveTrading BIT NOT NULL CONSTRAINT DF_Users_LiveTrading DEFAULT (0);

        IF COL_LENGTH(N'dbo.Users', N'AllowAngel') IS NULL
            ALTER TABLE dbo.Users ADD AllowAngel BIT NOT NULL CONSTRAINT DF_Users_AllowAngel DEFAULT (1);

        IF COL_LENGTH(N'dbo.Users', N'AllowKotak') IS NULL
            ALTER TABLE dbo.Users ADD AllowKotak BIT NOT NULL CONSTRAINT DF_Users_AllowKotak DEFAULT (1);

        IF COL_LENGTH(N'dbo.Users', N'LiveAngel') IS NULL
        BEGIN
            ALTER TABLE dbo.Users ADD LiveAngel BIT NOT NULL CONSTRAINT DF_Users_LiveAngel DEFAULT (0);
            EXEC(N'UPDATE dbo.Users SET LiveAngel = LiveTrading WHERE AllowAngel = 1');
        END;

        IF COL_LENGTH(N'dbo.Users', N'LiveKotak') IS NULL
        BEGIN
            ALTER TABLE dbo.Users ADD LiveKotak BIT NOT NULL CONSTRAINT DF_Users_LiveKotak DEFAULT (0);
            EXEC(N'UPDATE dbo.Users SET LiveKotak = LiveTrading WHERE AllowKotak = 1');
        END;

        IF COL_LENGTH(N'dbo.Users', N'BoundMachineId') IS NULL
            ALTER TABLE dbo.Users ADD BoundMachineId NVARCHAR(80) NULL;

        IF COL_LENGTH(N'dbo.Users', N'ExpiresOn') IS NULL
            ALTER TABLE dbo.Users ADD ExpiresOn DATE NULL;

        IF COL_LENGTH(N'dbo.Users', N'AngelClientCode') IS NULL
            ALTER TABLE dbo.Users ADD AngelClientCode NVARCHAR(40) NULL;

        IF COL_LENGTH(N'dbo.Users', N'AngelApiKey') IS NULL
            ALTER TABLE dbo.Users ADD AngelApiKey NVARCHAR(80) NULL;

        IF COL_LENGTH(N'dbo.Users', N'AngelPin') IS NULL
            ALTER TABLE dbo.Users ADD AngelPin NVARCHAR(40) NULL;

        IF COL_LENGTH(N'dbo.Users', N'KotakMobile') IS NULL
            ALTER TABLE dbo.Users ADD KotakMobile NVARCHAR(20) NULL;

        IF COL_LENGTH(N'dbo.Users', N'KotakUcc') IS NULL
            ALTER TABLE dbo.Users ADD KotakUcc NVARCHAR(20) NULL;

        IF COL_LENGTH(N'dbo.Users', N'KotakAccessToken') IS NULL
            ALTER TABLE dbo.Users ADD KotakAccessToken NVARCHAR(400) NULL;

        IF COL_LENGTH(N'dbo.Users', N'KotakMpin') IS NULL
            ALTER TABLE dbo.Users ADD KotakMpin NVARCHAR(20) NULL;

        EXEC(N'UPDATE dbo.Users SET Role = N''Admin'' WHERE UserName = N''admin'' AND Role <> N''Admin'';');

        IF OBJECT_ID(N'dbo.AppMigration', N'U') IS NULL
            CREATE TABLE dbo.AppMigration (Name NVARCHAR(80) NOT NULL PRIMARY KEY);

        IF NOT EXISTS (SELECT 1 FROM dbo.AppMigration WHERE Name = N'clear-auto-machine-lock')
        BEGIN
            UPDATE dbo.Users SET BoundMachineId = NULL WHERE BoundMachineId IS NOT NULL;
            INSERT INTO dbo.AppMigration (Name) VALUES (N'clear-auto-machine-lock');
        END

        IF COL_LENGTH(N'dbo.LotTrades', N'Status') IS NULL
            ALTER TABLE dbo.LotTrades ADD Status NVARCHAR(10) NOT NULL CONSTRAINT DF_LotTrades_Status DEFAULT (N'Hold');

        EXEC(N'UPDATE dbo.LotTrades SET Status = N''Sold'' WHERE SoldAt IS NOT NULL AND Status <> N''Sold'';');

        IF OBJECT_ID(N'dbo.UserTradeSettings', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.UserTradeSettings (
                UserId INT NOT NULL PRIMARY KEY,
                LotSize DECIMAL(18,4) NOT NULL CONSTRAINT DF_UserTrade_Lot DEFAULT (1),
                ProfitPercent DECIMAL(9,4) NOT NULL CONSTRAINT DF_UserTrade_Profit DEFAULT (2.5),
                LossPercent DECIMAL(9,4) NOT NULL CONSTRAINT DF_UserTrade_Loss DEFAULT (2.5),
                Minutes DECIMAL(9,4) NOT NULL CONSTRAINT DF_UserTrade_Minutes DEFAULT (0),
                LotSize2 DECIMAL(18,4) NOT NULL CONSTRAINT DF_UserTrade_Lot2 DEFAULT (1),
                Profit2Percent DECIMAL(9,4) NOT NULL CONSTRAINT DF_UserTrade_Profit2 DEFAULT (2.5),
                Loss2Percent DECIMAL(9,4) NOT NULL CONSTRAINT DF_UserTrade_Loss2 DEFAULT (2.5),
                Minutes2 DECIMAL(9,4) NOT NULL CONSTRAINT DF_UserTrade_Minutes2 DEFAULT (0),
                LotSize3 DECIMAL(18,4) NOT NULL CONSTRAINT DF_UserTrade_Lot3 DEFAULT (1),
                Profit3Percent DECIMAL(9,4) NOT NULL CONSTRAINT DF_UserTrade_Profit3 DEFAULT (2.5),
                Loss3Percent DECIMAL(9,4) NOT NULL CONSTRAINT DF_UserTrade_Loss3 DEFAULT (2.5),
                Minutes3 DECIMAL(9,4) NOT NULL CONSTRAINT DF_UserTrade_Minutes3 DEFAULT (0),
                SellFirst INT NOT NULL CONSTRAINT DF_UserTrade_SellFirst DEFAULT (15),
                SellLater INT NOT NULL CONSTRAINT DF_UserTrade_SellLater DEFAULT (30),
                SellAfterLoss INT NOT NULL CONSTRAINT DF_UserTrade_SellAfterLoss DEFAULT (50),
                CONSTRAINT FK_UserTradeSettings_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId)
            );
        END;

        IF OBJECT_ID(N'dbo.MarketLots', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.MarketLots (
                MarketLotId BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_MarketLots PRIMARY KEY,
                UserId INT NOT NULL,
                ClientKey NVARCHAR(80) NOT NULL,
                Symbol NVARCHAR(80) NOT NULL,
                Token NVARCHAR(40) NOT NULL,
                Expiry NVARCHAR(40) NOT NULL,
                Strike DECIMAL(18,4) NOT NULL,
                Side NVARCHAR(4) NOT NULL,
                Lots DECIMAL(18,4) NOT NULL CONSTRAINT DF_MarketLots_Lots DEFAULT (1),
                LotSize INT NOT NULL CONSTRAINT DF_MarketLots_LotSize DEFAULT (1),
                BoughtAt DATETIME2 NOT NULL,
                SoldAt DATETIME2 NULL,
                BuyPrice DECIMAL(18,4) NOT NULL,
                SellPrice DECIMAL(18,4) NULL,
                Profit DECIMAL(18,4) NULL,
                Status NVARCHAR(10) NOT NULL CONSTRAINT DF_MarketLots_Status DEFAULT (N'Hold'),
                Scenario NVARCHAR(20) NOT NULL CONSTRAINT DF_MarketLots_Scenario DEFAULT (N''),
                Live BIT NOT NULL CONSTRAINT DF_MarketLots_Live DEFAULT (0),
                CONSTRAINT FK_MarketLots_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId),
                CONSTRAINT UQ_MarketLots_User_Client UNIQUE (UserId, ClientKey)
            );
            CREATE INDEX IX_MarketLots_User_BoughtAt ON dbo.MarketLots(UserId, BoughtAt DESC);
        END;

        IF OBJECT_ID(N'dbo.AngelOrders', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.AngelOrders (
                AngelOrderId BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_AngelOrders PRIMARY KEY,
                UserId INT NOT NULL,
                OrderId NVARCHAR(40) NOT NULL,
                UniqueOrderId NVARCHAR(80) NOT NULL CONSTRAINT DF_AngelOrders_Unique DEFAULT (N''),
                Symbol NVARCHAR(80) NOT NULL,
                Token NVARCHAR(40) NOT NULL CONSTRAINT DF_AngelOrders_Token DEFAULT (N''),
                Exchange NVARCHAR(20) NOT NULL CONSTRAINT DF_AngelOrders_Exchange DEFAULT (N''),
                Side NVARCHAR(8) NOT NULL,
                OrderType NVARCHAR(20) NOT NULL CONSTRAINT DF_AngelOrders_Type DEFAULT (N''),
                Product NVARCHAR(20) NOT NULL CONSTRAINT DF_AngelOrders_Product DEFAULT (N''),
                Quantity DECIMAL(18,4) NOT NULL,
                FilledQty DECIMAL(18,4) NOT NULL,
                Price DECIMAL(18,4) NOT NULL,
                AveragePrice DECIMAL(18,4) NOT NULL,
                Status NVARCHAR(30) NOT NULL,
                OrderedAt DATETIME2 NOT NULL,
                Strike DECIMAL(18,4) NULL,
                OptionType NVARCHAR(8) NOT NULL CONSTRAINT DF_AngelOrders_Option DEFAULT (N''),
                Expiry NVARCHAR(40) NOT NULL CONSTRAINT DF_AngelOrders_Expiry DEFAULT (N''),
                LotSize INT NULL,
                Note NVARCHAR(300) NOT NULL CONSTRAINT DF_AngelOrders_Note DEFAULT (N''),
                CONSTRAINT FK_AngelOrders_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId),
                CONSTRAINT UQ_AngelOrders_User_Order UNIQUE (UserId, OrderId)
            );
            CREATE INDEX IX_AngelOrders_User_OrderedAt ON dbo.AngelOrders(UserId, OrderedAt DESC);
        END;

        IF OBJECT_ID(N'dbo.AngelFills', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.AngelFills (
                AngelFillId BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_AngelFills PRIMARY KEY,
                UserId INT NOT NULL,
                OrderId NVARCHAR(40) NOT NULL,
                FillId NVARCHAR(40) NOT NULL,
                Symbol NVARCHAR(80) NOT NULL,
                Side NVARCHAR(8) NOT NULL,
                FillPrice DECIMAL(18,4) NOT NULL,
                FillSize DECIMAL(18,4) NOT NULL,
                FilledAt DATETIME2 NOT NULL,
                CONSTRAINT FK_AngelFills_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId),
                CONSTRAINT UQ_AngelFills_User_Fill UNIQUE (UserId, OrderId, FillId)
            );
            CREATE INDEX IX_AngelFills_User_FilledAt ON dbo.AngelFills(UserId, FilledAt DESC);
        END;

        IF COL_LENGTH(N'dbo.UserTradeSettings', N'SellFirst') IS NULL
            ALTER TABLE dbo.UserTradeSettings ADD SellFirst INT NOT NULL CONSTRAINT DF_UserTrade_SellFirst DEFAULT (15);
        IF COL_LENGTH(N'dbo.UserTradeSettings', N'SellLater') IS NULL
            ALTER TABLE dbo.UserTradeSettings ADD SellLater INT NOT NULL CONSTRAINT DF_UserTrade_SellLater DEFAULT (30);
        IF COL_LENGTH(N'dbo.UserTradeSettings', N'SellAfterLoss') IS NULL
            ALTER TABLE dbo.UserTradeSettings ADD SellAfterLoss INT NOT NULL CONSTRAINT DF_UserTrade_SellAfterLoss DEFAULT (50);

        IF COL_LENGTH(N'dbo.MarketLots', N'Platform') IS NULL
            ALTER TABLE dbo.MarketLots ADD Platform NVARCHAR(10) NOT NULL CONSTRAINT DF_MarketLots_Platform DEFAULT (N'Angel');
        IF COL_LENGTH(N'dbo.MarketLots', N'BuyOrderId') IS NULL
            ALTER TABLE dbo.MarketLots ADD BuyOrderId NVARCHAR(40) NOT NULL CONSTRAINT DF_MarketLots_BuyOrder DEFAULT (N'');
        IF COL_LENGTH(N'dbo.MarketLots', N'SellOrderId') IS NULL
            ALTER TABLE dbo.MarketLots ADD SellOrderId NVARCHAR(40) NOT NULL CONSTRAINT DF_MarketLots_SellOrder DEFAULT (N'');
        IF COL_LENGTH(N'dbo.AngelOrders', N'Platform') IS NULL
            ALTER TABLE dbo.AngelOrders ADD Platform NVARCHAR(10) NOT NULL CONSTRAINT DF_AngelOrders_Platform DEFAULT (N'Angel');
        IF COL_LENGTH(N'dbo.AngelFills', N'Platform') IS NULL
            ALTER TABLE dbo.AngelFills ADD Platform NVARCHAR(10) NOT NULL CONSTRAINT DF_AngelFills_Platform DEFAULT (N'Angel');

        IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = N'UQ_AngelOrders_User_Order')
            ALTER TABLE dbo.AngelOrders DROP CONSTRAINT UQ_AngelOrders_User_Order;
        IF NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = N'UQ_AngelOrders_User_Platform_Order')
            ALTER TABLE dbo.AngelOrders ADD CONSTRAINT UQ_AngelOrders_User_Platform_Order UNIQUE (UserId, Platform, OrderId);
        IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = N'UQ_AngelFills_User_Fill')
            ALTER TABLE dbo.AngelFills DROP CONSTRAINT UQ_AngelFills_User_Fill;
        IF NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = N'UQ_AngelFills_User_Platform_Fill')
            ALTER TABLE dbo.AngelFills ADD CONSTRAINT UQ_AngelFills_User_Platform_Fill UNIQUE (UserId, Platform, OrderId, FillId);
        """;

    public static async Task EnsureCreatedAsync(string connectionString, CancellationToken cancellationToken = default)
    {
        var builder = new SqlConnectionStringBuilder(connectionString) { InitialCatalog = "master" };
        await using (var master = new SqlConnection(builder.ConnectionString))
        {
            await master.OpenAsync(cancellationToken);
            await using var createDb = master.CreateCommand();
            createDb.CommandText = "IF DB_ID(N'GOLDM') IS NULL CREATE DATABASE [GOLDM];";
            await createDb.ExecuteNonQueryAsync(cancellationToken);
        }

        await using var connection = new SqlConnection(connectionString);
        await connection.OpenAsync(cancellationToken);
        await using var command = connection.CreateCommand();
        command.CommandText = SchemaSql;
        await command.ExecuteNonQueryAsync(cancellationToken);
    }
}
