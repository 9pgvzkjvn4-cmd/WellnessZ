using System.Text.Json;
using Dapper;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using MyShop.Application;
using MyShop.Application.Modules;
using MyShop.Infrastructure.Data;
using MyShop.Infrastructure.Sandbox.Seed;

namespace MyShop.Infrastructure.Workers;

/// <summary>Base for simple interval workers: never lets one failure stop the loop.</summary>
public abstract class IntervalWorker(ILogger log, TimeSpan interval, TimeSpan? initialDelay = null) : BackgroundService
{
    protected abstract Task TickAsync(CancellationToken ct);

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        try { await Task.Delay(initialDelay ?? TimeSpan.FromSeconds(5), ct); } catch (OperationCanceledException) { return; }
        while (!ct.IsCancellationRequested)
        {
            if (Bootstrap.Ready)
            {
                try { await TickAsync(ct); }
                catch (Exception ex) when (!ct.IsCancellationRequested) { log.LogWarning(ex, "{Worker} tick failed", GetType().Name); }
            }
            try { await Task.Delay(interval, ct); } catch (OperationCanceledException) { return; }
        }
    }
}

/// <summary>
/// Startup: global reference data, then the five default demo tenants (if enabled and missing). Workers wait for it.
/// Migrations are applied by MyShop.DbMigrator before the API starts (docker compose / install script).
/// </summary>
public sealed class Bootstrap(IServiceProvider sp, SandboxOptions options, ILogger<Bootstrap> log) : BackgroundService
{
    public static volatile bool Ready;

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        for (var attempt = 1; !ct.IsCancellationRequested; attempt++)
        {
            try
            {
                using var scope = sp.CreateScope();
                var seeder = scope.ServiceProvider.GetRequiredService<IDemoSeeder>();
                await seeder.EnsureGlobalAsync(ct);
                if (options.Enabled && options.SeedDefaultTenants)
                {
                    var demo = scope.ServiceProvider.GetRequiredService<DemoService>();
                    var db = scope.ServiceProvider.GetRequiredService<IDbFactory>();
                    await using var c = await db.OpenPlatformAsync(ct);
                    var existing = (await c.QueryAsync<string>("SELECT Code FROM platform.Tenant")).ToHashSet();
                    // A tenant whose first seeding failed (no published configuration) is repaired with a reset.
                    var unseeded = await c.QueryAsync<int>(@"SELECT t.TenantId FROM platform.Tenant t JOIN ops.DemoClient d ON d.TenantId = t.TenantId
                        WHERE t.Status = 'Active' AND NOT EXISTS (SELECT 1 FROM config.TenantConfigVersion v WHERE v.TenantId = t.TenantId)");
                    foreach (var id in unseeded)
                    {
                        log.LogWarning("Tenant {Id} has no seeded data; resetting it", id);
                        var system = new RequestContext { Actor = "system:bootstrap" };
                        system.Roles.Add("platform.superadmin");
                        await demo.ResetAsync(system, id, ct);
                    }
                    foreach (var t in SeedReference.DefaultTenants.Where(t => !existing.Contains(t.Code)))
                    {
                        log.LogInformation("Creating default demo tenant {Code}", t.Code);
                        await demo.CreateClientAsync(new RequestContext { Actor = "system:bootstrap" },
                            new DemoService.CreateClientInput(t.Code, t.Name, t.Template, t.Colour, null, "Growth", 365), ct);
                    }
                }
                Ready = true;
                log.LogInformation("Sandbox bootstrap complete");
                return;
            }
            catch (Exception ex) when (!ct.IsCancellationRequested && attempt < 30)
            {
                log.LogWarning(ex, "Bootstrap attempt {Attempt} failed; retrying in 10 s (is the database migrated?)", attempt);
                await Task.Delay(TimeSpan.FromSeconds(10), ct);
            }
        }
    }
}

/// <summary>Pick and courier simulator (ICourier sandbox adapter) — moves live orders on so tracking is visible.</summary>
public sealed class CourierSimulatorWorker(IServiceProvider sp, ILogger<CourierSimulatorWorker> log) : IntervalWorker(log, TimeSpan.FromSeconds(5))
{
    protected override async Task TickAsync(CancellationToken ct)
    {
        using var scope = sp.CreateScope();
        await scope.ServiceProvider.GetRequiredService<ICourier>().AdvanceAsync(ct);
    }
}

/// <summary>Pulse threshold watcher: any campaign × district at or above the tenant threshold gets a sourcing request (once).</summary>
public sealed class ThresholdWatcher(IServiceProvider sp, ILogger<ThresholdWatcher> log) : IntervalWorker(log, TimeSpan.FromSeconds(15), TimeSpan.FromSeconds(20))
{
    protected override async Task TickAsync(CancellationToken ct)
    {
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<IDbFactory>();
        var sourcing = scope.ServiceProvider.GetRequiredService<SourcingService>();
        await using var c = await db.OpenPlatformAsync(ct);
        var due = (await c.QueryAsync<(int TenantId, int CampaignId, string District, int CommittedBuyers)>(@"
            SELECT d.TenantId, d.CampaignId, d.District, d.CommittedBuyers FROM pulse.vDemandCombination d
            JOIN pulse.Threshold th ON th.TenantId = d.TenantId JOIN platform.Tenant t ON t.TenantId = d.TenantId
            JOIN pulse.Campaign c ON c.CampaignId = d.CampaignId
            WHERE t.Status = 'Active' AND c.Status = 'Live' AND d.CommittedBuyers >= th.CommittedBuyers
              AND NOT EXISTS (SELECT 1 FROM sourcing.Request r WHERE r.TenantId = d.TenantId AND r.CampaignId = d.CampaignId AND r.District = d.District)")).ToList();
        foreach (var d in due)
        {
            await using var tx = await c.BeginTransactionAsync(ct);
            await sourcing.RaiseRequestAsync(c, tx, d.TenantId, d.CampaignId, d.District, d.CommittedBuyers, "pulse-threshold-watcher", SourcingService.DefaultRound);
            await tx.CommitAsync(ct);
            log.LogInformation("Sourcing request raised for tenant {Tenant}, campaign {Campaign}, {District} ({Count} committed)", d.TenantId, d.CampaignId, d.District, d.CommittedBuyers);
        }
    }
}

/// <summary>Housekeeping: insight refresh (5 min), tenant expiry, group-buy settlement, points expiry.</summary>
public sealed class MaintenanceWorker(IServiceProvider sp, ILogger<MaintenanceWorker> log) : IntervalWorker(log, TimeSpan.FromMinutes(5), TimeSpan.FromSeconds(60))
{
    protected override async Task TickAsync(CancellationToken ct)
    {
        using var scope = sp.CreateScope();
        var s = scope.ServiceProvider;
        var db = s.GetRequiredService<IDbFactory>();
        await using (var c = await db.OpenPlatformAsync(ct))
        {
            await c.ExecuteAsync("insight.usp_Refresh", new { Days = 100 }, commandType: System.Data.CommandType.StoredProcedure, commandTimeout: 180);
            await s.GetRequiredService<LoyaltyService>().ExpireAsync(c, ct);
        }
        await s.GetRequiredService<MarketService>().SettleGroupBuysAsync(ct);
        var changed = await s.GetRequiredService<DemoService>().ExpireAsync(ct);
        if (changed > 0) log.LogInformation("Demo expiry: {Count} tenants suspended or deleted", changed);
    }
}

/// <summary>Outbox event handlers: notifications to the Demo Inbox and sandbox partner simulation.</summary>
public static class SandboxEventHandlers
{
    public static void Register(InProcessEventBus bus, IServiceProvider sp)
    {
        bus.Subscribe("OrderPaid", (m, ct) => Notify(sp, m, "Order confirmed", p => $"Thanks! Order {Str(p, "orderNo")} is confirmed. We will tell you when it is ready."), "notify.order-paid");
        bus.Subscribe("OrderReady", (m, ct) => Notify(sp, m, "Ready", p =>
            Str(p, "delivery") == "Home" ? $"Order {Str(p, "orderNo")} is packed and waiting for a rider."
            : $"Order {Str(p, "orderNo")} is ready. Collection code: {Str(p, "collectionCode")}."), "notify.order-ready");
        bus.Subscribe("OrderDelivered", (m, ct) => Notify(sp, m, "Delivered", p => $"Order {Str(p, "orderNo")} was delivered. Tell others what you think: reviews from verified buyers help everyone."), "notify.order-delivered");
        bus.Subscribe("ReturnDecided", (m, ct) => Notify(sp, m, "Return decision", p => $"Your return #{Str(p, "caseId")} was decided: {Str(p, "outcome")}."), "notify.return");
        bus.Subscribe("GroupBuyUnlocked", GroupBuyUnlocked(sp), "notify.group-buy");
        bus.Subscribe("SourcingRequestRaised", SupplierSimulator(sp), "sandbox.supplier-simulator");
        bus.Subscribe("PurchaseOrderIssued", PartnerNotice(sp), "notify.po-issued");
    }

    private static string Str(JsonElement p, string name) => p.TryGetProperty(name, out var v) ? v.ToString() : "";

    private static async Task Notify(IServiceProvider sp, OutboxMessage m, string subject, Func<JsonElement, string> body)
    {
        if (m.TenantId is not int tenantId) return;
        var p = JsonDocument.Parse(m.Payload).RootElement;
        if (!p.TryGetProperty("userId", out var u) || !u.TryGetInt32(out var userId)) return;
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<IDbFactory>();
        var sender = scope.ServiceProvider.GetRequiredService<IMessageSender>();
        await using var c = await db.OpenTenantAsync(tenantId);
        var who = await c.QuerySingleOrDefaultAsync<(string? Email, string? Phone, string Shop)>(
            "SELECT u.Email, u.Phone, t.Name FROM idn.[User] u JOIN platform.Tenant t ON t.TenantId = u.TenantId WHERE u.UserId = @userId", new { userId });
        if (who.Shop is null) return;
        var (channel, to) = who.Phone is { } ph ? ("SMS", ph) : ("Email", who.Email ?? "");
        await sender.SendAsync(c, null, tenantId, channel, to, $"{who.Shop}: {subject}", body(p));
    }

    private static Func<OutboxMessage, CancellationToken, Task> GroupBuyUnlocked(IServiceProvider sp) => async (m, ct) =>
    {
        if (m.TenantId is not int tenantId) return;
        var id = JsonDocument.Parse(m.Payload).RootElement.GetProperty("groupBuyId").GetInt32();
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<IDbFactory>();
        var sender = scope.ServiceProvider.GetRequiredService<IMessageSender>();
        await using var c = await db.OpenTenantAsync(tenantId);
        var members = await c.QueryAsync<(string? Email, string? Phone)>("SELECT u.Email, u.Phone FROM market.GroupBuyMember g JOIN idn.[User] u ON u.UserId = g.UserId WHERE g.GroupBuyId = @id", new { id });
        foreach (var (email, phone) in members.Take(25))
            await sender.SendAsync(c, null, tenantId, phone is null ? "Email" : "WhatsApp", phone ?? email ?? "", "Group buy unlocked", "The group reached its target: everyone pays the lower price.");
    };

    /// <summary>Sandbox only: two simulated suppliers (not the supplier persona's company) bid on every new request, so rounds are never empty.</summary>
    private static Func<OutboxMessage, CancellationToken, Task> SupplierSimulator(IServiceProvider sp) => async (m, ct) =>
    {
        if (m.TenantId is not int tenantId) return;
        var requestId = JsonDocument.Parse(m.Payload).RootElement.GetProperty("requestId").GetInt32();
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<IDbFactory>();
        var sender = scope.ServiceProvider.GetRequiredService<IMessageSender>();
        await using var c = await db.OpenPlatformAsync(ct);
        var r = await c.QuerySingleAsync<(int RoundId, decimal TargetPrice, string Title)>(
            "SELECT TOP 1 rd.RoundId, rq.TargetPrice, rq.Title FROM sourcing.Request rq JOIN sourcing.Round rd ON rd.RequestId = rq.RequestId WHERE rq.RequestId = @requestId ORDER BY rd.RoundId DESC", new { requestId });
        var personaPartners = (await c.QueryAsync<int>("SELECT PartnerId FROM idn.[User] WHERE TenantId = @tenantId AND PartnerId IS NOT NULL", new { tenantId })).ToHashSet();
        var partners = (await c.QueryAsync<(int PartnerId, decimal QualityScore)>("SELECT PartnerId, QualityScore FROM sourcing.Partner WHERE Type IN ('Distributor','Wholesaler') AND Approved = 1 ORDER BY PartnerId"))
            .Where(p => !personaPartners.Contains(p.PartnerId)).Take(2).ToList();
        var rng = new Random(requestId);
        foreach (var p in partners)
            await c.ExecuteAsync(@"INSERT sourcing.Bid(TenantId, RoundId, PartnerId, UnitCost, LeadTimeDays, Moq, QualityScore, SubmittedAt, UpdatedAt)
                VALUES (@tenantId, @RoundId, @PartnerId, @unit, @lead, @moq, @QualityScore, SYSUTCDATETIME(), SYSUTCDATETIME())",
                new { tenantId, r.RoundId, p.PartnerId, unit = Math.Round(r.TargetPrice * (decimal)(0.8 + rng.NextDouble() * 0.3), 2), lead = rng.Next(4, 18), moq = 50 * rng.Next(2, 8), p.QualityScore });
        var supplierEmails = await c.QueryAsync<string>("SELECT u.Email FROM idn.[User] u JOIN idn.UserRole ur ON ur.UserId = u.UserId WHERE u.TenantId = @tenantId AND ur.RoleCode = 'partner.supplier' AND u.Email IS NOT NULL", new { tenantId });
        foreach (var e in supplierEmails)
            await sender.SendAsync(c, null, tenantId, "Email", e, "New sourcing request", $"A new sealed-bid request is open: {r.Title}. Bids are hidden from the shop until the round closes.");
    };

    private static Func<OutboxMessage, CancellationToken, Task> PartnerNotice(IServiceProvider sp) => async (m, ct) =>
    {
        if (m.TenantId is not int tenantId) return;
        var p = JsonDocument.Parse(m.Payload).RootElement;
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<IDbFactory>();
        var sender = scope.ServiceProvider.GetRequiredService<IMessageSender>();
        await using var c = await db.OpenPlatformAsync(ct);
        var emails = await c.QueryAsync<string>("SELECT Email FROM idn.[User] WHERE TenantId = @tenantId AND PartnerId = @pid AND Email IS NOT NULL", new { tenantId, pid = p.GetProperty("partnerId").GetInt32() });
        foreach (var e in emails)
            await sender.SendAsync(c, null, tenantId, "Email", e, $"Purchase order {Str(p, "poNo")}", $"You won the round. Purchase order {Str(p, "poNo")} has been issued.");
    };
}
