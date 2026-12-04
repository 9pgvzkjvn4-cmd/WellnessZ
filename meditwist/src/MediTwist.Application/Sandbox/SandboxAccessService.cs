using System.Text.Json;
using MediTwist.Application.Abstractions;
using MediTwist.Application.Configuration;
using MediTwist.Domain.Common;
using MediTwist.Domain.Sandbox;
using MediTwist.Domain.Tenancy;
using Microsoft.Extensions.Options;

namespace MediTwist.Application.Sandbox;

/// <summary>Wrong, unknown, locked, expired or disabled entry. The API answers 401 with the message.</summary>
public sealed class SandboxEntryRefusedException(string message) : Exception(message);

public sealed record PersonaView(string Code, string DisplayName, string ShownAs, IReadOnlyList<string> Roles, string UsedToShow);

public sealed record EnterResult(string WorkspaceCode, string DisplayName, string PrimaryColour, DateTime ExpiresUtc, IReadOnlyList<PersonaView> Personas, bool IsPlatform);

public sealed record SignInIdentity(string UserId, string DisplayName, Guid? TenantId, IReadOnlyList<string> Roles, string WorkspaceCode, string PersonaCode);

public sealed record SandboxContext(string WorkspaceCode, string DisplayName, string LogoText, string PrimaryColour, DateTime ExpiresUtc, string? PersonaCode,
    string? PersonaName, IReadOnlyList<PersonaView> Personas, string BannerText, IReadOnlyList<string> Languages, string Language, double VoiceSpeed, string ClientName);

/// <summary>
/// Access-code sign-in for the sandbox: enter with a code, pick a persona, read the context.
/// Failed entries have no tenant, so they go to sbx.AccessLog, never to the tenant audit.
/// </summary>
public sealed class SandboxAccessService(IDatabase db, IOptions<SandboxOptions> options, IUsageRecorder hasher, IClock clock, IAuditLog audit)
{
    private readonly SandboxOptions opt = options.Value;

    public static IReadOnlyList<PersonaView> PersonaList() =>
        Personas.All.Select(p => new PersonaView(p.Code, p.DisplayName, p.ShownAs, p.Roles, p.UsedToShow)).ToList();

    public async Task<EnterResult> EnterAsync(string? typedCode, string? clientAddress)
    {
        var now = clock.UtcNow;
        var parsed = AccessCode.Parse(typedCode);
        var addressHash = clientAddress is null ? null : hasher.HashUser("ip:" + clientAddress);

        if (parsed is { Workspace: Personas.PlatformCode } admin)
        {
            var stored = HashedSecret.FromCompact(opt.AdminAccessCodeHash);
            var ok = stored is not null && SecretHasher.Verify(admin.Secret, stored);
            await LogAsync(Personas.PlatformCode, null, ok ? "entered" : "failed", addressHash);
            if (!ok) throw new SandboxEntryRefusedException("That access code is not valid.");
            return new EnterResult(Personas.PlatformCode, "MediTwist vendor console", "#1F4E79", now.AddHours(opt.SessionHours),
                [new PersonaView(Personas.PlatformCode, "Platform administrator", "Vendor console", [Roles.PlatformAdmin], "Workspace console")], true);
        }

        await using var s = await db.ForSandboxAsync(transactional: true);
        var ws = parsed is null ? null : await s.First<WorkspaceSecretRow>("""
            SELECT Code, TenantId, DisplayName, PrimaryColour, ClientName, AccessCodeHash, AccessCodeSalt, AccessCodeIterations, ExpiresUtc, Status,
                   FailedAttempts, LockedUntilUtc, LanguagesJson
            FROM sbx.Workspace WITH (UPDLOCK) WHERE Code = @code
            """, new { code = parsed.Value.Workspace });
        if (ws is null || parsed is null)
        {
            // A dummy hash keeps the timing of unknown workspaces close to that of known ones.
            SecretHasher.Verify("dummy", new HashedSecret(new byte[32], new byte[16], SecretHasher.DefaultIterations));
            await LogAsync(s, parsed?.Workspace, null, "failed", addressHash);
            await s.CommitAsync();
            throw new SandboxEntryRefusedException("That access code is not valid.");
        }
        if (LockoutPolicy.IsLocked(ws.LockedUntilUtc, now))
        {
            await LogAsync(s, ws.Code, null, "locked", addressHash);
            await s.CommitAsync();
            throw new SandboxEntryRefusedException("Too many wrong codes. This workspace is locked for 15 minutes.");
        }
        if (!SecretHasher.Verify(parsed.Value.Secret, new HashedSecret(ws.AccessCodeHash, ws.AccessCodeSalt, ws.AccessCodeIterations)))
        {
            var (failures, lockUntil) = LockoutPolicy.AfterFailure(ws.FailedAttempts, now);
            await s.X("UPDATE sbx.Workspace SET FailedAttempts = @failures, LockedUntilUtc = @lockUntil WHERE Code = @Code", new { failures, lockUntil, ws.Code });
            await LogAsync(s, ws.Code, null, lockUntil is null ? "failed" : "failed-locked", addressHash);
            await s.CommitAsync();
            throw new SandboxEntryRefusedException("That access code is not valid.");
        }
        var refusal = WorkspaceRules.EntryRefusal(Enum.Parse<WorkspaceStatus>(ws.Status), ws.ExpiresUtc, now);
        if (refusal is not null)
        {
            await LogAsync(s, ws.Code, null, "refused-" + ws.Status.ToLowerInvariant(), addressHash);
            await s.CommitAsync();
            throw new SandboxEntryRefusedException(refusal);
        }
        await s.X("UPDATE sbx.Workspace SET FailedAttempts = 0, LockedUntilUtc = NULL, LastEnteredUtc = @now WHERE Code = @Code", new { now, ws.Code });
        await LogAsync(s, ws.Code, null, "entered", addressHash);
        await s.CommitAsync();
        return new EnterResult(ws.Code, ws.DisplayName, ws.PrimaryColour, ws.ExpiresUtc, PersonaList(), false);
    }

    /// <summary>Chooses a persona in an entered workspace and returns the identity for the session cookie.</summary>
    public async Task<SignInIdentity> ChoosePersonaAsync(string workspaceCode, string personaCode, string? clientAddress)
    {
        if (workspaceCode == Personas.PlatformCode)
        {
            if (personaCode != Personas.PlatformCode) throw new SandboxEntryRefusedException("Unknown persona.");
            await LogAsync(Personas.PlatformCode, Personas.PlatformCode, "persona", null);
            return new SignInIdentity("sbx:platform:platform", "Platform administrator", null, [Roles.PlatformAdmin], Personas.PlatformCode, Personas.PlatformCode);
        }
        var persona = Personas.Find(personaCode) ?? throw new RuleViolationException("persona.unknown", "Unknown persona.");
        var ws = await ActiveWorkspaceAsync(workspaceCode) ?? throw new SandboxEntryRefusedException("This workspace is not available.");
        var userId = Personas.UserId(workspaceCode, persona.Code);
        await using var s = await db.ForTenantAsync(ws.TenantId, transactional: true);
        var name = await s.Scalar<string>("SELECT DisplayName FROM core.AppUser WHERE UserId = @userId", new { userId })
                   ?? throw new SandboxEntryRefusedException("This persona does not exist in the workspace yet.");
        var roles = await s.L<string>("SELECT RoleCode FROM core.UserRole WHERE UserId = @userId", new { userId });
        using (CurrentUserAccessor.Impersonate(new ProvisioningIdentity(userId, name, ws.TenantId, roles, workspaceCode, persona.Code)))
            await audit.WriteAsync(s, new AuditEntry("sandbox.persona", "AppUser", userId, Details: new { persona = persona.Code }));
        await s.CommitAsync();
        await LogAsync(workspaceCode, persona.Code, "persona", clientAddress is null ? null : hasher.HashUser("ip:" + clientAddress));
        return new SignInIdentity(userId, name, ws.TenantId, roles, workspaceCode, persona.Code);
    }

    /// <summary>Writes sandbox.enter to the tenant audit after a successful entry.</summary>
    public async Task AuditEnterAsync(string workspaceCode)
    {
        if (workspaceCode == Personas.PlatformCode) return;
        var ws = await ActiveWorkspaceAsync(workspaceCode);
        if (ws is null) return;
        await using var s = await db.ForTenantAsync(ws.TenantId, transactional: true);
        using (CurrentUserAccessor.Impersonate(new ProvisioningIdentity($"sbx:{workspaceCode}:entry", "Access code", ws.TenantId, [], workspaceCode, null)))
            await audit.WriteAsync(s, new AuditEntry("sandbox.enter", "Workspace", workspaceCode));
        await s.CommitAsync();
    }

    public async Task<WorkspaceSecretRow?> ActiveWorkspaceAsync(string workspaceCode)
    {
        await using var s = await db.ForSandboxAsync();
        var ws = await s.First<WorkspaceSecretRow>("""
            SELECT Code, TenantId, DisplayName, PrimaryColour, ClientName, AccessCodeHash, AccessCodeSalt, AccessCodeIterations, ExpiresUtc, Status,
                   FailedAttempts, LockedUntilUtc, LanguagesJson
            FROM sbx.Workspace WHERE Code = @workspaceCode
            """, new { workspaceCode });
        return ws is not null && WorkspaceRules.EntryRefusal(Enum.Parse<WorkspaceStatus>(ws.Status), ws.ExpiresUtc, clock.UtcNow) is null ? ws : null;
    }

    /// <summary>Is a session for this workspace and tenant still valid (not reset, expired or disabled)?</summary>
    public async Task<bool> SessionValidAsync(string workspaceCode, Guid? tenantId)
    {
        if (workspaceCode == Personas.PlatformCode) return tenantId is null;
        var ws = await ActiveWorkspaceAsync(workspaceCode);
        return ws is not null && ws.TenantId == tenantId;
    }

    public async Task<SandboxContext> ContextAsync(string workspaceCode, ICurrentUser? user)
    {
        if (workspaceCode == Personas.PlatformCode)
            return new SandboxContext(Personas.PlatformCode, "MediTwist vendor console", "MT", "#1F4E79", clock.UtcNow.AddHours(opt.SessionHours),
                user?.PersonaCode, user?.DisplayName, [], opt.BannerText, ["en"], "en", 1.0, "MediTwist");
        var ws = await ActiveWorkspaceAsync(workspaceCode) ?? throw new SandboxEntryRefusedException("This workspace is not available.");
        await using var s = await db.ForTenantAsync(ws.TenantId);
        var configService = new ConfigurationService(db, user ?? new AnonymousUser(), audit);
        var ctx = await configService.ContextAsync(s, null, user?.UserId);
        async Task<T> V<T>(string key) => JsonSerializer.Deserialize<T>(await ConfigurationService.ValueAsync(s, key, ctx))!;
        var languages = await V<List<string>>("locale.enabledLanguages");
        var language = await V<string>("locale.language");
        if (!languages.Contains(language)) language = languages.FirstOrDefault() ?? "en";
        return new SandboxContext(ws.Code, await V<string>("branding.displayName"), await V<string>("branding.logoText"),
            ColourContrastSafe(await V<string>("branding.primaryColour")), ws.ExpiresUtc, user?.PersonaCode, user?.DisplayName, PersonaList(), opt.BannerText,
            languages, language, await V<double>("voice.speed"), ws.ClientName);
    }

    private static string ColourContrastSafe(string hex) => Domain.Configuration.ColourContrast.SafePrimary(hex);

    private async Task LogAsync(string? workspace, string? persona, string outcome, byte[]? addressHash)
    {
        await using var s = await db.ForSandboxAsync();
        await LogAsync(s, workspace, persona, outcome, addressHash);
    }

    public static Task LogAsync(IDbScope s, string? workspace, string? persona, string outcome, byte[]? addressHash) => s.X(
        "INSERT sbx.AccessLog (WorkspaceCode, PersonaCode, Outcome, ClientAddressHash) VALUES (@workspace, @persona, @outcome, @addressHash)",
        new { workspace = workspace is { Length: <= 32 } ? workspace : null, persona, outcome, addressHash });

    public Task LogRateLimitedAsync(string? clientAddress) =>
        LogAsync(null, null, "rate-limited", clientAddress is null ? null : hasher.HashUser("ip:" + clientAddress));

    private sealed class AnonymousUser : ICurrentUser
    {
        public bool IsAuthenticated => false;
        public string UserId => "anonymous";
        public string DisplayName => "Anonymous";
        public Guid? TenantId => null;
        public IReadOnlyList<string> Roles => [];
        public string? PersonaCode => null;
        public string? WorkspaceCode => null;
        public bool IsInRole(string role) => false;
    }
}
