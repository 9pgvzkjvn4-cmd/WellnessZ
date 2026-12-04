-- S1: identity. Users, roles, passkeys, one-time codes. (Tokens are issued by MyShop.Api /connect endpoints, see ADR-012.)
CREATE SCHEMA idn;
GO
CREATE TABLE idn.Role (
    RoleCode  varchar(40)  NOT NULL CONSTRAINT PK_Role PRIMARY KEY,
    Name      nvarchar(80) NOT NULL,
    App       varchar(20)  NOT NULL CONSTRAINT CK_Role_App CHECK (App IN ('store','admin','partner','platform')),
    IsStaff   bit          NOT NULL
);
GO
CREATE TABLE idn.[User] (
    UserId        int IDENTITY(1,1) NOT NULL CONSTRAINT PK_User PRIMARY KEY,
    TenantId      int            NULL CONSTRAINT FK_User_Tenant REFERENCES platform.Tenant(TenantId),
    PersonaCode   varchar(40)    NULL,
    DisplayName   nvarchar(120)  NOT NULL,
    Email         nvarchar(200)  NULL,
    Phone         varchar(30)    NULL,
    PasswordHash  varchar(200)   NULL,
    IsVerified    bit            NOT NULL CONSTRAINT DF_User_IsVerified DEFAULT (0),
    IsSynthetic   bit            NOT NULL CONSTRAINT DF_User_IsSynthetic DEFAULT (0),
    District      nvarchar(80)   NULL,
    SkinType      varchar(20)    NULL,
    AgeBand       varchar(10)    NULL,
    TraitsConsent bit            NOT NULL CONSTRAINT DF_User_TraitsConsent DEFAULT (0),
    PartnerId     int            NULL,
    CreatedAt     datetime2(3)   NOT NULL CONSTRAINT DF_User_CreatedAt DEFAULT (SYSUTCDATETIME()),
    LockedUntil   datetime2(3)   NULL,
    CONSTRAINT CK_User_Contact CHECK (Email IS NOT NULL OR Phone IS NOT NULL),
    CONSTRAINT CK_User_Traits CHECK (TraitsConsent = 1 OR (SkinType IS NULL AND AgeBand IS NULL))
);
GO
CREATE UNIQUE INDEX UX_User_TenantEmail ON idn.[User](TenantId, Email) WHERE Email IS NOT NULL;
CREATE UNIQUE INDEX UX_User_TenantPhone ON idn.[User](TenantId, Phone) WHERE Phone IS NOT NULL;
CREATE UNIQUE INDEX UX_User_TenantPersona ON idn.[User](TenantId, PersonaCode) WHERE PersonaCode IS NOT NULL;
GO
CREATE TABLE idn.UserRole (
    UserId    int          NOT NULL CONSTRAINT FK_UserRole_User REFERENCES idn.[User](UserId) ON DELETE CASCADE,
    RoleCode  varchar(40)  NOT NULL CONSTRAINT FK_UserRole_Role REFERENCES idn.Role(RoleCode),
    CONSTRAINT PK_UserRole PRIMARY KEY (UserId, RoleCode)
);
GO
CREATE TABLE idn.Passkey (
    PasskeyId     int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Passkey PRIMARY KEY,
    UserId        int             NOT NULL CONSTRAINT FK_Passkey_User REFERENCES idn.[User](UserId) ON DELETE CASCADE,
    CredentialId  varbinary(1024) NOT NULL,
    PublicKey     varbinary(2048) NOT NULL,
    SignCount     bigint          NOT NULL CONSTRAINT DF_Passkey_SignCount DEFAULT (0),
    CreatedAt     datetime2(3)    NOT NULL CONSTRAINT DF_Passkey_CreatedAt DEFAULT (SYSUTCDATETIME())
);
GO
-- One-time sign-in codes: hash only, 5-minute expiry, 5 attempts.
CREATE TABLE idn.OneTimeCode (
    CodeId       bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_OneTimeCode PRIMARY KEY,
    TenantId     int            NOT NULL CONSTRAINT FK_OTC_Tenant REFERENCES platform.Tenant(TenantId),
    Destination  nvarchar(200)  NOT NULL,
    CodeHash     varbinary(32)  NOT NULL,
    Salt         varbinary(16)  NOT NULL,
    ExpiresAt    datetime2(3)   NOT NULL,
    Attempts     int            NOT NULL CONSTRAINT DF_OTC_Attempts DEFAULT (0),
    ConsumedAt   datetime2(3)   NULL,
    CreatedAt    datetime2(3)   NOT NULL CONSTRAINT DF_OTC_CreatedAt DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT CK_OTC_Attempts CHECK (Attempts BETWEEN 0 AND 5)
);
GO
CREATE INDEX IX_OTC_Destination ON idn.OneTimeCode(TenantId, Destination, CodeId DESC);
GO
INSERT idn.Role(RoleCode, Name, App, IsStaff) VALUES
 ('shopper','Shopper','store',0),
 ('tenant.owner','Owner','admin',1),
 ('tenant.admin','Super admin','admin',1),
 ('tenant.category','Category manager','admin',1),
 ('tenant.store','Store and pickup staff','admin',1),
 ('tenant.warehouse','Warehouse staff','admin',1),
 ('tenant.care','Customer care','admin',1),
 ('tenant.finance','Finance','admin',1),
 ('partner.supplier','Supplier','partner',1),
 ('partner.brand','Brand advertiser','partner',1),
 ('partner.rider','Delivery rider','partner',1),
 ('partner.advisor','In-store beauty advisor','partner',1),
 ('platform.superadmin','Platform operator','platform',1),
 ('platform.trust','Trust and compliance officer','platform',1),
 ('platform.analyst','Data analyst','platform',1);
GO
