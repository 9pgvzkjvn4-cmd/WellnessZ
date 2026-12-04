using System.Text;
using MediTwist.Application.Abstractions;
using MediTwist.Domain.Insights;
using MediTwist.Domain.Tenancy;

namespace MediTwist.Application.Insights;

public sealed record CountItem(string Label, long Count, string? Extra = null);

public sealed record Chart(string Title, bool IsSample, IReadOnlyList<CountItem> Items);

public sealed record AuditRow
{
    public long AuditEventId { get; init; }
    public DateTime OccurredUtc { get; init; }
    public string ActorUserId { get; init; } = "";
    public string? ActorRole { get; init; }
    public string Action { get; init; } = "";
    public string EntityType { get; init; } = "";
    public string? EntityId { get; init; }
    public string Outcome { get; init; } = "";
    public string? DetailsJson { get; init; }
    public string? TraceId { get; init; }
}

public sealed record AuditFilter(string? Action, string? EntityType, DateTime? From, DateTime? To);

/// <summary>
/// Insights over the usage columnstore and the audit ledger. Content insights: superadmins and
/// department leads. Audit: superadmins only.
/// </summary>
public sealed class InsightsService(IDatabase db, ICurrentUser user)
{
    private void RequireInsights() => user.RequireAnyRole(Roles.OrgSuperAdmin, Roles.SiteSuperAdmin, Roles.DepartmentLead);
    private void RequireAudit() => user.RequireAnyRole(Roles.OrgSuperAdmin, Roles.SiteSuperAdmin);

    private async Task<(IDbScope Scope, bool Sample)> OpenAsync()
    {
        var s = await db.ForTenantAsync(user.RequireTenant());
        var sample = await s.Scalar<int>("SELECT COUNT(*) FROM audit.UsageEvent WHERE IsSample = 1") > 0;
        return (s, sample);
    }

    public async Task<Chart> ContentGapsAsync()
    {
        RequireInsights();
        var (s, sample) = await OpenAsync();
        await using var _ = s;
        var rows = await s.L<CountItem>("SELECT TOP 15 Query AS Label, Searches AS Count, CONVERT(varchar(16), LastSearchedUtc, 120) AS Extra FROM audit.vw_SearchesWithoutAnswer ORDER BY Searches DESC, Query");
        return new Chart("Searches with no answer", sample, rows);
    }

    public async Task<Chart> TopSearchesAsync()
    {
        RequireInsights();
        var (s, sample) = await OpenAsync();
        await using var _ = s;
        var rows = await s.L<CountItem>("""
            SELECT TOP 10 LOWER(Query) AS Label, COUNT_BIG(*) AS Count, CASE WHEN MAX(ResultCount) > 0 THEN 'answered' ELSE 'no answer' END AS Extra
            FROM audit.UsageEvent WHERE EventType = 'Search' AND Query IS NOT NULL GROUP BY LOWER(Query) ORDER BY COUNT_BIG(*) DESC, LOWER(Query)
            """);
        return new Chart("Most searched", sample, rows);
    }

    public async Task<Chart> PathwayUseAsync()
    {
        RequireInsights();
        var (s, sample) = await OpenAsync();
        await using var _ = s;
        var rows = await s.L<CountItem>("""
            SELECT COALESCE(d.Name, 'No department') AS Label, SUM(a.Views) AS Count, CAST(COUNT(DISTINCT a.PathwayId) AS varchar(10)) + ' pathways' AS Extra
            FROM audit.vw_PathwayAdoption a LEFT JOIN core.Department d ON d.DepartmentId = a.DepartmentId
            GROUP BY COALESCE(d.Name, 'No department') ORDER BY SUM(a.Views) DESC
            """);
        return new Chart("Pathway use by department", sample, rows);
    }

    public async Task<Chart> LocalVersusUniversalAsync()
    {
        RequireInsights();
        var (s, sample) = await OpenAsync();
        await using var _ = s;
        var rows = await s.L<CountItem>("""
            SELECT CASE WHEN p.TenantId IS NULL THEN 'Universal' ELSE 'Local variation' END AS Label, SUM(a.Views) AS Count,
                   CAST(COUNT(DISTINCT a.PathwayId) AS varchar(10)) + ' pathways' AS Extra
            FROM audit.vw_PathwayAdoption a JOIN kb.Pathway p ON p.PathwayId = a.PathwayId
            GROUP BY CASE WHEN p.TenantId IS NULL THEN 'Universal' ELSE 'Local variation' END
            """);
        return new Chart("Local versus universal use", sample, rows);
    }

    public async Task<Chart> ReviewDueAsync()
    {
        RequireInsights();
        var (s, sample) = await OpenAsync();
        await using var _ = s;
        var rows = await s.L<CountItem>("""
            SELECT TOP 20 c.Title AS Label, CAST(DATEDIFF(day, CAST(SYSUTCDATETIME() AS date), c.ReviewDue) AS bigint) AS Count, CONVERT(varchar(10), c.ReviewDue, 120) AS Extra
            FROM kb.EvidenceCard c JOIN core.TenantPack tp ON tp.PackCode = c.PackCode AND c.PackVersionSort <= tp.VersionSort
            WHERE c.ReviewDue <= DATEADD(day, 120, CAST(SYSUTCDATETIME() AS date)) ORDER BY c.ReviewDue, c.Title
            """);
        return new Chart("Content due for review (days left)", false, rows);
    }

    public async Task<IReadOnlyList<AuditRow>> AuditAsync(AuditFilter f)
    {
        RequireAudit();
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        return await s.L<AuditRow>("""
            SELECT TOP 500 AuditEventId, OccurredUtc, ActorUserId, ActorRole, Action, EntityType, EntityId, Outcome, DetailsJson, TraceId
            FROM audit.AuditEvent
            WHERE (@Action IS NULL OR Action LIKE @Action + '%') AND (@EntityType IS NULL OR EntityType = @EntityType)
              AND (@From IS NULL OR OccurredUtc >= @From) AND (@To IS NULL OR OccurredUtc < DATEADD(day, 1, @To))
            ORDER BY AuditEventId DESC
            """, new { Action = Clean(f.Action), EntityType = Clean(f.EntityType), f.From, f.To });
    }

    public async Task<string> AuditCsvAsync(AuditFilter f)
    {
        var rows = await AuditAsync(f);
        var sb = new StringBuilder();
        sb.AppendLine(CsvCellGuard.Row(["id", "occurredUtc", "actor", "role", "action", "entityType", "entityId", "outcome", "details", "traceId"]));
        foreach (var r in rows)
            sb.AppendLine(CsvCellGuard.Row([r.AuditEventId.ToString(), r.OccurredUtc.ToString("O"), r.ActorUserId, r.ActorRole, r.Action, r.EntityType, r.EntityId, r.Outcome, r.DetailsJson, r.TraceId]));
        return sb.ToString();
    }

    private static string? Clean(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim().Replace("%", "").Replace("[", "").Replace("_", "[_]");
}
