using System.Data;
using System.Data.Common;
using Dapper;
using MediTwist.Application.Abstractions;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;

namespace MediTwist.Infrastructure;

/// <summary>
/// Opens connections as the application login (mt_app). For a tenant scope the tenant id is written to
/// SESSION_CONTEXT with read_only = 1 before any other statement, so it cannot be changed on that
/// connection, and row-level security filters every query. The context is cleared when the pooled
/// connection is reset.
/// </summary>
public sealed class Database(IConfiguration configuration) : IDatabase
{
    private readonly string connectionString = configuration.GetConnectionString("MediTwist")
        ?? throw new InvalidOperationException("ConnectionStrings:MediTwist is not set.");

    public async Task<IDbScope> ForTenantAsync(Guid tenantId, bool transactional = false, bool contentPublisher = false, CancellationToken ct = default)
    {
        var conn = new SqlConnection(connectionString);
        await conn.OpenAsync(ct);
        try
        {
            await conn.ExecuteAsync(new CommandDefinition(
                "EXEC sp_set_session_context @key = N'TenantId', @value = @tenantId, @read_only = 1;" +
                (contentPublisher ? " EXEC sp_set_session_context @key = N'ContentPublisher', @value = 1, @read_only = 1;" : ""),
                new { tenantId }, cancellationToken: ct));
            var tx = transactional ? (DbTransaction)await conn.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct) : null;
            return new DbScope(conn, tx, tenantId);
        }
        catch
        {
            await conn.DisposeAsync();
            throw;
        }
    }

    public async Task<IDbScope> ForSandboxAsync(bool transactional = false, CancellationToken ct = default)
    {
        var conn = new SqlConnection(connectionString);
        await conn.OpenAsync(ct);
        var tx = transactional ? (DbTransaction)await conn.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct) : null;
        return new DbScope(conn, tx, null);
    }

    private sealed class DbScope(SqlConnection connection, DbTransaction? transaction, Guid? tenantId) : IDbScope
    {
        private bool committed;
        public DbConnection Connection => connection;
        public DbTransaction? Transaction => transaction;
        public Guid? TenantId => tenantId;

        public async Task CommitAsync()
        {
            if (transaction is null || committed) return;
            await transaction.CommitAsync();
            committed = true;
        }

        public async ValueTask DisposeAsync()
        {
            if (transaction is not null)
            {
                if (!committed) { try { await transaction.RollbackAsync(); } catch (InvalidOperationException) { } }
                await transaction.DisposeAsync();
            }
            await connection.DisposeAsync();
        }
    }
}
