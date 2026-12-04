using System.Diagnostics;
using MediTwist.Application;
using MediTwist.Application.Abstractions;
using MediTwist.Application.Knowledge;
using MediTwist.Application.Sandbox;
using MediTwist.Domain.Sandbox;
using MediTwist.Domain.Tenancy;
using MediTwist.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;

// MediTwist sandbox command line. Runs the same application services as the web app, as the platform
// administrator. Access codes are printed once and written to sandbox/.codes (git-ignored, mode 600).
//
//   admin-hash                       new vendor admin code; prints the hash line for sandbox/.env
//   provision [manifest]             create every workspace in the manifest that does not exist yet
//   list                             list workspaces
//   reset <code> | rebuild           reset one workspace | reset every workspace (new tenant from the template)
//   rotate <code>                    new access code (old code stops working at once)
//   extend <code> <yyyy-mm-dd>       new expiry date
//   disable <code>                   refuse entry
//   verify-queries <code>            run DEMO-QUERIES.md against the workspace (must-return and must-return-nothing)

var env = Environment.GetEnvironmentVariable("DOTNET_ENVIRONMENT") ?? "Production";
if (env is not ("Sandbox" or "Development"))
{
    Console.Error.WriteLine($"REFUSED: the sandbox CLI runs only with DOTNET_ENVIRONMENT=Sandbox or Development (now {env}).");
    return 2;
}
var root = Environment.GetEnvironmentVariable("MT_ROOT") ?? Directory.GetCurrentDirectory();
if (args.Length == 0) { Console.Error.WriteLine("usage: sandbox-cli admin-hash | provision [manifest] | list | reset <code> | rebuild | rotate <code> | extend <code> <date> | disable <code> | verify-queries <code>"); return 2; }

if (args[0] == "admin-hash")
{
    var code = AccessCode.Generate(Personas.PlatformCode);
    var hash = SecretHasher.Hash(AccessCode.Parse(code)!.Value.Secret).ToCompact();
    SaveCode(Personas.PlatformCode, code, null);
    Console.WriteLine("Put this line in sandbox/.env (the hash only; the code itself goes to the vendor team):");
    Console.WriteLine($"SANDBOX_ADMIN_CODE_HASH={hash}");
    return 0;
}

var builder = Host.CreateApplicationBuilder(new HostApplicationBuilderSettings { EnvironmentName = env, ContentRootPath = AppContext.BaseDirectory });
builder.Configuration.AddEnvironmentVariables();
builder.Services.AddMediTwistInfrastructure().AddMediTwistApplication(builder.Configuration);
using var host = builder.Build();

using var _ = CurrentUserAccessor.Impersonate(new ProvisioningIdentity("sbx:platform:cli", "Sandbox CLI", null, [Roles.PlatformAdmin], Personas.PlatformCode, Personas.PlatformCode));
await using var scope = host.Services.CreateAsyncScope();
var sp = scope.ServiceProvider;
var workspaces = sp.GetRequiredService<SandboxWorkspaceService>();

try
{
    switch (args)
    {
        case ["provision", .. var rest]:
        {
            var file = rest.Length > 0 ? rest[0] : Path.Combine(root, "sandbox", "workspaces.json");
            var manifest = WorkspaceManifest.Parse(await File.ReadAllTextAsync(file));
            foreach (var w in manifest.Workspaces)
            {
                var sw = Stopwatch.StartNew();
                var issued = await workspaces.ProvisionManifestAsync(new WorkspaceManifest([w]));
                foreach (var i in issued) { SaveCode(i.WorkspaceCode, i.AccessCode, i.ExpiresUtc); Console.WriteLine($"created  {w.Code,-12} {w.Template,-17} {sw.Elapsed.TotalSeconds,5:0.0}s"); }
                if (issued.Count == 0) Console.WriteLine($"exists   {w.Code}");
            }
            break;
        }
        case ["list"]:
            Console.WriteLine($"{"code",-12} {"status",-9} {"template",-17} {"expires",-11} {"last reset",-17} {"last entered",-17} feedback");
            foreach (var w in await workspaces.ListAsync())
                Console.WriteLine($"{w.Code,-12} {w.Status,-9} {w.TemplateCode,-17} {w.ExpiresUtc:yyyy-MM-dd}  {w.LastResetUtc,-17:yyyy-MM-dd HH:mm} {w.LastEnteredUtc,-17:yyyy-MM-dd HH:mm} {w.FeedbackCount}");
            break;
        case ["reset", var code]:
        {
            var sw = Stopwatch.StartNew();
            var w = await workspaces.ResetAsync(code);
            Console.WriteLine($"reset    {w.Code} in {sw.Elapsed.TotalSeconds:0.0}s (new tenant {w.TenantId}; the old tenant is suspended, nothing deleted)");
            break;
        }
        case ["rebuild"]:
            foreach (var w in await workspaces.ListAsync())
            {
                if (w.Status != "Active") { Console.WriteLine($"skipped  {w.Code} ({w.Status})"); continue; }
                var sw = Stopwatch.StartNew();
                await workspaces.ResetAsync(w.Code);
                Console.WriteLine($"reset    {w.Code,-12} {sw.Elapsed.TotalSeconds,5:0.0}s");
            }
            break;
        case ["rotate", var code]:
        {
            var i = await workspaces.RotateAsync(code);
            SaveCode(i.WorkspaceCode, i.AccessCode, i.ExpiresUtc);
            break;
        }
        case ["extend", var code, var date]:
            Console.WriteLine($"extended {(await workspaces.ExtendAsync(code, new ExtendRequest(DateOnly.Parse(date)))).Code} to {date}");
            break;
        case ["disable", var code]:
            Console.WriteLine($"disabled {(await workspaces.DisableAsync(code)).Code}");
            break;
        case ["verify-queries", var code]:
            return await VerifyQueriesAsync(sp, code);
        default:
            Console.Error.WriteLine($"Unknown command: {string.Join(' ', args)}");
            return 2;
    }
}
catch (Exception e) when (e is MediTwist.Domain.Common.RuleViolationException or MediTwist.Domain.Common.NotFoundException or MediTwist.Domain.Common.ForbiddenException)
{
    Console.Error.WriteLine($"ERROR: {e.Message}");
    return 1;
}
return 0;

void SaveCode(string workspace, string code, DateTime? expires)
{
    var folder = Path.Combine(root, "sandbox", ".codes");
    Directory.CreateDirectory(folder);
    var file = Path.Combine(folder, workspace + ".txt");
    File.WriteAllText(file, $"{code}\n");
    if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(file, UnixFileMode.UserRead | UnixFileMode.UserWrite);
    Console.WriteLine($"code     {workspace,-12} written to sandbox/.codes/{workspace}.txt{(expires is { } e ? $" (expires {e:yyyy-MM-dd})" : "")} - share it with the client once, over a separate channel");
}

static async Task<int> VerifyQueriesAsync(IServiceProvider sp, string code)
{
    var opt = sp.GetRequiredService<IOptions<SandboxOptions>>().Value;
    var queries = DemoQueries.Parse(await File.ReadAllTextAsync(opt.DemoQueriesFile));
    var ws = await sp.GetRequiredService<SandboxWorkspaceService>().GetAsync(code);
    using var _ = CurrentUserAccessor.Impersonate(ProvisioningIdentity.ForPersona(ws.TenantId, code, "doctor"));
    await using var scope = sp.CreateAsyncScope();
    var knowledge = scope.ServiceProvider.GetRequiredService<KnowledgeService>();
    int pass = 0, fail = 0;
    foreach (var (specialty, list) in queries.MustReturn)
        foreach (var q in list)
        {
            var lang = specialty switch { "Hindi" => "hi", "Arabic" => "ar", _ => "en" };
            var r = await knowledge.SearchAsync(q, lang, null, null);
            var ok = r.Results.Count > 0;
            Console.WriteLine($"{(ok ? "PASS" : "FAIL")}  must return   [{specialty}] \"{q}\" -> {r.Results.Count} result(s){(ok ? $": {r.Results[0].Title}" : "")}");
            if (ok) pass++; else fail++;
        }
    foreach (var (specialty, list) in queries.MustReturnNothing)
        foreach (var q in list)
        {
            var r = await knowledge.SearchAsync(q, "en", null, null);
            var ok = r.Results.Count == 0;
            Console.WriteLine($"{(ok ? "PASS" : "FAIL")}  must be empty [{specialty}] \"{q}\" -> {r.Results.Count} result(s)");
            if (ok) pass++; else fail++;
        }
    Console.WriteLine($"{pass} passed, {fail} failed");
    return fail == 0 ? 0 : 1;
}
