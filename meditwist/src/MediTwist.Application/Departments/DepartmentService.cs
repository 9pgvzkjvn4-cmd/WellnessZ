using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MediTwist.Application.Abstractions;
using MediTwist.Application.Configuration;
using MediTwist.Application.Governance;
using MediTwist.Application.Knowledge;
using MediTwist.Application.Tenancy;
using MediTwist.Domain.Calculators;
using MediTwist.Domain.Common;
using MediTwist.Domain.Knowledge;
using MediTwist.Domain.Tenancy;

namespace MediTwist.Application.Departments;

public sealed record LastExport(DateTime CreatedUtc, string ContentHash, int PathwayCount);

public sealed record DepartmentHome(DepartmentRow Department, IReadOnlyList<string> Layout, IReadOnlyList<PathwayListItem> Pathways, IReadOnlyList<PathwayListItem> Recent,
    IReadOnlyList<CalculatorInfo> Calculators, string OnCallPhone, int GuidelineUpdates, int ApprovalsWaiting, LastExport? LastExport, IReadOnlyList<string> OfflinePathwayCodes);

public sealed record OfflinePackResponse(Guid ExportId, Guid DepartmentId, DateTime CreatedUtc, string ContentHash, string ContentJson);

public sealed record CalculateRequest(Dictionary<string, double> Inputs);

/// <summary>Department home tiles, calculators and the offline pack.</summary>
public sealed class DepartmentService(IDatabase db, ICurrentUser user, IAuditLog audit, IUsageRecorder usage, IClock clock)
{
    public async Task<DepartmentHome> HomeAsync(Guid departmentId)
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        var dept = await DepartmentAsync(s, departmentId);
        var ctx = await new ConfigurationService(db, user, audit).ContextAsync(s, departmentId, user.UserId);
        var layout = JsonSerializer.Deserialize<List<string>>(await ConfigurationService.ValueAsync(s, "home.layout", ctx)) ?? [];
        var calculatorCodes = JsonSerializer.Deserialize<List<string>>(await ConfigurationService.ValueAsync(s, "tools.calculators", ctx)) ?? [];
        var phone = JsonSerializer.Deserialize<string>(await ConfigurationService.ValueAsync(s, "escalation.onCallPhone", ctx)) ?? "";
        var offline = JsonSerializer.Deserialize<List<string>>(await ConfigurationService.ValueAsync(s, "offline.packs", ctx)) ?? [];
        var all = await KnowledgeService.ListAsync(s);
        var pathways = all.Where(p => p.SpecialtyCode == dept.SpecialtyCode).ToList();
        var recentIds = await s.L<Guid>("""
            SELECT TOP 5 PathwayId FROM (SELECT PathwayId, MAX(OccurredUtc) AS LastUtc FROM audit.UsageEvent
            WHERE EventType = 'ViewPathway' AND UserHash = @hash AND PathwayId IS NOT NULL GROUP BY PathwayId) x ORDER BY LastUtc DESC
            """, new { hash = usage.HashUser(user.UserId) });
        var recent = recentIds.Select(id => all.FirstOrDefault(p => p.PathwayId == id || p.UniversalPathwayId == id)).OfType<PathwayListItem>().ToList();
        var updates = user.IsInAnyRole(Roles.DepartmentLead, Roles.OrgSuperAdmin, Roles.SiteSuperAdmin) ? (await GovernanceService.UpdatesAsync(s)).Count : 0;
        var waiting = user.IsInRole(Roles.ClinicalApprover)
            ? await s.Scalar<int>("SELECT COUNT(*) FROM gov.ChangeRequest c WHERE c.Status = 'Submitted' AND c.AuthorUserId <> @u AND NOT EXISTS (SELECT 1 FROM gov.Approval a WHERE a.ChangeRequestId = c.ChangeRequestId AND a.ApproverUserId = @u)", new { u = user.UserId })
            : 0;
        var last = await s.First<LastExport>("SELECT TOP 1 CreatedUtc, ContentHash, PathwayCount FROM core.OfflinePackExport WHERE DepartmentId = @departmentId ORDER BY CreatedUtc DESC", new { departmentId });
        var calculators = Calculators.All.Where(c => calculatorCodes.Contains(c.Code)).ToList();
        return new DepartmentHome(dept, layout, pathways, recent, calculators, phone, updates, waiting, last,
            offline.Count > 0 ? offline : pathways.Select(p => p.Code).ToList());
    }

    public async Task<IReadOnlyList<CalculatorInfo>> CalculatorsAsync(Guid? departmentId)
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        var ctx = await new ConfigurationService(db, user, audit).ContextAsync(s, departmentId, user.UserId);
        var codes = JsonSerializer.Deserialize<List<string>>(await ConfigurationService.ValueAsync(s, "tools.calculators", ctx)) ?? [];
        return Calculators.All.Where(c => codes.Contains(c.Code)).ToList();
    }

    public static object Calculate(string code, CalculateRequest request)
    {
        var value = Calculators.Compute(code, request.Inputs);
        var info = Calculators.All.First(c => c.Code == code);
        return new { code, value, display = Math.Round(value, code == "bsa" ? 2 : 1), unit = info.ResultUnit, formula = info.Formula, label = "illustrative" };
    }

    /// <summary>
    /// Builds the department's offline pack: the pathways in offline.packs (or all of the
    /// department's pathways), filtered to the downloading user's sections, and the calculators.
    /// The SHA-256 of the exact content text is returned so the browser can check it before storing.
    /// </summary>
    public async Task<OfflinePackResponse> OfflinePackAsync(Guid departmentId)
    {
        var tenantId = user.RequireTenant();
        await using var s = await db.ForTenantAsync(tenantId, transactional: true);
        var dept = await DepartmentAsync(s, departmentId);
        var ctx = await new ConfigurationService(db, user, audit).ContextAsync(s, departmentId, user.UserId);
        var chosen = JsonSerializer.Deserialize<List<string>>(await ConfigurationService.ValueAsync(s, "offline.packs", ctx)) ?? [];
        var calculatorCodes = JsonSerializer.Deserialize<List<string>>(await ConfigurationService.ValueAsync(s, "tools.calculators", ctx)) ?? [];
        var phone = JsonSerializer.Deserialize<string>(await ConfigurationService.ValueAsync(s, "escalation.onCallPhone", ctx)) ?? "";
        var allowed = RoleViews.AllowedSections(user.Roles, await KnowledgeService.RoleRulesAsync(s));
        var items = (await KnowledgeService.ListAsync(s)).Where(p => p.SpecialtyCode == dept.SpecialtyCode && (chosen.Count == 0 || chosen.Contains(p.Code))).ToList();
        var pathways = new List<object>();
        foreach (var p in items)
        {
            var e = (await KnowledgeService.EffectiveAsync(s, p.PathwayId))!;
            var def = e.Definition.ForSections(allowed);
            pathways.Add(new { pathwayId = p.PathwayId, p.Code, def.Title, p.IsLocalVariation, versionNo = p.VersionNo, definition = def });
        }
        var created = clock.UtcNow;
        var content = new
        {
            department = new { dept.DepartmentId, dept.Name, dept.SpecialtyCode },
            createdUtc = created, onCallPhone = phone, sections = allowed,
            calculators = Calculators.All.Where(c => calculatorCodes.Contains(c.Code)), pathways,
            notice = "Illustrative content for demonstration only. Not for clinical use."
        };
        var json = JsonSerializer.Serialize(content, PackJson.Options);
        var hash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(json)));
        var exportId = Guid.NewGuid();
        await s.X("""
            INSERT core.OfflinePackExport (ExportId, TenantId, DepartmentId, UserHash, ContentHash, PathwayCount, CreatedUtc)
            VALUES (@exportId, @tenantId, @departmentId, @hash, @contentHash, @count, @created)
            """, new { exportId, tenantId, departmentId, hash = usage.HashUser(user.UserId), contentHash = hash, count = pathways.Count, created });
        await audit.WriteAsync(s, new AuditEntry("offline.export", "OfflinePackExport", exportId.ToString(), Details: new { department = dept.Name, contentHash = hash, pathways = pathways.Count }));
        await usage.RecordAsync(s, new UsageRecord("OfflineExport", departmentId));
        await s.CommitAsync();
        return new OfflinePackResponse(exportId, departmentId, created, hash, json);
    }

    private static async Task<DepartmentRow> DepartmentAsync(IDbScope s, Guid departmentId) =>
        (await TenancyService.DepartmentsAsync(s)).FirstOrDefault(d => d.DepartmentId == departmentId)
        ?? throw new NotFoundException("department.notFound", "Department not found.");
}
