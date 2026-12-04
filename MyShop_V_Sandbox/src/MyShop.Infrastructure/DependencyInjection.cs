using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using MyShop.Application;
using MyShop.Application.Modules;
using MyShop.Infrastructure.Data;
using MyShop.Infrastructure.Production;
using MyShop.Infrastructure.Sandbox;
using MyShop.Infrastructure.Sandbox.Seed;
using MyShop.Infrastructure.Workers;

namespace MyShop.Infrastructure;

public static class DependencyInjection
{
    /// <summary>
    /// Wires ports to adapters. With Sandbox:Enabled the sandbox adapters are used (FakePsp, Demo Inbox, simulators,
    /// rules-based AI); otherwise production stubs are registered and the PSP refuses to work until configured.
    /// </summary>
    public static IServiceCollection AddMyShop(this IServiceCollection services, IConfiguration config, bool fullTextSearch, bool runWorkers = true)
    {
        var cs = config.GetConnectionString("MyShop") ?? throw new InvalidOperationException("ConnectionStrings:MyShop is required.");
        var sandbox = config.GetSection("Sandbox").Get<SandboxOptions>() ?? new SandboxOptions();
        var auth = config.GetSection("Auth").Get<AuthOptions>() ?? new AuthOptions();
        auth.SandboxEchoCodes = sandbox.Enabled; // sandbox only: the code is also returned to the page (test contacts only)
        services.AddSingleton(sandbox);
        services.AddSingleton(auth);
        services.AddMemoryCache();

        services.AddSingleton<IClock, SystemClock>();
        services.AddSingleton<IDbFactory>(new SqlDbFactory(cs));
        services.AddSingleton<ICache, MemoryCacheAdapter>();
        services.AddSingleton<IOutbox, SqlOutbox>();
        services.AddSingleton<InProcessEventBus>();
        services.AddSingleton<IEventBus>(sp => sp.GetRequiredService<InProcessEventBus>());
        services.AddSingleton<ISearchIndex>(new SqlSearchIndex(fullTextSearch));
        services.AddSingleton<IFileStore>(new LocalFileStore(config["Storage:Root"] is { Length: > 0 } root ? root : Path.Combine(AppContext.BaseDirectory, "data", "files")));
        services.AddSingleton<IForecaster, RulesForecaster>();
        services.AddSingleton<IRecommender, RulesRecommender>();
        services.AddSingleton<IFraudScorer, RulesFraudScorer>();
        services.AddSingleton<IMessageSender, DemoInboxMessageSender>(); // production: SMS / e-mail gateway adapter
        if (sandbox.Enabled) services.AddSingleton<IPaymentProvider, FakePsp>();
        else services.AddSingleton<IPaymentProvider, NotConfiguredPaymentProvider>();
        services.AddSingleton<IDemoSeeder, DemoSeeder>();

        services.AddSingleton<ConfigService>();
        services.AddSingleton<CatalogService>();
        services.AddSingleton<ListingService>();
        services.AddSingleton<StoreService>();
        services.AddSingleton<LoyaltyService>();
        services.AddSingleton<SalesService>();
        services.AddSingleton<FulfilmentService>();
        services.AddSingleton<ReturnsService>();
        services.AddSingleton<PulseService>();
        services.AddSingleton<SourcingService>();
        services.AddSingleton<MarketService>();
        services.AddSingleton<InsightService>();
        services.AddSingleton<AuthService>();
        services.AddSingleton<DemoService>();
        services.AddSingleton<ICourier, SimulatedCourier>();

        if (runWorkers)
        {
            services.AddHostedService<Bootstrap>();
            services.AddSingleton<OutboxDispatcher>();
            services.AddHostedService(sp =>
            {
                SandboxEventHandlers.Register(sp.GetRequiredService<InProcessEventBus>(), sp);
                return sp.GetRequiredService<OutboxDispatcher>();
            });
            services.AddHostedService<ThresholdWatcher>();
            services.AddHostedService<MaintenanceWorker>();
            if (sandbox.Enabled) services.AddHostedService<CourierSimulatorWorker>();
        }
        return services;
    }
}
