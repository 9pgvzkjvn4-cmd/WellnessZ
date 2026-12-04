using Dapper;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using MyShop.Application;
using MyShop.Application.Modules;
using MyShop.Infrastructure;
using MyShop.Infrastructure.Sandbox.Seed;

// MyShop sandbox seed tool (operators, CI, Windows installer). Works against a migrated database, without the API running.
//   MyShop.Seed tenants                 create the global catalogue and the five default demo tenants (idempotent)
//   MyShop.Seed reset <code|all>        restore one or all demo tenants to their starting data
//   MyShop.Seed invite <code> [persona] [days]   print a one-time invite link
//   MyShop.Seed list                    list demo tenants
// Settings come from appsettings.json, environment variables (ConnectionStrings__MyShop, Sandbox__PlatformPassword, ...)
// or --connection "<cs>".
var cmd = args.FirstOrDefault(a => !a.StartsWith("--", StringComparison.Ordinal)) ?? "tenants";
var rest = args.Where(a => !a.StartsWith("--", StringComparison.Ordinal)).Skip(1).ToArray();
var cfgBuilder = new ConfigurationBuilder()
    .SetBasePath(AppContext.BaseDirectory)
    .AddJsonFile("appsettings.json", optional: true)
    .AddEnvironmentVariables();
var csArg = Array.IndexOf(args, "--connection");
if (csArg >= 0 && csArg + 1 < args.Length) cfgBuilder.AddInMemoryCollection(new Dictionary<string, string?> { ["ConnectionStrings:MyShop"] = args[csArg + 1] });
var cfg = cfgBuilder.Build();

var services = new ServiceCollection();
services.AddLogging(l => l.AddSimpleConsole(o => o.SingleLine = true).AddConfiguration(cfg.GetSection("Logging")));
services.AddMyShop(cfg, fullTextSearch: false, runWorkers: false);
await using var sp = services.BuildServiceProvider();
var options = sp.GetRequiredService<SandboxOptions>();
if (!options.Enabled) { Console.Error.WriteLine("Refusing to run: Sandbox:Enabled is false. The seed tool only works on sandbox databases."); return 2; }
var db = sp.GetRequiredService<IDbFactory>();
var demo = sp.GetRequiredService<DemoService>();
var system = new RequestContext { Actor = "system:seed-tool" };
system.Roles.Add("platform.superadmin");

async Task<TenantInfo?> Tenant(string code)
{
    await using var c = await db.OpenGlobalAsync();
    return await c.QuerySingleOrDefaultAsync<TenantInfo>("SELECT TenantId, Code, Name, Market, Currency, Languages, Status, TemplateCode FROM platform.Tenant WHERE Code = @code AND Status <> 'Deleted'", new { code });
}

switch (cmd)
{
    case "tenants":
    {
        await sp.GetRequiredService<IDemoSeeder>().EnsureGlobalAsync(CancellationToken.None);
        foreach (var t in SeedReference.DefaultTenants)
        {
            var existing = await Tenant(t.Code);
            if (existing is not null) { Console.WriteLine($"{t.Code}: exists"); continue; }
            var r = await demo.CreateClientAsync(system, new DemoService.CreateClientInput(t.Code, t.Name, t.Template, t.Colour, null, "Growth", 365), CancellationToken.None);
            Console.WriteLine($"{t.Code}: created {System.Text.Json.JsonSerializer.Serialize(r)}");
        }
        return 0;
    }
    case "reset":
    {
        var codes = rest.Length == 0 || rest[0] == "all" ? SeedReference.DefaultTenants.Select(t => t.Code).ToArray() : rest;
        foreach (var code in codes)
        {
            var t = await Tenant(code);
            if (t is null) { Console.Error.WriteLine($"{code}: not found"); continue; }
            var r = await demo.ResetAsync(system, t.TenantId, CancellationToken.None);
            Console.WriteLine($"{code}: {System.Text.Json.JsonSerializer.Serialize(r)}");
        }
        return 0;
    }
    case "invite":
    {
        if (rest.Length == 0) { Console.Error.WriteLine("Usage: invite <code> [persona] [days]"); return 1; }
        var t = await Tenant(rest[0]);
        if (t is null) { Console.Error.WriteLine($"{rest[0]}: not found"); return 1; }
        system.Tenant = t;
        var r = await demo.CreateInviteAsync(system, t.TenantId, "Seed tool invite", rest.ElementAtOrDefault(1) ?? "everyday", rest.Length > 2 ? int.Parse(rest[2]) : null);
        Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(r));
        return 0;
    }
    case "list":
    {
        await using var c = await db.OpenGlobalAsync();
        foreach (var row in await c.QueryAsync("SELECT t.Code, t.Name, t.Market, t.Status, d.ExpiresAt FROM platform.Tenant t LEFT JOIN ops.DemoClient d ON d.TenantId = t.TenantId WHERE t.Status <> 'Deleted' ORDER BY t.TenantId"))
            Console.WriteLine($"{row.Code,-16} {row.Status,-10} {row.Market} {row.Name} (expires {row.ExpiresAt:yyyy-MM-dd})");
        return 0;
    }
    default:
        Console.Error.WriteLine("Commands: tenants | reset <code|all> | invite <code> [persona] [days] | list");
        return 1;
}
