-- GoldM local database. The API creates this on startup as well.
-- Server: DESKTOP-JALT446  Database: GOLDM
-- The admin PIN is stored as a PBKDF2 hash by the API seeder (login PIN 2525).

IF DB_ID(N'GOLDM') IS NULL
    CREATE DATABASE [GOLDM];
GO

USE [GOLDM];
GO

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
END
GO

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
END
GO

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
END
GO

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
END
GO
