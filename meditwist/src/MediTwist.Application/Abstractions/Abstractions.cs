using System.Data.Common;
using MediTwist.Domain.Common;
using MediTwist.Domain.Tenancy;

namespace MediTwist.Application.Abstractions;

/// <summary>The signed-in user, from the session cookie (or a provisioning identity).</summary>
public interface ICurrentUser
{
    bool IsAuthenticated { get; }
    string UserId { get; }
    string DisplayName { get; }
    Guid? TenantId { get; }
    IReadOnlyList<string> Roles { get; }
    string? PersonaCode { get; }
    string? WorkspaceCode { get; }
    bool IsInRole(string role);
    bool IsInAnyRole(params string[] roles) => roles.Any(IsInRole);
}

public static class CurrentUserExtensions
{
    public static Guid RequireTenant(this ICurrentUser user) =>
        user.TenantId ?? throw new ForbiddenException("tenant.none", "This action needs a workspace (tenant).");

    public static void RequireAnyRole(this ICurrentUser user, params string[] roles)
    {
        if (!roles.Any(user.IsInRole))
            throw new ForbiddenException("role.forbidden", $"This action needs one of the roles: {string.Join(", ", roles)}.");
    }

    public static string PrimaryRole(this ICurrentUser user) =>
        Roles.All.FirstOrDefault(user.IsInRole) ?? "None";
}

/// <summary>
/// A connection (and optional transaction) whose session context carries the tenant, set
/// read-only, so row-level security applies to every statement.
/// </summary>
public interface IDbScope : IAsyncDisposable
{
    DbConnection Connection { get; }
    DbTransaction? Transaction { get; }
    Guid? TenantId { get; }
    Task CommitAsync();
}

public interface IDatabase
{
    /// <summary>Connection scoped to one tenant. contentPublisher allows writing universal rows (pack import only).</summary>
    Task<IDbScope> ForTenantAsync(Guid tenantId, bool transactional = false, bool contentPublisher = false, CancellationToken ct = default);

    /// <summary>Connection with no tenant: reads universal rows and the sandbox schema only.</summary>
    Task<IDbScope> ForSandboxAsync(bool transactional = false, CancellationToken ct = default);
}

public sealed record AuditEntry(string Action, string EntityType, string? EntityId, string Outcome = "Success", object? Details = null);

/// <summary>Every state change writes an audit event to the append-only ledger.</summary>
public interface IAuditLog
{
    Task WriteAsync(IDbScope scope, AuditEntry entry);
}

public sealed record UsageRecord(string EventType, Guid? DepartmentId = null, Guid? PathwayId = null, Guid? CardId = null,
    string? Query = null, int? ResultCount = null, string? LanguageCode = null);

/// <summary>Records usage with a keyed hash of the user, never the user id.</summary>
public interface IUsageRecorder
{
    Task RecordAsync(IDbScope scope, UsageRecord record);
    Task RecordSampleAsync(IDbScope scope, Guid tenantId, DateTime occurredUtc, string userId, string roleCode, UsageRecord record);
    byte[] HashUser(string userId);
}

public interface IClock { DateTime UtcNow { get; } }

public sealed class SystemClock : IClock { public DateTime UtcNow => DateTime.UtcNow; }

/// <summary>Reads signed pack files from the offline folder and gives the publisher public key.</summary>
public interface IPackSource
{
    Task<byte[]> ReadAsync(string fileName, CancellationToken ct = default);
    string PublisherPublicKeyPem { get; }
}

public interface ITraceContext { string? TraceId { get; } }

/// <summary>Signs approval decisions so each decision can be shown with its signature.</summary>
public interface IDecisionSigner { string Sign(string payload); }
