-- SmartAudit Desktop: read-only account on SQL Server (Epic Clarity / Caboodle, Infor, MEDITECH
-- Data Repository, Dynamics 365 Synapse SQL endpoint). Run as sysadmin on the REPORTING copy,
-- never on Chronicles or a production OLTP database.
USE master;
CREATE LOGIN smartaudit_ro WITH PASSWORD = '<set-by-DBA>', CHECK_POLICY = ON, DEFAULT_DATABASE = [Clarity];
GO
USE [Clarity];   -- the audited database
CREATE USER smartaudit_ro FOR LOGIN smartaudit_ro WITH DEFAULT_SCHEMA = dbo;
ALTER ROLE db_datareader ADD MEMBER smartaudit_ro;
DENY INSERT, UPDATE, DELETE, ALTER, EXECUTE, CREATE TABLE, CREATE VIEW TO smartaudit_ro;
GO
-- Check: SELECT only.
SELECT DISTINCT permission_name FROM fn_my_permissions(NULL, 'DATABASE');   -- run as smartaudit_ro
