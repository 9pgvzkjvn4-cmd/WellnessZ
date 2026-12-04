using MediTwist.Application.Abstractions;
using MediTwist.Domain.Common;
using MediTwist.Domain.Knowledge;

namespace MediTwist.Application.Knowledge;

public sealed record CatalogueRow
{
    public Guid PackId { get; init; }
    public string PackCode { get; init; } = "";
    public string Version { get; init; } = "";
    public int VersionSort { get; init; }
    public string SpecialtyCode { get; init; } = "";
    public string SourceCode { get; init; } = "";
    public string Title { get; init; } = "";
    public string FileName { get; init; } = "";
    public string Sha256 { get; init; } = "";
    public string Signature { get; init; } = "";
    public int SizeBytes { get; init; }
    public int CardCount { get; init; }
    public int PathwayCount { get; init; }
    public DateTime PublishedUtc { get; init; }
    public bool IsSandbox { get; init; }
    public string? LicenceNote { get; init; }
    public string? SourceName { get; init; }
    public string? InstalledVersion { get; init; }
}

internal sealed record InstalledPackRow { public string Version { get; init; } = ""; public int VersionSort { get; init; } }

internal sealed record LatestVersionRow { public int VersionNo { get; init; } public string DefinitionJson { get; init; } = ""; public int? PackVersionSort { get; init; } }

public sealed record ImportResult(string PackCode, string Version, int CardsAdded, int TranslationsAdded, int PathwaysAdded, int VersionsAdded, string? PreviousVersion);

/// <summary>
/// Verifies a pack against the catalogue (SHA-256 and ECDSA P-256 signature) and imports it as
/// universal content. A higher version of an installed pack adds a new universal PathwayVersion
/// for each changed pathway; the tenant then sees it as a guideline update to review.
/// </summary>
public sealed class KnowledgeImporter(IDatabase db, IPackSource packs, ICurrentUser user, IAuditLog audit)
{
    public const string CatalogueSelect = """
        SELECT p.PackId, p.PackCode, p.Version, p.VersionSort, p.SpecialtyCode, p.SourceCode, p.Title, p.FileName, p.Sha256, p.Signature,
               p.SizeBytes, p.CardCount, p.PathwayCount, p.PublishedUtc, p.IsSandbox, s.LicenceNote, s.Name AS SourceName, tp.Version AS InstalledVersion
        FROM kb.KnowledgePack p
        JOIN kb.KnowledgeSource s ON s.SourceCode = p.SourceCode
        LEFT JOIN core.TenantPack tp ON tp.PackCode = p.PackCode
        """;

    public async Task<ImportResult> InstallAsync(Guid tenantId, Guid packId)
    {
        CatalogueRow row;
        await using (var s = await db.ForTenantAsync(tenantId))
        {
            row = await s.First<CatalogueRow>(CatalogueSelect + " WHERE p.PackId = @packId", new { packId })
                  ?? throw new NotFoundException("pack.notFound", "That pack is not in the catalogue.");
        }

        byte[] bytes;
        try
        {
            bytes = await packs.ReadAsync(row.FileName);
            PackVerifier.Verify(bytes, row.Sha256, row.Signature, packs.PublisherPublicKeyPem);
        }
        catch (Exception ex) when (ex is RuleViolationException or FileNotFoundException or DirectoryNotFoundException)
        {
            await using var refused = await db.ForTenantAsync(tenantId, transactional: true);
            await audit.WriteAsync(refused, new AuditEntry("pack.install.refused", "KnowledgePack", $"{row.PackCode}@{row.Version}", "Refused",
                new { reason = ex.Message, file = row.FileName }));
            await refused.CommitAsync();
            if (ex is RuleViolationException) throw;
            throw new RuleViolationException("pack.missing", $"The pack file {row.FileName} is not in the offline pack folder.");
        }

        var pack = PackDocument.Parse(bytes);
        if (pack.PackCode != row.PackCode || pack.Version != row.Version)
            throw new RuleViolationException("pack.mismatch", "The pack file does not match its catalogue entry.");

        await using var w = await db.ForTenantAsync(tenantId, transactional: true, contentPublisher: true);
        var installed = await w.First<InstalledPackRow>("SELECT Version, VersionSort FROM core.TenantPack WHERE PackCode = @code", new { code = row.PackCode });
        if (installed is { } i && i.VersionSort >= row.VersionSort)
            throw new RuleViolationException("pack.installed", $"{row.PackCode} {i.Version} is already installed; only a higher version can be installed.");

        var result = await ImportAsync(w, pack, row.VersionSort);
        await w.X("""
            UPDATE core.TenantPack SET Version = @Version, VersionSort = @VersionSort, InstalledUtc = SYSUTCDATETIME(), InstalledBy = @by WHERE PackCode = @PackCode;
            IF @@ROWCOUNT = 0 INSERT core.TenantPack (TenantId, PackCode, Version, VersionSort, InstalledBy) VALUES (@tenantId, @PackCode, @Version, @VersionSort, @by);
            """, new { tenantId, row.PackCode, row.Version, row.VersionSort, by = user.UserId });
        result = result with { PreviousVersion = installed?.Version };
        await audit.WriteAsync(w, new AuditEntry(installed is null ? "pack.install" : "pack.upgrade", "KnowledgePack", $"{row.PackCode}@{row.Version}",
            Details: new { row.Sha256, signatureStart = row.Signature[..16], result.CardsAdded, result.PathwaysAdded, result.VersionsAdded, previous = installed?.Version }));
        await w.CommitAsync();
        return result;
    }

    private static async Task<ImportResult> ImportAsync(IDbScope w, PackDocument pack, int versionSort)
    {
        int cards = 0, translations = 0, pathways = 0, versions = 0;
        foreach (var c in pack.Cards)
        {
            cards += await w.X("""
                IF NOT EXISTS (SELECT 1 FROM kb.EvidenceCard WHERE CardId = @CardId)
                INSERT kb.EvidenceCard (CardId, TenantId, PackCode, PackVersionSort, SpecialtyCode, Title, Statement, PlainLanguage, Grade, Strength,
                                        SourceCode, SourceReference, LanguageCode, Keywords, ReviewDue)
                VALUES (@CardId, NULL, @PackCode, @versionSort, @SpecialtyCode, @Title, @Statement, @PlainLanguage, @Grade, @Strength,
                        @SourceCode, @SourceReference, @LanguageCode, @Keywords, @ReviewDue)
                """, new
            {
                c.CardId, pack.PackCode, versionSort, pack.SpecialtyCode, c.Title, c.Statement, c.PlainLanguage, Grade = (byte)Math.Clamp(c.Grade, 1, 4), c.Strength,
                SourceCode = c.SourceCode ?? pack.SourceCode, c.SourceReference, c.LanguageCode, Keywords = string.Join(' ', c.Keywords),
                ReviewDue = (c.ReviewDue ?? DateOnly.FromDateTime(DateTime.UtcNow.AddYears(1))).ToDateTime(TimeOnly.MinValue)
            }) > 0 ? 1 : 0;
            foreach (var t in c.Translations)
            {
                translations += await w.X("""
                    IF NOT EXISTS (SELECT 1 FROM kb.EvidenceCardTranslation WHERE CardId = @CardId AND LanguageCode = @LanguageCode)
                    INSERT kb.EvidenceCardTranslation (CardId, LanguageCode, TenantId, Title, Statement, PlainLanguage, ReviewStatus)
                    VALUES (@CardId, @LanguageCode, NULL, @Title, @Statement, @PlainLanguage, 1)
                    """, new { c.CardId, t.LanguageCode, t.Title, t.Statement, t.PlainLanguage }) > 0 ? 1 : 0;
            }
        }

        foreach (var p in pack.Pathways)
        {
            var json = p.Definition.ToJson();
            var exists = await w.Scalar<int>("SELECT COUNT(*) FROM kb.Pathway WHERE PathwayId = @id", new { id = p.PathwayId }) > 0;
            if (!exists)
            {
                await w.X("""
                    INSERT kb.Pathway (PathwayId, TenantId, Code, Title, SpecialtyCode, PackCode, BasePathwayId, CreatedBy)
                    VALUES (@PathwayId, NULL, @Code, @Title, @SpecialtyCode, @PackCode, NULL, 'content-publisher')
                    """, new { p.PathwayId, p.Definition.Code, p.Definition.Title, pack.SpecialtyCode, pack.PackCode });
                pathways++;
            }
            // One universal version per pack version. A newer pack adds a version only if the definition changed.
            var latest = await w.First<LatestVersionRow>(
                "SELECT TOP 1 VersionNo, DefinitionJson, PackVersionSort FROM kb.PathwayVersion WHERE PathwayId = @id ORDER BY VersionNo DESC", new { id = p.PathwayId });
            if (latest is { } l && (l.PackVersionSort >= versionSort || l.DefinitionJson == json)) continue;
            await w.X("""
                INSERT kb.PathwayVersion (PathwayId, VersionNo, TenantId, DefinitionJson, PackVersion, PackVersionSort, EffectiveFrom, PublishedBy)
                VALUES (@id, @no, NULL, @json, @Version, @versionSort, CAST(SYSUTCDATETIME() AS date), 'content-publisher')
                """, new { id = p.PathwayId, no = (latest?.VersionNo ?? 0) + 1, json, pack.Version, versionSort });
            versions++;
        }
        return new ImportResult(pack.PackCode, pack.Version, cards, translations, pathways, versions, null);
    }
}
