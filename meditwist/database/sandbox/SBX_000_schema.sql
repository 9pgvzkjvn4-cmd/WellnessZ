-- SBX_000 Sandbox schema. Applied only by the migrator's --sandbox option, which refuses to run
-- unless MT_ENVIRONMENT is Sandbox, so these tables never reach a production database.
CREATE SCHEMA sbx AUTHORIZATION dbo;
GO
GRANT SELECT, INSERT, UPDATE ON SCHEMA::sbx TO mt_app_role;
DENY DELETE ON SCHEMA::sbx TO mt_app_role;
GO
