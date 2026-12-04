using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;

namespace MediTwist.DbMigrator;

/// <summary>
/// Applies database scripts once each, in name order, journaled in dbo.SchemaVersions.
///   --up-to I5      apply product migrations up to and including increment I5
///   --what-if       list what would run and stop
///   --seed-dev      also apply database/seed/dev (Development only)
///   --sandbox       also apply database/sandbox, journaled in dbo.SandboxVersions (Sandbox only)
/// Connection string: MT_DB_CONNECTION. Environment: MT_ENVIRONMENT.
/// </summary>
public static partial class Program
{
    public static async Task<int> Main(string[] args)
    {
        var options = MigratorOptions.Parse(args);
        var environment = Environment.GetEnvironmentVariable("MT_ENVIRONMENT") ?? "Production";
        try
        {
            options.EnsureAllowed(environment);
        }
        catch (InvalidOperationException ex)
        {
            Console.Error.WriteLine($"REFUSED: {ex.Message}");
            return 2;
        }

        var connectionString = Environment.GetEnvironmentVariable("MT_DB_CONNECTION");
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            Console.Error.WriteLine("MT_DB_CONNECTION is not set.");
            return 2;
        }

        var root = Path.Combine(AppContext.BaseDirectory, "scripts");
        await using var connection = new SqlConnection(connectionString);
        await connection.OpenAsync();

        var runner = new ScriptRunner(connection, options.WhatIf);
        var migrations = Directory.GetFiles(Path.Combine(root, "migrations"), "*.sql")
            .Where(f => options.UpTo is null || string.CompareOrdinal(Increment(f), options.UpTo) <= 0)
            .OrderBy(f => Path.GetFileName(f), StringComparer.Ordinal)
            .ToList();
        await runner.ApplyJournaledAsync("dbo.SchemaVersions", migrations);
        await runner.ApplyAlwaysAsync(Directory.GetFiles(Path.Combine(root, "post-deploy"), "*.sql"), transactional: false);

        if (options.SeedDev)
        {
            await runner.ApplyAlwaysAsync(Directory.GetFiles(Path.Combine(root, "seed-dev"), "*.sql"), transactional: true);
        }

        if (options.Sandbox)
        {
            var sandbox = Directory.GetFiles(Path.Combine(root, "sandbox"), "*.sql");
            // SBX_0xx scripts are schema and run once; SBX_Sxx scripts are generated seeds that are
            // idempotent and re-applied every time so a re-signed pack catalogue is picked up.
            await runner.ApplyJournaledAsync("dbo.SandboxVersions", sandbox.Where(f => !IsRepeatable(f)));
            await runner.ApplyAlwaysAsync(sandbox.Where(IsRepeatable), transactional: true);
        }

        Console.WriteLine(options.WhatIf ? "What-if complete: nothing was changed." : "Database is up to date.");
        return 0;
    }

    /// <summary>The increment is the text before the first underscore, for example I8.</summary>
    public static string Increment(string path)
    {
        var name = Path.GetFileName(path);
        var index = name.IndexOf('_');
        return index > 0 ? name[..index] : name;
    }

    public static bool IsRepeatable(string path) => Path.GetFileName(path).StartsWith("SBX_S", StringComparison.Ordinal);
}

public sealed record MigratorOptions(string? UpTo, bool WhatIf, bool SeedDev, bool Sandbox)
{
    public static MigratorOptions Parse(string[] args)
    {
        string? upTo = null;
        for (var i = 0; i < args.Length; i++)
        {
            if (args[i] == "--up-to" && i + 1 < args.Length) upTo = args[++i];
        }
        return new MigratorOptions(upTo, args.Contains("--what-if"), args.Contains("--seed-dev"), args.Contains("--sandbox"));
    }

    /// <summary>--seed-dev only in Development; --sandbox only in Sandbox.</summary>
    public void EnsureAllowed(string environment)
    {
        if (SeedDev && !string.Equals(environment, "Development", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException($"--seed-dev is only allowed when MT_ENVIRONMENT is Development (it is {environment}).");
        if (Sandbox && !string.Equals(environment, "Sandbox", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException($"--sandbox is only allowed when MT_ENVIRONMENT is Sandbox (it is {environment}).");
    }
}

internal sealed partial class ScriptRunner(SqlConnection connection, bool whatIf)
{
    [GeneratedRegex(@"^\s*GO\s*$", RegexOptions.Multiline | RegexOptions.IgnoreCase)]
    private static partial Regex BatchSeparator();

    public async Task ApplyJournaledAsync(string journal, IEnumerable<string> files)
    {
        await ExecuteAsync($"""
            IF OBJECT_ID(N'{journal}') IS NULL
                CREATE TABLE {journal} (ScriptName nvarchar(255) NOT NULL PRIMARY KEY, AppliedUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME());
            """, null);
        var applied = new HashSet<string>(StringComparer.Ordinal);
        await using (var cmd = new SqlCommand($"SELECT ScriptName FROM {journal}", connection))
        await using (var reader = await cmd.ExecuteReaderAsync())
        {
            while (await reader.ReadAsync()) applied.Add(reader.GetString(0));
        }

        foreach (var file in files.OrderBy(f => Path.GetFileName(f), StringComparer.Ordinal))
        {
            var name = Path.GetFileName(file);
            if (applied.Contains(name)) continue;
            if (whatIf) { Console.WriteLine($"would apply {name}"); continue; }

            await using var tx = (SqlTransaction)await connection.BeginTransactionAsync();
            try
            {
                foreach (var batch in Batches(await File.ReadAllTextAsync(file))) await ExecuteAsync(batch, tx);
                await using var journalCmd = new SqlCommand($"INSERT {journal} (ScriptName) VALUES (@n)", connection, tx);
                journalCmd.Parameters.AddWithValue("@n", name);
                await journalCmd.ExecuteNonQueryAsync();
                await tx.CommitAsync();
                Console.WriteLine($"applied {name}");
            }
            catch (Exception ex)
            {
                await tx.RollbackAsync();
                throw new InvalidOperationException($"Script {name} failed: {ex.Message}", ex);
            }
        }
    }

    public async Task ApplyAlwaysAsync(IEnumerable<string> files, bool transactional)
    {
        foreach (var file in files.OrderBy(f => Path.GetFileName(f), StringComparer.Ordinal))
        {
            var name = Path.GetFileName(file);
            if (whatIf) { Console.WriteLine($"would run {name}"); continue; }
            SqlTransaction? tx = transactional ? (SqlTransaction)await connection.BeginTransactionAsync() : null;
            try
            {
                foreach (var batch in Batches(await File.ReadAllTextAsync(file))) await ExecuteAsync(batch, tx);
                if (tx is not null) await tx.CommitAsync();
                Console.WriteLine($"ran {name}");
            }
            catch (Exception ex)
            {
                if (tx is not null) await tx.RollbackAsync();
                throw new InvalidOperationException($"Script {name} failed: {ex.Message}", ex);
            }
            finally
            {
                if (tx is not null) await tx.DisposeAsync();
            }
        }
    }

    private static IEnumerable<string> Batches(string script) =>
        BatchSeparator().Split(script).Where(b => !string.IsNullOrWhiteSpace(b));

    private async Task ExecuteAsync(string sql, SqlTransaction? tx)
    {
        await using var cmd = new SqlCommand(sql, connection, tx) { CommandTimeout = 300 };
        await cmd.ExecuteNonQueryAsync();
    }
}
