-- I8_081 Local formulary overlay (stage S6). Tenant-owned and in the security policy.
-- The application has no delete permission, so removed lines are kept and marked inactive.
CREATE TABLE core.FormularyItem (
    FormularyItemId uniqueidentifier NOT NULL CONSTRAINT PK_FormularyItem PRIMARY KEY,
    TenantId        uniqueidentifier NOT NULL CONSTRAINT FK_FormularyItem_Tenant REFERENCES core.Tenant(TenantId),
    GenericName     nvarchar(120)    NOT NULL,
    BrandName       nvarchar(120)    NOT NULL,
    Form            nvarchar(60)     NOT NULL,
    Restricted      bit              NOT NULL,
    IsActive        bit              NOT NULL CONSTRAINT DF_FormularyItem_Active DEFAULT 1,
    UploadedUtc     datetime2(3)     NOT NULL CONSTRAINT DF_FormularyItem_Uploaded DEFAULT SYSUTCDATETIME(),
    UploadedBy      nvarchar(128)    NOT NULL,
    RemovedUtc      datetime2(3)     NULL
);
CREATE INDEX IX_FormularyItem_Active ON core.FormularyItem (TenantId, IsActive, GenericName);
GO
ALTER SECURITY POLICY sec.TenantIsolationPolicy
    ADD FILTER PREDICATE sec.fn_TenantAccess(TenantId) ON core.FormularyItem,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.FormularyItem AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.FormularyItem AFTER UPDATE;
GO
