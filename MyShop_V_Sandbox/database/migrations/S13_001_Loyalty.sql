-- S8: loyalty engine. Ledger is append-only (trigger), balance = SUM(ledger).
CREATE SCHEMA loyalty;
GO
CREATE TABLE loyalty.Program (
    ProgramId     int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Program PRIMARY KEY,
    TenantId      int            NOT NULL CONSTRAINT FK_Program_Tenant REFERENCES platform.Tenant(TenantId),
    Name          nvarchar(80)   NOT NULL,
    PointValue    decimal(19,4)  NOT NULL CONSTRAINT CK_Program_PointValue CHECK (PointValue > 0),
    ExpiryMonths  int            NOT NULL CONSTRAINT CK_Program_Expiry CHECK (ExpiryMonths BETWEEN 1 AND 60),
    CONSTRAINT UQ_Program_Tenant UNIQUE (TenantId)
);
GO
CREATE TABLE loyalty.Tier (
    TierId      int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Tier PRIMARY KEY,
    TenantId    int            NOT NULL,
    ProgramId   int            NOT NULL CONSTRAINT FK_Tier_Program REFERENCES loyalty.Program(ProgramId),
    Code        varchar(20)    NOT NULL,
    Name        nvarchar(40)   NOT NULL,
    MinPoints   int            NOT NULL CONSTRAINT CK_Tier_Min CHECK (MinPoints >= 0),
    Multiplier  decimal(5,2)   NOT NULL CONSTRAINT CK_Tier_Mult CHECK (Multiplier BETWEEN 1 AND 5),
    CONSTRAINT UQ_Tier_Code UNIQUE (ProgramId, Code)
);
GO
CREATE TABLE loyalty.[Rule] (
    RuleId         int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Rule PRIMARY KEY,
    TenantId       int            NOT NULL,
    ProgramId      int            NOT NULL CONSTRAINT FK_Rule_Program REFERENCES loyalty.Program(ProgramId),
    Name           nvarchar(120)  NOT NULL,
    ConditionJson  nvarchar(1000) NOT NULL CONSTRAINT CK_Rule_Json CHECK (ISJSON(ConditionJson) = 1),
    EarnRate       decimal(9,4)   NOT NULL CONSTRAINT CK_Rule_Earn CHECK (EarnRate >= 0),
    Multiplier     decimal(5,2)   NOT NULL CONSTRAINT DF_Rule_Mult DEFAULT (1),
    FundedBy       varchar(10)    NOT NULL CONSTRAINT CK_Rule_Funded CHECK (FundedBy IN ('Tenant','Brand')),
    FundingBrand   nvarchar(120)  NULL,
    ValidFrom      datetime2(0)   NOT NULL,
    ValidTo        datetime2(0)   NOT NULL,
    Status         varchar(10)    NOT NULL CONSTRAINT CK_Rule_Status CHECK (Status IN ('Draft','Published','Retired')),
    CONSTRAINT CK_Rule_Brand CHECK (FundedBy = 'Tenant' OR FundingBrand IS NOT NULL)
);
GO
CREATE TABLE loyalty.Account (
    AccountId  int IDENTITY(1,1) NOT NULL CONSTRAINT PK_LoyaltyAccount PRIMARY KEY,
    TenantId   int            NOT NULL,
    UserId     int            NOT NULL CONSTRAINT FK_LoyaltyAccount_User REFERENCES idn.[User](UserId),
    TierCode   varchar(20)    NOT NULL,
    CreatedAt  datetime2(3)   NOT NULL,
    CONSTRAINT UQ_LoyaltyAccount_User UNIQUE (TenantId, UserId)
);
GO
CREATE TABLE loyalty.Ledger (
    LedgerId   bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_Ledger PRIMARY KEY,
    TenantId   int            NOT NULL,
    AccountId  int            NOT NULL CONSTRAINT FK_Ledger_Account REFERENCES loyalty.Account(AccountId),
    At         datetime2(3)   NOT NULL,
    Type       varchar(10)    NOT NULL CONSTRAINT CK_Ledger_Type CHECK (Type IN ('Earn','Burn','Bonus','Expire','Refund','Adjust')),
    Points     int            NOT NULL,
    OrderId    bigint         NULL,
    RuleId     int            NULL,
    FundedBy   varchar(10)    NULL,
    FundingBrand nvarchar(120) NULL,
    ExpiresAt  datetime2(3)   NULL,
    Note       nvarchar(200)  NULL,
    CONSTRAINT CK_Ledger_Sign CHECK ((Type IN ('Earn','Bonus','Refund') AND Points > 0) OR (Type IN ('Burn','Expire') AND Points < 0) OR Type = 'Adjust')
);
GO
CREATE INDEX IX_Ledger_Account ON loyalty.Ledger(AccountId, At);
GO
-- Append-only, like audit.AuditLog. The only exception is the sandbox tenant purge (reset / delete),
-- which sets SESSION_CONTEXT('SandboxPurge') = 1 inside ops.usp_PurgeTenant.
CREATE TRIGGER loyalty.trg_Ledger_AppendOnly ON loyalty.Ledger
INSTEAD OF UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted) OR ISNULL(CAST(SESSION_CONTEXT(N'SandboxPurge') AS bit), 0) = 0
        THROW 51010, 'loyalty.Ledger is append-only.', 1;
    DELETE l FROM loyalty.Ledger l JOIN deleted d ON d.LedgerId = l.LedgerId;
END;
GO
CREATE VIEW loyalty.vBalance
AS
SELECT a.TenantId, a.AccountId, a.UserId, a.TierCode, ISNULL(SUM(l.Points), 0) AS Balance,
       ISNULL(SUM(CASE WHEN l.Points > 0 THEN l.Points END), 0) AS LifetimeEarned
FROM loyalty.Account a
LEFT JOIN loyalty.Ledger l ON l.AccountId = a.AccountId
GROUP BY a.TenantId, a.AccountId, a.UserId, a.TierCode;
GO
EXEC security.usp_AddTenantTable 'loyalty', 'Program';
EXEC security.usp_AddTenantTable 'loyalty', 'Tier';
EXEC security.usp_AddTenantTable 'loyalty', 'Rule';
EXEC security.usp_AddTenantTable 'loyalty', 'Account';
EXEC security.usp_AddTenantTable 'loyalty', 'Ledger';
GO
