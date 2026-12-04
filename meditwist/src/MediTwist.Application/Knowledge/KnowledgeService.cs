using System.Data;
using Dapper;
using MediTwist.Application.Abstractions;
using MediTwist.Domain.Common;
using MediTwist.Domain.Knowledge;
using MediTwist.Domain.Tenancy;

namespace MediTwist.Application.Knowledge;

public sealed record SearchResult
{
    public Guid CardId { get; init; }
    public string SpecialtyCode { get; init; } = "";
    public string PackCode { get; init; } = "";
    public string Title { get; init; } = "";
    public string Statement { get; init; } = "";
    public string PlainLanguage { get; init; } = "";
    public byte Grade { get; init; }
    public string Strength { get; init; } = "";
    public string SourceCode { get; init; } = "";
    public string SourceReference { get; init; } = "";
    public DateTime ReviewDue { get; init; }
    public string LanguageCode { get; init; } = "";
    public bool IsMachineDraft { get; init; }
}

public sealed record SearchResponse(string Query, string LanguageCode, IReadOnlyList<SearchResult> Results);

public sealed record PathwayRow
{
    public Guid PathwayId { get; init; }
    public Guid? TenantId { get; init; }
    public string Code { get; init; } = "";
    public string Title { get; init; } = "";
    public string SpecialtyCode { get; init; } = "";
    public string? PackCode { get; init; }
    public Guid? BasePathwayId { get; init; }
    public bool IsLocalVariation { get; init; }
}

public sealed record VersionRow
{
    public Guid PathwayId { get; init; }
    public int VersionNo { get; init; }
    public string DefinitionJson { get; init; } = "";
    public string? PackVersion { get; init; }
    public int? PackVersionSort { get; init; }
    public DateTime PublishedUtc { get; init; }
    public DateTime EffectiveFrom { get; init; }
    public string PublishedBy { get; init; } = "";
    public Guid? ChangeRequestId { get; init; }
    public int? BaseUniversalVersion { get; init; }
}

/// <summary>A pathway as the tenant sees it now: local variation if there is one, otherwise universal.</summary>
public sealed record EffectivePathway(PathwayRow Pathway, VersionRow Current, PathwayRow? Universal, int? UniversalVersionNo)
{
    public PathwayDefinition Definition => PathwayDefinition.FromJson(Current.DefinitionJson);
}

public sealed record PathwayListItem(Guid PathwayId, Guid UniversalPathwayId, string Code, string Title, string SpecialtyCode, string? PackCode,
    bool IsLocalVariation, int VersionNo, int? UniversalVersionNo, bool HasGuidelineUpdate, DateTime EffectiveFrom);

public sealed record ViewSection(string Section, IReadOnlyList<PathwayField> Fields);

public sealed record PathwayView(Guid PathwayId, Guid UniversalPathwayId, string Code, string Title, string SpecialtyCode, bool IsLocalVariation,
    int VersionNo, DateTime EffectiveFrom, string? SourceReference, string LanguageCode, IReadOnlyList<string> ViewedAsRoles, IReadOnlyList<string> AllowedSections,
    IReadOnlyList<ViewSection> Sections, bool IsPreview);

public sealed record CompareField(string Path, string Label, string Section, string? UniversalValue, string? LocalValue, bool Differs, bool IsLocked, string? Unit);

public sealed record CompareResponse(Guid LocalPathwayId, Guid UniversalPathwayId, int LocalVersionNo, int? UniversalVersionNo, int? BasedOnUniversalVersion, IReadOnlyList<CompareField> Fields);

public sealed record VersionListItem(int VersionNo, DateTime EffectiveFrom, DateTime PublishedUtc, string PublishedBy, string? PackVersion, int? BaseUniversalVersion, Guid? ChangeRequestId, bool IsCurrent);

/// <summary>Search, cards, pathways, role views, versions and comparison with universal.</summary>
public sealed class KnowledgeService(IDatabase db, ICurrentUser user, IUsageRecorder usage)
{
    public async Task<SearchResponse> SearchAsync(string query, string? language, string? specialty, Guid? departmentId)
    {
        var tenantId = user.RequireTenant();
        var lang = language is "hi" or "ar" ? language : "en";
        var q = (query ?? "").Trim();
        if (q.Length > 200) q = q[..200];
        await using var s = await db.ForTenantAsync(tenantId);
        var results = (await s.Connection.QueryAsync<SearchResult>("kb.usp_SearchEvidence",
            new { Query = q, LanguageCode = lang, SpecialtyCode = string.IsNullOrWhiteSpace(specialty) ? null : specialty, Top = 25 },
            s.Transaction, commandType: CommandType.StoredProcedure)).AsList();
        if (q.Length >= 2)
            await usage.RecordAsync(s, new UsageRecord("Search", departmentId, Query: q.ToLowerInvariant(), ResultCount: results.Count, LanguageCode: lang));
        return new SearchResponse(q, lang, results);
    }

    public async Task<SearchResult> GetCardAsync(Guid cardId, string? language)
    {
        var tenantId = user.RequireTenant();
        var lang = language is "hi" or "ar" ? language : "en";
        await using var s = await db.ForTenantAsync(tenantId);
        var card = await s.First<SearchResult>("""
            SELECT c.CardId, c.SpecialtyCode, c.PackCode, COALESCE(t.Title, c.Title) AS Title, COALESCE(t.Statement, c.Statement) AS Statement,
                   COALESCE(t.PlainLanguage, c.PlainLanguage) AS PlainLanguage, c.Grade, c.Strength, c.SourceCode, c.SourceReference, c.ReviewDue,
                   COALESCE(t.LanguageCode, c.LanguageCode) AS LanguageCode, CAST(CASE WHEN t.ReviewStatus = 1 THEN 1 ELSE 0 END AS bit) AS IsMachineDraft
            FROM kb.EvidenceCard c
            JOIN core.TenantPack tp ON tp.PackCode = c.PackCode AND c.PackVersionSort <= tp.VersionSort
            LEFT JOIN kb.EvidenceCardTranslation t ON t.CardId = c.CardId AND t.LanguageCode = @lang AND @lang <> 'en'
            WHERE c.CardId = @cardId
            """, new { cardId, lang }) ?? throw new NotFoundException("card.notFound", "Card not found.");
        if (user.IsInRole(Roles.Patient) && !user.Roles.Any(r => Roles.Clinical.Contains(r)))
            card = card with { Statement = card.PlainLanguage };
        await usage.RecordAsync(s, new UsageRecord("ViewCard", CardId: cardId, LanguageCode: lang));
        return card;
    }

    public async Task<IReadOnlyList<PathwayListItem>> ListAsync(string? specialty)
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        var list = await ListAsync(s);
        return specialty is null ? list : list.Where(p => p.SpecialtyCode == specialty).ToList();
    }

    internal static async Task<List<PathwayListItem>> ListAsync(IDbScope s)
    {
        var universal = await s.L<PathwayRow>("""
            SELECT p.PathwayId, p.TenantId, p.Code, p.Title, p.SpecialtyCode, p.PackCode, p.BasePathwayId, p.IsLocalVariation
            FROM kb.Pathway p JOIN core.TenantPack tp ON tp.PackCode = p.PackCode WHERE p.TenantId IS NULL
            """);
        var result = new List<PathwayListItem>();
        foreach (var u in universal.OrderBy(p => p.SpecialtyCode).ThenBy(p => p.Title))
        {
            var e = await EffectiveAsync(s, u.PathwayId);
            if (e is null) continue;
            var hasUpdate = e.Pathway.IsLocalVariation && e.UniversalVersionNo > (e.Current.BaseUniversalVersion ?? 0);
            result.Add(new PathwayListItem(e.Pathway.PathwayId, u.PathwayId, u.Code, e.Definition.Title, u.SpecialtyCode, u.PackCode,
                e.Pathway.IsLocalVariation, e.Current.VersionNo, e.UniversalVersionNo, hasUpdate, e.Current.EffectiveFrom));
        }
        return result;
    }

    /// <summary>Resolves a pathway id (universal or local) to what this tenant uses now.</summary>
    internal static async Task<EffectivePathway?> EffectiveAsync(IDbScope s, Guid pathwayId, bool preferLocal = true)
    {
        var p = await s.First<PathwayRow>("SELECT PathwayId, TenantId, Code, Title, SpecialtyCode, PackCode, BasePathwayId, IsLocalVariation FROM kb.Pathway WHERE PathwayId = @pathwayId", new { pathwayId });
        if (p is null) return null;
        var universal = p.IsLocalVariation
            ? await s.First<PathwayRow>("SELECT PathwayId, TenantId, Code, Title, SpecialtyCode, PackCode, BasePathwayId, IsLocalVariation FROM kb.Pathway WHERE PathwayId = @id", new { id = p.BasePathwayId })
            : p;
        if (universal is null) return null;
        var universalVersion = await s.Scalar<int?>("""
            SELECT MAX(v.VersionNo) FROM kb.PathwayVersion v JOIN core.TenantPack tp ON tp.PackCode = @pack
            WHERE v.PathwayId = @id AND v.PackVersionSort <= tp.VersionSort
            """, new { id = universal.PathwayId, pack = universal.PackCode });
        if (universalVersion is null) return null; // pack not installed by this tenant

        if (!p.IsLocalVariation && preferLocal)
        {
            var local = await s.First<PathwayRow>("SELECT PathwayId, TenantId, Code, Title, SpecialtyCode, PackCode, BasePathwayId, IsLocalVariation FROM kb.Pathway WHERE BasePathwayId = @id", new { id = p.PathwayId });
            if (local is not null) p = local;
        }
        var current = p.IsLocalVariation
            ? await s.First<VersionRow>("""
                SELECT TOP 1 PathwayId, VersionNo, DefinitionJson, PackVersion, PackVersionSort, PublishedUtc, EffectiveFrom, PublishedBy, ChangeRequestId, BaseUniversalVersion
                FROM kb.PathwayVersion WHERE PathwayId = @id
                ORDER BY CASE WHEN EffectiveFrom <= CAST(SYSUTCDATETIME() AS date) THEN 0 ELSE 1 END, VersionNo DESC
                """, new { id = p.PathwayId })
            : await VersionAsync(s, p.PathwayId, universalVersion.Value);
        return current is null ? null : new EffectivePathway(p, current, universal, universalVersion);
    }

    internal static Task<VersionRow?> VersionAsync(IDbScope s, Guid pathwayId, int versionNo) => s.First<VersionRow>("""
        SELECT PathwayId, VersionNo, DefinitionJson, PackVersion, PackVersionSort, PublishedUtc, EffectiveFrom, PublishedBy, ChangeRequestId, BaseUniversalVersion
        FROM kb.PathwayVersion WHERE PathwayId = @pathwayId AND VersionNo = @versionNo
        """, new { pathwayId, versionNo });

    internal static async Task<Dictionary<string, IReadOnlyList<string>>> RoleRulesAsync(IDbScope s) =>
        (await s.L<(string RoleCode, string Section)>("SELECT RoleCode, Section FROM kb.RoleViewRule"))
        .GroupBy(r => r.RoleCode).ToDictionary(g => g.Key, g => (IReadOnlyList<string>)g.Select(x => x.Section).ToList());

    /// <summary>The full definition, for the builder. Clinical roles only.</summary>
    public async Task<object> DefinitionAsync(Guid pathwayId)
    {
        if (!user.Roles.Any(r => Roles.Clinical.Contains(r)))
            throw new ForbiddenException("pathway.definitionForbidden", "Only clinical roles can open the full pathway definition.");
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        var e = await EffectiveAsync(s, pathwayId) ?? throw new NotFoundException("pathway.notFound", "Pathway not found.");
        return new
        {
            pathwayId = e.Pathway.PathwayId, universalPathwayId = e.Universal!.PathwayId, e.Pathway.IsLocalVariation,
            versionNo = e.Current.VersionNo, universalVersionNo = e.UniversalVersionNo, definition = e.Definition
        };
    }

    /// <summary>
    /// The pathway as a role sees it. The server decides the sections. A role preview (asRole) is
    /// allowed only for department leads and superadmins; a patient never receives Dose,
    /// Administration or Interactions.
    /// </summary>
    /// <summary>Records that the plain-language text of a pathway was played aloud (usage event PlayAudio).</summary>
    public async Task RecordListenAsync(Guid pathwayId, string? language, Guid? departmentId)
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        var e = await EffectiveAsync(s, pathwayId) ?? throw new NotFoundException("pathway.notFound", "Pathway not found.");
        await usage.RecordAsync(s, new UsageRecord("PlayAudio", departmentId, e.Pathway.PathwayId, LanguageCode: language is "hi" or "ar" ? language : "en"));
    }

    public async Task<PathwayView> ViewAsync(Guid pathwayId, string? asRole, string? language, Guid? departmentId)
    {
        var tenantId = user.RequireTenant();
        IReadOnlyList<string> roles = user.Roles;
        var preview = !string.IsNullOrEmpty(asRole);
        if (preview)
        {
            if (!RoleViews.MayPreviewAsRole(user.Roles))
                throw new ForbiddenException("pathway.previewForbidden", "Only a department lead or superadmin can preview another role's view.");
            if (!Roles.All.Contains(asRole) || asRole == Roles.PlatformAdmin)
                throw new RuleViolationException("pathway.previewRole", $"Unknown role {asRole}.");
            roles = [asRole!];
        }
        var lang = language is "hi" or "ar" ? language : "en";
        await using var s = await db.ForTenantAsync(tenantId);
        var e = await EffectiveAsync(s, pathwayId) ?? throw new NotFoundException("pathway.notFound", "Pathway not found.");
        var allowed = RoleViews.AllowedSections(roles, await RoleRulesAsync(s));
        var def = e.Definition.ForSections(allowed).InLanguage(lang);
        var sections = Sections.All.Where(allowed.Contains)
            .Select(sec => new ViewSection(sec, def.Fields.Where(f => f.Section == sec).ToList()))
            .Where(v => v.Fields.Count > 0).ToList();
        if (!preview)
            await usage.RecordAsync(s, new UsageRecord("ViewPathway", departmentId, e.Pathway.PathwayId, LanguageCode: lang));
        return new PathwayView(e.Pathway.PathwayId, e.Universal!.PathwayId, e.Definition.Code, e.Definition.Title, e.Pathway.SpecialtyCode,
            e.Pathway.IsLocalVariation, e.Current.VersionNo, e.Current.EffectiveFrom, e.Definition.SourceReference, lang, roles, allowed, sections, preview);
    }

    public async Task<IReadOnlyList<VersionListItem>> VersionsAsync(Guid pathwayId)
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        var e = await EffectiveAsync(s, pathwayId, preferLocal: false) ?? throw new NotFoundException("pathway.notFound", "Pathway not found.");
        var rows = await s.L<VersionRow>("""
            SELECT PathwayId, VersionNo, DefinitionJson, PackVersion, PackVersionSort, PublishedUtc, EffectiveFrom, PublishedBy, ChangeRequestId, BaseUniversalVersion
            FROM kb.PathwayVersion WHERE PathwayId = @id ORDER BY VersionNo DESC
            """, new { id = e.Pathway.PathwayId });
        if (!e.Pathway.IsLocalVariation) rows = rows.Where(r => r.VersionNo <= e.UniversalVersionNo).ToList();
        return rows.Select(r => new VersionListItem(r.VersionNo, r.EffectiveFrom, r.PublishedUtc, r.PublishedBy, r.PackVersion, r.BaseUniversalVersion,
            r.ChangeRequestId, r.VersionNo == e.Current.VersionNo)).ToList();
    }

    public async Task<object> VersionDefinitionAsync(Guid pathwayId, int versionNo)
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        var e = await EffectiveAsync(s, pathwayId, preferLocal: false) ?? throw new NotFoundException("pathway.notFound", "Pathway not found.");
        if (!e.Pathway.IsLocalVariation && versionNo > e.UniversalVersionNo) throw new NotFoundException("version.notFound", "Version not found.");
        var v = await VersionAsync(s, e.Pathway.PathwayId, versionNo) ?? throw new NotFoundException("version.notFound", "Version not found.");
        return new { pathwayId = v.PathwayId, v.VersionNo, v.EffectiveFrom, v.PublishedUtc, v.PublishedBy, v.PackVersion, v.BaseUniversalVersion,
                     isCurrent = v.VersionNo == e.Current.VersionNo, definition = PathwayDefinition.FromJson(v.DefinitionJson) };
    }

    /// <summary>Local variation next to the universal version it adapts, with the fields that differ.</summary>
    public async Task<CompareResponse> CompareAsync(Guid pathwayId)
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        var e = await EffectiveAsync(s, pathwayId) ?? throw new NotFoundException("pathway.notFound", "Pathway not found.");
        if (!e.Pathway.IsLocalVariation) throw new RuleViolationException("pathway.notLocal", "This pathway has no local variation to compare.");
        var universal = await VersionAsync(s, e.Universal!.PathwayId, e.UniversalVersionNo!.Value);
        var u = PathwayDefinition.FromJson(universal!.DefinitionJson);
        var l = e.Definition;
        var paths = u.Fields.Select(f => f.Path).Union(l.Fields.Select(f => f.Path));
        var fields = paths.Select(path =>
        {
            var uf = u.Field(path); var lf = l.Field(path); var any = lf ?? uf!;
            return new CompareField(path, any.Label, any.Section, uf?.Value, lf?.Value, uf?.Value != lf?.Value, any.IsLocked, any.Unit);
        }).ToList();
        return new CompareResponse(e.Pathway.PathwayId, e.Universal.PathwayId, e.Current.VersionNo, e.UniversalVersionNo, e.Current.BaseUniversalVersion, fields);
    }
}
