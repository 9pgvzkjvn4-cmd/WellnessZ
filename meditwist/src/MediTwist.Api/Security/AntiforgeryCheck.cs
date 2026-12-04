using Microsoft.AspNetCore.Antiforgery;

namespace MediTwist.Api.Security;

/// <summary>Every state-changing request to /api and the sandbox persona and leave endpoints needs the X-XSRF-TOKEN header.</summary>
public static class AntiforgeryCheck
{
    public const string HeaderName = "X-XSRF-TOKEN";
    public const string CookieName = "__Host-meditwist-af";

    private static readonly string[] Protected = ["/api", "/sandbox/persona", "/sandbox/leave", "/dev"];

    public static IApplicationBuilder UseAntiforgeryForStateChanges(this IApplicationBuilder app) => app.Use(async (http, next) =>
    {
        var method = http.Request.Method;
        var changes = !(HttpMethods.IsGet(method) || HttpMethods.IsHead(method) || HttpMethods.IsOptions(method));
        if (changes && Protected.Any(p => http.Request.Path.StartsWithSegments(p)))
            await http.RequestServices.GetRequiredService<IAntiforgery>().ValidateRequestAsync(http);
        await next();
    });
}
