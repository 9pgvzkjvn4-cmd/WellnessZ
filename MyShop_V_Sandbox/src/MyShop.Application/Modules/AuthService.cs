using System.Security.Cryptography;
using Dapper;
using MyShop.Domain;
using MyShop.Domain.Identity;
using MyShop.Domain.Sandbox;

namespace MyShop.Application.Modules;

public sealed class AuthOptions
{
    public string PlatformTotpSecret { get; set; } = "";
    /// <summary>Sandbox only: also return the one-time code to the caller so a client exploring alone can sign in. Never set outside the sandbox.</summary>
    public bool SandboxEchoCodes { get; set; }
}

/// <summary>S1: shopper one-time codes (Demo Inbox), staff password + TOTP, step-up re-verification.</summary>
public sealed class AuthService(IDbFactory db, IMessageSender messages, IClock clock, AuthOptions options)
{
    public async Task<object> RequestCodeAsync(TenantInfo tenant, string contact)
    {
        SandboxContactRules.EnsureTestContact(contact);
        var dest = SandboxContactRules.Normalize(contact);
        await using var c = await db.OpenTenantAsync(tenant.TenantId);
        var recent = await c.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM idn.OneTimeCode WHERE TenantId = @t AND Destination = @dest AND CreatedAt > DATEADD(minute, -10, SYSUTCDATETIME())", new { t = tenant.TenantId, dest });
        if (recent >= 5) throw new DomainException("rate_limited", "Too many codes requested. Wait a few minutes.", 429);
        var code = OneTimeCodes.NewCode();
        var salt = RandomNumberGenerator.GetBytes(16);
        await using var tx = await c.BeginTransactionAsync();
        await c.ExecuteAsync("INSERT idn.OneTimeCode(TenantId, Destination, CodeHash, Salt, ExpiresAt) VALUES (@t, @dest, @h, @salt, @exp)",
            new { t = tenant.TenantId, dest, h = OneTimeCodes.Hash(code, salt), salt, exp = clock.UtcNow + OneTimeCodes.Lifetime }, tx);
        await messages.SendAsync(c, tx, tenant.TenantId, SandboxContactRules.IsEmail(dest) ? "Email" : "SMS", dest, $"{tenant.Name} sign-in code",
            $"{code} is your {tenant.Name} sign-in code. It expires in 5 minutes. Never share it.");
        await tx.CommitAsync();
        return new { sent = true, channel = SandboxContactRules.IsEmail(dest) ? "Email" : "SMS", expiresInSeconds = (int)OneTimeCodes.Lifetime.TotalSeconds, demoInbox = true,
            demoCode = options.SandboxEchoCodes ? code : null };
    }

    public async Task<AuthPrincipal> VerifyCodeAsync(TenantInfo tenant, string contact, string code)
    {
        var dest = SandboxContactRules.Normalize(contact);
        await using var c = await db.OpenTenantAsync(tenant.TenantId);
        await using var tx = await c.BeginTransactionAsync();
        var row = await c.QuerySingleOrDefaultAsync(@"SELECT TOP 1 CodeId, CodeHash, Salt, ExpiresAt, Attempts FROM idn.OneTimeCode WITH (UPDLOCK)
            WHERE TenantId = @t AND Destination = @dest AND ConsumedAt IS NULL ORDER BY CodeId DESC", new { t = tenant.TenantId, dest }, tx)
            ?? throw new DomainException("code_invalid", "Request a new code.", 401);
        if ((DateTime)row.ExpiresAt < clock.UtcNow) throw new DomainException("code_expired", "This code has expired. Request a new one.", 401);
        if ((int)row.Attempts >= OneTimeCodes.MaxAttempts) throw new DomainException("code_locked", "Too many attempts. Request a new code.", 429);
        if (!OneTimeCodes.Matches(code.Trim(), (byte[])row.Salt, (byte[])row.CodeHash))
        {
            await c.ExecuteAsync("UPDATE idn.OneTimeCode SET Attempts = Attempts + 1 WHERE CodeId = @id", new { id = (long)row.CodeId }, tx);
            await tx.CommitAsync();
            throw new DomainException("code_invalid", "That code is not right.", 401);
        }
        await c.ExecuteAsync("UPDATE idn.OneTimeCode SET ConsumedAt = @now WHERE CodeId = @id", new { now = clock.UtcNow, id = (long)row.CodeId }, tx);
        var isEmail = SandboxContactRules.IsEmail(dest);
        var user = await c.QuerySingleOrDefaultAsync($"SELECT UserId, DisplayName, PersonaCode FROM idn.[User] WHERE TenantId = @t AND {(isEmail ? "Email" : "Phone")} = @dest", new { t = tenant.TenantId, dest }, tx);
        int uid;
        string name;
        if (user is null)
        {
            var district = await c.ExecuteScalarAsync<string?>("SELECT TOP 1 District FROM tenant.Store WHERE TenantId = @t ORDER BY StoreId", new { t = tenant.TenantId }, tx);
            name = isEmail ? dest.Split('@')[0] : $"Shopper {dest[^4..]}";
            // New accounts are verified by the code itself; Pulse integrity rules still exclude votes from accounts < 24 h old.
            uid = await c.ExecuteScalarAsync<int>(@"INSERT idn.[User](TenantId, DisplayName, Email, Phone, IsVerified, District, CreatedAt) OUTPUT inserted.UserId
                VALUES (@t, @name, @email, @phone, 1, @district, @now)", new { t = tenant.TenantId, name, email = isEmail ? dest : null, phone = isEmail ? null : dest, district, now = clock.UtcNow }, tx);
            await c.ExecuteAsync("INSERT idn.UserRole(UserId, RoleCode) VALUES (@uid, 'shopper')", new { uid }, tx);
        }
        else { uid = (int)user.UserId; name = (string)user.DisplayName; }
        await Audit.WriteAsync(c, tx, tenant.TenantId, $"user:{uid}", "auth.otp.signin", "User", uid);
        await tx.CommitAsync();
        var roles = (await RolesAsync(uid)).ToArray();
        string persona = (string?)user?.PersonaCode ?? "shopper";
        return new AuthPrincipal(uid, tenant.TenantId, tenant.Code, persona, name, roles, ["otp"]);
    }

    private async Task<IEnumerable<string>> RolesAsync(int uid)
    {
        await using var c = await db.OpenGlobalAsync();
        return await c.QueryAsync<string>("SELECT RoleCode FROM idn.UserRole WHERE UserId = @uid", new { uid });
    }

    /// <summary>Staff step 1: password. Returns the user id that must complete TOTP (step 2).</summary>
    public async Task<int> StaffPasswordAsync(TenantInfo? tenant, string email, string password)
    {
        await using var c = await db.OpenGlobalAsync();
        var u = await c.QuerySingleOrDefaultAsync("SELECT UserId, PasswordHash, LockedUntil FROM idn.[User] WHERE Email = @email AND ((@t IS NULL AND TenantId IS NULL) OR TenantId = @t)",
            new { email = email.Trim().ToLowerInvariant(), t = tenant?.TenantId });
        if (u is null || u.PasswordHash is null || !Passwords.Verify(password, (string)u.PasswordHash))
            throw new DomainException("signin_failed", "E-mail or password is not right.", 401);
        if (u.LockedUntil is DateTime lu && lu > clock.UtcNow) throw new DomainException("locked", "Account temporarily locked.", 423);
        return (int)u.UserId;
    }

    /// <summary>Staff step 2: TOTP. Tenant staff use the tenant's demo TOTP secret (shown on the invite page); platform staff use the platform secret.</summary>
    public async Task<AuthPrincipal> StaffTotpAsync(int userId, string code)
    {
        await using var c = await db.OpenGlobalAsync();
        var u = await c.QuerySingleAsync("SELECT u.UserId, u.TenantId, u.DisplayName, u.PersonaCode, u.PartnerId, t.Code AS TenantCode FROM idn.[User] u LEFT JOIN platform.Tenant t ON t.TenantId = u.TenantId WHERE u.UserId = @userId", new { userId });
        var secret = await SecretForAsync((int?)u.TenantId);
        if (!Totp.Verify(secret, code.Trim(), clock.UtcNow)) throw new DomainException("totp_invalid", "Authenticator code is not right.", 401);
        var roles = (await RolesAsync(userId)).ToArray();
        return new AuthPrincipal(userId, (int?)u.TenantId, (string?)u.TenantCode, (string?)u.PersonaCode ?? "staff", (string)u.DisplayName, roles, ["pwd", "otp", "mfa"], (int?)u.PartnerId,
            PersonaSwitch: u.TenantId is null ? "platform" : null);
    }

    public async Task<string> SecretForAsync(int? tenantId)
    {
        if (tenantId is null) return options.PlatformTotpSecret;
        await using var c = await db.OpenPlatformAsync();
        return await c.ExecuteScalarAsync<string?>("SELECT DemoTotpSecret FROM ops.DemoClient WHERE TenantId = @tenantId", new { tenantId })
               ?? throw new DomainException("totp_unavailable", "No authenticator configured for this tenant.", 409);
    }

    /// <summary>Step-up: re-verify a TOTP code; the API re-issues the token with a fresh step-up time (valid 5 minutes).</summary>
    public async Task VerifyStepUpAsync(RequestContext ctx, string code)
    {
        var staff = ctx.Roles.Any(r => r.Contains('.'));
        if (!staff) throw new DomainException("forbidden", "Step-up is for staff accounts.", 403);
        var secret = await SecretForAsync(ctx.IsPlatform && ctx.Tenant is null ? null : ctx.Tenant?.TenantId);
        if (!Totp.Verify(secret, code.Trim(), clock.UtcNow)) throw new DomainException("totp_invalid", "Authenticator code is not right.", 401);
        await using var c = await db.OpenPlatformAsync();
        await Audit.WriteAsync(c, null, ctx.Tenant?.TenantId, ctx.Actor, "auth.stepup", "User", ctx.UserId);
    }
}
