-- T06 Workspace isolation with three tenants: each reads only its own configuration, change
-- requests, usage, offline exports and formulary. Run as mt_app.
SET NOCOUNT ON; SET XACT_ABORT OFF;
DECLARE @ids TABLE (n int, id uniqueidentifier);
INSERT @ids VALUES (1, NEWID()), (2, NEWID()), (3, NEWID());
DECLARE @i int = 1, @t uniqueidentifier, @n int, @msg nvarchar(200);
BEGIN TRAN;
WHILE @i <= 3
BEGIN
    SELECT @t = id FROM @ids WHERE n = @i;
    EXEC sp_set_session_context N'TenantId', @t;
    INSERT core.Tenant (TenantId, Code, Name, Status, CountryCode, TimeZone) VALUES (@t, CONCAT('t06', @i), N'T06', 'Live', 'GB', 'UTC');
    INSERT cfg.ConfigObject (TenantId, LayerId, ScopeKey, KeyName, ValueJson, ModifiedBy) VALUES (@t, 3, CONVERT(nvarchar(36), @t), 'branding.displayName', CONCAT(N'"T06 ', @i, N'"'), N't06');
    INSERT gov.ChangeRequest (ChangeRequestId, TenantId, PathwayId, Kind, Title, BaseVersionNo, ProposedJson, Classification, RequiredApprovals, Status, AuthorUserId)
        VALUES (NEWID(), @t, NEWID(), 'Edit', N'T06', 1, N'{}', 'Neutral', 2, 'Draft', N'lead');
    INSERT audit.UsageEvent (TenantId, OccurredUtc, EventType, UserHash, Query, ResultCount) VALUES (@t, SYSUTCDATETIME(), 'Search', 0x00, N'probe', 0);
    INSERT core.OfflinePackExport (ExportId, TenantId, DepartmentId, UserHash, ContentHash, PathwayCount) VALUES (NEWID(), @t, NEWID(), 0x00, REPLICATE('0', 64), 1);
    INSERT core.FormularyItem (FormularyItemId, TenantId, GenericName, BrandName, Form, Restricted, UploadedBy) VALUES (NEWID(), @t, N'amlodipine', N'Brand', N'tablet', 0, N't06');
    SET @i += 1;
END;
SET @i = 1;
WHILE @i <= 3
BEGIN
    SELECT @t = id FROM @ids WHERE n = @i;
    EXEC sp_set_session_context N'TenantId', @t;
    SELECT @n = (SELECT COUNT(*) FROM cfg.ConfigObject WHERE TenantId IS NOT NULL AND TenantId <> @t)
              + (SELECT COUNT(*) FROM gov.ChangeRequest WHERE TenantId <> @t)
              + (SELECT COUNT(*) FROM audit.UsageEvent WHERE TenantId <> @t)
              + (SELECT COUNT(*) FROM core.OfflinePackExport WHERE TenantId <> @t)
              + (SELECT COUNT(*) FROM core.FormularyItem WHERE TenantId <> @t);
    IF @n <> 0 BEGIN SET @msg = CONCAT('T06 FAIL: tenant ', @i, ' can read ', @n, ' rows of other tenants'); ROLLBACK; THROW 50006, @msg, 1; END;
    SELECT @n = (SELECT COUNT(*) FROM cfg.ConfigObject WHERE TenantId = @t) + (SELECT COUNT(*) FROM gov.ChangeRequest)
              + (SELECT COUNT(*) FROM audit.UsageEvent) + (SELECT COUNT(*) FROM core.OfflinePackExport) + (SELECT COUNT(*) FROM core.FormularyItem);
    IF @n <> 5 BEGIN SET @msg = CONCAT('T06 FAIL: tenant ', @i, ' does not see exactly its own 5 rows (', @n, ')'); ROLLBACK; THROW 50006, @msg, 1; END;
    SET @i += 1;
END;
ROLLBACK;
PRINT 'T06 workspace isolation (3 tenants): PASS';
