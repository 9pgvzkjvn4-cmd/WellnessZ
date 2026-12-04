using System.Data;
using System.Data.Common;
using System.Text.Json;
using Dapper;

namespace MyShop.Application;

public static class Audit
{
    /// <summary>Every state change writes an audit entry (hash-chained, append-only).</summary>
    public static Task WriteAsync(DbConnection conn, DbTransaction? tx, RequestContext ctx, string action, string entity, object? entityId, object? data = null) =>
        WriteAsync(conn, tx, ctx.Tenant?.TenantId, ctx.Actor, action, entity, entityId, data);

    public static Task WriteAsync(DbConnection conn, DbTransaction? tx, int? tenantId, string actor, string action, string entity, object? entityId, object? data = null) =>
        conn.ExecuteAsync("audit.usp_Append", new
        {
            TenantId = tenantId, Actor = actor, Action = action, Entity = entity, EntityId = entityId?.ToString(),
            Data = data is null ? null : JsonSerializer.Serialize(data, JsonSerializerOptions.Web),
        }, tx, commandType: CommandType.StoredProcedure);
}
