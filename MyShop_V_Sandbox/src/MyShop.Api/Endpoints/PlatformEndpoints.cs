using System.Text;
using Dapper;
using MyShop.Api.Security;
using MyShop.Application;
using MyShop.Application.Modules;
using MyShop.Domain;

namespace MyShop.Api.Endpoints;

public sealed record ClientStatusBody(string Action);
public sealed record PlatformInviteBody(string Label, string Persona, int? Days);

public static class PlatformEndpoints
{
    public static void MapPlatformApi(this WebApplication app)
    {
        var p = app.MapGroup("/api/platform");
        var any = R.Any(R.PlatformOperator, R.PlatformTrust, R.PlatformAnalyst);
        var op = R.Any(R.PlatformOperator);

        var auth = p.MapGroup("/auth").AllowAnonymous().RequireRateLimiting("auth");
        auth.MapPost("/password", async (HttpResponse res, AuthService a, TokenService tokens, IClock clock, StaffPasswordBody b) =>
        {
            var uid = await a.StaffPasswordAsync(null, b.Email, b.Password);
            tokens.SetCookie(res, "ms_mfa", null, tokens.IssueMfaPending(uid, clock.UtcNow), TimeSpan.FromMinutes(5));
            return Results.Ok(new { next = "totp" });
        });
        auth.MapPost("/totp", async (HttpRequest req, HttpResponse res, AuthService a, TokenService tokens, IClock clock, CodeBody b) =>
        {
            var uid = tokens.ReadMfaPending(req.Cookies["ms_mfa"]) ?? throw new DomainException("mfa_expired", "Start again with your password.", 401);
            var principal = await a.StaffTotpAsync(uid, b.Code);
            if (principal.TenantId is not null) throw new DomainException("forbidden", "Not a platform account.", 403);
            tokens.SignIn(res, principal with { Lifetime = TimeSpan.FromHours(8) }, clock.UtcNow);
            return Results.Ok(new { principal.Persona, principal.DisplayName, principal.Roles });
        });
        auth.MapPost("/signout", (HttpResponse res, TokenService tokens) => { tokens.SignOut(res, null); return Results.NoContent(); });
        p.MapGet("/me", (RequestContext ctx) => Results.Ok(new { userId = ctx.UserId, persona = ctx.Persona ?? "guest", roles = ctx.Roles, stepUpAt = ctx.StepUpAt })).AllowAnonymous();
        p.MapPost("/auth/step-up", async (HttpContext http, RequestContext ctx, AuthService a, TokenService tokens, IClock clock, CodeBody b) =>
        {
            await a.VerifyStepUpAsync(ctx, b.Code);
            tokens.SignIn(http.Response, TokenService.FromClaims(http.User, clock.UtcNow) with { Lifetime = TimeSpan.FromHours(8) }, clock.UtcNow);
            return Results.Ok(new { stepUpValidMinutes = 5 });
        }).RequireAuthorization(any).RequireRateLimiting("auth");

        // Overview and demo-client lifecycle (S2).
        p.MapGet("/overview", (InsightService s, int? days) => s.PlatformOverviewAsync(days ?? 30)).RequireAuthorization(any);
        p.MapGet("/templates", (DemoService d) => d.TemplatesAsync()).RequireAuthorization(op);
        p.MapPost("/clients", (RequestContext ctx, DemoService d, DemoService.CreateClientInput b, CancellationToken ct) => d.CreateClientAsync(ctx, b, ct)).RequireAuthorization(op).RequireRateLimiting("reset");
        p.MapPost("/clients/{tenantId:int}/reset", (RequestContext ctx, DemoService d, int tenantId, CancellationToken ct) => d.ResetAsync(ctx, tenantId, ct)).RequireAuthorization(op).RequireRateLimiting("reset");
        p.MapPost("/clients/{tenantId:int}/status", (RequestContext ctx, DemoService d, int tenantId, ClientStatusBody b) => d.SetStatusAsync(ctx, tenantId, b.Action)).RequireAuthorization(op);
        p.MapDelete("/clients/{tenantId:int}", (RequestContext ctx, DemoService d, IClock clock, int tenantId) =>
        {
            TenantAccess.EnsureStepUp(ctx, clock);
            return d.DeleteAsync(ctx, tenantId);
        }).RequireAuthorization(op);
        p.MapGet("/clients/{tenantId:int}/invites", (DemoService d, int tenantId) => d.InvitesAsync(tenantId)).RequireAuthorization(op);
        p.MapPost("/clients/{tenantId:int}/invites", async (RequestContext ctx, DemoService d, IDbFactory db, int tenantId, PlatformInviteBody b) =>
        {
            ctx.Tenant = await TenantAsync(db, tenantId);
            return await d.CreateInviteAsync(ctx, tenantId, b.Label, b.Persona, b.Days);
        }).RequireAuthorization(op);
        p.MapDelete("/clients/{tenantId:int}/invites/{inviteId:int}", async (RequestContext ctx, DemoService d, int tenantId, int inviteId) =>
        {
            await d.RevokeInviteAsync(ctx, tenantId, inviteId);
            return Results.NoContent();
        }).RequireAuthorization(op);
        p.MapGet("/clients/{tenantId:int}/credentials", (DemoService d, int tenantId) => d.DemoCredentialsAsync(tenantId)).RequireAuthorization(op);
        p.MapGet("/clients/{tenantId:int}/urls", async (DemoService d, IDbFactory db, int tenantId) =>
        {
            var t = await TenantAsync(db, tenantId);
            return Results.Ok(new { store = d.Url(t.Code, "store"), admin = d.Url(t.Code, "admin"), partner = d.Url(t.Code, "partner") });
        }).RequireAuthorization(op);
        // Operator steps into a tenant as one of its personas (persona switcher, sandbox only).
        p.MapPost("/clients/{tenantId:int}/switch", async (HttpResponse res, RequestContext ctx, DemoService d, TokenService tokens, IDbFactory db, IClock clock, int tenantId, SwitchBody b) =>
        {
            ctx.Tenant = await TenantAsync(db, tenantId);
            if (ctx.Tenant.Status != "Active") throw new DomainException("tenant_suspended", "Resume the demo first.", 423);
            ctx.PersonaSwitcher = true;
            var principal = await d.SwitchAsync(ctx, b.Persona, "tenant");
            tokens.SignIn(res, principal, clock.UtcNow);
            return Results.Ok(new { tenant = ctx.Tenant.Code, principal.Persona, app = Personas.Get(b.Persona).App, url = d.Url(ctx.Tenant.Code, Personas.Get(b.Persona).App) });
        }).RequireAuthorization(op);
        p.MapGet("/usage", (InsightService s, string? tenant) => s.DemoUsageAsync(tenant)).RequireAuthorization(any);

        // Trust and compliance, data analyst.
        p.MapGet("/trust", (InsightService s) => s.TrustQueueAsync()).RequireAuthorization(R.Any(R.PlatformTrust, R.PlatformOperator));
        p.MapGet("/audit", (InsightService s, string? tenant, string? action, string? actor, int? take) => s.AuditSearchAsync(tenant, action, actor, take ?? 100))
            .RequireAuthorization(R.Any(R.PlatformTrust, R.PlatformOperator));
        p.MapGet("/market-rules", (CatalogService s) => s.MarketRulesAsync()).RequireAuthorization(any);
        p.MapPost("/market-rules", (RequestContext ctx, CatalogService s, CatalogService.MarketRuleInput b) => s.CreateMarketRuleAsync(ctx, b)).RequireAuthorization(R.Any(R.PlatformTrust));
        p.MapDelete("/market-rules/{ruleId:int}", async (RequestContext ctx, CatalogService s, int ruleId) => { await s.DeleteMarketRuleAsync(ctx, ruleId); return Results.NoContent(); })
            .RequireAuthorization(R.Any(R.PlatformTrust));
        p.MapGet("/brand-insights", (InsightService s, string? brand) => s.BrandInsightsAsync(brand)).RequireAuthorization(R.Any(R.PlatformAnalyst, R.PlatformOperator));
        p.MapGet("/catalog/tree", (CatalogService s) => s.TreeAsync()).RequireAuthorization(any);
        p.MapGet("/catalog/products", (CatalogService s, string? q, int? brick, string? country, int? page) => s.ProductsAsync(q, brick, country, page ?? 0)).RequireAuthorization(any);
    }

    private static async Task<TenantInfo> TenantAsync(IDbFactory db, int tenantId)
    {
        await using var c = await db.OpenGlobalAsync();
        return await c.QuerySingleOrDefaultAsync<TenantInfo>("SELECT TenantId, Code, Name, Market, Currency, Languages, Status, TemplateCode FROM platform.Tenant WHERE TenantId = @tenantId AND Status <> 'Deleted'", new { tenantId })
               ?? throw new NotFoundException("Tenant");
    }

    /// <summary>Generated product image for synthetic products: a labelled tile in the brick family's colour.</summary>
    public static void MapPlaceholderImages(this WebApplication app) =>
        app.MapGet("/img/p/{gtin}.svg", async (IDbFactory db, ICache cache, string gtin) =>
        {
            var row = await cache.GetOrAddAsync($"img:{gtin}", TimeSpan.FromHours(1), async () =>
            {
                await using var c = await db.OpenGlobalAsync();
                return await c.QuerySingleOrDefaultAsync<(string Name, string Brand, int BrickCode)?>("SELECT Name, Brand, BrickCode FROM catalog.Product WHERE Gtin = @gtin", new { gtin })
                       ?? ("Product", "", 0);
            });
            var palette = new Dictionary<int, (string Bg, string Fg)>
            {
                [9101] = ("#E8F3EE", "#0E5C4A"), [9102] = ("#EEF0FA", "#2F3E8F"), [9103] = ("#E9F6FB", "#0B5E7A"), [9104] = ("#F3EEFA", "#5B3A8C"),
                [9105] = ("#FBEFF3", "#8C2F55"), [9106] = ("#FFF6E5", "#8A5300"), [9107] = ("#F1F3F5", "#37474F"), [9201] = ("#FDF0E8", "#8A3B12"),
            };
            var (bg, fg) = palette.GetValueOrDefault(row.BrickCode / 10000, ("#F1F3F5", "#37474F"));
            static string Esc(string s) => System.Security.SecurityElement.Escape(s) ?? "";
            var words = row.Name.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            var lines = new List<string>(); var sb = new StringBuilder();
            foreach (var w in words) { if (sb.Length + w.Length > 16 && sb.Length > 0) { lines.Add(sb.ToString()); sb.Clear(); } sb.Append(sb.Length > 0 ? " " : "").Append(w); }
            if (sb.Length > 0) lines.Add(sb.ToString());
            var text = string.Concat(lines.Take(4).Select((l, i) => $"<text x=\"20\" y=\"{150 + i * 24}\" font-size=\"18\" fill=\"{fg}\">{Esc(l)}</text>"));
            var svg = $"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"300\" height=\"300\" viewBox=\"0 0 300 300\" font-family=\"system-ui, sans-serif\">" +
                      $"<rect width=\"300\" height=\"300\" rx=\"16\" fill=\"{bg}\"/><rect x=\"20\" y=\"24\" width=\"72\" height=\"96\" rx=\"12\" fill=\"{fg}\" opacity=\"0.18\"/>" +
                      $"<text x=\"110\" y=\"60\" font-size=\"14\" font-weight=\"700\" fill=\"{fg}\">{Esc(row.Brand.ToUpperInvariant())}</text>{text}" +
                      $"<text x=\"20\" y=\"282\" font-size=\"11\" fill=\"{fg}\" opacity=\"0.7\">Synthetic sandbox product · {Esc(gtin)}</text></svg>";
            return Results.Text(svg, "image/svg+xml");
        }).AllowAnonymous().CacheOutput(x => x.Expire(TimeSpan.FromHours(1)));
}
