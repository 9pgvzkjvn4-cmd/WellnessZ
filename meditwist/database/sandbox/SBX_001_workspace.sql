-- SBX_001 Workspaces (one per client) and the access log. Failed sign-ins have no tenant, so they
-- are logged here and not in the tenant audit table. Access codes are stored only as a salted
-- PBKDF2-SHA256 hash.
CREATE TABLE sbx.Workspace (
    WorkspaceId          uniqueidentifier NOT NULL CONSTRAINT PK_Workspace PRIMARY KEY,
    Code                 varchar(32)      NOT NULL CONSTRAINT UQ_Workspace_Code UNIQUE
                                          CONSTRAINT CK_Workspace_Code CHECK (Code NOT LIKE '%[^a-z0-9]%' AND LEN(Code) BETWEEN 3 AND 32),
    ClientName           nvarchar(200)    NOT NULL,
    TemplateCode         varchar(32)      NOT NULL,
    TenantId             uniqueidentifier NOT NULL,
    CountryCode          char(2)          NOT NULL,
    TimeZone             varchar(64)      NOT NULL,
    LanguagesJson        nvarchar(200)    NOT NULL CONSTRAINT CK_Workspace_Languages CHECK (ISJSON(LanguagesJson) = 1),
    DisplayName          nvarchar(100)    NOT NULL,
    PrimaryColour        char(7)          NOT NULL,
    AccessCodeHash       varbinary(32)    NOT NULL,
    AccessCodeSalt       varbinary(16)    NOT NULL,
    AccessCodeIterations int              NOT NULL,
    ExpiresUtc           datetime2(3)     NOT NULL,
    Status               varchar(16)      NOT NULL CONSTRAINT CK_Workspace_Status CHECK (Status IN ('Active','Expired','Disabled')),
    FailedAttempts       int              NOT NULL CONSTRAINT DF_Workspace_Failed DEFAULT 0,
    LockedUntilUtc       datetime2(3)     NULL,
    CreatedUtc           datetime2(3)     NOT NULL CONSTRAINT DF_Workspace_Created DEFAULT SYSUTCDATETIME(),
    LastResetUtc         datetime2(3)     NULL,
    LastEnteredUtc       datetime2(3)     NULL,
    CodeRotatedUtc       datetime2(3)     NULL
);
CREATE TABLE sbx.AccessLog (
    AccessLogId       bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_AccessLog PRIMARY KEY,
    OccurredUtc       datetime2(3)  NOT NULL CONSTRAINT DF_AccessLog_Occurred DEFAULT SYSUTCDATETIME(),
    WorkspaceCode     varchar(32)   NULL,
    PersonaCode       varchar(32)   NULL,
    Outcome           varchar(32)   NOT NULL,
    ClientAddressHash binary(32)    NULL
);
CREATE INDEX IX_AccessLog_Workspace ON sbx.AccessLog (WorkspaceCode, OccurredUtc DESC);
GO
-- Sign-in needs to read and update workspaces and append to the log; nothing more.
DENY UPDATE ON sbx.AccessLog TO mt_app_role;
GO
