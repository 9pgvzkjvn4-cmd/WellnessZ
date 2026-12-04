-- S2: demo client lifecycle (create, invite, usage, reset, suspend, delete).
CREATE TABLE ops.DemoClient (
    TenantId        int            NOT NULL CONSTRAINT PK_DemoClient PRIMARY KEY CONSTRAINT FK_DemoClient_Tenant REFERENCES platform.Tenant(TenantId),
    ClientName      nvarchar(120)  NOT NULL,
    PrimaryColour   char(7)        NOT NULL CONSTRAINT CK_DemoClient_Colour CHECK (PrimaryColour LIKE '#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]'),
    LogoPath        nvarchar(300)  NULL,
    Segments        varchar(200)   NOT NULL,
    SeedValue       int            NOT NULL,
    AnchorDate      date           NOT NULL,
    DemoPassword    varchar(40)    NOT NULL,
    DemoTotpSecret  varchar(64)    NOT NULL,
    InviteDays      int            NOT NULL CONSTRAINT DF_DemoClient_InviteDays DEFAULT (14),
    ExpiresAt       datetime2(3)   NOT NULL,
    CreatedBy       nvarchar(120)  NOT NULL,
    CreatedAt       datetime2(3)   NOT NULL CONSTRAINT DF_DemoClient_CreatedAt DEFAULT (SYSUTCDATETIME()),
    LastResetAt     datetime2(3)   NULL,
    LastResetMs     int            NULL
);
GO
CREATE TABLE ops.DemoInvite (
    InviteId     int IDENTITY(1,1) NOT NULL CONSTRAINT PK_DemoInvite PRIMARY KEY,
    TenantId     int            NOT NULL CONSTRAINT FK_DemoInvite_Tenant REFERENCES platform.Tenant(TenantId),
    Label        nvarchar(120)  NOT NULL,
    PersonaCode  varchar(40)    NOT NULL,
    TokenHash    varbinary(32)  NOT NULL CONSTRAINT UQ_DemoInvite_Token UNIQUE,
    ExpiresAt    datetime2(3)   NOT NULL,
    CreatedAt    datetime2(3)   NOT NULL CONSTRAINT DF_DemoInvite_CreatedAt DEFAULT (SYSUTCDATETIME()),
    RevokedAt    datetime2(3)   NULL,
    LastUsedAt   datetime2(3)   NULL
);
GO
CREATE TABLE ops.DemoUsage (
    UsageId      bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_DemoUsage PRIMARY KEY,
    TenantId     int            NOT NULL CONSTRAINT FK_DemoUsage_Tenant REFERENCES platform.Tenant(TenantId),
    At           datetime2(3)   NOT NULL CONSTRAINT DF_DemoUsage_At DEFAULT (SYSUTCDATETIME()),
    PersonaCode  varchar(40)    NULL,
    Path         nvarchar(300)  NOT NULL
);
GO
CREATE INDEX IX_DemoUsage_Tenant ON ops.DemoUsage(TenantId, At);
GO
EXEC security.usp_AddTenantTable 'ops', 'DemoInvite';
EXEC security.usp_AddTenantTable 'ops', 'DemoUsage';
GO
