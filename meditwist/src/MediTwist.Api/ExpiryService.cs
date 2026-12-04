using MediTwist.Application.Sandbox;

namespace MediTwist.Api;

/// <summary>Marks expired workspaces every hour. Entry is already refused after expiry; this keeps the status column honest.</summary>
public sealed class ExpiryService(IServiceScopeFactory scopes, ILogger<ExpiryService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        do
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var n = await scope.ServiceProvider.GetRequiredService<SandboxWorkspaceService>().ExpireDueAsync();
                if (n > 0) logger.LogInformation("Marked {Count} sandbox workspaces as expired", n);
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                logger.LogWarning(e, "Workspace expiry check failed; will retry");
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
