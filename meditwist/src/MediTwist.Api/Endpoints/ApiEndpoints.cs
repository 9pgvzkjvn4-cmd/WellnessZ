using MediTwist.Application.Configuration;
using MediTwist.Application.Departments;
using MediTwist.Application.Governance;
using MediTwist.Application.Insights;
using MediTwist.Application.Knowledge;
using MediTwist.Application.Setup;
using MediTwist.Application.Tenancy;

namespace MediTwist.Api.Endpoints;

public static class ApiEndpoints
{
    public static void MapMediTwistApi(this WebApplication app)
    {
        var api = app.MapGroup("/api").RequireAuthorization();

        // Who am I, where am I
        api.MapGet("/me", (TenancyService s) => s.GetMeAsync());
        api.MapGet("/sites", (TenancyService s) => s.GetSitesAsync());
        api.MapGet("/specialties", (TenancyService s) => s.GetSpecialtiesAsync());
        api.MapGet("/departments", (TenancyService s) => s.GetDepartmentsAsync());
        api.MapGet("/departments/{id:guid}/home", (Guid id, DepartmentService s) => s.HomeAsync(id));
        api.MapPost("/departments/{id:guid}/offline-pack", (Guid id, DepartmentService s) => s.OfflinePackAsync(id));

        // Knowledge
        api.MapGet("/search", (string q, string? lang, string? specialty, Guid? departmentId, KnowledgeService s) => s.SearchAsync(q, lang, specialty, departmentId));
        api.MapGet("/cards/{id:guid}", (Guid id, string? lang, KnowledgeService s) => s.GetCardAsync(id, lang));
        api.MapGet("/pathways", (string? specialty, KnowledgeService s) => s.ListAsync(specialty));
        api.MapGet("/pathways/{id:guid}", (Guid id, string? asRole, string? lang, Guid? departmentId, KnowledgeService s) => s.ViewAsync(id, asRole, lang, departmentId));
        api.MapPost("/pathways/{id:guid}/listen", async (Guid id, string? lang, Guid? departmentId, KnowledgeService s) =>
        { await s.RecordListenAsync(id, lang, departmentId); return Results.NoContent(); });
        api.MapGet("/pathways/{id:guid}/definition", (Guid id, KnowledgeService s) => s.DefinitionAsync(id));
        api.MapGet("/pathways/{id:guid}/versions", (Guid id, KnowledgeService s) => s.VersionsAsync(id));
        api.MapGet("/pathways/{id:guid}/versions/{versionNo:int}", (Guid id, int versionNo, KnowledgeService s) => s.VersionDefinitionAsync(id, versionNo));
        api.MapGet("/pathways/{id:guid}/compare", (Guid id, KnowledgeService s) => s.CompareAsync(id));
        api.MapPost("/pathways/{id:guid}/versions/{versionNo:int}/restore", (Guid id, int versionNo, RestoreRequest r, GovernanceService s) => s.RestoreAsync(id, versionNo, r));

        // Governance
        api.MapPost("/changes/classify", (ClassifyRequest r, GovernanceService s) => s.ClassifyAsync(r));
        api.MapPost("/changes", (CreateChangeRequest r, GovernanceService s) => s.CreateAsync(r));
        api.MapGet("/changes", (string? status, GovernanceService s) => s.ListAsync(status));
        api.MapGet("/changes/{id:guid}", (Guid id, GovernanceService s) => s.GetAsync(id));
        api.MapPost("/changes/{id:guid}/submit", (Guid id, GovernanceService s) => s.SubmitAsync(id));
        api.MapPost("/changes/{id:guid}/decision", (Guid id, DecisionRequest r, GovernanceService s) => s.DecideAsync(id, r));
        api.MapPost("/changes/{id:guid}/publish", (Guid id, PublishRequest r, GovernanceService s) => s.PublishAsync(id, r));
        api.MapGet("/updates", (GovernanceService s) => s.UpdatesAsync());
        api.MapPost("/updates/{localPathwayId:guid}/merge", (Guid localPathwayId, GovernanceService s) => s.ProposeMergeAsync(localPathwayId));

        // Configuration
        api.MapGet("/config/keys", (ConfigurationService s) => s.KeysAsync());
        api.MapGet("/config", (Guid? departmentId, ConfigurationService s) => s.ResolveAllAsync(departmentId));
        api.MapGet("/config/{key}", (string key, Guid? departmentId, ConfigurationService s) => s.ResolveAsync(key, departmentId));
        api.MapPut("/config", async (SetConfigRequest r, ConfigurationService s) => { await s.SetAsync(r); return Results.NoContent(); });
        api.MapPost("/config/preview", (SetConfigRequest r, ConfigurationService s) => s.PreviewAsync(r));
        api.MapGet("/config/{key}/history", (string key, string layer, Guid? departmentId, Guid? siteId, string? specialty, ConfigurationService s) =>
            s.HistoryAsync(key, layer, departmentId, siteId, specialty));

        // Setup wizard
        var setup = api.MapGroup("/setup");
        setup.MapGet("", (SetupWizardService s) => s.StatusAsync());
        setup.MapPost("/tier", async (TierRequest r, SetupWizardService s) => { await s.TierAsync(r); return Results.NoContent(); });
        setup.MapPost("/identity", async (IdentityRequest r, SetupWizardService s) => { await s.IdentityAsync(r); return Results.NoContent(); });
        setup.MapPost("/specialties", async (SpecialtiesRequest r, SetupWizardService s) => { await s.SpecialtiesAsync(r); return Results.NoContent(); });
        setup.MapGet("/packs", (SetupWizardService s) => s.KnowledgeDownloadsAsync());
        setup.MapPost("/packs/{packId:guid}/install", (Guid packId, SetupWizardService s) => s.InstallPackAsync(packId));
        setup.MapPost("/governance", async (GovernanceRequest r, SetupWizardService s) => { await s.GovernanceAsync(r); return Results.NoContent(); });
        setup.MapPost("/training", async (TrainingRequest r, SetupWizardService s) => { await s.TrainingAsync(r); return Results.NoContent(); });
        setup.MapGet("/checks", (SetupWizardService s) => s.ChecksAsync());
        setup.MapPost("/publish", (SetupWizardService s) => s.PublishAsync());
        setup.MapGet("/overlays/formulary", (SetupWizardService s) => s.FormularyAsync());
        setup.MapPost("/overlays/formulary/preview", (FormularyUpload r, SetupWizardService s) => s.PreviewFormularyAsync(r));
        setup.MapPost("/overlays/formulary", (FormularyUpload r, SetupWizardService s) => s.SaveFormularyAsync(r));
        setup.MapPost("/overlays/contacts", async (ContactsRequest r, SetupWizardService s) => { await s.SaveContactsAsync(r); return Results.NoContent(); });

        // Tools
        api.MapGet("/calculators", (Guid? departmentId, DepartmentService s) => s.CalculatorsAsync(departmentId));
        api.MapPost("/calculators/{code}", (string code, CalculateRequest r) => Results.Ok(DepartmentService.Calculate(code, r)));

        // Insights and audit
        var insights = api.MapGroup("/insights");
        insights.MapGet("/content-gaps", (InsightsService s) => s.ContentGapsAsync());
        insights.MapGet("/top-searches", (InsightsService s) => s.TopSearchesAsync());
        insights.MapGet("/pathway-use", (InsightsService s) => s.PathwayUseAsync());
        insights.MapGet("/local-vs-universal", (InsightsService s) => s.LocalVersusUniversalAsync());
        insights.MapGet("/review-due", (InsightsService s) => s.ReviewDueAsync());
        api.MapGet("/audit", (string? action, string? entityType, DateTime? from, DateTime? to, InsightsService s) => s.AuditAsync(new AuditFilter(action, entityType, from, to)));
        api.MapGet("/audit.csv", async (string? action, string? entityType, DateTime? from, DateTime? to, InsightsService s) =>
            Results.File(System.Text.Encoding.UTF8.GetBytes(await s.AuditCsvAsync(new AuditFilter(action, entityType, from, to))), "text/csv", "audit.csv"));
    }
}
