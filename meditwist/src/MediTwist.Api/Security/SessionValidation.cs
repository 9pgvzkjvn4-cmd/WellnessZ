using MediTwist.Application.Abstractions;
using MediTwist.Application.Sandbox;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Extensions.Caching.Memory;

namespace MediTwist.Api.Security;

/// <summary>
/// A sandbox session ends when its workspace is reset (new tenant), disabled or expired. The check is
/// cached for 20 seconds per workspace and tenant so it does not hit the database on every request.
/// </summary>
public static class SessionValidation
{
    public static async Task ValidateAsync(CookieValidatePrincipalContext context)
    {
        var ws = context.Principal?.FindFirst(MtClaims.Workspace)?.Value;
        if (ws is null) return;
        var tenant = Guid.TryParse(context.Principal!.FindFirst(MtClaims.Tenant)?.Value, out var t) ? t : (Guid?)null;
        var cache = context.HttpContext.RequestServices.GetRequiredService<IMemoryCache>();
        var valid = await cache.GetOrCreateAsync($"session:{ws}:{tenant}", async e =>
        {
            e.AbsoluteExpirationRelativeToNow = TimeSpan.FromSeconds(20);
            return await context.HttpContext.RequestServices.GetRequiredService<SandboxAccessService>().SessionValidAsync(ws, tenant);
        });
        if (!valid)
        {
            context.RejectPrincipal();
            await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        }
    }

    public static void Forget(IMemoryCache cache, string workspace, Guid? tenantId) => cache.Remove($"session:{workspace}:{tenantId}");
}
