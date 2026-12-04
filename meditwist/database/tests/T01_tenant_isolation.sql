-- T01 Tenant isolation. Run as the application login (mt_app). Leaves nothing behind.
SET NOCOUNT ON; SET XACT_ABORT OFF;
DECLARE @a uniqueidentifier = NEWID(), @b uniqueidentifier = NEWID(), @n int;
BEGIN TRAN;
EXEC sp_set_session_context N'TenantId', @a;
INSERT core.Tenant (TenantId, Code, Name, Status, CountryCode, TimeZone) VALUES (@a, 't01a', N'T01 A', 'Draft', 'GB', 'UTC');
INSERT core.Site (SiteId, TenantId, Code, Name) VALUES (NEWID(), @a, 'MAIN', N'A main');
EXEC sp_set_session_context N'TenantId', @b;
INSERT core.Tenant (TenantId, Code, Name, Status, CountryCode, TimeZone) VALUES (@b, 't01b', N'T01 B', 'Draft', 'GB', 'UTC');
INSERT core.Site (SiteId, TenantId, Code, Name) VALUES (NEWID(), @b, 'MAIN', N'B main');

-- Tenant B sees only its own rows.
SELECT @n = COUNT(*) FROM core.Site WHERE TenantId = @a;
IF @n <> 0 BEGIN ROLLBACK; THROW 50001, 'T01 FAIL: tenant B can read tenant A sites', 1; END;
SELECT @n = COUNT(*) FROM core.Tenant;
IF @n <> 1 BEGIN ROLLBACK; THROW 50001, 'T01 FAIL: tenant B sees more than its own tenant row', 1; END;

-- Tenant B cannot write a row for tenant A (block predicate).
BEGIN TRY
    INSERT core.Site (SiteId, TenantId, Code, Name) VALUES (NEWID(), @a, 'X', N'cross-tenant');
    ROLLBACK; THROW 50001, 'T01 FAIL: cross-tenant insert was allowed', 1;
END TRY
BEGIN CATCH
    IF ERROR_NUMBER() = 50001 THROW;
    IF ERROR_NUMBER() <> 33504 BEGIN DECLARE @m nvarchar(400) = CONCAT('T01 FAIL: unexpected error ', ERROR_NUMBER(), ' ', ERROR_MESSAGE()); ROLLBACK; THROW 50001, @m, 1; END;
END CATCH;

-- Tenant B cannot move its own row to tenant A (block predicate after update).
BEGIN TRY
    UPDATE core.Site SET TenantId = @a WHERE TenantId = @b;
    ROLLBACK; THROW 50001, 'T01 FAIL: moving a row to another tenant was allowed', 1;
END TRY
BEGIN CATCH
    IF ERROR_NUMBER() = 50001 THROW;
END CATCH;

-- With no tenant in the session nothing tenant-owned is visible, universal rows still are.
EXEC sp_set_session_context N'TenantId', NULL;
SELECT @n = COUNT(*) FROM core.Tenant;
IF @n <> 0 BEGIN ROLLBACK; THROW 50001, 'T01 FAIL: rows visible without a tenant', 1; END;
SELECT @n = COUNT(*) FROM cfg.ConfigObject WHERE TenantId IS NULL;
IF @n = 0 BEGIN ROLLBACK; THROW 50001, 'T01 FAIL: universal configuration not readable', 1; END;
ROLLBACK;
PRINT 'T01 tenant isolation: PASS';
