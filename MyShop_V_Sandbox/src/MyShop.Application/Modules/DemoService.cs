using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using Dapper;
using MyShop.Domain;
using MyShop.Domain.Identity;

namespace MyShop.Application.Modules;

public interface IDemoSeeder
{
    /// <summary>Global reference data: GPC subset, catalogue, partners, element templates, config templates. Idempotent.</summary>
    Task EnsureGlobalAsync(CancellationToken ct = default);
    /// <summary>Seeds one tenant deterministically from ops.DemoClient (SeedValue, AnchorDate, Segments).</summary>
    Task SeedTenantAsync(int tenantId, CancellationToken ct = default);
}

public sealed class SandboxOptions
{
    public bool Enabled { get; set; }
    public int InviteDays { get; set; } = 14;
    public int DeleteAfterSuspendDays { get; set; } = 30;
    public string? BaseDomain { get; set; }
    public string PublicBaseUrl { get; set; } = "http://localhost:8080";
    public string PlatformAllowedCidrs { get; set; } = "0.0.0.0/0,::/0";
    public bool SeedDefaultTenants { get; set; } = true;
    public string PlatformPassword { get; set; } = "";
    public int PickSimulatorSeconds { get; set; } = 25;
    public int CourierSimulatorSeconds { get; set; } = 30;
    public int SyntheticShoppers { get; set; } = 2000;
}

/// <summary>S2: demo client lifecycle — create from template, invites, persona switcher, Demo Inbox, reset, suspend, expire, delete.</summary>
public sealed class DemoService(IDbFactory db, IDemoSeeder seeder, IFileStore files, ICache cache, IClock clock, SandboxOptions options)
{
    public sealed record CreateClientInput(string Code, string Name, string TemplateCode, string PrimaryColour, string? LogoBase64, string? Tier, int? InviteDays);

    public async Task<object> TemplatesAsync()
    {
        await using var c = await db.OpenGlobalAsync();
        return await c.QueryAsync("SELECT TemplateCode, Name, Market, Currency, Languages FROM config.ConfigTemplate ORDER BY TemplateCode");
    }

    public async Task<object> CreateClientAsync(RequestContext ctx, CreateClientInput i, CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();
        var code = i.Code.Trim().ToLowerInvariant();
        if (!System.Text.RegularExpressions.Regex.IsMatch(code, "^[a-z0-9][a-z0-9-]{2,38}$")) throw new DomainException("code_invalid", "Use 3-39 lower-case letters, digits or dashes.");
        if (!System.Text.RegularExpressions.Regex.IsMatch(i.PrimaryColour, "^#[0-9A-Fa-f]{6}$")) throw new DomainException("colour_invalid", "Colour must be #RRGGBB.");
        await using var c = await db.OpenPlatformAsync(ct);
        var tpl = await c.QuerySingleOrDefaultAsync("SELECT * FROM config.ConfigTemplate WHERE TemplateCode = @t", new { t = i.TemplateCode }) ?? throw new NotFoundException($"Template {i.TemplateCode}");
        if (await c.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM platform.Tenant WHERE Code = @code", new { code }) > 0) throw new DomainException("code_taken", "This tenant code is already used.", 409);
        var templateDoc = System.Text.Json.Nodes.JsonNode.Parse((string)tpl.Json)!;
        var segments = string.Join(',', templateDoc["segments"]!.AsArray().Select(x => x!.GetValue<int>()));
        int tenantId;
        await using (var tx = await c.BeginTransactionAsync(ct))
        {
            tenantId = await c.ExecuteScalarAsync<int>(@"INSERT platform.Tenant(Code, Name, TemplateCode, Market, Currency, Languages, Status, IsDemo, SubscriptionTier)
                OUTPUT inserted.TenantId VALUES (@code, @Name, @tc, @m, @cur, @langs, 'Active', 1, @tier)",
                new { code, i.Name, tc = i.TemplateCode, m = (string)tpl.Market, cur = (string)tpl.Currency, langs = (string)tpl.Languages, tier = i.Tier ?? "Growth" }, tx);
            await c.ExecuteAsync(@"INSERT ops.DemoClient(TenantId, ClientName, PrimaryColour, Segments, SeedValue, AnchorDate, DemoPassword, DemoTotpSecret, InviteDays, ExpiresAt, CreatedBy)
                VALUES (@tenantId, @Name, @PrimaryColour, @segments, @seed, @anchor, @pwd, @totp, @days, @exp, @actor)",
                new { tenantId, i.Name, i.PrimaryColour, segments, seed = StableSeed(code), anchor = DateOnly.FromDateTime(clock.UtcNow).ToDateTime(TimeOnly.MinValue),
                      pwd = NewPassword(), totp = Totp.NewSecret(), days = i.InviteDays ?? options.InviteDays, exp = clock.UtcNow.AddDays(i.InviteDays ?? options.InviteDays), actor = ctx.Actor }, tx);
            await Audit.WriteAsync(c, tx, tenantId, ctx.Actor, "tenant.created", "Tenant", tenantId, new { code, i.TemplateCode });
            await tx.CommitAsync(ct);
        }
        if (!string.IsNullOrWhiteSpace(i.LogoBase64)) await SaveLogoAsync(c, tenantId, i.LogoBase64);
        await seeder.SeedTenantAsync(tenantId, ct);
        return new { tenantId, code, seconds = Math.Round(sw.Elapsed.TotalSeconds, 1), storeUrl = Url(code, "store"), adminUrl = Url(code, "admin") };
    }

    private async Task SaveLogoAsync(System.Data.Common.DbConnection c, int tenantId, string logoBase64)
    {
        var comma = logoBase64.IndexOf(',');
        var bytes = Convert.FromBase64String(comma >= 0 ? logoBase64[(comma + 1)..] : logoBase64);
        if (bytes.Length > 512 * 1024) throw new DomainException("logo_size", "Logo must be under 512 KB.");
        var (clean, _, ext) = ImageSanitizer.Strip(bytes, "logo");
        var path = await files.SaveAsync(tenantId, "brand", ext, clean);
        await c.ExecuteAsync("UPDATE ops.DemoClient SET LogoPath = @path WHERE TenantId = @tenantId", new { path, tenantId });
    }

    public string Url(string code, string app) => options.BaseDomain is { Length: > 0 } d
        ? $"https://{code}.{d}/t/{code}/{app}" : $"{options.PublicBaseUrl.TrimEnd('/')}/t/{code}/{app}";

    public static int StableSeed(string code) => BitConverter.ToInt32(SHA256.HashData(Encoding.UTF8.GetBytes(code)), 0) & 0x7fffffff;
    private static string NewPassword() => "Demo-" + Convert.ToHexString(RandomNumberGenerator.GetBytes(5)).ToLowerInvariant();

    /// <summary>Restores one tenant to its seeded state. Other tenants are untouched (purge is scoped by TenantId under RLS + explicit filter).</summary>
    public async Task<object> ResetAsync(RequestContext ctx, int tenantId, CancellationToken ct = default)
    {
        if (!ctx.IsPlatform) TenantAccess.Ensure(ctx, tenantId);
        var sw = Stopwatch.StartNew();
        await using (var c = await db.OpenPlatformAsync(ct))
        {
            var status = await c.ExecuteScalarAsync<string?>("SELECT Status FROM platform.Tenant WHERE TenantId = @tenantId", new { tenantId }) ?? throw new NotFoundException("Tenant");
            if (status == "Deleted") throw new DomainException("tenant_deleted", "Tenant is deleted.", 409);
            await c.ExecuteAsync("ops.usp_PurgeTenant", new { TenantId = tenantId, IncludeIdentity = true }, commandType: System.Data.CommandType.StoredProcedure, commandTimeout: 120);
            await c.ExecuteAsync("UPDATE ops.DemoClient SET AnchorDate = CAST(SYSUTCDATETIME() AS date) WHERE TenantId = @tenantId", new { tenantId });
        }
        await seeder.SeedTenantAsync(tenantId, ct);
        cache.Remove($"config:{tenantId}");
        var ms = (int)sw.ElapsedMilliseconds;
        await using (var c = await db.OpenPlatformAsync(ct))
        {
            await c.ExecuteAsync("UPDATE ops.DemoClient SET LastResetAt = SYSUTCDATETIME(), LastResetMs = @ms WHERE TenantId = @tenantId", new { ms, tenantId });
            await Audit.WriteAsync(c, null, tenantId, ctx.Actor, "tenant.reset", "Tenant", tenantId, new { ms });
        }
        return new { tenantId, seconds = Math.Round(ms / 1000.0, 1) };
    }

    public async Task<object> SetStatusAsync(RequestContext ctx, int tenantId, string action)
    {
        await using var c = await db.OpenPlatformAsync();
        await using var tx = await c.BeginTransactionAsync();
        var sql = action switch
        {
            "suspend" => "UPDATE platform.Tenant SET Status = 'Suspended', SuspendedAt = SYSUTCDATETIME(), DeleteAfter = DATEADD(day, @d, SYSUTCDATETIME()) WHERE TenantId = @tenantId AND Status = 'Active'",
            "resume" => "UPDATE platform.Tenant SET Status = 'Active', SuspendedAt = NULL, DeleteAfter = NULL WHERE TenantId = @tenantId AND Status = 'Suspended'",
            "extend" => "UPDATE ops.DemoClient SET ExpiresAt = DATEADD(day, InviteDays, SYSUTCDATETIME()) WHERE TenantId = @tenantId",
            _ => throw new DomainException("action", "Unknown action."),
        };
        var n = await c.ExecuteAsync(sql, new { tenantId, d = options.DeleteAfterSuspendDays }, tx);
        await Audit.WriteAsync(c, tx, tenantId, ctx.Actor, $"tenant.{action}", "Tenant", tenantId);
        await tx.CommitAsync();
        cache.Remove($"tenant:{await c.ExecuteScalarAsync<string>("SELECT Code FROM platform.Tenant WHERE TenantId = @tenantId", new { tenantId })}");
        return new { changed = n > 0 };
    }

    public async Task<object> DeleteAsync(RequestContext ctx, int tenantId)
    {
        await using var c = await db.OpenPlatformAsync();
        await c.ExecuteAsync("ops.usp_PurgeTenant", new { TenantId = tenantId, IncludeIdentity = true }, commandType: System.Data.CommandType.StoredProcedure, commandTimeout: 120);
        await c.ExecuteAsync("UPDATE ops.DemoInvite SET RevokedAt = SYSUTCDATETIME() WHERE TenantId = @tenantId AND RevokedAt IS NULL", new { tenantId });
        await c.ExecuteAsync("UPDATE platform.Tenant SET Status = 'Deleted' WHERE TenantId = @tenantId", new { tenantId });
        await files.DeleteTenantAsync(tenantId);
        cache.Remove($"tenant:{await c.ExecuteScalarAsync<string>("SELECT Code FROM platform.Tenant WHERE TenantId = @tenantId", new { tenantId })}");
        await Audit.WriteAsync(c, null, tenantId, ctx.Actor, "tenant.deleted", "Tenant", tenantId);
        return new { deleted = true };
    }

    /// <summary>Expiry job: invite window over → suspended; suspended for 30 more days → deleted (with an audit record).</summary>
    public async Task<int> ExpireAsync(CancellationToken ct)
    {
        await using var c = await db.OpenPlatformAsync(ct);
        var toSuspend = (await c.QueryAsync<int>("SELECT t.TenantId FROM platform.Tenant t JOIN ops.DemoClient d ON d.TenantId = t.TenantId WHERE t.Status = 'Active' AND d.ExpiresAt < SYSUTCDATETIME()")).ToList();
        var system = new RequestContext { Actor = "expiry-job" };
        foreach (var t in toSuspend) await SetStatusAsync(system, t, "suspend");
        var toDelete = (await c.QueryAsync<int>("SELECT TenantId FROM platform.Tenant WHERE Status = 'Suspended' AND DeleteAfter < SYSUTCDATETIME()")).ToList();
        foreach (var t in toDelete) await DeleteAsync(system, t);
        return toSuspend.Count + toDelete.Count;
    }

    // ---------- Invites ----------
    public async Task<object> CreateInviteAsync(RequestContext ctx, int tenantId, string label, string persona, int? days)
    {
        var p = Personas.Get(persona == "presenter" ? "everyday" : persona);
        if (p.IsPlatform) throw new DomainException("persona", "Invites map to tenant personas only.");
        var token = Base64Url(RandomNumberGenerator.GetBytes(24));
        await using var c = await db.OpenTenantAsync(tenantId);
        var code = await c.ExecuteScalarAsync<string>("SELECT Code FROM platform.Tenant WHERE TenantId = @tenantId", new { tenantId });
        var exp = clock.UtcNow.AddDays(days ?? options.InviteDays);
        await using var tx = await c.BeginTransactionAsync();
        var id = await c.ExecuteScalarAsync<int>("INSERT ops.DemoInvite(TenantId, Label, PersonaCode, TokenHash, ExpiresAt) OUTPUT inserted.InviteId VALUES (@tenantId, @label, @persona, @h, @exp)",
            new { tenantId, label, persona, h = SHA256.HashData(Encoding.ASCII.GetBytes(token)), exp }, tx);
        await Audit.WriteAsync(c, tx, tenantId, ctx.Actor, "invite.created", "DemoInvite", id, new { label, persona });
        await tx.CommitAsync();
        return new { inviteId = id, link = Url(code!, $"invite/{token}"), expiresAt = exp, note = "The link is shown once. Anyone with it can open this demo until it expires." };
    }

    public async Task<object> InvitesAsync(int tenantId)
    {
        await using var c = await db.OpenTenantAsync(tenantId);
        return await c.QueryAsync("SELECT InviteId, Label, PersonaCode, ExpiresAt, CreatedAt, RevokedAt, LastUsedAt FROM ops.DemoInvite WHERE TenantId = @tenantId ORDER BY InviteId DESC", new { tenantId });
    }

    public async Task RevokeInviteAsync(RequestContext ctx, int tenantId, int inviteId)
    {
        await using var c = await db.OpenTenantAsync(tenantId);
        await c.ExecuteAsync("UPDATE ops.DemoInvite SET RevokedAt = SYSUTCDATETIME() WHERE TenantId = @tenantId AND InviteId = @inviteId", new { tenantId, inviteId });
        await Audit.WriteAsync(c, null, tenantId, ctx.Actor, "invite.revoked", "DemoInvite", inviteId);
    }

    /// <summary>Invite link → presenter session for that tenant (persona switcher, Demo Inbox, reset) + demo staff credentials.</summary>
    public async Task<(AuthPrincipal Principal, object Info)> ExchangeInviteAsync(TenantInfo tenant, string token)
    {
        await using var c = await db.OpenTenantAsync(tenant.TenantId);
        var inv = await c.QuerySingleOrDefaultAsync("SELECT InviteId, Label, PersonaCode, ExpiresAt, RevokedAt FROM ops.DemoInvite WHERE TenantId = @t AND TokenHash = @h",
            new { t = tenant.TenantId, h = SHA256.HashData(Encoding.ASCII.GetBytes(token)) }) ?? throw new DomainException("invite_invalid", "This invite link is not valid.", 401);
        if (inv.RevokedAt is not null || (DateTime)inv.ExpiresAt < clock.UtcNow) throw new DomainException("invite_expired", "This invite link has expired.", 401);
        await c.ExecuteAsync("UPDATE ops.DemoInvite SET LastUsedAt = SYSUTCDATETIME() WHERE InviteId = @id", new { id = (int)inv.InviteId });
        var info = await DemoCredentialsAsync(tenant.TenantId);
        var lifetime = TimeSpan.FromHours(Math.Min(12, ((DateTime)inv.ExpiresAt - clock.UtcNow).TotalHours));
        var principal = new AuthPrincipal(null, tenant.TenantId, tenant.Code, "presenter", (string)inv.Label, ["sandbox.presenter"], ["invite"], PersonaSwitch: "tenant", Lifetime: lifetime);
        return (principal, new { label = (string)inv.Label, startPersona = (string)inv.PersonaCode, expiresAt = (DateTime)inv.ExpiresAt, credentials = info });
    }

    public async Task<object> DemoCredentialsAsync(int tenantId)
    {
        await using var c = await db.OpenPlatformAsync();
        var d = await c.QuerySingleAsync("SELECT d.DemoPassword, d.DemoTotpSecret, t.Code FROM ops.DemoClient d JOIN platform.Tenant t ON t.TenantId = d.TenantId WHERE d.TenantId = @tenantId", new { tenantId });
        var staff = await c.QueryAsync("SELECT PersonaCode, DisplayName, Email FROM idn.[User] WHERE TenantId = @tenantId AND PersonaCode IS NOT NULL AND PasswordHash IS NOT NULL ORDER BY UserId", new { tenantId });
        return new { staffPassword = (string)d.DemoPassword, totpSecret = (string)d.DemoTotpSecret, totpUri = Totp.OtpAuthUri((string)d.DemoTotpSecret, (string)d.Code, "MyShop Sandbox"), staff };
    }

    public async Task<object> TotpNowAsync(int tenantId)
    {
        await using var c = await db.OpenPlatformAsync();
        var s = await c.ExecuteScalarAsync<string>("SELECT DemoTotpSecret FROM ops.DemoClient WHERE TenantId = @tenantId", new { tenantId });
        var now = DateTimeOffset.UtcNow;
        return new { code = Totp.Code(s!, now), secondsLeft = 30 - (int)(now.ToUnixTimeSeconds() % 30) };
    }

    // ---------- Persona switcher (sandbox only) ----------
    public IReadOnlyList<Persona> SwitchablePersonas(RequestContext ctx) =>
        Personas.All.Where(p => !p.IsPlatform || (ctx.PersonaSwitcher && ctx.IsPlatform) || ctx.Persona is "operator").ToList();

    public async Task<AuthPrincipal> SwitchAsync(RequestContext ctx, string personaCode, string switchMode)
    {
        var p = Personas.Get(personaCode);
        if (p.IsPlatform && switchMode != "platform") throw new DomainException("forbidden", "Platform personas are only available to platform staff.", 403);
        if (p.Code == "guest") return new AuthPrincipal(null, ctx.Tenant?.TenantId, ctx.Tenant?.Code, "guest", "Guest", ["sandbox.presenter"], ["sandbox-switch"], PersonaSwitch: switchMode);
        await using var c = await db.OpenGlobalAsync();
        var u = p.IsPlatform
            ? await c.QuerySingleOrDefaultAsync("SELECT UserId, DisplayName, PartnerId FROM idn.[User] WHERE TenantId IS NULL AND PersonaCode = @code", new { code = p.Code })
            : await c.QuerySingleOrDefaultAsync("SELECT UserId, DisplayName, PartnerId FROM idn.[User] WHERE TenantId = @t AND PersonaCode = @code", new { t = ctx.TenantId, code = p.Code });
        if (u is null) throw new NotFoundException($"Persona account '{p.Code}'");
        var roles = (await c.QueryAsync<string>("SELECT RoleCode FROM idn.UserRole WHERE UserId = @id", new { id = (int)u.UserId })).Append("sandbox.presenter").ToArray();
        await using (var pc = await db.OpenPlatformAsync())
            await Audit.WriteAsync(pc, null, ctx.Tenant?.TenantId, ctx.Actor, "sandbox.persona.switch", "User", (int)u.UserId, new { persona = p.Code });
        // MFA for staff personas is satisfied by the sandbox switch (the presenter proved the invite); step-up still asks for the demo TOTP.
        return new AuthPrincipal((int)u.UserId, p.IsPlatform ? null : ctx.Tenant?.TenantId, p.IsPlatform ? null : ctx.Tenant?.Code, p.Code, (string)u.DisplayName, roles,
            p.Group == "Shopper" ? ["otp", "sandbox-switch"] : ["mfa", "sandbox-switch"], (int?)u.PartnerId, PersonaSwitch: switchMode);
    }

    public async Task<object> InboxAsync(RequestContext ctx, string? recipient)
    {
        await using var c = await db.OpenAsync(ctx);
        return await c.QueryAsync("SELECT TOP 100 MessageId, Channel, Recipient, Subject, Body, CreatedAt FROM ops.DemoMessage WHERE TenantId = @t AND (@recipient IS NULL OR Recipient = @recipient) ORDER BY MessageId DESC",
            new { t = ctx.TenantId, recipient });
    }

    public async Task LogUsageAsync(RequestContext ctx, string path)
    {
        if (ctx.Tenant is null) return;
        await using var c = await db.OpenAsync(ctx);
        await c.ExecuteAsync("INSERT ops.DemoUsage(TenantId, PersonaCode, Path) VALUES (@t, @p, @path)", new { t = ctx.TenantId, p = ctx.Persona, path = path.Length > 300 ? path[..300] : path });
    }

    private static string Base64Url(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
