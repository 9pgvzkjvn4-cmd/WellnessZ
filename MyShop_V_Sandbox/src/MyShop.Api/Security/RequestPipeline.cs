using System.Net;
using Dapper;
using Microsoft.AspNetCore.Diagnostics;
using MyShop.Application;
using MyShop.Domain;

namespace MyShop.Api.Security;

/// <summary>Resolves the tenant from the /api/t/{code} path and fills the scoped RequestContext from the token.</summary>
public sealed class ContextMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext http, RequestContext ctx, IDbFactory db, ICache cache)
    {
        var path = http.Request.Path.Value ?? "";
        string? code = null;
        if (path.StartsWith("/api/t/", StringComparison.Ordinal))
        {
            var rest = path["/api/t/".Length..];
            code = rest.Split('/', 2)[0].ToLowerInvariant();
            var tenant = await cache.GetOrAddAsync($"tenant:{code}", TimeSpan.FromSeconds(15), async () =>
            {
                await using var c = await db.OpenGlobalAsync();
                return await c.QuerySingleOrDefaultAsync<TenantRow>("SELECT TenantId, Code, Name, Market, Currency, Languages, Status, TemplateCode FROM platform.Tenant WHERE Code = @code", new { code })
                       ?? new TenantRow { TenantId = 0 };
            });
            if (tenant.TenantId == 0 || tenant.Status == "Deleted") { await Problem(http, 404, "tenant_not_found", "This demo shop does not exist (or was deleted)."); return; }
            if (tenant.Status == "Suspended") { await Problem(http, 423, "tenant_suspended", "This demo is suspended. Ask your MyShop contact to resume it."); return; }
            ctx.Tenant = new TenantInfo(tenant.TenantId, tenant.Code, tenant.Name, tenant.Market, tenant.Currency, tenant.Languages, tenant.Status, tenant.TemplateCode);
        }
        var u = http.User;
        if (u.Identity?.IsAuthenticated == true)
        {
            var tid = u.FindFirst("tid")?.Value;
            if (ctx.Tenant is not null && tid is not null && tid != ctx.Tenant.TenantId.ToString())
            { await Problem(http, 403, "tenant_mismatch", "This session belongs to another shop."); return; }
            if (ctx.Tenant is not null && tid is null)
            { http.User = new System.Security.Claims.ClaimsPrincipal(new System.Security.Claims.ClaimsIdentity()); } // platform token on a tenant path: anonymous here
            else
            {
                ctx.UserId = int.TryParse(u.FindFirst("sub")?.Value, out var uid) ? uid : null;
                ctx.Persona = u.FindFirst("persona")?.Value;
                foreach (var r in u.FindAll("role")) ctx.Roles.Add(r.Value);
                foreach (var a in u.FindAll("amr")) ctx.Amr.Add(a.Value);
                ctx.PartnerId = int.TryParse(u.FindFirst("pid")?.Value, out var pid) ? pid : null;
                ctx.StepUpAt = long.TryParse(u.FindFirst("stepup")?.Value, out var st) ? DateTimeOffset.FromUnixTimeSeconds(st) : null;
                ctx.PersonaSwitcher = u.FindFirst("switch") is not null;
                ctx.Actor = $"{ctx.Persona ?? "user"}:{ctx.UserId?.ToString() ?? u.FindFirst("name")?.Value ?? "?"}";
            }
        }
        await next(http);
    }

    private sealed class TenantRow
    {
        public int TenantId { get; set; } public string Code { get; set; } = ""; public string Name { get; set; } = ""; public string Market { get; set; } = "";
        public string Currency { get; set; } = ""; public string Languages { get; set; } = ""; public string Status { get; set; } = ""; public string TemplateCode { get; set; } = "";
    }

    public static Task Problem(HttpContext http, int status, string code, string detail)
    {
        http.Response.StatusCode = status;
        return http.Response.WriteAsJsonAsync(new { type = $"https://myshop.example/problems/{code}", title = code, status, detail, code }, (System.Text.Json.JsonSerializerOptions?)null, "application/problem+json");
    }
}

/// <summary>CSRF defence for cookie auth: state-changing API calls must carry the X-MyShop header (cross-site forms cannot set it).</summary>
public sealed class CsrfMiddleware(RequestDelegate next)
{
    public Task InvokeAsync(HttpContext http)
    {
        var m = http.Request.Method;
        if (http.Request.Path.StartsWithSegments("/api") && m is not ("GET" or "HEAD" or "OPTIONS") && !http.Request.Headers.ContainsKey("X-MyShop")
            && !http.Request.Headers.Authorization.ToString().StartsWith("Bearer ", StringComparison.Ordinal))
            return ContextMiddleware.Problem(http, 400, "csrf_header_missing", "Missing X-MyShop request header.");
        return next(http);
    }
}

/// <summary>Platform endpoints only from allowed networks (Sandbox:PlatformAllowedCidrs).</summary>
public sealed class PlatformIpAllowList(RequestDelegate next, MyShop.Application.Modules.SandboxOptions options)
{
    private readonly IPNetwork[] _nets = options.PlatformAllowedCidrs.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Select(IPNetwork.Parse).ToArray();

    public Task InvokeAsync(HttpContext http)
    {
        if (http.Request.Path.StartsWithSegments("/api/platform"))
        {
            var ip = http.Connection.RemoteIpAddress;
            if (ip is { IsIPv4MappedToIPv6: true }) ip = ip.MapToIPv4();
            if (ip is not null && !IPAddress.IsLoopback(ip) && !_nets.Any(n => n.Contains(ip)))
                return ContextMiddleware.Problem(http, 403, "ip_not_allowed", "The platform console is not available from this network.");
        }
        return next(http);
    }
}

public static class SecurityHeaders
{
    public static IApplicationBuilder UseMyShopSecurityHeaders(this IApplicationBuilder app) => app.Use(async (http, next) =>
    {
        var h = http.Response.Headers;
        h["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://images.openbeautyfacts.org; " +
                                      "connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";
        h["X-Content-Type-Options"] = "nosniff";
        h["Referrer-Policy"] = "same-origin";
        h["X-Frame-Options"] = "DENY";
        h["Permissions-Policy"] = "camera=(self), geolocation=(), microphone=()";
        h["X-Robots-Tag"] = "noindex, nofollow";
        await next();
    });

    /// <summary>RFC 7807 problem details for domain errors; nothing internal leaks for unexpected ones.</summary>
    public static IApplicationBuilder UseMyShopProblems(this IApplicationBuilder app) => app.UseExceptionHandler(new ExceptionHandlerOptions
    {
        // Expected outcomes (declined card, validation, 403/404) are answered as problem details without error logs;
        // anything else is logged by the middleware as an unhandled error.
        SuppressDiagnosticsCallback = c => c.Exception is DomainException or BadHttpRequestException or System.Text.Json.JsonException,
        ExceptionHandler = async http =>
    {
        var ex = http.Features.Get<IExceptionHandlerFeature>()?.Error;
        var (status, code, detail) = ex switch
        {
            DomainException d => (d.Status, d.Code, d.Message),
            BadHttpRequestException b => (400, "bad_request", b.Message),
            System.Text.Json.JsonException => (400, "bad_json", "The request body is not valid JSON."),
            _ => (500, "server_error", "Something went wrong. The error was logged."),
        };
        await ContextMiddleware.Problem(http, status, code, detail);
    },
    });
}
