namespace MediTwist.Api.Security;

/// <summary>
/// Refuses to start when sandbox mode or development sign-in is switched on in the wrong environment.
/// Sandbox access codes must never reach a production deployment, and DevAuth signs anyone in.
/// </summary>
public static class StartupGuard
{
    public static void Check(IConfiguration configuration, IHostEnvironment env)
    {
        if (configuration.GetValue<bool>("Sandbox:Enabled") && !(env.IsEnvironment("Sandbox") || env.IsDevelopment()))
            throw new InvalidOperationException(
                $"Sandbox:Enabled is true in environment '{env.EnvironmentName}'. Sandbox mode is allowed only in the Sandbox and Development environments.");
        if (configuration.GetValue<bool>("DevAuth:Enabled") && !env.IsDevelopment())
            throw new InvalidOperationException($"DevAuth:Enabled is true in environment '{env.EnvironmentName}'. Development sign-in is allowed only in Development.");
        if (string.IsNullOrWhiteSpace(configuration.GetConnectionString("MediTwist")))
            throw new InvalidOperationException("ConnectionStrings:MediTwist is not set.");
        foreach (var key in new[] { "Insights:UserHashKey", "Governance:DecisionSigningKey" })
            if ((configuration[key] ?? "").Length < 32)
                throw new InvalidOperationException($"{key} must be set (at least 32 characters) from the environment.");
        if (env.IsEnvironment("Sandbox") && string.IsNullOrWhiteSpace(configuration["Sandbox:AdminAccessCodeHash"]))
            throw new InvalidOperationException("Sandbox:AdminAccessCodeHash must be set from the environment (see sandbox/.env.example).");
    }
}
