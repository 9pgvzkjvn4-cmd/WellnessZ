using MediTwist.Api.Security;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.FileProviders;

namespace MediTwist.IntegrationTests;

public class StartupGuardTests
{
    private sealed class Env(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;
        public string ApplicationName { get; set; } = "MediTwist.Api";
        public string ContentRootPath { get; set; } = "/";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private static IConfiguration Config(params (string Key, string Value)[] values) => new ConfigurationBuilder()
        .AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["ConnectionStrings:MediTwist"] = "Server=x", ["Insights:UserHashKey"] = new string('k', 32),
            ["Governance:DecisionSigningKey"] = new string('d', 32), ["Sandbox:AdminAccessCodeHash"] = "pbkdf2$1$AA==$AA=="
        })
        .AddInMemoryCollection(values.Select(v => KeyValuePair.Create(v.Key, (string?)v.Value))).Build();

    [Theory]
    [InlineData("Production")]
    [InlineData("Staging")]
    public void Sandbox_mode_outside_sandbox_and_development_refuses_to_start(string env)
    {
        var e = Assert.Throws<InvalidOperationException>(() => StartupGuard.Check(Config(("Sandbox:Enabled", "true")), new Env(env)));
        Assert.Contains("Sandbox mode is allowed only", e.Message);
    }

    [Theory]
    [InlineData("Sandbox")]
    [InlineData("Production")]
    public void Development_sign_in_outside_development_refuses_to_start(string env) =>
        Assert.Throws<InvalidOperationException>(() => StartupGuard.Check(Config(("DevAuth:Enabled", "true")), new Env(env)));

    [Fact]
    public void Sandbox_environment_without_admin_hash_refuses_to_start()
    {
        var c = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["ConnectionStrings:MediTwist"] = "Server=x", ["Insights:UserHashKey"] = new string('k', 32), ["Governance:DecisionSigningKey"] = new string('d', 32),
            ["Sandbox:Enabled"] = "true"
        }).Build();
        Assert.Throws<InvalidOperationException>(() => StartupGuard.Check(c, new Env("Sandbox")));
    }

    [Fact]
    public void Missing_signing_keys_refuse_to_start() =>
        Assert.Throws<InvalidOperationException>(() => StartupGuard.Check(Config(("Insights:UserHashKey", "short")), new Env("Development")));

    [Theory]
    [InlineData("Sandbox")]
    [InlineData("Development")]
    public void Sandbox_mode_is_allowed_in_sandbox_and_development(string env) =>
        StartupGuard.Check(Config(("Sandbox:Enabled", "true")), new Env(env));

    [Fact]
    public void The_real_host_does_not_start_in_production_with_sandbox_enabled()
    {
        using var f = new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactory<Program>().WithWebHostBuilder(b =>
        {
            b.UseSetting("environment", "Production");
            b.UseSetting("Sandbox:Enabled", "true");
            b.UseSetting("ConnectionStrings:MediTwist", "Server=unused");
            b.UseSetting("Insights:UserHashKey", new string('k', 32));
            b.UseSetting("Governance:DecisionSigningKey", new string('d', 32));
        });
        var e = Assert.ThrowsAny<Exception>(() => f.CreateClient());
        Assert.Contains("Sandbox mode is allowed only", (e.InnerException ?? e).Message + e.Message);
    }
}
