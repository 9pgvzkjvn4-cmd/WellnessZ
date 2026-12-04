-- T03 Two-person rule in the database: the author cannot approve their own change, and a recorded
-- decision cannot be changed. Run as mt_app.
SET NOCOUNT ON; SET XACT_ABORT OFF;
DECLARE @t uniqueidentifier = NEWID(), @cr uniqueidentifier = NEWID(), @p uniqueidentifier = NEWID(), @ok bit, @n int;
BEGIN TRAN;
EXEC sp_set_session_context N'TenantId', @t;
INSERT core.Tenant (TenantId, Code, Name, Status, CountryCode, TimeZone) VALUES (@t, 't03', N'T03', 'Live', 'GB', 'UTC');
INSERT gov.ChangeRequest (ChangeRequestId, TenantId, PathwayId, Kind, Title, BaseVersionNo, ProposedJson, Classification, RequiredApprovals, Status, AuthorUserId)
VALUES (@cr, @t, @p, 'Edit', N'T03 change', 1, N'{}', 'Stricter', 2, 'Submitted', N'author');

-- A looser change without a 20-character rationale is refused by a constraint.
SET @ok = 0; BEGIN TRY
INSERT gov.ChangeRequest (ChangeRequestId, TenantId, PathwayId, Kind, Title, BaseVersionNo, ProposedJson, Classification, Rationale, RequiredApprovals, Status, AuthorUserId)
VALUES (NEWID(), @t, @p, 'Edit', N'T03 looser', 1, N'{}', 'Looser', N'too short', 3, 'Draft', N'author');
END TRY BEGIN CATCH IF ERROR_NUMBER() = 547 SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50003, 'T03 FAIL: a looser change without rationale was stored', 1; END;

INSERT gov.Approval (ApprovalId, TenantId, ChangeRequestId, ApproverUserId, Decision, Signature)
VALUES (NEWID(), @t, @cr, N'approver1', 'Approve', REPLICATE('a', 64));
SELECT @n = COUNT(*) FROM gov.Approval WHERE ChangeRequestId = @cr;
IF @n <> 1 BEGIN ROLLBACK; THROW 50003, 'T03 FAIL: a valid approval was not stored', 1; END;

SET @ok = 0; BEGIN TRY UPDATE gov.Approval SET Decision = 'Reject' WHERE ChangeRequestId = @cr; END TRY BEGIN CATCH IF ERROR_NUMBER() = 229 SET @ok = 1; END CATCH;
IF @ok = 0 BEGIN ROLLBACK; THROW 50003, 'T03 FAIL: a recorded approval can be updated', 1; END;

-- Last, because the trigger's error ends the transaction.
DECLARE @err int = 0;
BEGIN TRY
    INSERT gov.Approval (ApprovalId, TenantId, ChangeRequestId, ApproverUserId, Decision, Signature)
    VALUES (NEWID(), @t, @cr, N'author', 'Approve', REPLICATE('b', 64));
END TRY BEGIN CATCH SET @err = ERROR_NUMBER(); END CATCH;
IF @@TRANCOUNT > 0 ROLLBACK;
IF @err <> 51001 THROW 50003, 'T03 FAIL: self-approval was not refused by gov.trg_Approval_NoSelfApproval', 1;
PRINT 'T03 no self-approval: PASS';
