using MediTwist.Application.Configuration;
using MediTwist.Application.Departments;
using MediTwist.Application.Governance;
using MediTwist.Application.Insights;
using MediTwist.Application.Knowledge;
using MediTwist.Application.Sandbox;
using MediTwist.Application.Setup;
using MediTwist.Application.Tenancy;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace MediTwist.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddMediTwistApplication(this IServiceCollection services, IConfiguration configuration)
    {
        services.Configure<SandboxOptions>(configuration.GetSection(SandboxOptions.Section));
        services.AddScoped<TenancyService>();
        services.AddScoped<ConfigurationService>();
        services.AddScoped<KnowledgeImporter>();
        services.AddScoped<KnowledgeService>();
        services.AddScoped<GovernanceService>();
        services.AddScoped<SetupWizardService>();
        services.AddScoped<DepartmentService>();
        services.AddScoped<InsightsService>();
        services.AddScoped<SandboxAccessService>();
        services.AddScoped<WorkspaceProvisioner>();
        services.AddScoped<SandboxWorkspaceService>();
        return services;
    }
}
