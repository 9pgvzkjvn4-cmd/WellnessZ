-- I1_010 Row-level security. The tenant comes from read-only SESSION_CONTEXT set on every
-- connection by the application (TenantSessionInterceptor equivalent). Universal rows have a
-- NULL TenantId: every tenant reads them, only a connection flagged ContentPublisher writes them.
CREATE FUNCTION sec.fn_TenantAccess (@TenantId uniqueidentifier)
RETURNS TABLE WITH SCHEMABINDING
AS RETURN
    SELECT 1 AS Allowed
    WHERE @TenantId = CAST(SESSION_CONTEXT(N'TenantId') AS uniqueidentifier);
GO
CREATE FUNCTION sec.fn_SharedOrTenantRead (@TenantId uniqueidentifier)
RETURNS TABLE WITH SCHEMABINDING
AS RETURN
    SELECT 1 AS Allowed
    WHERE @TenantId IS NULL
       OR @TenantId = CAST(SESSION_CONTEXT(N'TenantId') AS uniqueidentifier);
GO
CREATE FUNCTION sec.fn_SharedOrTenantWrite (@TenantId uniqueidentifier)
RETURNS TABLE WITH SCHEMABINDING
AS RETURN
    SELECT 1 AS Allowed
    WHERE (@TenantId IS NULL AND CAST(SESSION_CONTEXT(N'ContentPublisher') AS int) = 1)
       OR @TenantId = CAST(SESSION_CONTEXT(N'TenantId') AS uniqueidentifier);
GO
CREATE SECURITY POLICY sec.TenantIsolationPolicy
    ADD FILTER PREDICATE sec.fn_TenantAccess(TenantId) ON core.Tenant,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.Tenant AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.Tenant AFTER UPDATE,
    ADD FILTER PREDICATE sec.fn_TenantAccess(TenantId) ON core.Site,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.Site AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.Site AFTER UPDATE,
    ADD FILTER PREDICATE sec.fn_TenantAccess(TenantId) ON core.Department,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.Department AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.Department AFTER UPDATE,
    ADD FILTER PREDICATE sec.fn_TenantAccess(TenantId) ON core.AppUser,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.AppUser AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.AppUser AFTER UPDATE,
    ADD FILTER PREDICATE sec.fn_TenantAccess(TenantId) ON core.UserRole,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.UserRole AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.UserRole AFTER UPDATE,
    ADD FILTER PREDICATE sec.fn_TenantAccess(TenantId) ON core.TenantPack,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.TenantPack AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.TenantPack AFTER UPDATE,
    ADD FILTER PREDICATE sec.fn_TenantAccess(TenantId) ON core.SetupSession,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.SetupSession AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.SetupSession AFTER UPDATE,
    ADD FILTER PREDICATE sec.fn_TenantAccess(TenantId) ON core.OfflinePackExport,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.OfflinePackExport AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON core.OfflinePackExport AFTER UPDATE
    WITH (STATE = ON, SCHEMABINDING = ON);
GO
