using System.Collections.Concurrent;
using System.Data.Common;
using System.Security.Cryptography;
using Dapper;
using Microsoft.Extensions.Caching.Memory;
using MyShop.Application;
using MyShop.Application.Modules;
using MyShop.Domain;
using MyShop.Domain.Payments;
using MyShop.Domain.Pulse;

namespace MyShop.Infrastructure.Sandbox;

public sealed class MemoryCacheAdapter(IMemoryCache cache) : ICache
{
    public async Task<T> GetOrAddAsync<T>(string key, TimeSpan ttl, Func<Task<T>> factory)
    {
        if (cache.TryGetValue(key, out T? v) && v is not null) return v;
        v = await factory();
        cache.Set(key, v, ttl);
        return v;
    }
    public void Remove(string key) => cache.Remove(key);
}

/// <summary>IMessageSender sandbox adapter: SMS, WhatsApp and e-mail go to ops.DemoMessage (the Demo Inbox), never to real phones.</summary>
public sealed class DemoInboxMessageSender : IMessageSender
{
    public Task SendAsync(DbConnection conn, DbTransaction? tx, int tenantId, string channel, string recipient, string? subject, string body) =>
        conn.ExecuteAsync("INSERT ops.DemoMessage(TenantId, Channel, Recipient, Subject, Body) VALUES (@tenantId, @channel, @recipient, @subject, @body)",
            new { tenantId, channel, recipient, subject, body = "[SANDBOX · test data] " + body }, tx);
}

/// <summary>
/// FakePsp: approves, declines or asks for a 3-D Secure challenge based on test card numbers. The card number is
/// handled here only (stand-in for PSP hosted fields); the shop receives and stores a token.
/// </summary>
public sealed class FakePsp : IPaymentProvider
{
    private readonly ConcurrentDictionary<string, PaymentOutcome> _tokens = new();
    public string Name => "FakePsp (sandbox, simulated)";

    public (string Token, string Brand, string Last4) Tokenize(string pan, string expiry, string cvc)
    {
        var outcome = FakePspRules.ForCard(pan);
        if (string.IsNullOrWhiteSpace(expiry) || string.IsNullOrWhiteSpace(cvc)) throw new DomainException("card_invalid", "Expiry and CVC are required.");
        var token = "tok_" + Convert.ToHexString(RandomNumberGenerator.GetBytes(12)).ToLowerInvariant();
        _tokens[token] = outcome;
        var digits = new string(pan.Where(char.IsAsciiDigit).ToArray());
        return (token, digits.StartsWith('4') ? "Visa" : digits.StartsWith('5') ? "Mastercard" : "Card", FakePspRules.Last4(pan));
    }

    public PaymentResult Authorize(string method, string? token, decimal amount, string currency, string idempotencyKey)
    {
        var reference = "psp_" + Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(idempotencyKey)))[..16].ToLowerInvariant();
        PaymentOutcome outcome;
        if (method == "Card")
        {
            if (token is null || !_tokens.TryGetValue(token, out outcome)) throw new DomainException("card_token", "Card token unknown or expired: enter the card again.", 402);
        }
        else outcome = FakePspRules.ForMethod(method, amount);
        return outcome switch
        {
            PaymentOutcome.Approved => new PaymentResult("Captured", reference, null, null),
            PaymentOutcome.Challenge => new PaymentResult("Challenge", reference, null, $"/psp/challenge/{reference}"),
            PaymentOutcome.InsufficientFunds => new PaymentResult("Declined", reference, "insufficient funds", null),
            _ => new PaymentResult("Declined", reference, method == "BNPL" ? "BNPL limit exceeded" : "card declined", null),
        };
    }

    public PaymentResult CompleteChallenge(string pspReference, bool success) =>
        success ? new PaymentResult("Captured", pspReference, null, null) : new PaymentResult("Declined", pspReference, "3-D Secure authentication failed", null);
}

public sealed class LocalFileStore(string root) : IFileStore
{
    public async Task<string> SaveAsync(int tenantId, string folder, string extension, byte[] content, CancellationToken ct = default)
    {
        var rel = Path.Combine(tenantId.ToString(), folder, $"{Guid.NewGuid():N}.{extension}");
        var full = Path.Combine(root, rel);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        await File.WriteAllBytesAsync(full, content, ct);
        return rel.Replace('\\', '/');
    }

    public async Task<(byte[] Content, string ContentType)?> ReadAsync(string path, CancellationToken ct = default)
    {
        var full = Path.GetFullPath(Path.Combine(root, path));
        if (!full.StartsWith(Path.GetFullPath(root), StringComparison.Ordinal) || !File.Exists(full)) return null;
        var type = Path.GetExtension(full) switch { ".png" => "image/png", ".jpg" => "image/jpeg", _ => "application/octet-stream" };
        return (await File.ReadAllBytesAsync(full, ct), type);
    }

    public Task DeleteTenantAsync(int tenantId)
    {
        var dir = Path.Combine(root, tenantId.ToString());
        if (Directory.Exists(dir)) Directory.Delete(dir, recursive: true);
        return Task.CompletedTask;
    }

    public long TenantUsageBytes(int tenantId)
    {
        var dir = Path.Combine(root, tenantId.ToString());
        return Directory.Exists(dir) ? new DirectoryInfo(dir).EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length) : 0;
    }
}

/// <summary>IForecaster, rules-based in the sandbox: next run-out = last purchase + typical interval per brick.</summary>
public sealed class RulesForecaster : IForecaster
{
    public string Label => "Rules-based in sandbox";
    public async Task<IReadOnlyList<ReorderPrediction>> ReorderAsync(DbConnection conn, int userId, int max)
    {
        var rows = await conn.QueryAsync<(string Gtin, string Name, string Brand, DateTime Last, DateTime RunOut)>(@"SELECT TOP (@max) r.Gtin, p.Name, p.Brand, r.LastPurchasedAt, r.PredictedRunOut
            FROM sales.vReorderPrediction r JOIN catalog.Product p ON p.Gtin = r.Gtin
            WHERE r.UserId = @userId AND r.PredictedRunOut < DATEADD(day, 21, SYSUTCDATETIME()) ORDER BY r.PredictedRunOut", new { max, userId });
        return rows.Select(r => new ReorderPrediction(r.Gtin, r.Name, r.Brand, r.Last, r.RunOut, (int)Math.Round((r.RunOut - DateTime.UtcNow).TotalDays))).ToList();
    }
}

/// <summary>IRecommender, rules-based: best sellers in the same GPC class (or the shopper's favourite classes).</summary>
public sealed class RulesRecommender : IRecommender
{
    public string Label => "Rules-based in sandbox";
    public async Task<IReadOnlyList<string>> RecommendAsync(DbConnection conn, int? userId, string? gtin, int max)
    {
        var rows = await conn.QueryAsync<string>(@"
            WITH classes AS (
                SELECT b.ClassCode FROM catalog.Product p JOIN catalog.GpcBrick b ON b.BrickCode = p.BrickCode WHERE p.Gtin = @gtin
                UNION SELECT TOP 3 b.ClassCode FROM sales.OrderLine ol JOIN sales.[Order] o ON o.OrderId = ol.OrderId JOIN catalog.GpcBrick b ON b.BrickCode = ol.BrickCode
                      WHERE @gtin IS NULL AND o.UserId = @userId GROUP BY b.ClassCode ORDER BY COUNT(*) DESC)
            SELECT TOP (@max) ol.Gtin FROM sales.OrderLine ol JOIN catalog.GpcBrick b ON b.BrickCode = ol.BrickCode
            WHERE ol.Gtin <> ISNULL(@gtin, '') AND (NOT EXISTS (SELECT 1 FROM classes) OR b.ClassCode IN (SELECT ClassCode FROM classes))
            GROUP BY ol.Gtin ORDER BY SUM(ol.Qty) DESC", new { gtin, userId = userId ?? 0, max });
        return rows.ToList();
    }
}

/// <summary>IFraudScorer, rules-based: device bursts, new accounts, impossible travel.</summary>
public sealed class RulesFraudScorer : IFraudScorer
{
    public string Label => "Rules-based in sandbox";
    public async Task<FraudVerdict> ScoreVoteAsync(DbConnection conn, DbTransaction tx, int tenantId, int userId, string device, string district)
    {
        var u = await conn.QuerySingleAsync<(bool IsVerified, DateTime CreatedAt)>("SELECT IsVerified, CreatedAt FROM idn.[User] WHERE UserId = @userId", new { userId }, tx);
        var burst = await conn.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM pulse.Vote WHERE TenantId = @tenantId AND DeviceFingerprint = @device AND VotedAt > DATEADD(minute, -10, SYSUTCDATETIME()) AND UserId <> @userId",
            new { tenantId, device, userId }, tx);
        var last = await conn.QueryFirstOrDefaultAsync<(string District, DateTime VotedAt)?>("SELECT TOP 1 District, VotedAt FROM pulse.Vote WHERE TenantId = @tenantId AND UserId = @userId ORDER BY VotedAt DESC", new { tenantId, userId }, tx);
        return PulseFraudRules.Score(new VoteContext(userId, u.IsVerified, u.CreatedAt, device, district, DateTime.UtcNow, burst, last?.District, last?.VotedAt));
    }
}

/// <summary>ICourier sandbox adapter: the courier simulator moves shipments on a timer.</summary>
public sealed class SimulatedCourier(FulfilmentService fulfilment, SandboxOptions options) : ICourier
{
    public string Name => "Courier simulator (sandbox)";
    public Task<int> AdvanceAsync(CancellationToken ct) =>
        fulfilment.SimulateTickAsync(TimeSpan.FromSeconds(options.PickSimulatorSeconds), TimeSpan.FromSeconds(options.CourierSimulatorSeconds), ct);
}
