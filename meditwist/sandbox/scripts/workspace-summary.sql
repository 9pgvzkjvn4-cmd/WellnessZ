-- Summary of every sandbox workspace. Row-level security applies to every login (sa included), so
-- the script sets the tenant in SESSION_CONTEXT for each workspace in turn (not read-only, admin use only).
SET NOCOUNT ON;
DECLARE @r TABLE (Workspace varchar(32), TenantStatus varchar(16), Departments int, LocalPathways int, Published int, Pending int, UsageEvents int, AuditEvents int, Formulary int, Packs int);
DECLARE @code varchar(32), @tenant uniqueidentifier;
DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT Code, TenantId FROM sbx.Workspace ORDER BY Code;
OPEN c; FETCH NEXT FROM c INTO @code, @tenant;
WHILE @@FETCH_STATUS = 0
BEGIN
    EXEC sp_set_session_context N'TenantId', @tenant;
    INSERT @r SELECT @code, (SELECT Status FROM core.Tenant),
        (SELECT COUNT(*) FROM core.Department), (SELECT COUNT(*) FROM kb.Pathway WHERE TenantId = @tenant),
        (SELECT COUNT(*) FROM gov.ChangeRequest WHERE Status = 'Published'), (SELECT COUNT(*) FROM gov.ChangeRequest WHERE Status = 'Submitted'),
        (SELECT COUNT(*) FROM audit.UsageEvent), (SELECT COUNT(*) FROM audit.AuditEvent), (SELECT COUNT(*) FROM core.FormularyItem WHERE IsActive = 1),
        (SELECT COUNT(*) FROM core.TenantPack);
    FETCH NEXT FROM c INTO @code, @tenant;
END
EXEC sp_set_session_context N'TenantId', NULL;
SELECT * FROM @r;
