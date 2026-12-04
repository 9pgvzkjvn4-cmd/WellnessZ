-- T04 The audit table is an append-only ledger: the application can add events, never change or
-- remove them. Run as mt_app.
SET NOCOUNT ON; SET XACT_ABORT OFF;
DECLARE @t uniqueidentifier = NEWID(), @ok bit, @n int;
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE object_id = OBJECT_ID('audit.AuditEvent') AND ledger_type_desc = 'APPEND_ONLY_LEDGER_TABLE')
    THROW 50004, 'T04 FAIL: audit.AuditEvent is not an append-only ledger table', 1;
BEGIN TRAN;
EXEC sp_set_session_context N'TenantId', @t;
INSERT audit.AuditEvent (TenantId, ActorUserId, Action, EntityType, Outcome) VALUES (@t, N't04', 'test.event', 'Test', 'Success');
SELECT @n = COUNT(*) FROM audit.AuditEvent WHERE TenantId = @t;
IF @n <> 1 BEGIN ROLLBACK; THROW 50004, 'T04 FAIL: the audit event was not written', 1; END;
SET @ok = 0; BEGIN TRY EXEC sp_executesql N'UPDATE audit.AuditEvent SET Outcome = ''Changed'' WHERE TenantId = @t', N'@t uniqueidentifier', @t; END TRY BEGIN CATCH SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50004, 'T04 FAIL: an audit event can be updated', 1; END;
SET @ok = 0; BEGIN TRY EXEC sp_executesql N'DELETE audit.AuditEvent WHERE TenantId = @t', N'@t uniqueidentifier', @t; END TRY BEGIN CATCH SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50004, 'T04 FAIL: an audit event can be deleted', 1; END;
-- Another tenant cannot write into this tenant's ledger.
EXEC sp_set_session_context N'TenantId', NULL;
SET @ok = 0; BEGIN TRY INSERT audit.AuditEvent (TenantId, ActorUserId, Action, EntityType, Outcome) VALUES (@t, N'x', 'forged', 'Test', 'Success'); END TRY BEGIN CATCH IF ERROR_NUMBER() = 33504 SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50004, 'T04 FAIL: an event could be written for another tenant', 1; END;
ROLLBACK;
PRINT 'T04 audit ledger: PASS';
