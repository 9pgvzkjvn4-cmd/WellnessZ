using System.Data.Common;
using Dapper;
using Microsoft.Data.SqlClient;
using MyShop.Application;

namespace MyShop.Infrastructure.Data;

/// <summary>
/// Opens SQL connections and sets SESSION_CONTEXT read-only for the caller, so row-level security
/// filters every tenant-owned table. A connection without context sees no tenant rows (fail closed).
/// </summary>
public sealed class SqlDbFactory(string connectionString) : IDbFactory
{
    public string ConnectionString => connectionString;

    public Task<DbConnection> OpenAsync(RequestContext ctx, CancellationToken ct = default)
    {
        if (ctx.Tenant is null)
            return ctx.IsPlatform ? OpenPlatformAsync(ct) : OpenGlobalAsync(ct);
        return OpenTenantAsync(ctx.Tenant.TenantId, ctx.IsPartner ? ctx.PartnerId ?? -1 : null, ct);
    }

    public Task<DbConnection> OpenTenantAsync(int tenantId, int? partnerId = null, CancellationToken ct = default) =>
        OpenWithAsync(ct, ("TenantId", tenantId), ("PartnerId", partnerId));

    public Task<DbConnection> OpenPlatformAsync(CancellationToken ct = default) => OpenWithAsync(ct, ("IsPlatform", true));

    public Task<DbConnection> OpenGlobalAsync(CancellationToken ct = default) => OpenWithAsync(ct);

    private async Task<DbConnection> OpenWithAsync(CancellationToken ct, params (string Key, object? Value)[] context)
    {
        var conn = new SqlConnection(connectionString);
        await conn.OpenAsync(ct);
        foreach (var (key, value) in context)
            if (value is not null)
                await conn.ExecuteAsync("EXEC sys.sp_set_session_context @key = @key, @value = @value, @read_only = 1;", new { key, value });
        return conn;
    }
}

public sealed class SystemClock : IClock { public DateTime UtcNow => DateTime.UtcNow; }
