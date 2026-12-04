using System.Text.Json;
using MediTwist.Application.Abstractions;
using MediTwist.Application.Tenancy;
using MediTwist.Domain.Common;
using MediTwist.Domain.Configuration;
using MediTwist.Domain.Sandbox;
using MediTwist.Domain.Tenancy;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace MediTwist.Application.Sandbox;

public sealed record CreateWorkspaceRequest(string Code, string ClientName, string Template, string Country, string TimeZone,
    IReadOnlyList<string>? Languages, string DisplayName, string PrimaryColour, DateOnly ExpiresOn);

public sealed record ExtendRequest(DateOnly ExpiresOn);

public sealed record FeedbackRequest(string TourStep, int Rating, string? Note);

public sealed record FeedbackRow
{
    public string WorkspaceCode { get; init; } = "";
    public string PersonaCode { get; init; } = "";
    public string TourStep { get; init; } = "";
    public short Rating { get; init; }
    public string? Note { get; init; }
    public DateTime CreatedUtc { get; init; }
}

/// <summary>
/// One workspace per client: create, reset, rotate the code, extend, disable and expire. Reset makes
/// a new tenant from the template and suspends the old one; nothing is deleted (the audit ledger is
/// append-only and the application login has no delete permission). Writes directly only to sbx.
/// </summary>
public sealed class SandboxWorkspaceService(IDatabase db, ICurrentUser user, WorkspaceProvisioner provisioner, IServiceProvider services,
    IOptions<SandboxOptions> options, IClock clock)
{
    private const string Columns = """
        w.Code, w.ClientName, w.TemplateCode, w.TenantId, w.CountryCode, w.TimeZone, w.LanguagesJson, w.DisplayName, w.PrimaryColour, w.ExpiresUtc, w.Status,
        w.CreatedUtc, w.LastResetUtc, w.LastEnteredUtc, w.CodeRotatedUtc, (SELECT COUNT(*) FROM sbx.Feedback f WHERE f.WorkspaceCode = w.Code) AS FeedbackCount
        """;

    private void RequirePlatform() => user.RequireAnyRole(Roles.PlatformAdmin);

    public async Task<IReadOnlyList<WorkspaceView>> ListAsync()
    {
        RequirePlatform();
        await using var s = await db.ForSandboxAsync();
        return await s.L<WorkspaceView>($"SELECT {Columns} FROM sbx.Workspace w ORDER BY w.Code");
    }

    public async Task<IssuedCode> CreateAsync(CreateWorkspaceRequest r)
    {
        RequirePlatform();
        AccessCode.EnsureWorkspaceCode(r.Code);
        if (r.Code == Personas.PlatformCode) throw new RuleViolationException("workspace.reserved", "That code is reserved.");
        if (r.ExpiresOn <= DateOnly.FromDateTime(clock.UtcNow)) throw new RuleViolationException("workspace.expiry", "The expiry date must be in the future.");
        await using (var check = await db.ForSandboxAsync())
            if (await check.Scalar<int>("SELECT COUNT(*) FROM sbx.Workspace WHERE Code = @Code", r) > 0)
                throw new RuleViolationException("workspace.exists", $"Workspace {r.Code} already exists.");

        var spec = new WorkspaceSpec(r.Code, r.ClientName, r.Template, r.Country.ToUpperInvariant(), r.TimeZone, r.Languages ?? ["en"],
            new WorkspaceBranding(r.DisplayName, ColourContrast.SafePrimary(r.PrimaryColour)), r.ExpiresOn);
        var tenantId = await provisioner.ProvisionAsync(spec, 0);
        var code = AccessCode.Generate(r.Code);
        var hashed = SecretHasher.Hash(code[(r.Code.Length + 1)..].Replace("-", ""));
        await using var s = await db.ForSandboxAsync(transactional: true);
        await s.X("""
            INSERT sbx.Workspace (WorkspaceId, Code, ClientName, TemplateCode, TenantId, CountryCode, TimeZone, LanguagesJson, DisplayName, PrimaryColour,
                                  AccessCodeHash, AccessCodeSalt, AccessCodeIterations, ExpiresUtc, Status)
            VALUES (NEWID(), @Code, @ClientName, @Template, @tenantId, @Country, @TimeZone, @languages, @DisplayName, @colour, @hash, @salt, @iterations, @expires, 'Active')
            """, new
        {
            spec.Code, spec.ClientName, spec.Template, tenantId, spec.Country, spec.TimeZone, languages = JsonSerializer.Serialize(spec.Languages),
            spec.Branding.DisplayName, colour = spec.Branding.PrimaryColour, hash = hashed.Hash, salt = hashed.Salt, iterations = hashed.Iterations,
            expires = Expiry(r.ExpiresOn)
        });
        await SandboxAccessService.LogAsync(s, r.Code, user.PersonaCode, "created", null);
        await s.CommitAsync();
        return new IssuedCode(r.Code, code, Expiry(r.ExpiresOn));
    }

    public Task<WorkspaceView> ResetAsync(string code)
    {
        RequirePlatform();
        return ResetCoreAsync(code);
    }

    /// <summary>The workspace's own superadmin may reset it, at most three times an hour.</summary>
    public async Task<WorkspaceView> SelfResetAsync()
    {
        user.RequireAnyRole(Roles.OrgSuperAdmin);
        var code = user.WorkspaceCode ?? throw new ForbiddenException("workspace.none", "You are not in a sandbox workspace.");
        await using (var s = await db.ForSandboxAsync())
        {
            var recent = await s.Scalar<int>("SELECT COUNT(*) FROM sbx.AccessLog WHERE WorkspaceCode = @code AND Outcome = 'reset' AND OccurredUtc > DATEADD(hour, -1, SYSUTCDATETIME())", new { code });
            if (recent >= options.Value.SelfResetsPerHour)
                throw new TooManyAttemptsException($"This workspace was reset {recent} times in the last hour. Please wait before resetting again.");
        }
        return await ResetCoreAsync(code);
    }

    private async Task<WorkspaceView> ResetCoreAsync(string code)
    {
        var ws = await GetAsync(code);
        var generation = 1 + (int)(clock.UtcNow - new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalSeconds;
        var spec = new WorkspaceSpec(ws.Code, ws.ClientName, ws.TemplateCode, ws.CountryCode, ws.TimeZone,
            JsonSerializer.Deserialize<List<string>>(ws.LanguagesJson) ?? ["en"], new WorkspaceBranding(ws.DisplayName, ws.PrimaryColour), DateOnly.FromDateTime(ws.ExpiresUtc));
        var newTenant = await provisioner.ProvisionAsync(spec, generation);
        await using (var s = await db.ForSandboxAsync(transactional: true))
        {
            await s.X("UPDATE sbx.Workspace SET TenantId = @newTenant, LastResetUtc = SYSUTCDATETIME() WHERE Code = @code", new { newTenant, code });
            await SandboxAccessService.LogAsync(s, code, user.PersonaCode, "reset", null);
            await s.CommitAsync();
        }
        using (CurrentUserAccessor.Impersonate(new ProvisioningIdentity("sbx:platform:provisioner", "Workspace provisioning", null, [Roles.PlatformAdmin], code, Personas.PlatformCode)))
        using (var scope = services.CreateScope())
            await scope.ServiceProvider.GetRequiredService<TenancyService>().SuspendAsync(ws.TenantId, $"Workspace {code} reset");
        return await GetAsync(code);
    }

    public async Task<IssuedCode> RotateAsync(string code)
    {
        RequirePlatform();
        var ws = await GetAsync(code);
        var access = AccessCode.Generate(code);
        var hashed = SecretHasher.Hash(access[(code.Length + 1)..].Replace("-", ""));
        await using var s = await db.ForSandboxAsync(transactional: true);
        await s.X("""
            UPDATE sbx.Workspace SET AccessCodeHash = @hash, AccessCodeSalt = @salt, AccessCodeIterations = @iterations, CodeRotatedUtc = SYSUTCDATETIME(),
                   FailedAttempts = 0, LockedUntilUtc = NULL
            WHERE Code = @code
            """, new { hash = hashed.Hash, salt = hashed.Salt, iterations = hashed.Iterations, code });
        await SandboxAccessService.LogAsync(s, code, user.PersonaCode, "rotated", null);
        await s.CommitAsync();
        return new IssuedCode(code, access, ws.ExpiresUtc);
    }

    public async Task<WorkspaceView> ExtendAsync(string code, ExtendRequest r)
    {
        RequirePlatform();
        if (r.ExpiresOn <= DateOnly.FromDateTime(clock.UtcNow)) throw new RuleViolationException("workspace.expiry", "The expiry date must be in the future.");
        await GetAsync(code);
        await using var s = await db.ForSandboxAsync(transactional: true);
        await s.X("UPDATE sbx.Workspace SET ExpiresUtc = @expires, Status = CASE WHEN Status = 'Expired' THEN 'Active' ELSE Status END WHERE Code = @code",
            new { expires = Expiry(r.ExpiresOn), code });
        await SandboxAccessService.LogAsync(s, code, user.PersonaCode, "extended", null);
        await s.CommitAsync();
        return await GetAsync(code);
    }

    public async Task<WorkspaceView> DisableAsync(string code)
    {
        RequirePlatform();
        await GetAsync(code);
        await using var s = await db.ForSandboxAsync(transactional: true);
        await s.X("UPDATE sbx.Workspace SET Status = 'Disabled' WHERE Code = @code", new { code });
        await SandboxAccessService.LogAsync(s, code, user.PersonaCode, "disabled", null);
        await s.CommitAsync();
        return await GetAsync(code);
    }

    /// <summary>Marks workspaces whose expiry has passed as Expired. Run daily by a hosted service.</summary>
    public async Task<int> ExpireDueAsync()
    {
        await using var s = await db.ForSandboxAsync(transactional: true);
        var n = await s.X("UPDATE sbx.Workspace SET Status = 'Expired' WHERE Status = 'Active' AND ExpiresUtc <= @now", new { now = clock.UtcNow });
        if (n > 0) await SandboxAccessService.LogAsync(s, null, null, $"expired:{n}", null);
        await s.CommitAsync();
        return n;
    }

    public async Task<WorkspaceView> GetAsync(string code)
    {
        await using var s = await db.ForSandboxAsync();
        return await s.First<WorkspaceView>($"SELECT {Columns} FROM sbx.Workspace w WHERE w.Code = @code", new { code })
               ?? throw new NotFoundException("workspace.notFound", $"Workspace {code} not found.");
    }

    public async Task AddFeedbackAsync(FeedbackRequest r)
    {
        var ws = user.WorkspaceCode ?? throw new ForbiddenException("workspace.none", "Feedback is for sandbox workspaces.");
        if (r.Rating is not (1 or -1)) throw new RuleViolationException("feedback.rating", "Rating is thumbs up (1) or down (-1).");
        if (string.IsNullOrWhiteSpace(r.TourStep) || r.TourStep.Length > 64) throw new RuleViolationException("feedback.step", "Tour step is required.");
        await using var s = await db.ForSandboxAsync(transactional: true);
        await s.X("INSERT sbx.Feedback (FeedbackId, WorkspaceCode, PersonaCode, TourStep, Rating, Note) VALUES (NEWID(), @ws, @persona, @TourStep, @rating, @note)",
            new { ws, persona = user.PersonaCode ?? "unknown", r.TourStep, rating = (short)r.Rating, note = r.Note is { Length: > 500 } n ? n[..500] : r.Note });
        await s.CommitAsync();
    }

    public async Task<IReadOnlyList<FeedbackRow>> FeedbackAsync(string? code)
    {
        RequirePlatform();
        await using var s = await db.ForSandboxAsync();
        return await s.L<FeedbackRow>("SELECT TOP 200 WorkspaceCode, PersonaCode, TourStep, Rating, Note, CreatedUtc FROM sbx.Feedback WHERE (@code IS NULL OR WorkspaceCode = @code) ORDER BY CreatedUtc DESC", new { code });
    }

    /// <summary>Creates every workspace in the manifest that does not exist yet and leaves the rest. Returns the new codes.</summary>
    public async Task<IReadOnlyList<IssuedCode>> ProvisionManifestAsync(WorkspaceManifest manifest)
    {
        RequirePlatform();
        var issued = new List<IssuedCode>();
        HashSet<string> existing;
        await using (var s = await db.ForSandboxAsync())
            existing = (await s.L<string>("SELECT Code FROM sbx.Workspace")).ToHashSet();
        foreach (var w in manifest.Workspaces.Where(w => !existing.Contains(w.Code)))
            issued.Add(await CreateAsync(new CreateWorkspaceRequest(w.Code, w.ClientName, w.Template, w.Country, w.TimeZone, w.Languages,
                w.Branding.DisplayName, w.Branding.PrimaryColour, w.ExpiresOn)));
        return issued;
    }

    private static DateTime Expiry(DateOnly d) => d.ToDateTime(new TimeOnly(23, 59, 59), DateTimeKind.Utc);
}
