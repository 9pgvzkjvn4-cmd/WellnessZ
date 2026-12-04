-- 00 Create the database. Run as sa with sqlcmd: -v DbName=MediTwist
-- Database-level settings live here because ALTER DATABASE cannot run inside a migration transaction.
IF DB_ID(N'$(DbName)') IS NULL
BEGIN
    DECLARE @sql nvarchar(max) = N'CREATE DATABASE [$(DbName)]';
    EXEC (@sql);
END
GO
ALTER DATABASE [$(DbName)] SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;
ALTER DATABASE [$(DbName)] SET ALLOW_SNAPSHOT_ISOLATION ON;
ALTER DATABASE [$(DbName)] SET RECOVERY SIMPLE;
ALTER DATABASE [$(DbName)] SET PAGE_VERIFY CHECKSUM;
GO
PRINT 'Database $(DbName) ready';
