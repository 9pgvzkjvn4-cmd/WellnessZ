-- R1 baseline: row-level security policy. Every tenant-owned table joins it in the
-- same migration that creates the table (see security.usp_AddTenantTable).
CREATE SECURITY POLICY security.TenantIsolationPolicy
    ADD FILTER PREDICATE security.fn_TenantAccess(TenantId) ON config.TenantConfigVersion,
    ADD BLOCK  PREDICATE security.fn_TenantAccess(TenantId) ON config.TenantConfigVersion AFTER INSERT,
    ADD BLOCK  PREDICATE security.fn_TenantAccess(TenantId) ON config.TenantConfigVersion AFTER UPDATE
WITH (STATE = ON);
GO
-- Helper used by every later migration, equivalent to writing:
--   ALTER SECURITY POLICY security.TenantIsolationPolicy
--     ADD FILTER PREDICATE security.fn_TenantAccess(TenantId) ON <schema>.<table>,
--     ADD BLOCK  PREDICATE security.fn_TenantAccess(TenantId) ON <schema>.<table> AFTER INSERT,
--     ADD BLOCK  PREDICATE security.fn_TenantAccess(TenantId) ON <schema>.<table> AFTER UPDATE;
CREATE PROCEDURE security.usp_AddTenantTable @Schema sysname, @Table sysname
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @t nvarchar(300) = QUOTENAME(@Schema) + N'.' + QUOTENAME(@Table);
    IF OBJECT_ID(@t, 'U') IS NULL THROW 51001, 'Table not found', 1;
    DECLARE @sql nvarchar(max) = N'ALTER SECURITY POLICY security.TenantIsolationPolicy
        ADD FILTER PREDICATE security.fn_TenantAccess(TenantId) ON ' + @t + N',
        ADD BLOCK PREDICATE security.fn_TenantAccess(TenantId) ON ' + @t + N' AFTER INSERT,
        ADD BLOCK PREDICATE security.fn_TenantAccess(TenantId) ON ' + @t + N' AFTER UPDATE;';
    EXEC sys.sp_executesql @sql;
END;
GO
-- Lists every table protected by the policy (used by DatabaseSecurityTests and the reset checksums).
CREATE VIEW security.vTenantTables
AS
SELECT DISTINCT s.name AS SchemaName, t.name AS TableName
FROM sys.security_predicates p
JOIN sys.tables t ON t.object_id = p.target_object_id
JOIN sys.schemas s ON s.schema_id = t.schema_id
JOIN sys.security_policies sp ON sp.object_id = p.object_id
WHERE SCHEMA_NAME(sp.schema_id) = 'security' AND p.predicate_type = 0;
GO
