using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Dapper;
using MediTwist.Application.Abstractions;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;

namespace MediTwist.Infrastructure;

public sealed class AuditLog(ICurrentUser user, ITraceContext trace) : IAuditLog
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public Task WriteAsync(IDbScope scope, AuditEntry entry)
    {
        var tenantId = scope.TenantId ?? throw new InvalidOperationException("Audit events are written in a tenant scope.");
        var details = entry.Details is null ? null : JsonSerializer.Serialize(entry.Details, Json);
        if (details is { Length: > 2000 }) details = details[..1997] + "...";
        return scope.Connection.ExecuteAsync("""
            INSERT audit.AuditEvent (TenantId, ActorUserId, ActorRole, Action, EntityType, EntityId, Outcome, DetailsJson, TraceId)
            VALUES (@tenantId, @actor, @role, @Action, @EntityType, @EntityId, @Outcome, @details, @traceId)
            """, new
        {
            tenantId, actor = user.UserId, role = user.PrimaryRole(), entry.Action, entry.EntityType, entry.EntityId, entry.Outcome,
            details, traceId = trace.TraceId
        }, scope.Transaction);
    }
}

/// <summary>Usage rows carry HMAC-SHA256(user id) with a key from configuration, never the user id.</summary>
public sealed class UsageRecorder(ICurrentUser user, IConfiguration configuration, IClock clock) : IUsageRecorder
{
    private readonly byte[] key = Encoding.UTF8.GetBytes(configuration["Insights:UserHashKey"] is { Length: >= 32 } k ? k
        : throw new InvalidOperationException("Insights:UserHashKey must be at least 32 characters."));

    public byte[] HashUser(string userId) => HMACSHA256.HashData(key, Encoding.UTF8.GetBytes(userId));

    public Task RecordAsync(IDbScope scope, UsageRecord record) =>
        Insert(scope, scope.TenantId ?? throw new InvalidOperationException("Usage is recorded in a tenant scope."), clock.UtcNow, user.UserId, user.PrimaryRole(), record, false);

    public Task RecordSampleAsync(IDbScope scope, Guid tenantId, DateTime occurredUtc, string userId, string roleCode, UsageRecord record) =>
        Insert(scope, tenantId, occurredUtc, userId, roleCode, record, true);

    private Task Insert(IDbScope scope, Guid tenantId, DateTime at, string userId, string role, UsageRecord r, bool sample) =>
        scope.Connection.ExecuteAsync("""
            INSERT audit.UsageEvent (TenantId, OccurredUtc, EventType, UserHash, RoleCode, DepartmentId, PathwayId, CardId, Query, ResultCount, LanguageCode, IsSample)
            VALUES (@tenantId, @at, @EventType, @hash, @role, @DepartmentId, @PathwayId, @CardId, @query, @ResultCount, @LanguageCode, @sample)
            """, new
        {
            tenantId, at, r.EventType, hash = HashUser(userId), role, r.DepartmentId, r.PathwayId, r.CardId,
            query = r.Query is { Length: > 200 } q ? q[..200] : r.Query, r.ResultCount, r.LanguageCode, sample
        }, scope.Transaction);
}

public sealed class HmacDecisionSigner(IConfiguration configuration) : IDecisionSigner
{
    private readonly byte[] key = Encoding.UTF8.GetBytes(configuration["Governance:DecisionSigningKey"] is { Length: >= 32 } k ? k
        : throw new InvalidOperationException("Governance:DecisionSigningKey must be at least 32 characters."));

    public string Sign(string payload) => Convert.ToHexStringLower(HMACSHA256.HashData(key, Encoding.UTF8.GetBytes(payload)));
}

public sealed class HttpTraceContext(IHttpContextAccessor http) : ITraceContext
{
    public string? TraceId => System.Diagnostics.Activity.Current?.TraceId.ToString() ?? http.HttpContext?.TraceIdentifier;
}

/// <summary>Packs are read only from the configured offline folder; the file name may not contain a path.</summary>
public sealed class FilePackSource(IConfiguration configuration) : IPackSource
{
    private readonly string folder = Path.GetFullPath(configuration["Packs:OfflineFolder"] ?? "content/packs/signed");

    public string PublisherPublicKeyPem
    {
        get
        {
            var inline = configuration["Packs:PublisherPublicKeyPem"];
            if (!string.IsNullOrWhiteSpace(inline)) return inline;
            var file = configuration["Packs:PublisherPublicKeyFile"] ?? Path.Combine(folder, "publisher-public.pem");
            return File.ReadAllText(file);
        }
    }

    public async Task<byte[]> ReadAsync(string fileName, CancellationToken ct = default)
    {
        if (fileName != Path.GetFileName(fileName) || fileName.Contains("..", StringComparison.Ordinal))
            throw new UnauthorizedAccessException("Pack file names may not contain a path.");
        var full = Path.GetFullPath(Path.Combine(folder, fileName));
        if (!full.StartsWith(folder + Path.DirectorySeparatorChar, StringComparison.Ordinal))
            throw new UnauthorizedAccessException("Pack file outside the offline folder.");
        return await File.ReadAllBytesAsync(full, ct);
    }
}
