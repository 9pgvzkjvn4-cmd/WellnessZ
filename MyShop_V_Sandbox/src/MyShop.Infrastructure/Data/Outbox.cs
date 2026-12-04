using System.Collections.Concurrent;
using System.Data.Common;
using System.Text.Json;
using Dapper;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using MyShop.Application;

namespace MyShop.Infrastructure.Data;

public sealed class SqlOutbox : IOutbox
{
    public Task EnqueueAsync(DbConnection conn, DbTransaction? tx, int? tenantId, string type, object payload) =>
        conn.ExecuteAsync("INSERT ops.Outbox(TenantId, Type, Payload) VALUES (@tenantId, @type, @payload)",
            new { tenantId, type, payload = JsonSerializer.Serialize(payload, JsonSerializerOptions.Web) }, tx);
}

/// <summary>In-process event bus. A RabbitMQ adapter can replace it without changing publishers (they only write the outbox).</summary>
public sealed class InProcessEventBus : IEventBus
{
    private readonly ConcurrentDictionary<string, List<(string Name, Func<OutboxMessage, CancellationToken, Task> Handler)>> _handlers = new();

    public void Subscribe(string type, Func<OutboxMessage, CancellationToken, Task> handler, string handlerName) =>
        _handlers.GetOrAdd(type, _ => []).Add((handlerName, handler));

    public IReadOnlyList<(string Name, Func<OutboxMessage, CancellationToken, Task> Handler)> HandlersFor(string type) =>
        _handlers.TryGetValue(type, out var h) ? h : [];

    public async Task PublishAsync(OutboxMessage message, CancellationToken ct)
    {
        foreach (var (_, handler) in HandlersFor(message.Type)) await handler(message, ct);
    }
}

/// <summary>Dispatches pending outbox rows to handlers, at most once per (message, handler) thanks to ops.InboxDedup.</summary>
public sealed class OutboxDispatcher(IDbFactory db, InProcessEventBus bus, ILogger<OutboxDispatcher> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try { await DispatchOnceAsync(ct); }
            catch (Exception ex) when (!ct.IsCancellationRequested) { log.LogWarning(ex, "Outbox dispatch failed"); }
            await Task.Delay(TimeSpan.FromSeconds(1), ct).ContinueWith(_ => { }, CancellationToken.None);
        }
    }

    public async Task<int> DispatchOnceAsync(CancellationToken ct)
    {
        await using var c = await db.OpenPlatformAsync(ct);
        var batch = (await c.QueryAsync<OutboxRow>("SELECT TOP 50 OutboxId, MessageId, TenantId, Type, Payload FROM ops.Outbox WHERE ProcessedAt IS NULL AND Attempts < 5 ORDER BY OutboxId")).ToList();
        foreach (var m in batch)
        {
            var msg = new OutboxMessage(m.OutboxId, m.MessageId, m.TenantId, m.Type, m.Payload);
            try
            {
                foreach (var (name, handler) in bus.HandlersFor(m.Type))
                {
                    var fresh = await c.ExecuteAsync(@"INSERT ops.InboxDedup(MessageId, Handler) SELECT @MessageId, @name
                        WHERE NOT EXISTS (SELECT 1 FROM ops.InboxDedup WHERE MessageId = @MessageId AND Handler = @name)", new { m.MessageId, name });
                    if (fresh == 1) await handler(msg, ct);
                }
                await c.ExecuteAsync("UPDATE ops.Outbox SET ProcessedAt = SYSUTCDATETIME(), Attempts = Attempts + 1 WHERE OutboxId = @OutboxId", new { m.OutboxId });
            }
            catch (Exception ex)
            {
                log.LogWarning(ex, "Outbox message {Id} ({Type}) failed", m.OutboxId, m.Type);
                await c.ExecuteAsync("UPDATE ops.Outbox SET Attempts = Attempts + 1, LastError = LEFT(@e, 1000) WHERE OutboxId = @OutboxId", new { e = ex.Message, m.OutboxId });
            }
        }
        return batch.Count;
    }

    private sealed class OutboxRow { public long OutboxId { get; set; } public Guid MessageId { get; set; } public int? TenantId { get; set; } public string Type { get; set; } = ""; public string Payload { get; set; } = "{}"; }
}
