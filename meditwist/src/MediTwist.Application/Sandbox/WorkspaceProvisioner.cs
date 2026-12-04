using System.Text.Json;
using MediTwist.Application.Abstractions;
using MediTwist.Application.Configuration;
using MediTwist.Application.Governance;
using MediTwist.Application.Knowledge;
using MediTwist.Application.Setup;
using MediTwist.Application.Tenancy;
using MediTwist.Domain.Common;
using MediTwist.Domain.Configuration;
using MediTwist.Domain.Insights;
using MediTwist.Domain.Sandbox;
using MediTwist.Domain.Tenancy;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace MediTwist.Application.Sandbox;

/// <summary>
/// Builds a tenant from a template by calling the same services a real superadmin uses, in order,
/// under provisioning identities: TenantService.CreateAsync, the setup wizard steps, configuration
/// and governance. A provisioned workspace is exactly what a superadmin would have produced.
/// </summary>
public sealed class WorkspaceProvisioner(IServiceProvider services, IDatabase db, IOptions<SandboxOptions> options, IUsageRecorder usage, IClock clock)
{
    private readonly SandboxOptions opt = options.Value;

    public async Task<WorkspaceTemplate> LoadTemplateAsync(string code)
    {
        AccessCode.EnsureWorkspaceCode(code.Replace("-", ""));
        var path = Path.Combine(opt.TemplatesFolder, code + ".json");
        if (!File.Exists(path)) throw new RuleViolationException("template.unknown", $"There is no template {code}.");
        return JsonSerializer.Deserialize<WorkspaceTemplate>(await File.ReadAllTextAsync(path), WorkspaceManifest.Json)
               ?? throw new RuleViolationException("template.invalid", $"Template {code} is empty.");
    }

    public async Task<Guid> ProvisionAsync(WorkspaceSpec spec, int generation)
    {
        var template = await LoadTemplateAsync(spec.Template);
        var platform = new ProvisioningIdentity("sbx:platform:provisioner", "Workspace provisioning", null, [Roles.PlatformAdmin], spec.Code, Personas.PlatformCode);

        Guid tenantId, siteId;
        using (CurrentUserAccessor.Impersonate(platform))
        using (var scope = services.CreateScope())
        {
            (tenantId, siteId) = await scope.ServiceProvider.GetRequiredService<TenancyService>().CreateAsync(new CreateTenantRequest(
                generation == 0 ? spec.Code : $"{spec.Code}-r{generation}", spec.Branding.DisplayName, spec.Country, spec.TimeZone, template.Tier,
                template.Site.Code, template.Site.Name));
        }

        await CreatePersonasAsync(tenantId, spec.Code, siteId);

        var superadmin = ProvisioningIdentity.ForPersona(tenantId, spec.Code, "superadmin");
        using (CurrentUserAccessor.Impersonate(superadmin))
        using (var scope = services.CreateScope())
        {
            var sp = scope.ServiceProvider;
            var config = sp.GetRequiredService<ConfigurationService>();
            var wizard = sp.GetRequiredService<SetupWizardService>();
            Task Org(string key, object value) => config.SetAsync(new SetConfigRequest(key, "Organisation", JsonSerializer.SerializeToElement(value)));
            await Org("branding.displayName", spec.Branding.DisplayName);
            await Org("branding.logoText", spec.Branding.LogoText ?? Initials(spec.Branding.DisplayName));
            await Org("branding.primaryColour", ColourContrast.SafePrimary(spec.Branding.PrimaryColour));
            await Org("locale.enabledLanguages", spec.Languages.Count > 0 ? spec.Languages : ["en"]);

            if (template.Wizard == "publish")
            {
                await wizard.IdentityAsync(new IdentityRequest("sandbox-access-codes", null, null));
                await wizard.SpecialtiesAsync(new SpecialtiesRequest(template.Specialties, spec.Languages, siteId));
                await AssignDepartmentsAsync(tenantId, spec.Code);
                foreach (var c in template.Config.Where(c => c.Key == "escalation.onCallPhone" && c.Layer == "Site"))
                    await wizard.SaveContactsAsync(new ContactsRequest(c.Value.GetString()!, siteId));
                if (template.FormularySample is { } sample)
                {
                    var bytes = await File.ReadAllBytesAsync(Path.Combine(opt.SamplesFolder, sample));
                    await wizard.SaveFormularyAsync(new FormularyUpload(Convert.ToBase64String(bytes)));
                }
                var catalogue = await wizard.KnowledgeDownloadsAsync();
                foreach (var p in template.Packs)
                {
                    var parts = p.Split('@');
                    var row = catalogue.Where(c => c.PackCode == parts[0] && (parts.Length == 1 || c.Version == parts[1])).OrderBy(c => c.VersionSort).FirstOrDefault()
                              ?? throw new RuleViolationException("template.pack", $"Pack {p} is not in the catalogue.");
                    await wizard.InstallPackAsync(row.PackId);
                }
                await wizard.GovernanceAsync(new GovernanceRequest(template.Governance.RequiredApprovals, template.Governance.ReviewCycleMonths));
                foreach (var c in template.Config.Where(c => !(c.Key == "escalation.onCallPhone" && c.Layer == "Site")))
                {
                    Guid? dept = c.Specialty is null ? null : await DepartmentFor(tenantId, c.Specialty);
                    await config.SetAsync(new SetConfigRequest(c.Key, c.Layer, c.Value, c.IsLocked, dept, siteId, c.Specialty));
                }
                await wizard.TrainingAsync(new TrainingRequest(true));
                await wizard.PublishAsync();
            }
        }

        if (template.Wizard == "publish" && template.Scenario is { } scenario)
            await RunScenarioAsync(tenantId, spec.Code, scenario);
        return tenantId;
    }

    private async Task RunScenarioAsync(Guid tenantId, string ws, TemplateScenario scenario)
    {
        async Task<T> As<T>(string persona, Func<GovernanceService, Task<T>> action)
        {
            using var _ = CurrentUserAccessor.Impersonate(ProvisioningIdentity.ForPersona(tenantId, ws, persona));
            using var scope = services.CreateScope();
            return await action(scope.ServiceProvider.GetRequiredService<GovernanceService>());
        }
        async Task<Guid> PathwayId(string code)
        {
            await using var s = await db.ForTenantAsync(tenantId);
            var list = await KnowledgeService.ListAsync(s);
            return list.FirstOrDefault(p => p.Code == code)?.PathwayId ?? throw new RuleViolationException("scenario.pathway", $"Pathway {code} is not installed.");
        }

        if (scenario.LocalVariationOf is { } local && scenario.LocalChanges is { Count: > 0 } changes)
        {
            var id = await PathwayId(local);
            var change = await As("lead", g => g.CreateAsync(new CreateChangeRequest(id, changes, scenario.LocalRationale, $"Local adaptation of {local}", Submit: true)));
            for (var i = 1; i <= change.RequiredApprovals; i++)
                await As($"approver{i}", g => g.DecideAsync(change.ChangeRequestId, new DecisionRequest(true, "Agreed for local use (sample).")));
            await As("lead", g => g.PublishAsync(change.ChangeRequestId, new PublishRequest(DateOnly.FromDateTime(clock.UtcNow.AddDays(-14)))));
        }
        if (scenario.PendingChangeOn is { } pending && scenario.PendingChanges is { Count: > 0 } pendingChanges)
        {
            var id = await PathwayId(pending);
            await As("lead", g => g.CreateAsync(new CreateChangeRequest(id, pendingChanges, null, $"Shorter review interval for {pending}", Submit: true)));
        }
        if (scenario.SampleUsageDays > 0) await SeedUsageAsync(tenantId, ws, scenario.SampleUsageDays);
    }

    /// <summary>SandboxUsageSeeder: deterministic sample usage through the usage recorder, labelled sample.</summary>
    public async Task SeedUsageAsync(Guid tenantId, string ws, int days)
    {
        var queries = File.Exists(opt.DemoQueriesFile) ? DemoQueries.Parse(await File.ReadAllTextAsync(opt.DemoQueriesFile)) : new DemoQueries(new Dictionary<string, IReadOnlyList<string>>(), new Dictionary<string, IReadOnlyList<string>>());
        await using var s = await db.ForTenantAsync(tenantId, transactional: true);
        var departments = await TenancyService.DepartmentsAsync(s);
        var pathways = await KnowledgeService.ListAsync(s);
        var sampleDepts = departments.Select(d => new SampleDepartment(d.DepartmentId, d.SpecialtyCode,
            pathways.Where(p => p.SpecialtyCode == d.SpecialtyCode).Select(p => p.PathwayId).ToList(),
            queries.MustReturn.GetValueOrDefault(d.SpecialtyCode) ?? [])).ToList();
        var unanswered = queries.MustReturnNothing.Where(k => departments.Any(d => d.SpecialtyCode == k.Key)).SelectMany(k => k.Value).ToList();
        var events = SampleUsage.Generate(ws, DateOnly.FromDateTime(clock.UtcNow.AddDays(-1)), days, sampleDepts, unanswered);
        foreach (var e in events)
            await usage.RecordSampleAsync(s, tenantId, e.OccurredUtc, Personas.UserId(ws, e.PersonaCode), e.RoleCode,
                new UsageRecord(e.EventType, e.DepartmentId, e.PathwayId, null, e.Query, e.ResultCount, e.LanguageCode));
        await s.CommitAsync();
    }

    private async Task CreatePersonasAsync(Guid tenantId, string ws, Guid siteId)
    {
        await using var s = await db.ForTenantAsync(tenantId, transactional: true);
        foreach (var p in Personas.All)
        {
            var userId = Personas.UserId(ws, p.Code);
            await s.X("INSERT core.AppUser (TenantId, UserId, DisplayName, PersonaCode, SiteId) VALUES (@tenantId, @userId, @DisplayName, @Code, @siteId)",
                new { tenantId, userId, p.DisplayName, p.Code, siteId });
            foreach (var role in p.Roles)
                await s.X("INSERT core.UserRole (TenantId, UserId, RoleCode) VALUES (@tenantId, @userId, @role)", new { tenantId, userId, role });
        }
        using (CurrentUserAccessor.Impersonate(new ProvisioningIdentity("sbx:platform:provisioner", "Workspace provisioning", tenantId, [Roles.PlatformAdmin], ws, Personas.PlatformCode)))
            await services.GetRequiredService<IAuditLog>().WriteAsync(s, new AuditEntry("users.provision", "AppUser", null, Details: new { personas = Personas.All.Select(p => p.Code) }));
        await s.CommitAsync();
    }

    /// <summary>Clinical personas work in cardiology when the workspace has it, otherwise in the first department.</summary>
    private async Task AssignDepartmentsAsync(Guid tenantId, string ws)
    {
        await using var s = await db.ForTenantAsync(tenantId, transactional: true);
        var departments = await TenancyService.DepartmentsAsync(s);
        var home = departments.FirstOrDefault(d => d.SpecialtyCode == "CARDIOLOGY") ?? departments.FirstOrDefault();
        if (home is null) return;
        await s.X("UPDATE core.AppUser SET DepartmentId = @dept WHERE PersonaCode <> 'superadmin'", new { dept = home.DepartmentId });
        await s.CommitAsync();
    }

    private async Task<Guid?> DepartmentFor(Guid tenantId, string specialty)
    {
        await using var s = await db.ForTenantAsync(tenantId);
        return await s.Scalar<Guid?>("SELECT TOP 1 DepartmentId FROM core.Department WHERE SpecialtyCode = @specialty", new { specialty });
    }

    private static string Initials(string name) =>
        new string(name.Split(' ', StringSplitOptions.RemoveEmptyEntries).Take(2).Select(w => char.ToUpperInvariant(w[0])).ToArray());
}
