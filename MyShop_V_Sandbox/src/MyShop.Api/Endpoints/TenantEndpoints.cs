using Microsoft.AspNetCore.Authorization;
using MyShop.Api.Security;
using MyShop.Application;
using MyShop.Application.Modules;
using MyShop.Domain;
using MyShop.Domain.Config;
using MyShop.Domain.Sourcing;

namespace MyShop.Api.Endpoints;

public static class R
{
    public const string Shopper = "shopper", Owner = "tenant.owner", Admin = "tenant.admin", Category = "tenant.category", Store = "tenant.store",
        Warehouse = "tenant.warehouse", Care = "tenant.care", Finance = "tenant.finance", Supplier = "partner.supplier", Brand = "partner.brand",
        Rider = "partner.rider", Advisor = "partner.advisor", Presenter = "sandbox.presenter",
        PlatformOperator = "platform.superadmin", PlatformTrust = "platform.trust", PlatformAnalyst = "platform.analyst";

    public static AuthorizationPolicy Any(params string[] roles) => new AuthorizationPolicyBuilder().RequireAuthenticatedUser().RequireRole(roles).Build();
    public static readonly string[] Staff = [Owner, Admin, Category, Store, Warehouse, Care, Finance];
}

public sealed record ContactBody(string Contact);
public sealed record VerifyBody(string Contact, string Code);
public sealed record StaffPasswordBody(string Email, string Password);
public sealed record CodeBody(string Code);
public sealed record CartLineBody(string Gtin, int Qty, int? OfferId);
public sealed record CardBody(string Pan, string Expiry, string Cvc);
public sealed record ChallengeBody(bool Success);
public sealed record PriceBody(decimal Amount, string? Reason);
public sealed record StockBody(int Delta, string Reason);
public sealed record CollectBody(string Code);
public sealed record ThresholdBody(int Committed);
public sealed record RaiseBody(int CampaignId, string District);
public sealed record AwardBody(int BidId, string? OverrideReason);
public sealed record FlagBody(string Status);
public sealed record JoinBody(int Qty, string Method, string? CardToken);
public sealed record DraftBody(TenantConfig Config, string? Comment);
public sealed record CommentBody(string? Comment);
public sealed record RollbackBody(int ToVersion);
public sealed record InviteBody(string Label, string Persona, int? Days);
public sealed record SwitchBody(string Persona);
public sealed record UsageBody(string Path);
public sealed record CsvBody(string Csv);
public sealed record SimulateBody(decimal Elasticity);

public static class TenantEndpoints
{
    public static void MapTenantApi(this WebApplication app)
    {
        var t = app.MapGroup("/api/t/{tenant}");

        // ---------- Public storefront (guest allowed) ----------
        t.MapGet("/config", (RequestContext ctx, StoreService s) => s.ConfigAsync(ctx)).AllowAnonymous();
        t.MapGet("/home", (RequestContext ctx, StoreService s) => s.HomeAsync(ctx)).AllowAnonymous();
        t.MapGet("/search", (RequestContext ctx, StoreService s, string? q, int? brick, string? brand, decimal? min, decimal? max, string? sort, int? page) =>
            s.SearchAsync(ctx, new StoreService.SearchQuery(q, brick, brand, min, max, sort, page ?? 0))).AllowAnonymous();
        t.MapGet("/products/{gtin}", (RequestContext ctx, StoreService s, string gtin, bool? likeMe) => s.ProductAsync(ctx, gtin, likeMe ?? false)).AllowAnonymous();
        t.MapGet("/products/{gtin}/offers", (RequestContext ctx, MarketService s, string gtin, string? sort) => s.OffersAsync(ctx, gtin, sort ?? "price")).AllowAnonymous();
        t.MapGet("/stores", (RequestContext ctx, StoreService s) => s.StoresAsync(ctx)).AllowAnonymous();
        t.MapPost("/sponsored/{placementId:int}/click", async (RequestContext ctx, StoreService s, int placementId) => { await s.SponsoredClickAsync(ctx, placementId); return Results.NoContent(); }).AllowAnonymous();
        t.MapGet("/pulse/live", (RequestContext ctx, PulseService s) => s.LiveAsync(ctx)).AllowAnonymous();
        t.MapGet("/me", (RequestContext ctx) => Results.Ok(new
        {
            tenant = ctx.Tenant, userId = ctx.UserId, persona = ctx.Persona ?? "guest", roles = ctx.Roles, amr = ctx.Amr, partnerId = ctx.PartnerId,
            canSwitch = ctx.PersonaSwitcher, presenter = ctx.Has(R.Presenter), stepUpAt = ctx.StepUpAt,
        })).AllowAnonymous();
        t.MapGet("/brand/logo", async (RequestContext ctx, IDbFactory db, IFileStore files) =>
        {
            await using var c = await db.OpenPlatformAsync();
            var path = await Dapper.SqlMapper.ExecuteScalarAsync<string?>(c, "SELECT LogoPath FROM ops.DemoClient WHERE TenantId = @t", new { t = ctx.TenantId });
            var f = path is null ? null : await files.ReadAsync(path);
            return f is null ? Results.NotFound() : Results.File(f.Value.Content, f.Value.ContentType);
        }).AllowAnonymous();

        // ---------- Sign-in ----------
        var auth = t.MapGroup("/auth").AllowAnonymous().RequireRateLimiting("auth");
        auth.MapPost("/code", (RequestContext ctx, AuthService a, ContactBody b) => a.RequestCodeAsync(ctx.Tenant!, b.Contact));
        auth.MapPost("/verify", async (HttpResponse res, RequestContext ctx, AuthService a, TokenService tokens, IClock clock, VerifyBody b) =>
        {
            var p = await a.VerifyCodeAsync(ctx.Tenant!, b.Contact, b.Code);
            tokens.SignIn(res, p, clock.UtcNow);
            return Results.Ok(new { p.Persona, p.DisplayName, p.Roles });
        });
        auth.MapPost("/staff/password", async (HttpResponse res, RequestContext ctx, AuthService a, TokenService tokens, IClock clock, StaffPasswordBody b) =>
        {
            var uid = await a.StaffPasswordAsync(ctx.Tenant, b.Email, b.Password);
            tokens.SetCookie(res, "ms_mfa", ctx.Tenant!.Code, tokens.IssueMfaPending(uid, clock.UtcNow), TimeSpan.FromMinutes(5));
            return Results.Ok(new { next = "totp" });
        });
        auth.MapPost("/staff/totp", async (HttpRequest req, HttpResponse res, RequestContext ctx, AuthService a, TokenService tokens, IClock clock, CodeBody b) =>
        {
            var uid = tokens.ReadMfaPending(req.Cookies["ms_mfa"]) ?? throw new DomainException("mfa_expired", "Start again with your password.", 401);
            var p = await a.StaffTotpAsync(uid, b.Code);
            if (p.TenantId != ctx.TenantId) throw new DomainException("tenant_mismatch", "This account belongs to another shop.", 403);
            res.Cookies.Delete("ms_mfa", new CookieOptions { Path = TokenService.CookiePath(ctx.Tenant!.Code) });
            tokens.SignIn(res, p, clock.UtcNow);
            return Results.Ok(new { p.Persona, p.DisplayName, p.Roles });
        });
        auth.MapPost("/signout", (HttpResponse res, RequestContext ctx, TokenService tokens) => { tokens.SignOut(res, ctx.Tenant!.Code); return Results.NoContent(); });
        t.MapPost("/auth/step-up", async (HttpContext http, RequestContext ctx, AuthService a, TokenService tokens, IClock clock, CodeBody b) =>
        {
            await a.VerifyStepUpAsync(ctx, b.Code);
            tokens.SignIn(http.Response, TokenService.FromClaims(http.User, clock.UtcNow), clock.UtcNow);
            return Results.Ok(new { stepUpValidMinutes = 5 });
        }).RequireAuthorization().RequireRateLimiting("auth");

        // ---------- Shopper ----------
        var shop = t.MapGroup("").RequireAuthorization(R.Any(R.Shopper));
        shop.MapGet("/cart", (RequestContext ctx, SalesService s) => s.CartAsync(ctx));
        shop.MapPut("/cart/lines", (RequestContext ctx, SalesService s, CartLineBody b) => s.SetCartLineAsync(ctx, b.Gtin, b.Qty, b.OfferId));
        shop.MapGet("/checkout/options", (RequestContext ctx, SalesService s) => s.CheckoutOptionsAsync(ctx));
        shop.MapPost("/psp/tokenize", (IPaymentProvider psp, CardBody b) =>
        {
            var (token, brand, last4) = psp.Tokenize(b.Pan, b.Expiry, b.Cvc);
            return Results.Ok(new { token, brand, last4, note = "Sandbox FakePsp: the card number never reaches MyShop storage; only this token does." });
        }).RequireRateLimiting("auth");
        shop.MapPost("/orders", (RequestContext ctx, SalesService s, SalesService.CheckoutInput b) => s.PlaceOrderAsync(ctx, b));
        shop.MapPost("/payments/{paymentId:long}/challenge", (RequestContext ctx, SalesService s, long paymentId, ChallengeBody b) => s.CompleteChallengeAsync(ctx, paymentId, b.Success));
        shop.MapGet("/orders", (RequestContext ctx, SalesService s) => s.MyOrdersAsync(ctx));
        shop.MapGet("/orders/{orderId:long}", (RequestContext ctx, SalesService s, long orderId) => s.OrderAsync(ctx, orderId));
        shop.MapGet("/loyalty/me", (RequestContext ctx, LoyaltyService s) => s.MyLoyaltyAsync(ctx));
        shop.MapGet("/returns/options", (RequestContext ctx, ReturnsService s, long orderId, string reason, bool opened) => s.OptionsAsync(ctx, orderId, reason, opened));
        shop.MapPost("/returns", (RequestContext ctx, ReturnsService s, ReturnsService.CreateCaseInput b) => s.CreateCaseAsync(ctx, b));
        shop.MapPost("/returns/{caseId:long}/evidence", async (RequestContext ctx, ReturnsService s, long caseId, IFormFile file) =>
        {
            if (file.Length > 5 * 1024 * 1024) throw new DomainException("file_too_large", "Photos must be 5 MB or smaller.");
            using var ms = new MemoryStream();
            await file.CopyToAsync(ms);
            return await s.AddEvidenceAsync(ctx, caseId, ms.ToArray(), file.ContentType);
        }).DisableAntiforgery();
        shop.MapGet("/returns", (RequestContext ctx, ReturnsService s) => s.CasesAsync(ctx, true));
        shop.MapGet("/reviews/reviewable", (RequestContext ctx, MarketService s) => s.ReviewableAsync(ctx));
        shop.MapPost("/reviews", (RequestContext ctx, MarketService s, MarketService.ReviewInput b) => s.ReviewAsync(ctx, b));
        shop.MapPost("/pulse/{campaignId:int}/vote", (RequestContext ctx, PulseService s, int campaignId, PulseService.VoteInput b) => s.VoteAsync(ctx, campaignId, b));
        shop.MapPost("/group-buys/{id:int}/join", (RequestContext ctx, MarketService s, int id, JoinBody b) => s.JoinGroupBuyAsync(ctx, id, b.Qty, b.Method, b.CardToken));

        // ---------- Tenant admin ----------
        var admin = t.MapGroup("/admin");
        admin.MapGet("/kpis", (RequestContext ctx, InsightService s, int? days) => s.TenantKpisAsync(ctx, days ?? 30)).RequireAuthorization(R.Any(R.Owner, R.Admin, R.Finance, R.Category));
        admin.MapGet("/config", (RequestContext ctx, ConfigService s) => s.GetAsync(ctx)).RequireAuthorization(R.Any(R.Owner, R.Admin));
        admin.MapPut("/config/draft", (RequestContext ctx, ConfigService s, DraftBody b) => s.SaveDraftAsync(ctx, b.Config, b.Comment)).RequireAuthorization(R.Any(R.Owner, R.Admin));
        admin.MapPost("/config/publish", (RequestContext ctx, ConfigService s, CommentBody b) => s.PublishAsync(ctx, b.Comment)).RequireAuthorization(R.Any(R.Owner, R.Admin));
        admin.MapPost("/config/rollback", (RequestContext ctx, ConfigService s, RollbackBody b) => s.RollbackAsync(ctx, b.ToVersion)).RequireAuthorization(R.Any(R.Owner, R.Admin));

        var cat = R.Any(R.Owner, R.Admin, R.Category);
        admin.MapGet("/catalog/tree", (CatalogService s) => s.TreeAsync()).RequireAuthorization(R.Any(R.Staff));
        admin.MapGet("/catalog/products", (RequestContext ctx, CatalogService s, string? q, int? brick, int? page) => s.ProductsAsync(q, brick, ctx.Tenant!.Market, page ?? 0)).RequireAuthorization(cat);
        admin.MapGet("/stores", (RequestContext ctx, ListingService s) => s.StoresAsync(ctx)).RequireAuthorization(R.Any(R.Staff));
        admin.MapGet("/listings", (RequestContext ctx, ListingService s, int? family, string? q, int? page) => s.ListingsAsync(ctx, family, q, page ?? 0)).RequireAuthorization(cat);
        admin.MapPost("/listings/family/{familyCode:int}", (RequestContext ctx, ListingService s, int familyCode) => s.BulkListFamilyAsync(ctx, familyCode)).RequireAuthorization(cat);
        admin.MapPut("/prices/{gtin}", (RequestContext ctx, ListingService s, string gtin, PriceBody b) => s.SetPriceAsync(ctx, gtin, b.Amount, b.Reason)).RequireAuthorization(cat);
        admin.MapGet("/prices/{gtin}/history", (RequestContext ctx, ListingService s, string gtin) => s.PriceHistoryAsync(ctx, gtin)).RequireAuthorization(cat);
        admin.MapPost("/prices/csv", (RequestContext ctx, ListingService s, CsvBody b) => s.UploadPricesCsvAsync(ctx, b.Csv)).RequireAuthorization(cat);
        admin.MapGet("/stock/{storeId:int}", (RequestContext ctx, ListingService s, int storeId, string? q, bool? low) => s.StockAsync(ctx, storeId, q, low ?? false))
            .RequireAuthorization(R.Any(R.Owner, R.Admin, R.Category, R.Store, R.Warehouse));
        admin.MapPost("/stock/{storeId:int}/{gtin}", (RequestContext ctx, ListingService s, int storeId, string gtin, StockBody b) => s.AdjustStockAsync(ctx, storeId, gtin, b.Delta, b.Reason))
            .RequireAuthorization(R.Any(R.Owner, R.Admin, R.Store, R.Warehouse));

        var loyalty = R.Any(R.Owner, R.Admin, R.Finance);
        admin.MapGet("/loyalty", (RequestContext ctx, LoyaltyService s) => s.AdminAsync(ctx)).RequireAuthorization(loyalty);
        admin.MapPost("/loyalty/rules", (RequestContext ctx, LoyaltyService s, LoyaltyService.RuleInput b) => s.SaveDraftRuleAsync(ctx, b)).RequireAuthorization(loyalty);
        admin.MapPost("/loyalty/publish", (RequestContext ctx, LoyaltyService s) => s.PublishDraftRulesAsync(ctx)).RequireAuthorization(R.Any(R.Owner, R.Admin));
        admin.MapPost("/loyalty/rules/{ruleId:int}/retire", (RequestContext ctx, LoyaltyService s, int ruleId) => s.RetireRuleAsync(ctx, ruleId)).RequireAuthorization(R.Any(R.Owner, R.Admin));
        admin.MapPost("/loyalty/simulate", (RequestContext ctx, LoyaltyService s, SimulateBody b) => s.SimulateAsync(ctx, b.Elasticity)).RequireAuthorization(loyalty);

        var ops = R.Any(R.Owner, R.Admin, R.Store, R.Warehouse, R.Care);
        admin.MapGet("/orders", (RequestContext ctx, FulfilmentService s, string? status) => s.OrdersAsync(ctx, status)).RequireAuthorization(ops);
        admin.MapGet("/orders/{orderId:long}", (RequestContext ctx, SalesService s, long orderId) => s.OrderAsync(ctx, orderId)).RequireAuthorization(ops);
        admin.MapGet("/picks", (RequestContext ctx, FulfilmentService s, int? storeId) => s.PickListAsync(ctx, storeId)).RequireAuthorization(R.Any(R.Owner, R.Admin, R.Store, R.Warehouse));
        admin.MapPost("/picks/{pickTaskId:long}/advance", (RequestContext ctx, FulfilmentService s, long pickTaskId) => s.AdvancePickAsync(ctx, pickTaskId)).RequireAuthorization(R.Any(R.Store, R.Warehouse));
        admin.MapPost("/orders/{orderId:long}/collect", (RequestContext ctx, FulfilmentService s, long orderId, CollectBody b) => s.CollectAsync(ctx, orderId, b.Code)).RequireAuthorization(R.Any(R.Store));
        admin.MapGet("/returns", (RequestContext ctx, ReturnsService s) => s.CasesAsync(ctx, false)).RequireAuthorization(R.Any(R.Owner, R.Admin, R.Care));
        admin.MapGet("/returns/policy", (RequestContext ctx, ReturnsService s) => s.PolicyViewAsync(ctx)).AllowAnonymous();
        admin.MapPost("/reviews/{reviewId:long}/status", async (RequestContext ctx, MarketService s, long reviewId, FlagBody b) => { await s.FlagReviewAsync(ctx, reviewId, b.Status); return Results.NoContent(); })
            .RequireAuthorization(R.Any(R.Care, R.Owner, R.Admin));

        var demand = R.Any(R.Owner, R.Admin, R.Category);
        admin.MapGet("/pulse/board", (RequestContext ctx, PulseService s) => s.BoardAsync(ctx)).RequireAuthorization(demand);
        admin.MapPut("/pulse/threshold", (RequestContext ctx, PulseService s, ThresholdBody b) => s.SetThresholdAsync(ctx, b.Committed)).RequireAuthorization(R.Any(R.Owner, R.Admin));
        admin.MapPost("/pulse/votes/{voteId:long}/reinstate", async (RequestContext ctx, PulseService s, long voteId) => { await s.ReinstateAsync(ctx, voteId); return Results.NoContent(); }).RequireAuthorization(demand);
        admin.MapGet("/sourcing", (RequestContext ctx, SourcingService s) => s.RequestsAsync(ctx)).RequireAuthorization(R.Any(R.Owner, R.Admin, R.Category, R.Warehouse));
        admin.MapPost("/sourcing/raise", (RequestContext ctx, SourcingService s, RaiseBody b) => s.RaiseFromBoardAsync(ctx, b.CampaignId, b.District)).RequireAuthorization(demand);
        admin.MapPost("/sourcing/{requestId:int}/close", (RequestContext ctx, SourcingService s, int requestId) => s.CloseRoundAsync(ctx, requestId)).RequireAuthorization(demand);
        admin.MapPut("/sourcing/weights", (RequestContext ctx, SourcingService s, Weights b) => s.SetWeightsAsync(ctx, b)).RequireAuthorization(demand);
        admin.MapGet("/sourcing/{requestId:int}/ranking", (RequestContext ctx, SourcingService s, int requestId) => s.RankingAsync(ctx, requestId)).RequireAuthorization(demand);
        admin.MapPost("/sourcing/{requestId:int}/award", (RequestContext ctx, SourcingService s, int requestId, AwardBody b) => s.AwardAsync(ctx, requestId, b.BidId, b.OverrideReason)).RequireAuthorization(demand);
        admin.MapPost("/sourcing/{requestId:int}/receive", (RequestContext ctx, SourcingService s, int requestId) => s.ReceiveAsync(ctx, requestId)).RequireAuthorization(R.Any(R.Owner, R.Admin, R.Warehouse, R.Category));
        admin.MapGet("/media", (RequestContext ctx, MarketService s) => s.PlacementsAsync(ctx)).RequireAuthorization(R.Any(R.Owner, R.Admin, R.Category, R.Finance));

        // ---------- Partners ----------
        var partner = t.MapGroup("/partner");
        partner.MapGet("/sourcing", (RequestContext ctx, SourcingService s) => s.OpenRequestsForPartnerAsync(ctx)).RequireAuthorization(R.Any(R.Supplier));
        partner.MapPost("/sourcing/{requestId:int}/bids", (RequestContext ctx, SourcingService s, int requestId, SourcingService.BidInputDto b) => s.SubmitBidAsync(ctx, requestId, b)).RequireAuthorization(R.Any(R.Supplier));
        partner.MapGet("/campaigns", (RequestContext ctx, PulseService s) => s.MyCampaignsAsync(ctx)).RequireAuthorization(R.Any(R.Brand));
        partner.MapPost("/campaigns", (RequestContext ctx, PulseService s, PulseService.CampaignInput b) => s.CreateCampaignAsync(ctx, b)).RequireAuthorization(R.Any(R.Brand));
        partner.MapGet("/media", (RequestContext ctx, MarketService s) => s.PlacementsAsync(ctx)).RequireAuthorization(R.Any(R.Brand));
        partner.MapPost("/media", (RequestContext ctx, MarketService s, MarketService.PlacementInput b) => s.CreatePlacementAsync(ctx, b)).RequireAuthorization(R.Any(R.Brand));
        partner.MapGet("/insights", async (RequestContext ctx, InsightService s, IDbFactory db) =>
        {
            await using var c = await db.OpenGlobalAsync();
            var brand = await Dapper.SqlMapper.ExecuteScalarAsync<string?>(c, "SELECT Name FROM sourcing.Partner WHERE PartnerId = @p", new { p = ctx.PartnerId ?? 0 });
            return await s.BrandInsightsAsync(brand ?? "-");
        }).RequireAuthorization(R.Any(R.Brand, R.Advisor));
        partner.MapGet("/rider/jobs", (RequestContext ctx, FulfilmentService s) => s.RiderJobsAsync(ctx)).RequireAuthorization(R.Any(R.Rider));
        partner.MapPost("/rider/shipments/{shipmentId:long}/advance", async (RequestContext ctx, FulfilmentService s, IFileStore files, long shipmentId, HttpRequest req) =>
        {
            string? photo = null;
            if (req.HasFormContentType && (await req.ReadFormAsync()).Files.GetFile("photo") is { Length: > 0 and <= 5 * 1024 * 1024 } f)
            {
                using var ms = new MemoryStream();
                await f.CopyToAsync(ms);
                var (clean, _, ext) = ImageSanitizer.Strip(ms.ToArray(), f.ContentType);
                photo = await files.SaveAsync(ctx.TenantId, "proof", ext, clean);
            }
            return await s.RiderAdvanceAsync(ctx, shipmentId, photo);
        }).RequireAuthorization(R.Any(R.Rider)).DisableAntiforgery();

        // ---------- Sandbox: presenter tools ----------
        var demo = t.MapGroup("/demo");
        demo.MapPost("/invite/{token}", async (HttpResponse res, RequestContext ctx, DemoService d, TokenService tokens, IClock clock, string token) =>
        {
            var (principal, info) = await d.ExchangeInviteAsync(ctx.Tenant!, token);
            tokens.SignIn(res, principal, clock.UtcNow);
            return Results.Ok(info);
        }).AllowAnonymous().RequireRateLimiting("auth");
        demo.MapGet("/personas", (RequestContext ctx, DemoService d) => d.SwitchablePersonas(ctx)).RequireAuthorization(R.Any(R.Presenter));
        demo.MapPost("/switch", async (HttpResponse res, RequestContext ctx, DemoService d, TokenService tokens, IClock clock, SwitchBody b) =>
        {
            if (!ctx.PersonaSwitcher) throw new DomainException("forbidden", "The persona switcher is available to presenters only.", 403);
            var p = await d.SwitchAsync(ctx, b.Persona, "tenant");
            tokens.SignIn(res, p, clock.UtcNow);
            return Results.Ok(new { p.Persona, p.DisplayName, p.Roles, app = Personas.Get(b.Persona).App });
        }).RequireAuthorization(R.Any(R.Presenter));
        demo.MapGet("/credentials", (RequestContext ctx, DemoService d) => d.DemoCredentialsAsync(ctx.TenantId)).RequireAuthorization(R.Any(R.Presenter));
        demo.MapGet("/totp", (RequestContext ctx, DemoService d) => d.TotpNowAsync(ctx.TenantId)).RequireAuthorization(R.Any(R.Presenter));
        demo.MapGet("/inbox", (RequestContext ctx, DemoService d, string? recipient) => d.InboxAsync(ctx, recipient)).RequireAuthorization(R.Any([R.Presenter, .. R.Staff]));
        demo.MapPost("/reset", (RequestContext ctx, DemoService d, CancellationToken ct) => d.ResetAsync(ctx, ctx.TenantId, ct)).RequireAuthorization(R.Any(R.Presenter, R.Owner, R.Admin)).RequireRateLimiting("reset");
        demo.MapGet("/invites", (RequestContext ctx, DemoService d) => d.InvitesAsync(ctx.TenantId)).RequireAuthorization(R.Any(R.Owner, R.Admin, R.Presenter));
        demo.MapPost("/invites", (RequestContext ctx, DemoService d, InviteBody b) => d.CreateInviteAsync(ctx, ctx.TenantId, b.Label, b.Persona, b.Days)).RequireAuthorization(R.Any(R.Owner, R.Admin));
        demo.MapDelete("/invites/{inviteId:int}", async (RequestContext ctx, DemoService d, int inviteId) => { await d.RevokeInviteAsync(ctx, ctx.TenantId, inviteId); return Results.NoContent(); })
            .RequireAuthorization(R.Any(R.Owner, R.Admin));
        demo.MapPost("/usage", async (RequestContext ctx, DemoService d, UsageBody b) => { await d.LogUsageAsync(ctx, b.Path); return Results.NoContent(); }).AllowAnonymous();
    }
}
