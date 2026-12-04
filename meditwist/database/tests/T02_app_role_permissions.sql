-- T02 The application role's denied permissions. Run as mt_app.
SET NOCOUNT ON; SET XACT_ABORT OFF;
DECLARE @t uniqueidentifier = NEWID(), @ok bit;
BEGIN TRAN;
EXEC sp_set_session_context N'TenantId', @t;
INSERT core.Tenant (TenantId, Code, Name, Status, CountryCode, TimeZone) VALUES (@t, 't02', N'T02', 'Draft', 'GB', 'UTC');

SET @ok = 0; BEGIN TRY DELETE core.Tenant WHERE TenantId = @t; END TRY BEGIN CATCH IF ERROR_NUMBER() = 229 SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50002, 'T02 FAIL: DELETE on core is allowed', 1; END;

SET @ok = 0; BEGIN TRY DECLARE @x int; SELECT @x = COUNT(*) FROM sec.fn_TenantAccess(@t); END TRY BEGIN CATCH IF ERROR_NUMBER() = 229 SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50002, 'T02 FAIL: the sec schema is readable', 1; END;

SET @ok = 0; BEGIN TRY INSERT kb.KnowledgePack (PackId, PackCode, Version, VersionSort, SpecialtyCode, SourceCode, Title, FileName, Sha256, Signature, SizeBytes, CardCount, PathwayCount, PublishedUtc)
    VALUES (NEWID(), 'X', '9.9.9', 90909, 'ICU', 'WHO', N'x', N'x', REPLICATE('0',64), 'x', 1, 0, 0, SYSUTCDATETIME()); END TRY BEGIN CATCH IF ERROR_NUMBER() = 229 SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50002, 'T02 FAIL: the pack catalogue is writable', 1; END;

SET @ok = 0; BEGIN TRY UPDATE cfg.ConfigKey SET MinLayer = 1 WHERE KeyName = 'home.layout'; END TRY BEGIN CATCH IF ERROR_NUMBER() = 229 SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50002, 'T02 FAIL: configuration keys are writable', 1; END;

SET @ok = 0; BEGIN TRY DELETE cfg.ConfigObject WHERE 1 = 0; END TRY BEGIN CATCH IF ERROR_NUMBER() = 229 SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50002, 'T02 FAIL: DELETE on cfg is allowed', 1; END;

SET @ok = 0; BEGIN TRY EXEC (N'ALTER SECURITY POLICY sec.TenantIsolationPolicy WITH (STATE = OFF)'); END TRY BEGIN CATCH SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50002, 'T02 FAIL: the security policy can be switched off', 1; END;

SET @ok = 0; BEGIN TRY EXEC (N'CREATE TABLE dbo.T02_probe (x int)'); END TRY BEGIN CATCH SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50002, 'T02 FAIL: the app can create tables', 1; END;
ROLLBACK;

-- Once the session tenant is set read-only (as the application does) it cannot be changed.
EXEC sp_set_session_context N'TenantId', @t, @read_only = 1;
SET @ok = 0; BEGIN TRY EXEC sp_set_session_context N'TenantId', NULL; END TRY BEGIN CATCH SET @ok = 1; END CATCH;
IF @ok = 0 THROW 50002, 'T02 FAIL: a read-only session tenant can be changed', 1;
PRINT 'T02 application role permissions: PASS';
