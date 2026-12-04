using System.Text.Json;
using MediTwist.Application.Abstractions;
using MediTwist.Application.Knowledge;
using MediTwist.Domain.Common;
using MediTwist.Domain.Governance;
using MediTwist.Domain.Knowledge;
using MediTwist.Domain.Tenancy;

namespace MediTwist.Application.Governance;

public sealed record FieldValue(string Path, string? Value);

public sealed record ClassifyRequest(Guid PathwayId, IReadOnlyList<FieldValue> Changes);

public sealed record ClassifyResponse(string Classification, IReadOnlyList<FieldChange> Changes, int RequiredApprovals, bool NeedsRationale, int MinimumRationaleLength);

public sealed record CreateChangeRequest(Guid PathwayId, IReadOnlyList<FieldValue> Changes, string? Rationale, string? Title, bool Submit = false);

public sealed record DecisionRequest(bool Approve, string? Comment);

public sealed record PublishRequest(DateOnly? EffectiveFrom);

public sealed record RestoreRequest(string? Rationale);

internal sealed record ChangeRow
{
    public Guid ChangeRequestId { get; init; }
    public Guid PathwayId { get; init; }
    public string Kind { get; init; } = "";
    public string Title { get; init; } = "";
    public int BaseVersionNo { get; init; }
    public string ProposedJson { get; init; } = "";
    public string Classification { get; init; } = "";
    public string? Rationale { get; init; }
    public byte RequiredApprovals { get; init; }
    public string Status { get; init; } = "";
    public string AuthorUserId { get; init; } = "";
    public string? AuthorName { get; init; }
    public string? ConflictsJson { get; init; }
    public int? TargetUniversalVersion { get; init; }
    public DateTime CreatedUtc { get; init; }
    public DateTime? SubmittedUtc { get; init; }
    public DateTime? PublishedUtc { get; init; }
    public DateTime? EffectiveFrom { get; init; }
    public Guid? PublishedPathwayId { get; init; }
    public int? PublishedVersionNo { get; init; }
}

public sealed record ApprovalView
{
    public string ApproverUserId { get; init; } = "";
    public string? ApproverName { get; init; }
    public string Decision { get; init; } = "";
    public string? Comment { get; init; }
    public DateTime DecidedUtc { get; init; }
    public string Signature { get; init; } = "";
}

public sealed record ChangeView(Guid ChangeRequestId, Guid PathwayId, string Kind, string Title, string Status, string Classification, string? Rationale,
    int RequiredApprovals, int Approvals, string AuthorUserId, string? AuthorName, DateTime CreatedUtc, DateTime? SubmittedUtc, DateTime? PublishedUtc,
    DateTime? EffectiveFrom, IReadOnlyList<FieldChange> Changes, IReadOnlyList<ApprovalView> Decisions, IReadOnlyList<MergeConflict> Conflicts,
    bool CanDecide, bool CanPublish, bool CanSubmit, Guid? PublishedPathwayId, int? PublishedVersionNo);

public sealed record UpdateItem(Guid LocalPathwayId, Guid UniversalPathwayId, string Code, string Title, int BasedOnVersion, int NewVersion, string? PackVersion, Guid? OpenProposalId);

/// <summary>
/// Pathway governance: classify, draft, submit, decide, publish, restore and absorb a guideline
/// update with a three-way merge. The rules live in Domain/Governance and again in the database.
/// </summary>
public sealed class GovernanceService(IDatabase db, ICurrentUser user, IAuditLog audit, IDecisionSigner signer, IClock clock)
{
    private static readonly string[] Authors = [Roles.DepartmentLead, Roles.OrgSuperAdmin, Roles.SiteSuperAdmin];

    public async Task<ClassifyResponse> ClassifyAsync(ClassifyRequest request)
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        var e = await KnowledgeService.EffectiveAsync(s, request.PathwayId) ?? throw new NotFoundException("pathway.notFound", "Pathway not found.");
        var proposed = Apply(e.Definition, request.Changes);
        var c = ChangeClassifier.Classify(e.Definition, proposed);
        var rule = await RuleApprovalsAsync(s);
        return new ClassifyResponse(c.Overall.ToString(), c.Changes, ChangeRules.RequiredApprovals(rule, c.Overall), c.Overall == ChangeClass.Looser, ChangeRules.MinimumRationaleLength);
    }

    public async Task<ChangeView> CreateAsync(CreateChangeRequest request)
    {
        user.RequireAnyRole(Authors);
        var tenantId = user.RequireTenant();
        await using var s = await db.ForTenantAsync(tenantId, transactional: true);
        var e = await KnowledgeService.EffectiveAsync(s, request.PathwayId) ?? throw new NotFoundException("pathway.notFound", "Pathway not found.");
        var proposed = Apply(e.Definition, request.Changes);
        var c = ChangeClassifier.Classify(e.Definition, proposed);
        if (!c.HasChanges) throw new RuleViolationException("change.empty", "Nothing was changed.");
        ChangeRules.EnsureRationale(c.Overall, request.Rationale);
        var id = Guid.NewGuid();
        var required = ChangeRules.RequiredApprovals(await RuleApprovalsAsync(s), c.Overall);
        await InsertAsync(s, id, tenantId, e, "Edit", request.Title ?? $"Local adaptation of {e.Definition.Code}", proposed, c.Overall, request.Rationale, required,
            request.Submit ? "Submitted" : "Draft", null, null);
        await audit.WriteAsync(s, new AuditEntry("change.create", "ChangeRequest", id.ToString(),
            Details: new { pathway = e.Definition.Code, classification = c.Overall.ToString(), required, fields = c.Changes.Select(x => x.Path) }));
        if (request.Submit) await audit.WriteAsync(s, new AuditEntry("change.submit", "ChangeRequest", id.ToString()));
        await s.CommitAsync();
        return await GetAsync(id);
    }

    public async Task<ChangeView> SubmitAsync(Guid id)
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant(), transactional: true);
        var cr = await LoadAsync(s, id);
        ChangeRules.EnsureCanSubmit(Enum.Parse<ChangeStatus>(cr.Status), cr.AuthorUserId, user.UserId);
        await s.X("UPDATE gov.ChangeRequest SET Status = 'Submitted', SubmittedUtc = SYSUTCDATETIME() WHERE ChangeRequestId = @id", new { id });
        await audit.WriteAsync(s, new AuditEntry("change.submit", "ChangeRequest", id.ToString()));
        await s.CommitAsync();
        return await GetAsync(id);
    }

    public async Task<ChangeView> DecideAsync(Guid id, DecisionRequest request)
    {
        var tenantId = user.RequireTenant();
        await using (var check = await db.ForTenantAsync(tenantId))
        {
            var cr = await LoadAsync(check, id);
            var earlier = await check.L<string>("SELECT ApproverUserId FROM gov.Approval WHERE ChangeRequestId = @id", new { id });
            try
            {
                // The two-person rule comes first, so the author always learns why they cannot decide.
                if (string.Equals(cr.AuthorUserId, user.UserId, StringComparison.Ordinal))
                    ChangeRules.EnsureCanDecide(Enum.Parse<ChangeStatus>(cr.Status), cr.AuthorUserId, user.UserId, earlier);
                if (!user.IsInRole(Roles.ClinicalApprover))
                    throw new ForbiddenException("change.notApprover", "Only a clinical approver can decide on a change.");
                ChangeRules.EnsureCanDecide(Enum.Parse<ChangeStatus>(cr.Status), cr.AuthorUserId, user.UserId, earlier);
            }
            catch (ForbiddenException ex)
            {
                await using var refused = await db.ForTenantAsync(tenantId, transactional: true);
                await audit.WriteAsync(refused, new AuditEntry("change.decide.refused", "ChangeRequest", id.ToString(), "Refused", new { reason = ex.Code }));
                await refused.CommitAsync();
                throw;
            }
        }

        await using var s = await db.ForTenantAsync(tenantId, transactional: true);
        var current = await LoadAsync(s, id);
        var decision = request.Approve ? "Approve" : "Reject";
        var when = clock.UtcNow;
        var signature = signer.Sign($"{id}|{user.UserId}|{decision}|{when:O}");
        await s.X("""
            INSERT gov.Approval (ApprovalId, TenantId, ChangeRequestId, ApproverUserId, Decision, Comment, DecidedUtc, Signature)
            VALUES (NEWID(), @tenantId, @id, @approver, @decision, @comment, @when, @signature)
            """, new { tenantId, id, approver = user.UserId, decision, comment = Trim(request.Comment, 500), when, signature });
        var approvals = await s.Scalar<int>("SELECT COUNT(*) FROM gov.Approval WHERE ChangeRequestId = @id AND Decision = 'Approve'", new { id });
        var status = ChangeRules.AfterDecision(request.Approve, approvals, current.RequiredApprovals);
        await s.X("UPDATE gov.ChangeRequest SET Status = @status, DecidedUtc = CASE WHEN @status IN ('Approved','Rejected') THEN SYSUTCDATETIME() ELSE DecidedUtc END WHERE ChangeRequestId = @id",
            new { id, status = status.ToString() });
        await audit.WriteAsync(s, new AuditEntry("change.decide", "ChangeRequest", id.ToString(),
            Details: new { decision, approvals, required = current.RequiredApprovals, status = status.ToString(), signatureStart = signature[..12] }));
        await s.CommitAsync();
        return await GetAsync(id);
    }

    public async Task<ChangeView> PublishAsync(Guid id, PublishRequest request)
    {
        user.RequireAnyRole(Authors);
        var tenantId = user.RequireTenant();
        await using var s = await db.ForTenantAsync(tenantId, transactional: true);
        var cr = await LoadAsync(s, id);
        var approvals = await s.Scalar<int>("SELECT COUNT(*) FROM gov.Approval WHERE ChangeRequestId = @id AND Decision = 'Approve'", new { id });
        ChangeRules.EnsureCanPublish(Enum.Parse<ChangeStatus>(cr.Status), approvals, cr.RequiredApprovals);

        var e = await KnowledgeService.EffectiveAsync(s, cr.PathwayId) ?? throw new NotFoundException("pathway.notFound", "Pathway not found.");
        if (e.Current.VersionNo != cr.BaseVersionNo || (e.Pathway.PathwayId != cr.PathwayId && !e.Pathway.IsLocalVariation))
            throw new RuleViolationException("change.stale", "The pathway changed after this request was written. Create a new change from the current version.");
        if (cr.PathwayId != e.Pathway.PathwayId)
            throw new RuleViolationException("change.stale", "A local variation was published after this request was written. Create a new change from it.");

        var effective = request.EffectiveFrom ?? DateOnly.FromDateTime(clock.UtcNow);
        Guid localId;
        int versionNo;
        int? baseUniversal;
        if (!e.Pathway.IsLocalVariation)
        {
            localId = Guid.NewGuid();
            versionNo = 1;
            baseUniversal = e.UniversalVersionNo;
            var def = PathwayDefinition.FromJson(cr.ProposedJson);
            await s.X("""
                INSERT kb.Pathway (PathwayId, TenantId, Code, Title, SpecialtyCode, PackCode, BasePathwayId, CreatedBy)
                VALUES (@localId, @tenantId, @Code, @Title, @SpecialtyCode, @PackCode, @baseId, @by)
                """, new { localId, tenantId, def.Code, def.Title, e.Pathway.SpecialtyCode, e.Pathway.PackCode, baseId = e.Pathway.PathwayId, by = user.UserId });
        }
        else
        {
            localId = e.Pathway.PathwayId;
            versionNo = await s.Scalar<int>("SELECT MAX(VersionNo) FROM kb.PathwayVersion WHERE PathwayId = @localId", new { localId }) + 1;
            baseUniversal = cr.Kind == "Merge" ? cr.TargetUniversalVersion : e.Current.BaseUniversalVersion;
        }
        await s.X("""
            INSERT kb.PathwayVersion (PathwayId, VersionNo, TenantId, DefinitionJson, EffectiveFrom, PublishedBy, ChangeRequestId, BaseUniversalVersion)
            VALUES (@localId, @versionNo, @tenantId, @json, @effective, @by, @id, @baseUniversal)
            """, new { localId, versionNo, tenantId, json = cr.ProposedJson, effective = effective.ToDateTime(TimeOnly.MinValue), by = user.UserId, id, baseUniversal });
        await s.X("""
            UPDATE gov.ChangeRequest SET Status = 'Published', PublishedUtc = SYSUTCDATETIME(), EffectiveFrom = @effective,
                   PublishedPathwayId = @localId, PublishedVersionNo = @versionNo
            WHERE ChangeRequestId = @id
            """, new { id, effective = effective.ToDateTime(TimeOnly.MinValue), localId, versionNo });
        await audit.WriteAsync(s, new AuditEntry("pathway.publish", "Pathway", localId.ToString(),
            Details: new { change = id, versionNo, effectiveFrom = effective, baseUniversal, kind = cr.Kind }));
        await s.CommitAsync();
        return await GetAsync(id);
    }

    /// <summary>Restoring an old version creates a new change request, so it still needs approval.</summary>
    public async Task<ChangeView> RestoreAsync(Guid pathwayId, int versionNo, RestoreRequest request)
    {
        user.RequireAnyRole(Authors);
        var tenantId = user.RequireTenant();
        await using var s = await db.ForTenantAsync(tenantId, transactional: true);
        var e = await KnowledgeService.EffectiveAsync(s, pathwayId) ?? throw new NotFoundException("pathway.notFound", "Pathway not found.");
        if (!e.Pathway.IsLocalVariation) throw new RuleViolationException("restore.universal", "Only a local variation has versions to restore.");
        var old = await KnowledgeService.VersionAsync(s, e.Pathway.PathwayId, versionNo) ?? throw new NotFoundException("version.notFound", "Version not found.");
        if (old.VersionNo == e.Current.VersionNo) throw new RuleViolationException("restore.current", "That version is already the current one.");
        var proposed = PathwayDefinition.FromJson(old.DefinitionJson);
        // Locked fields always follow the current text.
        proposed = proposed with { Fields = proposed.Fields.Select(f => f.IsLocked ? e.Definition.Field(f.Path) ?? f : f).ToList() };
        var c = ChangeClassifier.Classify(e.Definition, proposed);
        if (!c.HasChanges) throw new RuleViolationException("change.empty", "That version has the same values as the current one.");
        var rationale = request.Rationale;
        ChangeRules.EnsureRationale(c.Overall, rationale);
        var id = Guid.NewGuid();
        var required = ChangeRules.RequiredApprovals(await RuleApprovalsAsync(s), c.Overall);
        await InsertAsync(s, id, tenantId, e, "Restore", $"Restore version {versionNo} of {e.Definition.Code}", proposed, c.Overall, rationale, required, "Submitted", null, null);
        await audit.WriteAsync(s, new AuditEntry("change.restore", "ChangeRequest", id.ToString(), Details: new { pathway = e.Definition.Code, fromVersion = versionNo, classification = c.Overall.ToString() }));
        await s.CommitAsync();
        return await GetAsync(id);
    }

    public async Task<IReadOnlyList<UpdateItem>> UpdatesAsync()
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        return await UpdatesAsync(s);
    }

    internal static async Task<List<UpdateItem>> UpdatesAsync(IDbScope s)
    {
        var locals = await s.L<Guid>("SELECT PathwayId FROM kb.Pathway WHERE TenantId IS NOT NULL");
        var items = new List<UpdateItem>();
        foreach (var id in locals)
        {
            var e = await KnowledgeService.EffectiveAsync(s, id);
            if (e is null || e.UniversalVersionNo is null) continue;
            var basedOn = e.Current.BaseUniversalVersion ?? 0;
            if (e.UniversalVersionNo <= basedOn) continue;
            var newVersion = await KnowledgeService.VersionAsync(s, e.Universal!.PathwayId, e.UniversalVersionNo.Value);
            var open = await s.Scalar<Guid?>("SELECT TOP 1 ChangeRequestId FROM gov.ChangeRequest WHERE PathwayId = @id AND Kind = 'Merge' AND TargetUniversalVersion = @v AND Status IN ('Draft','Submitted','Approved')",
                new { id, v = e.UniversalVersionNo });
            items.Add(new UpdateItem(id, e.Universal.PathwayId, e.Definition.Code, e.Definition.Title, basedOn, e.UniversalVersionNo.Value, newVersion?.PackVersion, open));
        }
        return items;
    }

    /// <summary>
    /// A guideline update becomes a normal change request, pre-filled by the three-way merge, with
    /// conflicts listed for clinical review. It goes through the usual approval.
    /// </summary>
    public async Task<ChangeView> ProposeMergeAsync(Guid localPathwayId)
    {
        user.RequireAnyRole(Authors);
        var tenantId = user.RequireTenant();
        await using var s = await db.ForTenantAsync(tenantId, transactional: true);
        var item = (await UpdatesAsync(s)).FirstOrDefault(u => u.LocalPathwayId == localPathwayId)
                   ?? throw new NotFoundException("update.none", "There is no guideline update for this pathway.");
        if (item.OpenProposalId is { } open) return await GetAsync(open, s);
        var e = (await KnowledgeService.EffectiveAsync(s, localPathwayId))!;
        var baseU = await KnowledgeService.VersionAsync(s, item.UniversalPathwayId, item.BasedOnVersion)
                    ?? throw new RuleViolationException("merge.noBase", "The universal version this variation was based on is missing.");
        var newU = (await KnowledgeService.VersionAsync(s, item.UniversalPathwayId, item.NewVersion))!;
        var newDef = PathwayDefinition.FromJson(newU.DefinitionJson);
        var merge = PathwayMerge.Merge(PathwayDefinition.FromJson(baseU.DefinitionJson), newDef, e.Definition);
        var c = ChangeClassifier.Classify(e.Definition, merge.Merged, lockedSource: newDef);
        var rationale = $"Guideline update to universal version {item.NewVersion} ({item.PackVersion}): universal changes merged, local adaptations kept.";
        var id = Guid.NewGuid();
        var required = ChangeRules.RequiredApprovals(await RuleApprovalsAsync(s), c.Overall);
        await InsertAsync(s, id, tenantId, e, "Merge", $"Guideline update for {e.Definition.Code} ({item.PackVersion})", merge.Merged, c.Overall, rationale, required,
            "Submitted", JsonSerializer.Serialize(merge.Conflicts, PackJson.Options), item.NewVersion);
        await audit.WriteAsync(s, new AuditEntry("change.merge.propose", "ChangeRequest", id.ToString(),
            Details: new { pathway = e.Definition.Code, from = item.BasedOnVersion, to = item.NewVersion, conflicts = merge.Conflicts.Count, takenFromUniversal = merge.TakenFromUniversal, keptLocal = merge.KeptLocal }));
        var view = await GetAsync(id, s);
        await s.CommitAsync();
        return view;
    }

    public async Task<IReadOnlyList<ChangeView>> ListAsync(string? status)
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        var ids = await s.L<Guid>("SELECT ChangeRequestId FROM gov.ChangeRequest WHERE (@status IS NULL OR Status = @status) ORDER BY CreatedUtc DESC", new { status });
        var list = new List<ChangeView>();
        foreach (var id in ids.Take(100)) list.Add(await GetAsync(id, s));
        return list;
    }

    public async Task<ChangeView> GetAsync(Guid id)
    {
        await using var s = await db.ForTenantAsync(user.RequireTenant());
        return await GetAsync(id, s);
    }

    // ---- helpers ----

    private async Task<ChangeView> GetAsync(Guid id, IDbScope s)
    {
        var cr = await LoadAsync(s, id);
        var decisions = await s.L<ApprovalView>("""
            SELECT a.ApproverUserId, u.DisplayName AS ApproverName, a.Decision, a.Comment, a.DecidedUtc, a.Signature
            FROM gov.Approval a LEFT JOIN core.AppUser u ON u.UserId = a.ApproverUserId WHERE a.ChangeRequestId = @id ORDER BY a.DecidedUtc
            """, new { id });
        IReadOnlyList<FieldChange> changes = [];
        var baseline = await KnowledgeService.VersionAsync(s, cr.PathwayId, cr.BaseVersionNo);
        if (baseline is not null)
        {
            var proposedDef = PathwayDefinition.FromJson(cr.ProposedJson);
            try { changes = ChangeClassifier.Classify(PathwayDefinition.FromJson(baseline.DefinitionJson), proposedDef, lockedSource: proposedDef).Changes; }
            catch (RuleViolationException) { changes = []; }
        }
        var approvals = decisions.Count(d => d.Decision == "Approve");
        var conflicts = cr.ConflictsJson is null ? [] : JsonSerializer.Deserialize<List<MergeConflict>>(cr.ConflictsJson, PackJson.Options) ?? [];
        var canDecide = cr.Status == "Submitted" && user.IsInRole(Roles.ClinicalApprover) && cr.AuthorUserId != user.UserId && decisions.All(d => d.ApproverUserId != user.UserId);
        var canPublish = cr.Status == "Approved" && user.IsInAnyRole(Authors);
        var canSubmit = cr.Status == "Draft" && cr.AuthorUserId == user.UserId;
        return new ChangeView(cr.ChangeRequestId, cr.PathwayId, cr.Kind, cr.Title, cr.Status, cr.Classification, cr.Rationale, cr.RequiredApprovals, approvals,
            cr.AuthorUserId, cr.AuthorName, cr.CreatedUtc, cr.SubmittedUtc, cr.PublishedUtc, cr.EffectiveFrom, changes, decisions, conflicts,
            canDecide, canPublish, canSubmit, cr.PublishedPathwayId, cr.PublishedVersionNo);
    }

    private static async Task<ChangeRow> LoadAsync(IDbScope s, Guid id) =>
        await s.First<ChangeRow>("""
            SELECT c.ChangeRequestId, c.PathwayId, c.Kind, c.Title, c.BaseVersionNo, c.ProposedJson, c.Classification, c.Rationale, c.RequiredApprovals,
                   c.Status, c.AuthorUserId, u.DisplayName AS AuthorName, c.ConflictsJson, c.TargetUniversalVersion, c.CreatedUtc, c.SubmittedUtc,
                   c.PublishedUtc, c.EffectiveFrom, c.PublishedPathwayId, c.PublishedVersionNo
            FROM gov.ChangeRequest c LEFT JOIN core.AppUser u ON u.UserId = c.AuthorUserId WHERE c.ChangeRequestId = @id
            """, new { id }) ?? throw new NotFoundException("change.notFound", "Change request not found.");

    private Task InsertAsync(IDbScope s, Guid id, Guid tenantId, EffectivePathway e, string kind, string title, PathwayDefinition proposed,
        ChangeClass classification, string? rationale, int required, string status, string? conflictsJson, int? targetUniversal) => s.X("""
        INSERT gov.ChangeRequest (ChangeRequestId, TenantId, PathwayId, Kind, Title, BaseVersionNo, ProposedJson, Classification, Rationale,
                                  RequiredApprovals, Status, AuthorUserId, ConflictsJson, TargetUniversalVersion, SubmittedUtc)
        VALUES (@id, @tenantId, @pathwayId, @kind, @title, @baseVersion, @json, @classification, @rationale, @required, @status, @author,
                @conflictsJson, @targetUniversal, CASE WHEN @status = 'Submitted' THEN SYSUTCDATETIME() END)
        """, new
    {
        id, tenantId, pathwayId = e.Pathway.PathwayId, kind, title = Trim(title, 300), baseVersion = e.Current.VersionNo, json = proposed.ToJson(),
        classification = classification.ToString(), rationale = Trim(rationale, 1000), required = (byte)required, status, author = user.UserId, conflictsJson, targetUniversal
    });

    private static async Task<int> RuleApprovalsAsync(IDbScope s) =>
        await s.Scalar<byte?>("SELECT RequiredApprovals FROM gov.GovernanceRule") ?? 2;

    private static PathwayDefinition Apply(PathwayDefinition current, IReadOnlyList<FieldValue> changes)
    {
        var map = changes.ToDictionary(c => c.Path, c => c.Value?.Trim());
        var unknown = map.Keys.Where(k => current.Field(k) is null).ToList();
        if (unknown.Count > 0) throw new RuleViolationException("change.fieldAdded", $"Fields cannot be added: {string.Join(", ", unknown)}.");
        return current with { Fields = current.Fields.Select(f => map.TryGetValue(f.Path, out var v) ? f with { Value = v } : f).ToList() };
    }

    private static string? Trim(string? text, int max) => text is null ? null : text.Length > max ? text[..max] : text;
}
