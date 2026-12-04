using MediTwist.Application.Abstractions;
using MediTwist.Domain.Common;
using MediTwist.Domain.Tenancy;

namespace MediTwist.Application.Tenancy;

public sealed record TenantRow
{
    public Guid TenantId { get; init; }
    public string Code { get; init; } = "";
    public string Name { get; init; } = "";
    public string Status { get; init; } = "";
    public string? Tier { get; init; }
    public string CountryCode { get; init; } = "";
    public string TimeZone { get; init; } = "";
    public DateTime CreatedUtc { get; init; }
    public DateTime? LiveUtc { get; init; }
}

public sealed record SiteRow { public Guid SiteId { get; init; } public string Code { get; init; } = ""; public string Name { get; init; } = ""; }

public sealed record DepartmentRow
{
    public Guid DepartmentId { get; init; }
    public Guid SiteId { get; init; }
    public string SpecialtyCode { get; init; } = "";
    public string Name { get; init; } = "";
    public string SpecialtyName { get; init; } = "";
}

public sealed record UserRow
{
    public string UserId { get; init; } = "";
    public string DisplayName { get; init; } = "";
    public string? PersonaCode { get; init; }
    public Guid? SiteId { get; init; }
    public Guid? DepartmentId { get; init; }
}

public sealed record MeResponse(string UserId, string DisplayName, IReadOnlyList<string> Roles, string? PersonaCode, string? WorkspaceCode,
    TenantRow? Tenant, DepartmentRow? Department, IReadOnlyList<DepartmentRow> Departments);

public sealed record CreateTenantRequest(string Code, string Name, string CountryCode, string TimeZone, string? Tier, string SiteCode = "MAIN", string SiteName = "Main campus");

/// <summary>Tenants, sites, departments and the signed-in user's own details.</summary>
public sealed class TenancyService(IDatabase db, ICurrentUser user, IAuditLog audit)
{
    public const string TenantColumns = "TenantId, Code, Name, Status, Tier, CountryCode, TimeZone, CreatedUtc, LiveUtc";

    public async Task<MeResponse> GetMeAsync()
    {
        if (user.TenantId is not { } tenantId)
            return new MeResponse(user.UserId, user.DisplayName, user.Roles, user.PersonaCode, user.WorkspaceCode, null, null, []);
        await using var s = await db.ForTenantAsync(tenantId);
        var tenant = await s.One<TenantRow>($"SELECT {TenantColumns} FROM core.Tenant");
        var departments = await DepartmentsAsync(s);
        var me = await s.First<UserRow>("SELECT UserId, DisplayName, PersonaCode, SiteId, DepartmentId FROM core.AppUser WHERE UserId = @u", new { u = user.UserId });
        var dept = departments.FirstOrDefault(d => d.DepartmentId == me?.DepartmentId) ?? departments.FirstOrDefault();
        return new MeResponse(user.UserId, user.DisplayName, user.Roles, user.PersonaCode, user.WorkspaceCode, tenant, dept, departments);
    }

    public static Task<List<DepartmentRow>> DepartmentsAsync(IDbScope s) => s.L<DepartmentRow>("""
        SELECT d.DepartmentId, d.SiteId, d.SpecialtyCode, d.Name, sp.Name AS SpecialtyName
        FROM core.Department d JOIN core.Specialty sp ON sp.SpecialtyCode = d.SpecialtyCode
        ORDER BY d.Name
        """);

    public sealed record SpecialtyRow { public string SpecialtyCode { get; init; } = ""; public string Name { get; init; } = ""; }

    /// <summary>The specialty catalogue (reference data, the same for every tenant).</summary>
    public async Task<IReadOnlyList<SpecialtyRow>> GetSpecialtiesAsync()
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        return await s.L<SpecialtyRow>("SELECT SpecialtyCode, Name FROM core.Specialty ORDER BY Name");
    }

    public async Task<IReadOnlyList<SiteRow>> GetSitesAsync()
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        return await s.L<SiteRow>("SELECT SiteId, Code, Name FROM core.Site ORDER BY Name");
    }

    public async Task<IReadOnlyList<DepartmentRow>> GetDepartmentsAsync()
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        return await DepartmentsAsync(s);
    }

    /// <summary>TenantService.CreateAsync: a Draft tenant with its first site. Platform administrators only.</summary>
    public async Task<(Guid TenantId, Guid SiteId)> CreateAsync(CreateTenantRequest request)
    {
        user.RequireAnyRole(Roles.PlatformAdmin);
        if (string.IsNullOrWhiteSpace(request.Name) || request.CountryCode.Length != 2)
            throw new RuleViolationException("tenant.invalid", "A tenant needs a name and a two-letter country code.");
        if (request.Tier is not null and not ("Essential" or "Standard" or "Enterprise"))
            throw new RuleViolationException("tenant.tier", "Tier must be Essential, Standard or Enterprise.");
        var tenantId = Guid.NewGuid();
        var siteId = Guid.NewGuid();
        await using var s = await db.ForTenantAsync(tenantId, transactional: true);
        await s.X("""
            INSERT core.Tenant (TenantId, Code, Name, Status, Tier, CountryCode, TimeZone) VALUES (@tenantId, @Code, @Name, 'Draft', @Tier, @CountryCode, @TimeZone);
            INSERT core.Site (SiteId, TenantId, Code, Name) VALUES (@siteId, @tenantId, @SiteCode, @SiteName);
            INSERT core.SetupSession (TenantId, StepsJson) VALUES (@tenantId, @steps);
            """, new { tenantId, siteId, request.Code, request.Name, request.Tier, CountryCode = request.CountryCode.ToUpperInvariant(), request.TimeZone, request.SiteCode, request.SiteName,
                       steps = request.Tier is null ? "{\"tenant\":true}" : "{\"tenant\":true,\"tier\":true}" });
        await audit.WriteAsync(s, new AuditEntry("tenant.create", "Tenant", tenantId.ToString(), Details: new { request.Code, request.Name, request.CountryCode, request.Tier }));
        await s.CommitAsync();
        return (tenantId, siteId);
    }

    /// <summary>Marks a tenant Suspended. It stays in the database (nothing is deleted) and becomes unreachable.</summary>
    public async Task SuspendAsync(Guid tenantId, string reason)
    {
        user.RequireAnyRole(Roles.PlatformAdmin);
        await using var s = await db.ForTenantAsync(tenantId, transactional: true);
        var status = await s.Scalar<string>("SELECT Status FROM core.Tenant");
        if (status is null) throw new NotFoundException("tenant.notFound", "Tenant not found.");
        if (status == "Suspended") return;
        TenantRules.EnsureTransition(Enum.Parse<TenantStatus>(status), TenantStatus.Suspended);
        await s.X("UPDATE core.Tenant SET Status = 'Suspended', SuspendedUtc = SYSUTCDATETIME()");
        await audit.WriteAsync(s, new AuditEntry("tenant.suspend", "Tenant", tenantId.ToString(), Details: new { reason }));
        await s.CommitAsync();
    }
}
