-- R1 baseline (recreated for the sandbox package): tenant registry.
CREATE SCHEMA platform;
GO
CREATE SCHEMA security;
GO
CREATE TABLE platform.Tenant (
    TenantId          int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Tenant PRIMARY KEY,
    Code              varchar(40)   NOT NULL CONSTRAINT UQ_Tenant_Code UNIQUE,
    Name              nvarchar(120) NOT NULL,
    TemplateCode      varchar(40)   NOT NULL,
    Market            char(2)       NOT NULL,
    Currency          char(3)       NOT NULL,
    Languages         varchar(60)   NOT NULL,
    Status            varchar(20)   NOT NULL CONSTRAINT DF_Tenant_Status DEFAULT ('Active'),
    IsDemo            bit           NOT NULL CONSTRAINT DF_Tenant_IsDemo DEFAULT (1),
    SubscriptionTier  varchar(20)   NOT NULL CONSTRAINT DF_Tenant_Tier DEFAULT ('Growth'),
    CreatedAt         datetime2(3)  NOT NULL CONSTRAINT DF_Tenant_CreatedAt DEFAULT (SYSUTCDATETIME()),
    SuspendedAt       datetime2(3)  NULL,
    DeleteAfter       datetime2(3)  NULL,
    CONSTRAINT CK_Tenant_Code CHECK (Code NOT LIKE '%[^a-z0-9-]%' AND LEN(Code) >= 3),
    CONSTRAINT CK_Tenant_Status CHECK (Status IN ('Active','Suspended','Deleted')),
    CONSTRAINT CK_Tenant_Tier CHECK (SubscriptionTier IN ('Starter','Growth','Enterprise'))
);
GO
-- Fail-closed tenant predicate: no session context = no rows.
CREATE FUNCTION security.fn_TenantAccess(@TenantId int)
RETURNS TABLE
WITH SCHEMABINDING
AS
RETURN
    SELECT 1 AS AccessResult
    WHERE @TenantId = CAST(SESSION_CONTEXT(N'TenantId') AS int)
       OR CAST(SESSION_CONTEXT(N'IsPlatform') AS bit) = 1;
GO
