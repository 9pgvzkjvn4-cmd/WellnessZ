using Microsoft.AspNetCore.StaticFiles;

namespace MediTwist.Api.Security;

/// <summary>
/// Cache rules for the web app: content-hashed files under /assets never change (cache for a year);
/// everything else (index.html, sw.js, the manifest, icons) is revalidated so a new deployment is seen at once.
/// </summary>
internal static class StaticCache
{
    public static void Apply(StaticFileResponseContext ctx)
    {
        var path = ctx.Context.Request.Path;
        ctx.Context.Response.Headers.CacheControl = path.StartsWithSegments("/assets")
            ? "public, max-age=31536000, immutable"
            : "no-cache";
    }
}
