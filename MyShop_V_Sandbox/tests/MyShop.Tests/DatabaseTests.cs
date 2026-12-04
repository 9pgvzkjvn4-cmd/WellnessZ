using System.Data.Common;
using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using MyShop.Application;
using MyShop.Application.Modules;
using MyShop.Infrastructure;

namespace MyShop.Tests;

/// <summary>Runs only when MYSHOP_TEST_DB holds a connection string to a migrated, seeded sandbox database.</summary>
public sealed class DbFactAttribute : FactAttribute
{
    public DbFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("MYSHOP_TEST_DB")))
            Skip = "Set MYSHOP_TEST_DB to a seeded sandbox database to run database tests.";
    }
}

public sealed class DbFixture : IDisposable
{
    public ServiceProvider Services { get; }
    public IDbFactory Db => Services.GetRequiredService<IDbFactory>();

    /// <remarks>MYSHOP_TEST_DB must name a separate test database: seeding here sets the platform staff password to a test value.</remarks>
    public DbFixture()
    {
        var cfg = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["ConnectionStrings:MyShop"] = Environment.GetEnvironmentVariable("MYSHOP_TEST_DB") ?? "Server=none",
            ["Sandbox:Enabled"] = "true",
            ["Sandbox:PlatformPassword"] = "Test-Only-Password-1",
        }).Build();
        var s = new ServiceCollection();
        s.AddLogging();
        s.AddMyShop(cfg, fullTextSearch: false, runWorkers: false);
        Services = s.BuildServiceProvider();
    }

    public async Task<int> TenantIdAsync(string code)
    {
        await using var c = await Db.OpenGlobalAsync();
        return await c.ExecuteScalarAsync<int>("SELECT TenantId FROM platform.Tenant WHERE Code = @code", new { code });
    }

    public void Dispose() => Services.Dispose();
}

[CollectionDefinition("db", DisableParallelization = true)]
public sealed class DbCollection : ICollectionFixture<DbFixture>;

[Collection("db")]
public class DatabaseSecurityTests(DbFixture f)
{
    // Tables that carry a TenantId but are deliberately outside the RLS policy, each filtered in application code.
    // Known gap (see docs): idn.User / idn.OneTimeCode are read before a tenant is known (sign-in), so they rely on
    // explicit WHERE TenantId filters. Any new table with a TenantId column must join the policy or this list.
    private static readonly string[] OutsidePolicy =
        ["platform.Tenant", "insight.RevenueStreamDaily", "audit.AuditLog", "ops.Outbox", "idn.User", "idn.OneTimeCode", "ops.DemoClient"];

    [DbFact]
    public async Task Every_tenant_table_is_under_row_level_security_or_explicitly_listed()
    {
        await using var c = await f.Db.OpenGlobalAsync();
        var outside = (await c.QueryAsync<string>(@"SELECT s.name + '.' + t.name FROM sys.columns col JOIN sys.tables t ON t.object_id = col.object_id
            JOIN sys.schemas s ON s.schema_id = t.schema_id WHERE col.name = 'TenantId'
              AND NOT EXISTS (SELECT 1 FROM security.vTenantTables v WHERE v.SchemaName = s.name AND v.TableName = t.name)")).ToHashSet();
        Assert.Equal(OutsidePolicy.OrderBy(x => x), outside.OrderBy(x => x));
        Assert.True(await c.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM security.vTenantTables") >= 40);
    }

    [DbFact]
    public async Task A_tenant_connection_sees_only_its_own_rows_in_every_protected_table()
    {
        var paris = await f.TenantIdAsync("demo-paris");
        var tables = await (await f.Db.OpenGlobalAsync()).QueryAsync<(string S, string T)>("SELECT SchemaName, TableName FROM security.vTenantTables");
        await using var c = await f.Db.OpenTenantAsync(paris);
        var seenOwn = 0;
        foreach (var (s, t) in tables)
        {
            Assert.Equal(0, await c.ExecuteScalarAsync<int>($"SELECT COUNT(*) FROM [{s}].[{t}] WHERE TenantId <> @paris", new { paris }));
            seenOwn += await c.ExecuteScalarAsync<int>($"SELECT CASE WHEN EXISTS (SELECT 1 FROM [{s}].[{t}]) THEN 1 ELSE 0 END");
        }
        Assert.True(seenOwn > 20, "the seeded tenant should have rows in most tables");
        // A connection without any tenant context sees nothing.
        await using var g = await f.Db.OpenGlobalAsync();
        Assert.Equal(0, await g.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM sales.[Order]"));
    }

    [DbFact]
    public async Task Writing_another_tenants_row_is_blocked()
    {
        var paris = await f.TenantIdAsync("demo-paris");
        var berlin = await f.TenantIdAsync("demo-berlin");
        await using var c = await f.Db.OpenTenantAsync(paris);
        var ex = await Assert.ThrowsAsync<SqlException>(() => c.ExecuteAsync(
            "INSERT ops.DemoMessage(TenantId, Channel, Recipient, Subject, Body) VALUES (@berlin, 'Email', 'x@example.com', 't', 'cross-tenant')", new { berlin }));
        Assert.Contains("block predicate", ex.Message, StringComparison.OrdinalIgnoreCase);
    }

    [DbFact]
    public async Task Bids_stay_sealed_from_the_shop_while_a_round_is_open()
    {
        var paris = await f.TenantIdAsync("demo-paris");
        await using var p = await f.Db.OpenPlatformAsync();
        var round = await p.QueryFirstOrDefaultAsync<int?>(@"SELECT TOP 1 r.RoundId FROM sourcing.Round r JOIN sourcing.Bid b ON b.RoundId = r.RoundId
            WHERE r.TenantId = @paris AND r.ClosedAt IS NULL AND r.ClosesAt > SYSUTCDATETIME()", new { paris });
        Assert.NotNull(round);
        Assert.True(await p.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM sourcing.Bid WHERE RoundId = @round", new { round }) > 0);
        await using var shop = await f.Db.OpenTenantAsync(paris);
        Assert.Equal(0, await shop.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM sourcing.Bid WHERE RoundId = @round", new { round }));
    }

    [DbFact]
    public async Task Loyalty_ledger_and_audit_log_are_append_only_and_the_audit_chain_verifies()
    {
        var paris = await f.TenantIdAsync("demo-paris");
        await using var c = await f.Db.OpenTenantAsync(paris);
        await Assert.ThrowsAsync<SqlException>(() => c.ExecuteAsync("UPDATE TOP (1) loyalty.Ledger SET Points = Points"));
        await Assert.ThrowsAsync<SqlException>(() => c.ExecuteAsync("DELETE TOP (1) FROM loyalty.Ledger"));
        await using var p = await f.Db.OpenPlatformAsync();
        await Assert.ThrowsAsync<SqlException>(() => p.ExecuteAsync("DELETE TOP (1) FROM audit.AuditLog"));
        Assert.Null(await p.QueryFirstOrDefaultAsync<long?>("audit.usp_VerifyChain", commandType: System.Data.CommandType.StoredProcedure));
    }

    [DbFact]
    public async Task No_card_numbers_are_stored()
    {
        await using var p = await f.Db.OpenPlatformAsync();
        var cardColumns = await p.QueryAsync<string>(@"SELECT OBJECT_SCHEMA_NAME(object_id) + '.' + OBJECT_NAME(object_id) + '.' + name FROM sys.columns
            WHERE name LIKE '%Pan' OR name LIKE '%CardNumber%' OR name LIKE '%Cvc%' OR name LIKE '%Cvv%'");
        Assert.Empty(cardColumns);
        Assert.Equal(0, await p.ExecuteScalarAsync<int>(@"SELECT COUNT(*) FROM sales.Payment WHERE PspToken LIKE '%[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]%'"));
    }
}

[Collection("db")]
public class ResetTests(DbFixture f)
{
    private static RequestContext Sys()
    {
        var ctx = new RequestContext { Actor = "system:tests" };
        ctx.Roles.Add("platform.superadmin");
        return ctx;
    }

    private static async Task<string> DigestAsync(DbConnection c) =>
        string.Join("\n", await c.QueryAsync<string>(@"SELECT CONCAT(o.OrderNo, '|', o.Total, '|', o.Status, '|', o.DeliveryType, '|', (SELECT COUNT(*) FROM sales.OrderLine l WHERE l.OrderId = o.OrderId))
            FROM sales.[Order] o ORDER BY o.OrderNo")) +
        string.Join("\n", await c.QueryAsync<string>("SELECT CONCAT(CampaignId - (SELECT MIN(CampaignId) FROM pulse.Campaign), '|', Answer, '|', District, '|', StatedPrice) FROM pulse.Vote ORDER BY VoteId"));

    [DbFact]
    public async Task Reset_is_deterministic_fast_and_leaves_other_tenants_untouched()
    {
        var demo = f.Services.GetRequiredService<DemoService>();
        var code = "zz-test-" + Guid.NewGuid().ToString("N")[..6];
        var berlin = await f.TenantIdAsync("demo-berlin");
        int BerlinOrders() { using var c = f.Db.OpenTenantAsync(berlin).Result; return c.ExecuteScalar<int>("SELECT COUNT(*) FROM sales.[Order]"); }
        var berlinBefore = BerlinOrders();

        await demo.CreateClientAsync(Sys(), new DemoService.CreateClientInput(code, "Test Shop", "parapharmacy-fr", "#123456", null, "Growth", 1), CancellationToken.None);
        var id = await f.TenantIdAsync(code);
        try
        {
            string first, second;
            await using (var c = await f.Db.OpenTenantAsync(id)) first = await DigestAsync(c);
            var sw = System.Diagnostics.Stopwatch.StartNew();
            await demo.ResetAsync(Sys(), id, CancellationToken.None);
            Assert.True(sw.Elapsed < TimeSpan.FromSeconds(60), $"reset took {sw.Elapsed}");
            await using (var c = await f.Db.OpenTenantAsync(id)) second = await DigestAsync(c);
            Assert.True(first.Length > 1000);
            Assert.Equal(first, second);
            Assert.Equal(berlinBefore, BerlinOrders());
        }
        finally
        {
            await demo.DeleteAsync(Sys(), id);
        }
    }
}
