using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.IdentityModel.Tokens;
using MyShop.Application.Modules;

namespace MyShop.Api.Security;

public sealed class JwtOptions
{
    public string Key { get; set; } = "";
    public int ShopperHours { get; set; } = 12;
    public int StaffHours { get; set; } = 8;
}

/// <summary>Issues short-lived HS256 tokens carried in HttpOnly, SameSite=Strict cookies scoped to one tenant's API path.</summary>
public sealed class TokenService(JwtOptions options, IWebHostEnvironment env)
{
    public const string Issuer = "myshop-sandbox";
    public const string AudienceApi = "myshop-api";
    public const string AudienceMfa = "myshop-mfa";
    public const string PlatformCookie = "ms_p";
    public static string TenantCookie(string code) => $"ms_t_{code}";
    public static string CookiePath(string? tenantCode) => tenantCode is null ? "/api/platform" : $"/api/t/{tenantCode}";

    public SymmetricSecurityKey SigningKey { get; } = new(Encoding.UTF8.GetBytes(options.Key.Length >= 32 ? options.Key
        : throw new InvalidOperationException("Jwt:Key must be at least 32 characters (set Jwt__Key).")));

    public string Issue(AuthPrincipal p, DateTimeOffset now)
    {
        var claims = new List<Claim> { new("persona", p.Persona), new("name", p.DisplayName) };
        if (p.UserId is int uid) claims.Add(new("sub", uid.ToString()));
        if (p.TenantId is int tid) { claims.Add(new("tid", tid.ToString())); claims.Add(new("tcode", p.TenantCode ?? "")); }
        if (p.PartnerId is int pid) claims.Add(new("pid", pid.ToString()));
        if (p.PersonaSwitch is { } sw) claims.Add(new("switch", sw));
        if (p.StepUpAt is { } st) claims.Add(new("stepup", st.ToUnixTimeSeconds().ToString()));
        claims.AddRange(p.Roles.Distinct().Select(r => new Claim("role", r)));
        claims.AddRange(p.Amr.Distinct().Select(a => new Claim("amr", a)));
        var staff = p.Roles.Any(r => r.Contains('.') && r != "sandbox.presenter");
        var lifetime = p.Lifetime ?? TimeSpan.FromHours(staff ? options.StaffHours : options.ShopperHours);
        return Write(claims, AudienceApi, now, lifetime);
    }

    public string IssueMfaPending(int userId, DateTimeOffset now) => Write([new("sub", userId.ToString())], AudienceMfa, now, TimeSpan.FromMinutes(5));

    public int? ReadMfaPending(string? token)
    {
        if (string.IsNullOrEmpty(token)) return null;
        try
        {
            var principal = new JwtSecurityTokenHandler { MapInboundClaims = false }.ValidateToken(token, Parameters(AudienceMfa), out _);
            return int.TryParse(principal.FindFirst("sub")?.Value, out var id) ? id : null;
        }
        catch (SecurityTokenException) { return null; }
        catch (ArgumentException) { return null; }
    }

    public TokenValidationParameters Parameters(string audience) => new()
    {
        ValidIssuer = Issuer, ValidAudience = audience, IssuerSigningKey = SigningKey, ValidateLifetime = true,
        ClockSkew = TimeSpan.FromSeconds(30), NameClaimType = "name", RoleClaimType = "role", ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
    };

    private string Write(IEnumerable<Claim> claims, string audience, DateTimeOffset now, TimeSpan lifetime)
    {
        var token = new JwtSecurityToken(Issuer, audience, claims, now.UtcDateTime, now.UtcDateTime + lifetime, new SigningCredentials(SigningKey, SecurityAlgorithms.HmacSha256));
        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    public void SetCookie(HttpResponse res, string name, string? tenantCode, string value, TimeSpan maxAge) =>
        res.Cookies.Append(name, value, new CookieOptions
        {
            HttpOnly = true, SameSite = SameSiteMode.Strict, Secure = !env.IsDevelopment() && res.HttpContext.Request.IsHttps,
            Path = CookiePath(tenantCode), MaxAge = maxAge, IsEssential = true,
        });

    public void SignIn(HttpResponse res, AuthPrincipal p, DateTimeOffset now)
    {
        var token = Issue(p, now);
        var maxAge = p.Lifetime ?? TimeSpan.FromHours(12);
        if (p.TenantId is null) SetCookie(res, PlatformCookie, null, token, maxAge);
        else SetCookie(res, TenantCookie(p.TenantCode!), p.TenantCode, token, maxAge);
    }

    public void SignOut(HttpResponse res, string? tenantCode) =>
        res.Cookies.Delete(tenantCode is null ? PlatformCookie : TenantCookie(tenantCode), new CookieOptions { Path = CookiePath(tenantCode), SameSite = SameSiteMode.Strict, HttpOnly = true });

    /// <summary>Rebuilds a principal from the current claims (used for step-up re-issue).</summary>
    public static AuthPrincipal FromClaims(ClaimsPrincipal u, DateTimeOffset? stepUpAt = null) => new(
        int.TryParse(u.FindFirst("sub")?.Value, out var uid) ? uid : null,
        int.TryParse(u.FindFirst("tid")?.Value, out var tid) ? tid : null,
        u.FindFirst("tcode")?.Value, u.FindFirst("persona")?.Value ?? "guest", u.FindFirst("name")?.Value ?? "",
        u.FindAll("role").Select(c => c.Value).ToArray(), u.FindAll("amr").Select(c => c.Value).ToArray(),
        int.TryParse(u.FindFirst("pid")?.Value, out var pid) ? pid : null, u.FindFirst("switch")?.Value,
        stepUpAt ?? (long.TryParse(u.FindFirst("stepup")?.Value, out var st) ? DateTimeOffset.FromUnixTimeSeconds(st) : null));
}
