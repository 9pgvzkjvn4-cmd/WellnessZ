-- I0_002 Tenancy: tenants, sites, departments, users and roles.
CREATE TABLE core.Specialty (
    SpecialtyCode varchar(32)   NOT NULL CONSTRAINT PK_Specialty PRIMARY KEY,
    Name          nvarchar(100) NOT NULL
);
CREATE TABLE core.Role (
    RoleCode varchar(32)   NOT NULL CONSTRAINT PK_Role PRIMARY KEY,
    Name     nvarchar(100) NOT NULL
);
CREATE TABLE core.Tenant (
    TenantId        uniqueidentifier NOT NULL CONSTRAINT PK_Tenant PRIMARY KEY,
    Code            varchar(64)      NOT NULL,
    Name            nvarchar(200)    NOT NULL,
    Status          varchar(16)      NOT NULL CONSTRAINT CK_Tenant_Status CHECK (Status IN ('Draft','Live','Suspended')),
    Tier            varchar(16)      NULL CONSTRAINT CK_Tenant_Tier CHECK (Tier IN ('Essential','Standard','Enterprise')),
    CountryCode     char(2)          NOT NULL,
    TimeZone        varchar(64)      NOT NULL,
    CreatedUtc      datetime2(3)     NOT NULL CONSTRAINT DF_Tenant_Created DEFAULT SYSUTCDATETIME(),
    LiveUtc         datetime2(3)     NULL,
    SuspendedUtc    datetime2(3)     NULL
);
CREATE TABLE core.Site (
    SiteId     uniqueidentifier NOT NULL CONSTRAINT PK_Site PRIMARY KEY,
    TenantId   uniqueidentifier NOT NULL CONSTRAINT FK_Site_Tenant REFERENCES core.Tenant(TenantId),
    Code       varchar(32)      NOT NULL,
    Name       nvarchar(200)    NOT NULL,
    CONSTRAINT UQ_Site_Code UNIQUE (TenantId, Code)
);
CREATE TABLE core.Department (
    DepartmentId  uniqueidentifier NOT NULL CONSTRAINT PK_Department PRIMARY KEY,
    TenantId      uniqueidentifier NOT NULL CONSTRAINT FK_Department_Tenant REFERENCES core.Tenant(TenantId),
    SiteId        uniqueidentifier NOT NULL CONSTRAINT FK_Department_Site REFERENCES core.Site(SiteId),
    SpecialtyCode varchar(32)      NOT NULL CONSTRAINT FK_Department_Specialty REFERENCES core.Specialty(SpecialtyCode),
    Name          nvarchar(200)    NOT NULL,
    CONSTRAINT UQ_Department UNIQUE (TenantId, SiteId, SpecialtyCode)
);
CREATE TABLE core.AppUser (
    TenantId     uniqueidentifier NOT NULL CONSTRAINT FK_AppUser_Tenant REFERENCES core.Tenant(TenantId),
    UserId       nvarchar(128)    NOT NULL,
    DisplayName  nvarchar(200)    NOT NULL,
    PersonaCode  varchar(32)      NULL,
    SiteId       uniqueidentifier NULL,
    DepartmentId uniqueidentifier NULL,
    CreatedUtc   datetime2(3)     NOT NULL CONSTRAINT DF_AppUser_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_AppUser PRIMARY KEY (TenantId, UserId)
);
CREATE TABLE core.UserRole (
    TenantId uniqueidentifier NOT NULL,
    UserId   nvarchar(128)    NOT NULL,
    RoleCode varchar(32)      NOT NULL CONSTRAINT FK_UserRole_Role REFERENCES core.Role(RoleCode),
    CONSTRAINT PK_UserRole PRIMARY KEY (TenantId, UserId, RoleCode),
    CONSTRAINT FK_UserRole_User FOREIGN KEY (TenantId, UserId) REFERENCES core.AppUser(TenantId, UserId)
);
CREATE TABLE core.TenantPack (
    TenantId     uniqueidentifier NOT NULL CONSTRAINT FK_TenantPack_Tenant REFERENCES core.Tenant(TenantId),
    PackCode     varchar(32)      NOT NULL,
    Version      varchar(16)      NOT NULL,
    VersionSort  int              NOT NULL,
    InstalledUtc datetime2(3)     NOT NULL CONSTRAINT DF_TenantPack_Installed DEFAULT SYSUTCDATETIME(),
    InstalledBy  nvarchar(128)    NOT NULL,
    CONSTRAINT PK_TenantPack PRIMARY KEY (TenantId, PackCode)
);
CREATE TABLE core.SetupSession (
    TenantId     uniqueidentifier NOT NULL CONSTRAINT PK_SetupSession PRIMARY KEY CONSTRAINT FK_SetupSession_Tenant REFERENCES core.Tenant(TenantId),
    StartedUtc   datetime2(3)     NOT NULL CONSTRAINT DF_SetupSession_Started DEFAULT SYSUTCDATETIME(),
    StepsJson    nvarchar(max)    NOT NULL CONSTRAINT DF_SetupSession_Steps DEFAULT N'{}' CONSTRAINT CK_SetupSession_Json CHECK (ISJSON(StepsJson) = 1),
    CompletedUtc datetime2(3)     NULL
);
CREATE TABLE core.OfflinePackExport (
    ExportId     uniqueidentifier NOT NULL CONSTRAINT PK_OfflinePackExport PRIMARY KEY,
    TenantId     uniqueidentifier NOT NULL CONSTRAINT FK_OfflinePackExport_Tenant REFERENCES core.Tenant(TenantId),
    DepartmentId uniqueidentifier NOT NULL,
    UserHash     binary(32)       NOT NULL,
    ContentHash  char(64)         NOT NULL,
    PathwayCount int              NOT NULL,
    CreatedUtc   datetime2(3)     NOT NULL CONSTRAINT DF_OfflinePackExport_Created DEFAULT SYSUTCDATETIME()
);
CREATE INDEX IX_OfflinePackExport_Dept ON core.OfflinePackExport (TenantId, DepartmentId, CreatedUtc DESC);
GO
