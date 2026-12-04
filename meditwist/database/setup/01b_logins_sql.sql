-- 01b SQL logins (container / Linux). Run as sa with sqlcmd:
--   -v DbName=MediTwist AppLogin=mt_app AppPassword=... MigratorLogin=mt_migrator MigratorPassword=...
-- Passwords come from environment variables and are never stored in Git.
USE [master];
GO
IF SUSER_ID(N'$(AppLogin)') IS NULL
    EXEC (N'CREATE LOGIN [$(AppLogin)] WITH PASSWORD = N''$(AppPassword)'', CHECK_POLICY = ON, DEFAULT_DATABASE = [$(DbName)]');
ELSE
    EXEC (N'ALTER LOGIN [$(AppLogin)] WITH PASSWORD = N''$(AppPassword)''');
IF SUSER_ID(N'$(MigratorLogin)') IS NULL
    EXEC (N'CREATE LOGIN [$(MigratorLogin)] WITH PASSWORD = N''$(MigratorPassword)'', CHECK_POLICY = ON, DEFAULT_DATABASE = [$(DbName)]');
ELSE
    EXEC (N'ALTER LOGIN [$(MigratorLogin)] WITH PASSWORD = N''$(MigratorPassword)''');
GO
USE [$(DbName)];
GO
-- 02: database users and the two roles.
IF USER_ID(N'$(AppLogin)') IS NULL CREATE USER [$(AppLogin)] FOR LOGIN [$(AppLogin)];
IF USER_ID(N'$(MigratorLogin)') IS NULL CREATE USER [$(MigratorLogin)] FOR LOGIN [$(MigratorLogin)];
IF DATABASE_PRINCIPAL_ID(N'mt_app_role') IS NULL CREATE ROLE mt_app_role;
IF IS_ROLEMEMBER(N'mt_app_role', N'$(AppLogin)') = 0 ALTER ROLE mt_app_role ADD MEMBER [$(AppLogin)];
-- The migrator owns the schema: it creates objects, runs migrations and the sandbox scripts.
IF IS_ROLEMEMBER(N'db_owner', N'$(MigratorLogin)') = 0 ALTER ROLE db_owner ADD MEMBER [$(MigratorLogin)];
GO
PRINT 'Logins and users ready';
