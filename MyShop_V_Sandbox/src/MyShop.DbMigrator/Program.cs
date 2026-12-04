using System.Reflection;
using DbUp;
using DbUp.Engine;

// Usage: MyShop.DbMigrator [--stage S<n>|all] [--connection "<cs>"]
// Phase S<n> maps to script prefix S<n+5> (R1 used S01..S04). "--stage S3" runs everything up to S08_*.
var cs = Arg("--connection") ?? Environment.GetEnvironmentVariable("ConnectionStrings__MyShop")
         ?? "Server=localhost,1433;Database=MyShop;User Id=sa;Password=Your_strong_Passw0rd;TrustServerCertificate=True";
var stage = Arg("--stage") ?? "all";
int maxPrefix = stage.Equals("all", StringComparison.OrdinalIgnoreCase) ? 99 : int.Parse(stage.TrimStart('S', 's')) + 5;

for (var attempt = 1; ; attempt++)
{
    try { EnsureDatabase.For.SqlDatabase(cs); break; }
    catch (Exception ex) when (attempt < 30)
    {
        Console.WriteLine($"Waiting for SQL Server ({attempt}/30): {ex.GetBaseException().Message}");
        Thread.Sleep(TimeSpan.FromSeconds(3));
    }
}

var upgrader = DeployChanges.To.SqlDatabase(cs)
    .WithScriptsEmbeddedInAssembly(Assembly.GetExecutingAssembly(), name =>
    {
        var file = name["migrations.".Length..];
        return file.Length > 3 && int.TryParse(file.AsSpan(1, 2), out var p) && p <= maxPrefix;
    })
    .WithExecutionTimeout(TimeSpan.FromMinutes(5))
    .JournalToSqlTable("dbo", "SchemaVersions")
    .LogToConsole()
    .Build();

DatabaseUpgradeResult result = upgrader.PerformUpgrade();
if (!result.Successful)
{
    Console.Error.WriteLine(result.Error);
    return 1;
}
Console.WriteLine($"Database is up to date (stage {stage}).");
return 0;

string? Arg(string name)
{
    var i = Array.IndexOf(args, name);
    return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
}
