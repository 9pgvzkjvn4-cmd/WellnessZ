using System.Text.Json;
using MediTwist.Application.Abstractions;
using MediTwist.Application.Tenancy;
using MediTwist.Domain.Common;
using MediTwist.Domain.Configuration;
using MediTwist.Domain.Tenancy;

namespace MediTwist.Application.Configuration;

public sealed record ConfigKeyRow
{
    public string KeyName { get; init; } = "";
    public string Description { get; init; } = "";
    public string ValueType { get; init; } = "";
    public byte MinLayer { get; init; }
    public byte MaxLayer { get; init; }
    public ConfigKeyDefinition ToDefinition() => new(KeyName, Description, ValueType, (ConfigLayer)MinLayer, (ConfigLayer)MaxLayer);
}

internal sealed record ConfigObjectRow
{
    public byte LayerId { get; init; }
    public string ScopeKey { get; init; } = "";
    public string ValueJson { get; init; } = "";
    public bool IsLocked { get; init; }
    public string ModifiedBy { get; init; } = "";
    public DateTime ValidFrom { get; init; }
    public DateTime ValidTo { get; init; }
}

/// <summary>Where a user stands for resolution: one scope key per layer.</summary>
public sealed record ConfigContext(string Country, Guid TenantId, Guid? SiteId, string? SpecialtyCode, Guid? DepartmentId, string? UserId)
{
    public string? ScopeFor(ConfigLayer layer) => layer switch
    {
        ConfigLayer.Universal => "*",
        ConfigLayer.Country => Country,
        ConfigLayer.Organisation => TenantId.ToString(),
        ConfigLayer.Site => SiteId?.ToString(),
        ConfigLayer.Specialty => SpecialtyCode,
        ConfigLayer.Department => DepartmentId?.ToString(),
        ConfigLayer.User => UserId,
        _ => null
    };
}

public sealed record LayerView(string Layer, int LayerId, string? ScopeKey, string? ValueJson, bool IsLocked, bool Allowed, bool IsSource, string? IgnoredReason, string? ModifiedBy);

public sealed record ResolvedView(string Key, string Description, string ValueType, string MinLayer, string MaxLayer, JsonElement Value, string SourceLayer,
    bool IsLocked, string? LockedAt, IReadOnlyList<LayerView> Layers, IReadOnlyList<IgnoredOverride> IgnoredOverrides);

public sealed record SetConfigRequest(string Key, string Layer, JsonElement Value, bool IsLocked = false, Guid? DepartmentId = null, Guid? SiteId = null, string? SpecialtyCode = null);

public sealed record ImpactRow(Guid DepartmentId, string Department, string Site, string Before, string After, bool Changes, string SourceAfter);

public sealed record PreviewResponse(ResolvedView TryIt, int SitesAffected, int DepartmentsAffected, int DepartmentsTotal, IReadOnlyList<ImpactRow> Impact, string? WouldBeRefusedBecause);

public sealed record HistoryRow(string ValueJson, bool IsLocked, string ModifiedBy, DateTime ValidFrom, DateTime? ValidTo, bool IsCurrent);

/// <summary>Seven-layer configuration: resolve, explain, preview impact, set and show history.</summary>
public sealed class ConfigurationService(IDatabase db, ICurrentUser user, IAuditLog audit)
{
    public async Task<IReadOnlyList<ConfigKeyRow>> KeysAsync()
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        return await s.L<ConfigKeyRow>("SELECT KeyName, Description, ValueType, MinLayer, MaxLayer FROM cfg.ConfigKey ORDER BY KeyName");
    }

    /// <summary>Context for the signed-in user, in the given department or their own.</summary>
    public async Task<ConfigContext> ContextAsync(IDbScope s, Guid? departmentId, string? userId)
    {
        var tenant = await s.One<TenantRow>($"SELECT {TenancyService.TenantColumns} FROM core.Tenant")
                     ?? throw new NotFoundException("tenant.notFound", "Tenant not found.");
        var me = userId is null ? null : await s.First<UserRow>("SELECT UserId, DisplayName, PersonaCode, SiteId, DepartmentId FROM core.AppUser WHERE UserId = @userId", new { userId });
        var deptId = departmentId ?? me?.DepartmentId;
        var dept = deptId is null ? null : await s.First<DepartmentRow>("SELECT DepartmentId, SiteId, SpecialtyCode, Name FROM core.Department WHERE DepartmentId = @deptId", new { deptId });
        if (deptId is not null && dept is null) throw new NotFoundException("department.notFound", "Department not found.");
        var siteId = dept?.SiteId ?? me?.SiteId ?? await s.Scalar<Guid?>("SELECT TOP 1 SiteId FROM core.Site ORDER BY Code");
        return new ConfigContext(tenant.CountryCode, tenant.TenantId, siteId, dept?.SpecialtyCode, dept?.DepartmentId, userId);
    }

    public async Task<IReadOnlyList<ResolvedView>> ResolveAllAsync(Guid? departmentId)
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        var ctx = await ContextAsync(s, departmentId, user.UserId);
        var keys = await s.L<ConfigKeyRow>("SELECT KeyName, Description, ValueType, MinLayer, MaxLayer FROM cfg.ConfigKey ORDER BY KeyName");
        var result = new List<ResolvedView>();
        foreach (var k in keys) result.Add(View(k, ConfigResolver.Resolve(k.ToDefinition(), await CandidatesAsync(s, k.KeyName, ctx)), ctx));
        return result;
    }

    public async Task<ResolvedView> ResolveAsync(string key, Guid? departmentId)
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        var ctx = await ContextAsync(s, departmentId, user.UserId);
        var k = await KeyAsync(s, key);
        return View(k, ConfigResolver.Resolve(k.ToDefinition(), await CandidatesAsync(s, key, ctx)), ctx);
    }

    /// <summary>Resolved value as JSON text for use by other services.</summary>
    public static async Task<string> ValueAsync(IDbScope s, string key, ConfigContext ctx)
    {
        var k = await KeyAsync(s, key);
        return ConfigResolver.Resolve(k.ToDefinition(), await CandidatesAsync(s, key, ctx)).ValueJson;
    }

    public async Task SetAsync(SetConfigRequest request)
    {
        var tenantId = user.RequireTenant();
        await using var s = await db.ForTenantAsync(tenantId, transactional: true);
        var (k, layer, ctx, scope) = await PrepareWriteAsync(s, request);
        var above = await CandidatesAsync(s, k.KeyName, ctx);
        ConfigResolver.EnsureWritable(k.ToDefinition(), layer, request.Value.GetRawText(), above);
        await UpsertAsync(s, tenantId, layer, scope, k.KeyName, request.Value.GetRawText(), request.IsLocked, user.UserId);
        await audit.WriteAsync(s, new AuditEntry("config.set", "ConfigObject", $"{k.KeyName}@{layer}:{scope}",
            Details: new { key = k.KeyName, layer = layer.ToString(), scope, value = request.Value, request.IsLocked }));
        await s.CommitAsync();
    }

    /// <summary>Writes one value. Used by SetAsync and by workspace provisioning (template config).</summary>
    public static Task UpsertAsync(IDbScope s, Guid tenantId, ConfigLayer layer, string scope, string key, string valueJson, bool isLocked, string modifiedBy) => s.X("""
        UPDATE cfg.ConfigObject SET ValueJson = @valueJson, IsLocked = @isLocked, ModifiedBy = @modifiedBy
        WHERE TenantId = @tenantId AND LayerId = @layer AND ScopeKey = @scope AND KeyName = @key;
        IF @@ROWCOUNT = 0
            INSERT cfg.ConfigObject (TenantId, LayerId, ScopeKey, KeyName, ValueJson, IsLocked, ModifiedBy)
            VALUES (@tenantId, @layer, @scope, @key, @valueJson, @isLocked, @modifiedBy);
        """, new { tenantId, layer = (byte)layer, scope, key, valueJson, isLocked, modifiedBy });

    /// <summary>
    /// "Try it" and impact preview: resolves the key as if the value were saved, without saving.
    /// Same authorisation as saving. Shows ignored overrides (for example below a lock) and how
    /// many sites and departments the change reaches.
    /// </summary>
    public async Task<PreviewResponse> PreviewAsync(SetConfigRequest request)
    {
        var tenantId = user.RequireTenant();
        await using var s = await db.ForTenantAsync(tenantId);
        var (k, layer, ctx, scope) = await PrepareWriteAsync(s, request);
        var def = k.ToDefinition();
        var candidate = new ConfigCandidate(layer, scope, request.Value.GetRawText(), request.IsLocked, user.UserId);

        string? refusal = null;
        try { ConfigResolver.EnsureWritable(def, layer, candidate.ValueJson, await CandidatesAsync(s, k.KeyName, ctx)); }
        catch (RuleViolationException ex) { refusal = ex.Message; }

        var tryIt = View(k, ConfigResolver.Resolve(def, Replace(await CandidatesAsync(s, k.KeyName, ctx), candidate)), ctx);

        var departments = await TenancyService.DepartmentsAsync(s);
        var sites = (await s.L<SiteRow>("SELECT SiteId, Code, Name FROM core.Site")).ToDictionary(x => x.SiteId, x => x.Name);
        var impact = new List<ImpactRow>();
        foreach (var d in departments)
        {
            var dctx = ctx with { SiteId = d.SiteId, SpecialtyCode = d.SpecialtyCode, DepartmentId = d.DepartmentId, UserId = null };
            var current = await CandidatesAsync(s, k.KeyName, dctx);
            var reaches = CandidateApplies(layer, scope, dctx);
            var before = ConfigResolver.Resolve(def, current);
            var after = reaches ? ConfigResolver.Resolve(def, Replace(current, candidate)) : before;
            impact.Add(new ImpactRow(d.DepartmentId, d.Name, sites.GetValueOrDefault(d.SiteId, "?"), before.ValueJson, after.ValueJson,
                before.ValueJson != after.ValueJson, after.SourceLayer.ToString()));
        }
        var changed = impact.Where(i => i.Changes).ToList();
        var siteCount = departments.Where(d => changed.Any(c => c.DepartmentId == d.DepartmentId)).Select(d => d.SiteId).Distinct().Count();
        return new PreviewResponse(tryIt, siteCount, changed.Count, departments.Count, impact, refusal);
    }

    public async Task<IReadOnlyList<HistoryRow>> HistoryAsync(string key, string layerName, Guid? departmentId, Guid? siteId, string? specialtyCode)
    {
        var tenantId = user.RequireTenant();
        await using var s = await db.ForTenantAsync(tenantId);
        var layer = ParseLayer(layerName);
        var ctx = await ContextAsync(s, departmentId, user.UserId);
        if (siteId is not null) ctx = ctx with { SiteId = siteId };
        if (specialtyCode is not null) ctx = ctx with { SpecialtyCode = specialtyCode };
        var scope = ctx.ScopeFor(layer) ?? throw new RuleViolationException("config.scope", $"No {layer} scope in this context.");
        var rows = await s.L<ConfigObjectRow>("""
            SELECT LayerId, ScopeKey, ValueJson, IsLocked, ModifiedBy, ValidFrom, ValidTo
            FROM cfg.ConfigObject FOR SYSTEM_TIME ALL
            WHERE KeyName = @key AND LayerId = @layer AND ScopeKey = @scope
            ORDER BY ValidFrom DESC
            """, new { key, layer = (byte)layer, scope });
        return rows.Select(r => new HistoryRow(r.ValueJson, r.IsLocked, r.ModifiedBy, r.ValidFrom,
            r.ValidTo.Year >= 9999 ? null : r.ValidTo, r.ValidTo.Year >= 9999)).ToList();
    }

    // ---- helpers ----

    private async Task<(ConfigKeyRow Key, ConfigLayer Layer, ConfigContext Ctx, string Scope)> PrepareWriteAsync(IDbScope s, SetConfigRequest r)
    {
        var k = await KeyAsync(s, r.Key);
        var layer = ParseLayer(r.Layer);
        var ctx = await ContextAsync(s, r.DepartmentId, user.UserId);
        if (r.SiteId is not null)
        {
            if (await s.Scalar<int>("SELECT COUNT(*) FROM core.Site WHERE SiteId = @id", new { id = r.SiteId }) == 0)
                throw new NotFoundException("site.notFound", "Site not found.");
            ctx = ctx with { SiteId = r.SiteId };
        }
        if (r.SpecialtyCode is not null) ctx = ctx with { SpecialtyCode = r.SpecialtyCode };

        // Who may write which layer.
        var allowed = layer switch
        {
            ConfigLayer.Organisation => user.IsInRole(Roles.OrgSuperAdmin),
            ConfigLayer.Site => user.IsInAnyRole(Roles.OrgSuperAdmin, Roles.SiteSuperAdmin),
            ConfigLayer.Specialty or ConfigLayer.Department => user.IsInAnyRole(Roles.OrgSuperAdmin, Roles.SiteSuperAdmin, Roles.DepartmentLead),
            ConfigLayer.User => true,
            _ => false
        };
        if (!allowed) throw new ForbiddenException("config.layerForbidden", $"Your role cannot set values at the {layer} layer.");
        if (r.IsLocked && !Roles.IsSuperAdmin(user.Roles)) throw new ForbiddenException("config.lockForbidden", "Only a superadmin can lock a value.");

        var scope = ctx.ScopeFor(layer) ?? throw new RuleViolationException("config.scope", $"Choose a {layer.ToString().ToLowerInvariant()} first.");
        return (k, layer, ctx, scope);
    }

    private static bool CandidateApplies(ConfigLayer layer, string scope, ConfigContext ctx) => ctx.ScopeFor(layer) == scope;

    private static List<ConfigCandidate> Replace(IEnumerable<ConfigCandidate> current, ConfigCandidate candidate) =>
        current.Where(c => c.Layer != candidate.Layer).Append(candidate).ToList();

    internal static async Task<ConfigKeyRow> KeyAsync(IDbScope s, string key) =>
        await s.First<ConfigKeyRow>("SELECT KeyName, Description, ValueType, MinLayer, MaxLayer FROM cfg.ConfigKey WHERE KeyName = @key", new { key })
        ?? throw new NotFoundException("config.keyNotFound", $"There is no configuration key {key}.");

    internal static async Task<List<ConfigCandidate>> CandidatesAsync(IDbScope s, string key, ConfigContext ctx)
    {
        var rows = await s.L<ConfigObjectRow>("""
            SELECT LayerId, ScopeKey, ValueJson, IsLocked, ModifiedBy, ValidFrom, ValidTo FROM cfg.ConfigObject
            WHERE KeyName = @key AND (
                  (LayerId = 1 AND ScopeKey = N'*') OR (LayerId = 2 AND ScopeKey = @country) OR (LayerId = 3 AND ScopeKey = @org)
               OR (LayerId = 4 AND ScopeKey = @site) OR (LayerId = 5 AND ScopeKey = @spec) OR (LayerId = 6 AND ScopeKey = @dept)
               OR (LayerId = 7 AND ScopeKey = @usr))
            """, new
        {
            key, country = ctx.Country, org = ctx.TenantId.ToString(), site = ctx.SiteId?.ToString() ?? "-",
            spec = ctx.SpecialtyCode ?? "-", dept = ctx.DepartmentId?.ToString() ?? "-", usr = ctx.UserId ?? "-"
        });
        return rows.Select(r => new ConfigCandidate((ConfigLayer)r.LayerId, r.ScopeKey, r.ValueJson, r.IsLocked, r.ModifiedBy, r.ValidFrom)).ToList();
    }

    private static ConfigLayer ParseLayer(string name) =>
        Enum.TryParse<ConfigLayer>(name, ignoreCase: true, out var l) && Enum.IsDefined(l) ? l
        : throw new RuleViolationException("config.layerName", $"Unknown layer {name}.");

    private static ResolvedView View(ConfigKeyRow k, ResolvedConfig r, ConfigContext ctx)
    {
        var def = k.ToDefinition();
        var layers = Enum.GetValues<ConfigLayer>().Select(layer =>
        {
            var c = r.Stack.FirstOrDefault(x => x.Layer == layer);
            var ignored = r.IgnoredOverrides.FirstOrDefault(i => i.Layer == layer);
            return new LayerView(layer.ToString(), (int)layer, ctx.ScopeFor(layer), c?.ValueJson, c?.IsLocked ?? false,
                def.AllowsLayer(layer), r.SourceLayer == layer, ignored?.Reason, c?.ModifiedBy);
        }).ToList();
        return new ResolvedView(k.KeyName, k.Description, k.ValueType, def.MinLayer.ToString(), def.MaxLayer.ToString(),
            JsonDocument.Parse(r.ValueJson).RootElement.Clone(), r.SourceLayer.ToString(), r.IsLocked, r.LockedAt?.ToString(), layers, r.IgnoredOverrides);
    }
}
