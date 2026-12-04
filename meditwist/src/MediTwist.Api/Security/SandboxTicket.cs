using Microsoft.AspNetCore.DataProtection;

namespace MediTwist.Api.Security;

/// <summary>
/// After a correct access code the browser gets a short-lived encrypted ticket naming the workspace.
/// The persona is chosen with that ticket; the code itself is never stored in the browser.
/// </summary>
public sealed class SandboxTicket(IDataProtectionProvider provider)
{
    public const string CookieName = "__Host-meditwist-ticket";
    private readonly ITimeLimitedDataProtector protector = provider.CreateProtector("MediTwist.SandboxTicket.v1").ToTimeLimitedDataProtector();

    public void Issue(HttpResponse response, string workspaceCode, TimeSpan lifetime) =>
        response.Cookies.Append(CookieName, protector.Protect(workspaceCode, lifetime), Options(lifetime));

    public string? Read(HttpRequest request)
    {
        if (!request.Cookies.TryGetValue(CookieName, out var value) || string.IsNullOrEmpty(value)) return null;
        try { return protector.Unprotect(value); }
        catch (System.Security.Cryptography.CryptographicException) { return null; }
    }

    public static void Clear(HttpResponse response) => response.Cookies.Delete(CookieName, Options(TimeSpan.Zero));

    private static CookieOptions Options(TimeSpan lifetime) => new()
    {
        HttpOnly = true, Secure = true, SameSite = SameSiteMode.Strict, Path = "/", IsEssential = true,
        MaxAge = lifetime > TimeSpan.Zero ? lifetime : null
    };
}
