using System.Data.Common;

namespace MyShop.Application;

// Ports for every external dependency. Each has a sandbox adapter in MyShop.Infrastructure.Sandbox and a
// production stub in MyShop.Infrastructure.Production (see ADR-011).

public interface IClock { DateTime UtcNow { get; } }

public interface IDbFactory
{
    /// <summary>Opens a connection with SESSION_CONTEXT set from the caller (tenant, partner, platform).</summary>
    Task<DbConnection> OpenAsync(RequestContext ctx, CancellationToken ct = default);
    Task<DbConnection> OpenTenantAsync(int tenantId, int? partnerId = null, CancellationToken ct = default);
    Task<DbConnection> OpenPlatformAsync(CancellationToken ct = default);
    /// <summary>No session context: only global tables are readable (RLS fails closed).</summary>
    Task<DbConnection> OpenGlobalAsync(CancellationToken ct = default);
}

public interface IOutbox
{
    /// <summary>Writes the event in the same transaction as the business change.</summary>
    Task EnqueueAsync(DbConnection conn, DbTransaction? tx, int? tenantId, string type, object payload);
}

public interface IEventBus
{
    void Subscribe(string type, Func<OutboxMessage, CancellationToken, Task> handler, string handlerName);
    Task PublishAsync(OutboxMessage message, CancellationToken ct);
}

public sealed record OutboxMessage(long OutboxId, Guid MessageId, int? TenantId, string Type, string Payload);

public interface ICache
{
    Task<T> GetOrAddAsync<T>(string key, TimeSpan ttl, Func<Task<T>> factory);
    void Remove(string key);
}

public interface ISearchIndex
{
    bool IsFullText { get; }
    /// <summary>Returns ranked GTINs matching the query (before listing and market filtering).</summary>
    Task<IReadOnlyList<(string Gtin, int Rank)>> SearchAsync(DbConnection conn, string query, int max);
}

public interface IFileStore
{
    Task<string> SaveAsync(int tenantId, string folder, string extension, byte[] content, CancellationToken ct = default);
    Task<(byte[] Content, string ContentType)?> ReadAsync(string path, CancellationToken ct = default);
    Task DeleteTenantAsync(int tenantId);
    long TenantUsageBytes(int tenantId);
}

public interface IMessageSender
{
    Task SendAsync(DbConnection conn, DbTransaction? tx, int tenantId, string channel, string recipient, string? subject, string body);
}

public sealed record PaymentResult(string Status, string? PspReference, string? DeclineReason, string? ChallengeUrl);

public interface IPaymentProvider
{
    string Name { get; }
    /// <summary>Stands in for PSP hosted fields: the card number goes to the PSP, the shop only ever sees a token.</summary>
    (string Token, string Brand, string Last4) Tokenize(string pan, string expiry, string cvc);
    PaymentResult Authorize(string method, string? token, decimal amount, string currency, string idempotencyKey);
    PaymentResult CompleteChallenge(string pspReference, bool success);
}

public interface ICourier
{
    string Name { get; }
    /// <summary>Called by the courier simulator worker on each tick.</summary>
    Task<int> AdvanceAsync(CancellationToken ct);
}

public sealed record ReorderPrediction(string Gtin, string Name, string Brand, DateTime LastPurchasedAt, DateTime PredictedRunOut, int DaysLeft);

public interface IForecaster
{
    string Label { get; }
    Task<IReadOnlyList<ReorderPrediction>> ReorderAsync(DbConnection conn, int userId, int max);
}

public interface IRecommender
{
    string Label { get; }
    Task<IReadOnlyList<string>> RecommendAsync(DbConnection conn, int? userId, string? gtin, int max);
}

public interface IFraudScorer
{
    string Label { get; }
    Task<Domain.Pulse.FraudVerdict> ScoreVoteAsync(DbConnection conn, DbTransaction tx, int tenantId, int userId, string device, string district);
}
