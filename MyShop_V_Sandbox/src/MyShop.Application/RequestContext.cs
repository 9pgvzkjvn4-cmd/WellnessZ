using MyShop.Domain;

namespace MyShop.Application;

public sealed record TenantInfo(int TenantId, string Code, string Name, string Market, string Currency, string Languages, string Status, string TemplateCode);

/// <summary>Per-request caller identity, filled by the API from the token and the tenant resolver.</summary>
public sealed class RequestContext
{
    public TenantInfo? Tenant { get; set; }
    public int? UserId { get; set; }
    public string? Persona { get; set; }
    public string Actor { get; set; } = "anonymous";
    public HashSet<string> Roles { get; } = new(StringComparer.Ordinal);
    public HashSet<string> Amr { get; } = new(StringComparer.Ordinal);
    public int? PartnerId { get; set; }
    public DateTimeOffset? StepUpAt { get; set; }
    public bool PersonaSwitcher { get; set; }

    public bool IsPlatform => Roles.Any(r => r.StartsWith("platform.", StringComparison.Ordinal));
    public bool IsPartner => Roles.Any(r => r.StartsWith("partner.", StringComparison.Ordinal));
    public bool Has(string role) => Roles.Contains(role);
    public int TenantId => Tenant?.TenantId ?? throw new DomainException("tenant_required", "No tenant in this request.", 400);
    public int RequireUser() => UserId ?? throw new DomainException("auth_required", "Sign in first.", 401);
}

public static class TenantAccess
{
    /// <summary>Every service method that takes a tenant id calls this first (CLAUDE.md rule 2).</summary>
    public static void Ensure(RequestContext ctx, int tenantId)
    {
        if (ctx.Tenant is not null && ctx.Tenant.TenantId == tenantId) return;
        throw new DomainException("tenant_mismatch", "This resource belongs to another tenant.", 403);
    }

    /// <summary>Step-up: sensitive actions need a fresh second factor (within 5 minutes).</summary>
    public static void EnsureStepUp(RequestContext ctx, IClock clock)
    {
        if (ctx.StepUpAt is { } at && clock.UtcNow - at.UtcDateTime <= TimeSpan.FromMinutes(5)) return;
        throw new DomainException("step_up_required", "Re-verify with your authenticator code to continue.", 403);
    }
}
