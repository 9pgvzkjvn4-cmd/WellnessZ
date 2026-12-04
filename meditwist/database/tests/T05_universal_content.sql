-- T05 Universal content (NULL tenant) is readable by every tenant and writable only by the
-- content publisher; a tenant cannot edit a universal row. Run as mt_app.
SET NOCOUNT ON; SET XACT_ABORT OFF;
DECLARE @t uniqueidentifier = NEWID(), @ok bit, @n int;
BEGIN TRAN;
EXEC sp_set_session_context N'TenantId', @t;
SELECT @n = COUNT(*) FROM cfg.ConfigObject WHERE TenantId IS NULL AND LayerId = 1;
IF @n = 0 BEGIN ROLLBACK; THROW 50005, 'T05 FAIL: universal configuration not readable by a tenant', 1; END;

SET @ok = 0; BEGIN TRY INSERT cfg.ConfigObject (TenantId, LayerId, ScopeKey, KeyName, ValueJson, ModifiedBy) VALUES (NULL, 2, N'ZZ', 'voice.speed', N'2.0', N't05'); END TRY BEGIN CATCH IF ERROR_NUMBER() = 33504 SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50005, 'T05 FAIL: a tenant wrote a universal configuration row', 1; END;

SET @ok = 0; BEGIN TRY UPDATE cfg.ConfigObject SET ValueJson = N'"fr"' WHERE TenantId IS NULL AND KeyName = 'locale.language' AND LayerId = 1; END TRY BEGIN CATCH IF ERROR_NUMBER() = 33504 SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50005, 'T05 FAIL: a tenant changed a universal configuration row', 1; END;

SET @ok = 0; BEGIN TRY INSERT kb.Pathway (PathwayId, TenantId, Code, Title, SpecialtyCode, CreatedBy) VALUES (NEWID(), NULL, 'T05', N'T05 (illustrative)', 'ICU', N't05'); END TRY BEGIN CATCH IF ERROR_NUMBER() = 33504 SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50005, 'T05 FAIL: a tenant wrote a universal pathway', 1; END;

SET @ok = 0; BEGIN TRY INSERT kb.PathwayVersion (PathwayId, VersionNo, TenantId, DefinitionJson, EffectiveFrom, PublishedBy) VALUES (NEWID(), 1, @t, N'{}', '2026-01-01', N't05'); END TRY BEGIN CATCH SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50005, 'T05 FAIL: a version without a pathway was accepted', 1; END;
ROLLBACK;
PRINT 'T05 universal content: PASS';
