using System.Text.Json;
using System.Text.Json.Nodes;
using MediTwist.Application.Abstractions;
using MediTwist.Application.Configuration;
using MediTwist.Application.Knowledge;
using MediTwist.Application.Tenancy;
using MediTwist.Domain.Common;
using MediTwist.Domain.Configuration;
using MediTwist.Domain.Formulary;
using MediTwist.Domain.Tenancy;

namespace MediTwist.Application.Setup;

public sealed record SetupStep(int Number, string Code, string Title, bool Done, string? CompletedUtc, string? Detail);

public sealed record SetupStatus(string TenantStatus, string TenantName, string? Tier, DateTime StartedUtc, DateTime? CompletedUtc, IReadOnlyList<SetupStep> Steps, int? MinutesTaken);

public sealed record GoLiveCheck(string Code, string Title, bool Passed, string Detail);

public sealed record IdentityRequest(string Mode, string? Issuer, string? ClientId);
public sealed record TierRequest(string Tier);
public sealed record SpecialtiesRequest(IReadOnlyList<string> Specialties, IReadOnlyList<string>? Languages, Guid? SiteId);
public sealed record GovernanceRequest(int RequiredApprovals, int ReviewCycleMonths);
public sealed record TrainingRequest(bool Completed);
public sealed record FormularyUpload(string ContentBase64);
public sealed record ContactsRequest(string OnCallPhone, Guid? SiteId);

public sealed record FormularyItemView(string GenericName, string BrandName, string Form, bool Restricted);
public sealed record FormularyPreview(int Lines, IReadOnlyList<FormularyItemView> Added, IReadOnlyList<object> Changed, IReadOnlyList<FormularyItemView> Removed, int Unchanged);

/// <summary>
/// The eight go-live steps: 1 tenant, 2 tier, 3 identity, 4 specialties and languages, 5 local
/// overlays (formulary, on-call contacts), 6 knowledge packs, 7 governance, 8 training and go-live.
/// </summary>
public sealed class SetupWizardService(IDatabase db, ICurrentUser user, IAuditLog audit, KnowledgeImporter importer, IClock clock)
{
    public static readonly (string Code, string Title)[] StepList =
    [
        ("tenant", "Create the organisation"), ("tier", "Choose the service tier"), ("identity", "Connect identity"),
        ("specialties", "Choose specialties and languages"), ("overlays", "Add local overlays"), ("packs", "Install knowledge packs"),
        ("governance", "Set governance"), ("training", "Training and go-live")
    ];

    private void RequireAdmin() => user.RequireAnyRole(Roles.OrgSuperAdmin, Roles.SiteSuperAdmin);

    public async Task<SetupStatus> StatusAsync()
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        var tenant = (await s.One<TenantRow>($"SELECT {TenancyService.TenantColumns} FROM core.Tenant"))!;
        var session = await s.First<(DateTime StartedUtc, string StepsJson, DateTime? CompletedUtc)>("SELECT StartedUtc, StepsJson, CompletedUtc FROM core.SetupSession");
        var steps = JsonNode.Parse(session.StepsJson ?? "{}")!.AsObject();
        var list = StepList.Select((st, i) =>
        {
            var node = steps[st.Code];
            var done = node is not null && node.GetValueKind() != JsonValueKind.False;
            string? detail = st.Code == "tier" ? tenant.Tier : st.Code == "tenant" ? tenant.Name : node is JsonObject o ? o["detail"]?.GetValue<string>() : null;
            string? when = node is JsonObject o2 ? o2["utc"]?.GetValue<string>() : null;
            return new SetupStep(i + 1, st.Code, st.Title, done, when, detail);
        }).ToList();
        int? minutes = session.CompletedUtc is { } c ? (int)Math.Max(1, Math.Round((c - session.StartedUtc).TotalMinutes)) : null;
        return new SetupStatus(tenant.Status, tenant.Name, tenant.Tier, session.StartedUtc, session.CompletedUtc, list, minutes);
    }

    public async Task TierAsync(TierRequest r)
    {
        RequireAdmin();
        if (r.Tier is not ("Essential" or "Standard" or "Enterprise")) throw new RuleViolationException("setup.tier", "Tier must be Essential, Standard or Enterprise.");
        await using var s = await Begin();
        await s.X("UPDATE core.Tenant SET Tier = @Tier", r);
        await MarkAsync(s, "tier", r.Tier);
        await audit.WriteAsync(s, new AuditEntry("setup.tier", "Tenant", s.TenantId.ToString(), Details: r));
        await s.CommitAsync();
    }

    public async Task IdentityAsync(IdentityRequest r)
    {
        RequireAdmin();
        if (r.Mode is not ("sandbox-access-codes" or "oidc"))
            throw new RuleViolationException("setup.identity", "Choose sandbox access codes or an OpenID Connect provider.");
        if (r.Mode == "oidc" && (string.IsNullOrWhiteSpace(r.Issuer) || !Uri.TryCreate(r.Issuer, UriKind.Absolute, out var u) || u.Scheme != "https" || string.IsNullOrWhiteSpace(r.ClientId)))
            throw new RuleViolationException("setup.identity", "An OpenID Connect provider needs an https issuer address and a client id.");
        await using var s = await Begin();
        var detail = r.Mode == "oidc" ? $"OpenID Connect: {r.Issuer}" : "Sandbox access codes (demo)";
        await MarkAsync(s, "identity", detail);
        await audit.WriteAsync(s, new AuditEntry("setup.identity", "Tenant", s.TenantId.ToString(), Details: new { r.Mode, r.Issuer, r.ClientId }));
        await s.CommitAsync();
    }

    public async Task SpecialtiesAsync(SpecialtiesRequest r)
    {
        RequireAdmin();
        if (r.Specialties.Count == 0) throw new RuleViolationException("setup.specialties", "Choose at least one specialty.");
        await using var s = await Begin();
        var tenantId = s.TenantId!.Value;
        var siteId = r.SiteId ?? await s.Scalar<Guid?>("SELECT TOP 1 SiteId FROM core.Site ORDER BY Code") ?? throw new RuleViolationException("setup.site", "The tenant has no site.");
        var known = (await s.L<(string Code, string Name)>("SELECT SpecialtyCode, Name FROM core.Specialty")).ToDictionary(x => x.Code, x => x.Name);
        foreach (var code in r.Specialties.Distinct())
        {
            if (!known.TryGetValue(code, out var name)) throw new RuleViolationException("setup.specialty", $"Unknown specialty {code}.");
            await s.X("""
                IF NOT EXISTS (SELECT 1 FROM core.Department WHERE SiteId = @siteId AND SpecialtyCode = @code)
                INSERT core.Department (DepartmentId, TenantId, SiteId, SpecialtyCode, Name) VALUES (NEWID(), @tenantId, @siteId, @code, @name)
                """, new { siteId, code, tenantId, name });
        }
        if (r.Languages is { Count: > 0 } langs)
        {
            var json = JsonSerializer.Serialize(langs.Distinct());
            ConfigValueValidator.Validate(new ConfigKeyDefinition("locale.enabledLanguages", "", "stringList", ConfigLayer.Country, ConfigLayer.Site), json);
            await ConfigurationService.UpsertAsync(s, tenantId, ConfigLayer.Organisation, tenantId.ToString(), "locale.enabledLanguages", json, false, user.UserId);
        }
        await MarkAsync(s, "specialties", $"{string.Join(", ", r.Specialties)}; languages {string.Join(", ", r.Languages ?? ["en"])}");
        await audit.WriteAsync(s, new AuditEntry("setup.specialties", "Tenant", tenantId.ToString(), Details: r));
        await s.CommitAsync();
    }

    public async Task<IReadOnlyList<CatalogueRow>> KnowledgeDownloadsAsync()
    {
        RequireAdmin();
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        return await s.L<CatalogueRow>(KnowledgeImporter.CatalogueSelect + " ORDER BY p.PackCode, p.VersionSort");
    }

    public async Task<ImportResult> InstallPackAsync(Guid packId)
    {
        RequireAdmin();
        var tenantId = user.RequireTenant();
        var result = await importer.InstallAsync(tenantId, packId);
        await using var s = await Begin();
        await MarkAsync(s, "packs", await PacksDetailAsync(s));
        await s.CommitAsync();
        return result;
    }

    public async Task GovernanceAsync(GovernanceRequest r)
    {
        RequireAdmin();
        if (r.RequiredApprovals is < 1 or > 5) throw new RuleViolationException("setup.governance", "Required approvals must be between 1 and 5.");
        if (r.ReviewCycleMonths is < 1 or > 60) throw new RuleViolationException("setup.governance", "The review cycle must be between 1 and 60 months.");
        await using var s = await Begin();
        await s.X("""
            UPDATE gov.GovernanceRule SET RequiredApprovals = @RequiredApprovals, ReviewCycleMonths = @ReviewCycleMonths, ModifiedUtc = SYSUTCDATETIME(), ModifiedBy = @by;
            IF @@ROWCOUNT = 0 INSERT gov.GovernanceRule (TenantId, RequiredApprovals, ReviewCycleMonths, ModifiedBy) VALUES (@tenantId, @RequiredApprovals, @ReviewCycleMonths, @by);
            """, new { r.RequiredApprovals, r.ReviewCycleMonths, by = user.UserId, tenantId = s.TenantId });
        await MarkAsync(s, "governance", $"{r.RequiredApprovals} approvers; review every {r.ReviewCycleMonths} months");
        await audit.WriteAsync(s, new AuditEntry("setup.governance", "GovernanceRule", s.TenantId.ToString(), Details: r));
        await s.CommitAsync();
    }

    public async Task TrainingAsync(TrainingRequest r)
    {
        RequireAdmin();
        await using var s = await Begin();
        await MarkAsync(s, "training", r.Completed ? "Guided tour completed; staff training planned" : null, r.Completed);
        await audit.WriteAsync(s, new AuditEntry("setup.training", "Tenant", s.TenantId.ToString(), Details: r));
        await s.CommitAsync();
    }

    public async Task<IReadOnlyList<GoLiveCheck>> ChecksAsync()
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        return await ChecksAsync(s);
    }

    private static async Task<List<GoLiveCheck>> ChecksAsync(IDbScope s)
    {
        var steps = JsonNode.Parse(await s.Scalar<string>("SELECT StepsJson FROM core.SetupSession") ?? "{}")!.AsObject();
        var departments = await s.L<string>("SELECT DISTINCT SpecialtyCode FROM core.Department");
        var packs = await s.L<string>("SELECT PackCode FROM core.TenantPack");
        var catalogueSpecialties = await s.L<(string Pack, string Specialty)>("SELECT DISTINCT PackCode, SpecialtyCode FROM kb.KnowledgePack");
        var covered = departments.Where(d => catalogueSpecialties.Any(c => c.Specialty == d && packs.Contains(c.Pack))).ToList();
        var missing = departments.Except(covered).ToList();
        var rule = await s.Scalar<byte?>("SELECT RequiredApprovals FROM gov.GovernanceRule");
        bool Done(string code) => steps[code] is JsonNode n && n.GetValueKind() != JsonValueKind.False;
        return
        [
            new("identity", "Identity is connected", Done("identity"), Done("identity") ? "Sign-in method recorded" : "Connect an identity provider (step 3)"),
            new("specialties", "At least one specialty is chosen", departments.Count > 0, departments.Count > 0 ? string.Join(", ", departments) : "Choose specialties (step 4)"),
            new("packs", "Every specialty has a signed knowledge pack", departments.Count > 0 && missing.Count == 0,
                missing.Count == 0 ? $"{packs.Count} pack(s) installed and verified" : $"No pack installed for {string.Join(", ", missing)}"),
            new("governance", "Governance requires at least two approvers", rule >= 2, rule is null ? "Set governance (step 7)" : $"{rule} approvals required"),
            new("training", "Training is planned", Done("training"), Done("training") ? "Recorded" : "Confirm training (step 8)")
        ];
    }

    public async Task<SetupStatus> PublishAsync()
    {
        RequireAdmin();
        await using var s = await Begin();
        var failed = (await ChecksAsync(s)).Where(c => !c.Passed).ToList();
        if (failed.Count > 0) throw new RuleViolationException("setup.checks", "Go-live checks not passed: " + string.Join("; ", failed.Select(f => f.Title)));
        var status = await s.Scalar<string>("SELECT Status FROM core.Tenant");
        if (status != "Live")
        {
            TenantRules.EnsureTransition(Enum.Parse<TenantStatus>(status!), TenantStatus.Live);
            await s.X("UPDATE core.Tenant SET Status = 'Live', LiveUtc = SYSUTCDATETIME()");
        }
        await s.X("UPDATE core.SetupSession SET CompletedUtc = COALESCE(CompletedUtc, @now)", new { now = clock.UtcNow });
        await MarkAsync(s, "published", "Live");
        await audit.WriteAsync(s, new AuditEntry("setup.publish", "Tenant", s.TenantId.ToString(), Details: new { status = "Live" }));
        await s.CommitAsync();
        return await StatusAsync();
    }

    // ---- local overlays ----

    public async Task<FormularyPreview> PreviewFormularyAsync(FormularyUpload upload)
    {
        RequireAdmin();
        var lines = FormularyCsv.Parse(Decode(upload));
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        return ToPreview(lines, FormularyCsv.Diff(await CurrentFormularyAsync(s), lines));
    }

    public async Task<FormularyPreview> SaveFormularyAsync(FormularyUpload upload)
    {
        RequireAdmin();
        var lines = FormularyCsv.Parse(Decode(upload));
        await using var s = await Begin();
        var diff = FormularyCsv.Diff(await CurrentFormularyAsync(s), lines);
        foreach (var a in diff.Added)
            await s.X("INSERT core.FormularyItem (FormularyItemId, TenantId, GenericName, BrandName, Form, Restricted, UploadedBy) VALUES (NEWID(), @t, @GenericName, @BrandName, @Form, @Restricted, @by)",
                new { t = s.TenantId, a.GenericName, a.BrandName, a.Form, a.Restricted, by = user.UserId });
        foreach (var (_, after) in diff.Changed)
            await s.X("UPDATE core.FormularyItem SET Restricted = @Restricted, UploadedUtc = SYSUTCDATETIME(), UploadedBy = @by WHERE IsActive = 1 AND GenericName = @GenericName AND BrandName = @BrandName AND Form = @Form",
                new { after.Restricted, by = user.UserId, after.GenericName, after.BrandName, after.Form });
        foreach (var r in diff.Removed)
            await s.X("UPDATE core.FormularyItem SET IsActive = 0, RemovedUtc = SYSUTCDATETIME() WHERE IsActive = 1 AND GenericName = @GenericName AND BrandName = @BrandName AND Form = @Form", r);
        await MarkAsync(s, "overlays", $"Formulary: {lines.Count} lines");
        await audit.WriteAsync(s, new AuditEntry("setup.formulary", "FormularyItem", null, Details: new { added = diff.Added.Count, changed = diff.Changed.Count, removed = diff.Removed.Count }));
        await s.CommitAsync();
        return ToPreview(lines, diff);
    }

    public async Task SaveContactsAsync(ContactsRequest r)
    {
        RequireAdmin();
        await using var s = await Begin();
        var siteId = r.SiteId ?? await s.Scalar<Guid?>("SELECT TOP 1 SiteId FROM core.Site ORDER BY Code") ?? throw new RuleViolationException("setup.site", "The tenant has no site.");
        var json = JsonSerializer.Serialize(r.OnCallPhone.Trim());
        var key = new ConfigKeyDefinition("escalation.onCallPhone", "", "phone", ConfigLayer.Site, ConfigLayer.Department);
        ConfigValueValidator.Validate(key, json);
        await ConfigurationService.UpsertAsync(s, s.TenantId!.Value, ConfigLayer.Site, siteId.ToString(), key.Key, json, false, user.UserId);
        await MarkAsync(s, "overlays", "On-call contact set");
        await audit.WriteAsync(s, new AuditEntry("config.set", "ConfigObject", $"escalation.onCallPhone@Site:{siteId}", Details: new { value = r.OnCallPhone }));
        await s.CommitAsync();
    }

    public async Task<IReadOnlyList<FormularyItemView>> FormularyAsync()
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        return (await CurrentFormularyAsync(s)).Select(l => new FormularyItemView(l.GenericName, l.BrandName, l.Form, l.Restricted)).ToList();
    }

    // ---- helpers ----

    private Task<IDbScope> Begin() => db.ForTenantAsync(user.RequireTenant(), transactional: true);

    private static async Task<List<FormularyLine>> CurrentFormularyAsync(IDbScope s) =>
        (await s.L<FormularyLine>("SELECT GenericName, BrandName, Form, Restricted FROM core.FormularyItem WHERE IsActive = 1 ORDER BY GenericName, BrandName")).ToList();

    private static byte[] Decode(FormularyUpload upload)
    {
        if (upload.ContentBase64.Length > FormularyCsv.MaxBytes * 4 / 3 + 8) throw new RuleViolationException("formulary.size", "The file is larger than 1 MB.");
        try { return Convert.FromBase64String(upload.ContentBase64); }
        catch (FormatException) { throw new RuleViolationException("formulary.encoding", "The upload could not be read."); }
    }

    private static FormularyPreview ToPreview(IReadOnlyList<FormularyLine> lines, FormularyDiff d) => new(lines.Count,
        d.Added.Select(V).ToList(), d.Changed.Select(c => (object)new { before = V(c.Before), after = V(c.After) }).ToList(), d.Removed.Select(V).ToList(), d.Unchanged);

    private static FormularyItemView V(FormularyLine l) => new(l.GenericName, l.BrandName, l.Form, l.Restricted);

    private static async Task<string> PacksDetailAsync(IDbScope s) =>
        string.Join(", ", (await s.L<(string Code, string Version)>("SELECT PackCode, Version FROM core.TenantPack ORDER BY PackCode")).Select(p => $"{p.Code} {p.Version}"));

    private async Task MarkAsync(IDbScope s, string step, string? detail, bool done = true)
    {
        var json = await s.Scalar<string>("SELECT StepsJson FROM core.SetupSession") ?? "{}";
        var node = JsonNode.Parse(json)!.AsObject();
        node[step] = done ? new JsonObject { ["utc"] = clock.UtcNow.ToString("O"), ["detail"] = detail } : false;
        await s.X("UPDATE core.SetupSession SET StepsJson = @json", new { json = node.ToJsonString() });
    }
}
