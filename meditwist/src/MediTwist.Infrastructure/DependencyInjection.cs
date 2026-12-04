using MediTwist.Application.Abstractions;
using Microsoft.Extensions.DependencyInjection;

namespace MediTwist.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddMediTwistInfrastructure(this IServiceCollection services)
    {
        services.AddHttpContextAccessor();
        services.AddSingleton<IDatabase, Database>();
        services.AddSingleton<IClock, SystemClock>();
        services.AddSingleton<IPackSource, FilePackSource>();
        services.AddSingleton<IDecisionSigner, HmacDecisionSigner>();
        services.AddSingleton<ITraceContext, HttpTraceContext>();
        services.AddScoped<ICurrentUser, CurrentUserAccessor>();
        services.AddScoped<IAuditLog, AuditLog>();
        services.AddScoped<IUsageRecorder, UsageRecorder>();
        return services;
    }
}
