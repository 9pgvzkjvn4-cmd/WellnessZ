-- I0_001 Schemas and the application role's permissions.
-- The application role may read and write business data but never delete, never touch the
-- security schema, and only append to the audit schema.
CREATE SCHEMA core AUTHORIZATION dbo;
GO
CREATE SCHEMA cfg AUTHORIZATION dbo;
GO
CREATE SCHEMA kb AUTHORIZATION dbo;
GO
CREATE SCHEMA gov AUTHORIZATION dbo;
GO
CREATE SCHEMA audit AUTHORIZATION dbo;
GO
CREATE SCHEMA sec AUTHORIZATION dbo;
GO
IF DATABASE_PRINCIPAL_ID(N'mt_app_role') IS NULL CREATE ROLE mt_app_role;
GO
GRANT SELECT, INSERT, UPDATE ON SCHEMA::core TO mt_app_role;
GRANT SELECT, INSERT, UPDATE ON SCHEMA::cfg  TO mt_app_role;
GRANT SELECT, INSERT, UPDATE ON SCHEMA::kb   TO mt_app_role;
GRANT SELECT, INSERT, UPDATE ON SCHEMA::gov  TO mt_app_role;
GRANT EXECUTE ON SCHEMA::kb TO mt_app_role;
GRANT SELECT, INSERT ON SCHEMA::audit TO mt_app_role;

DENY DELETE ON SCHEMA::core  TO mt_app_role;
DENY DELETE ON SCHEMA::cfg   TO mt_app_role;
DENY DELETE ON SCHEMA::kb    TO mt_app_role;
DENY DELETE ON SCHEMA::gov   TO mt_app_role;
DENY DELETE, UPDATE ON SCHEMA::audit TO mt_app_role;
DENY SELECT, INSERT, UPDATE, DELETE, EXECUTE, REFERENCES, ALTER, CONTROL ON SCHEMA::sec TO mt_app_role;
GO
