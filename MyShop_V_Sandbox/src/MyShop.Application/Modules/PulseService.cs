using Dapper;
using MyShop.Domain;
using MyShop.Domain.Catalogue;
using MyShop.Domain.Pulse;

namespace MyShop.Application.Modules;

/// <summary>S10: Demand Pulse (brand campaigns, one-tap votes with integrity rules) and the Demand Intelligence board.</summary>
public sealed class PulseService(IDbFactory db, IFraudScorer fraud, IOutbox outbox, IClock clock)
{
    public sealed record VoteInput(string Answer, decimal? StatedPrice, string? Frequency, string DeviceFingerprint);

    public async Task<object> VoteAsync(RequestContext ctx, int campaignId, VoteInput v)
    {
        var uid = ctx.RequireUser();
        var answer = Enum.Parse<VoteAnswer>(v.Answer, true);
        if (answer == VoteAnswer.WouldBuyLower && (v.StatedPrice is null or <= 0)) throw new DomainException("price_required", "Tell us the price you would pay.");
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var camp = await c.QuerySingleOrDefaultAsync("SELECT CampaignId, Status, EndsAt, Districts FROM pulse.Campaign WHERE TenantId = @t AND CampaignId = @campaignId", new { t = ctx.TenantId, campaignId }, tx)
                   ?? throw new NotFoundException("Pulse");
        if ((string)camp.Status != "Live" || (DateTime)camp.EndsAt < clock.UtcNow) throw new DomainException("pulse_closed", "This Pulse is closed.", 409);
        var district = await c.ExecuteScalarAsync<string?>("SELECT District FROM idn.[User] WHERE UserId = @uid", new { uid }, tx) ?? "Unknown";
        var device = string.IsNullOrWhiteSpace(v.DeviceFingerprint) ? "unknown" : v.DeviceFingerprint[..Math.Min(64, v.DeviceFingerprint.Length)];
        var verdict = await fraud.ScoreVoteAsync(c, tx, ctx.TenantId, uid, device, district);
        long voteId;
        try
        {
            voteId = await c.ExecuteScalarAsync<long>(@"INSERT pulse.Vote(TenantId, CampaignId, UserId, Answer, StatedPrice, Frequency, District, DeviceFingerprint, VotedAt)
                OUTPUT inserted.VoteId VALUES (@t, @campaignId, @uid, @a, @p, @f, @district, @device, @now)",
                new { t = ctx.TenantId, campaignId, uid, a = answer.ToString(), p = answer == VoteAnswer.WouldBuyLower ? v.StatedPrice : null, f = v.Frequency, district, device, now = clock.UtcNow }, tx);
        }
        catch (System.Data.Common.DbException ex) when (ex.Message.Contains("UQ_Vote_OnePerAccount"))
        {
            throw new DomainException("already_voted", "One vote per verified account per Pulse.", 409);
        }
        if (verdict.Exclude)
            await c.ExecuteAsync("INSERT pulse.VoteExclusion(VoteId, TenantId, RuleCode, Reason, ExcludedAt) VALUES (@voteId, @t, @r, @why, @now)",
                new { voteId, t = ctx.TenantId, r = verdict.RuleCode, why = verdict.Reason, now = clock.UtcNow }, tx);
        await outbox.EnqueueAsync(c, tx, ctx.TenantId, "PulseVoted", new { campaignId, district });
        await tx.CommitAsync();
        return new { voteId, counted = !verdict.Exclude, reason = verdict.Reason };
    }

    public async Task<object> LiveAsync(RequestContext ctx)
    {
        await using var c = await db.OpenAsync(ctx);
        return await c.QueryAsync(@"SELECT c.CampaignId, c.Title, c.ConceptName, c.Gtin, c.Brand, c.SegmentName, c.TargetPrice, c.FundedBy, c.EndsAt,
                (SELECT v.Answer FROM pulse.Vote v WHERE v.CampaignId = c.CampaignId AND v.UserId = @uid) AS MyAnswer,
                (SELECT TOP 1 Url FROM catalog.ProductImage i WHERE i.Gtin = c.Gtin ORDER BY SortOrder) AS ImageUrl
            FROM pulse.Campaign c WHERE c.TenantId = @t AND c.Status = 'Live' AND c.EndsAt > @now ORDER BY c.CampaignId DESC",
            new { t = ctx.TenantId, uid = ctx.UserId ?? 0, now = clock.UtcNow });
    }

    public sealed record CampaignInput(string Title, string? Gtin, string? ConceptName, string SegmentName, string Districts, decimal TargetPrice, int Days, decimal? MediaBudget);

    /// <summary>Brand advertiser posts a Pulse (brand-funded, labelled as advertising in the store).</summary>
    public async Task<object> CreateCampaignAsync(RequestContext ctx, CampaignInput i)
    {
        await using var c = await db.OpenAsync(ctx);
        var partner = await c.QuerySingleOrDefaultAsync("SELECT PartnerId, Name FROM sourcing.Partner WHERE PartnerId = @p", new { p = ctx.PartnerId ?? 0 })
                      ?? throw new DomainException("partner_required", "Only brand partners can post a Pulse.", 403);
        string? gtin = string.IsNullOrWhiteSpace(i.Gtin) ? null : Gtin.Normalize(i.Gtin);
        if (gtin is null && string.IsNullOrWhiteSpace(i.ConceptName)) throw new DomainException("pulse_target", "Pick a product (GTIN) or describe a concept product.");
        await using var tx = await c.BeginTransactionAsync();
        var now = clock.UtcNow;
        var id = await c.ExecuteScalarAsync<int>(@"INSERT pulse.Campaign(TenantId, Title, Gtin, ConceptName, Brand, SegmentName, Districts, StartsAt, EndsAt, TargetPrice, FundedBy, PartnerId, Status, CreatedAt)
            OUTPUT inserted.CampaignId VALUES (@t, @Title, @gtin, @ConceptName, @brand, @SegmentName, @Districts, @now, @ends, @TargetPrice, 'Brand', @pid, 'Live', @now)",
            new { t = ctx.TenantId, i.Title, gtin, i.ConceptName, brand = (string)partner.Name, i.SegmentName, i.Districts, now, ends = now.AddDays(Math.Clamp(i.Days, 1, 60)), i.TargetPrice, pid = (int)partner.PartnerId }, tx);
        if (i.MediaBudget is > 0)
            await c.ExecuteAsync(@"INSERT media.Placement(TenantId, Type, CampaignId, Brand, Budget, CostPerClick, StartsAt, EndsAt, Status) VALUES (@t, 'Pulse', @id, @brand, @b, 0.30, @now, @ends, 'Live')",
                new { t = ctx.TenantId, id, brand = (string)partner.Name, b = i.MediaBudget, now, ends = now.AddDays(Math.Clamp(i.Days, 1, 60)) }, tx);
        await Audit.WriteAsync(c, tx, ctx, "pulse.created", "Campaign", id, i);
        await tx.CommitAsync();
        return new { campaignId = id };
    }

    public async Task<object> MyCampaignsAsync(RequestContext ctx)
    {
        await using var c = await db.OpenAsync(ctx);
        var threshold = await ThresholdAsync(c, ctx.TenantId);
        var rows = await c.QueryAsync(@"SELECT c.CampaignId, c.Title, c.Status, c.EndsAt, c.TargetPrice, d.District, d.CommittedBuyers, d.WouldBuy, d.WouldBuyLower, d.NotForMe, d.AvgStatedPrice
            FROM pulse.Campaign c LEFT JOIN pulse.vDemandCombination d ON d.CampaignId = c.CampaignId
            WHERE c.TenantId = @t AND (@pid IS NULL OR c.PartnerId = @pid) ORDER BY c.CampaignId DESC, d.CommittedBuyers DESC", new { t = ctx.TenantId, pid = ctx.PartnerId });
        return new { threshold, rows };
    }

    private static async Task<int> ThresholdAsync(System.Data.Common.DbConnection c, int tenantId) =>
        await c.ExecuteScalarAsync<int?>("SELECT CommittedBuyers FROM pulse.Threshold WHERE TenantId = @tenantId", new { tenantId }) ?? 500;

    /// <summary>Demand Intelligence board: intent by district, segment and brand; combinations over threshold highlighted.</summary>
    public async Task<object> BoardAsync(RequestContext ctx)
    {
        await using var c = await db.OpenAsync(ctx);
        var threshold = await ThresholdAsync(c, ctx.TenantId);
        var combos = await c.QueryAsync(@"SELECT d.*, CASE WHEN d.CommittedBuyers >= @threshold THEN 1 ELSE 0 END AS OverThreshold,
                r.RequestId, r.Status AS RequestStatus, CAST(100.0 * d.FrequentBuyers / NULLIF(d.CommittedBuyers, 0) AS decimal(5,1)) AS FrequentPct
            FROM pulse.vDemandCombination d LEFT JOIN sourcing.Request r ON r.TenantId = d.TenantId AND r.CampaignId = d.CampaignId AND r.District = d.District
            WHERE d.TenantId = @t ORDER BY d.CommittedBuyers DESC", new { t = ctx.TenantId, threshold });
        var bySegment = await c.QueryAsync("SELECT SegmentName, SUM(CommittedBuyers) AS Committed, SUM(NotForMe) AS NotForMe FROM pulse.vDemandCombination WHERE TenantId = @t GROUP BY SegmentName ORDER BY Committed DESC", new { t = ctx.TenantId });
        var excluded = await c.QueryAsync("SELECT RuleCode, COUNT(*) AS Votes FROM pulse.VoteExclusion WHERE TenantId = @t AND Reinstated = 0 GROUP BY RuleCode", new { t = ctx.TenantId });
        var repeat = await c.QueryAsync(@"SELECT TOP 8 b.Title AS Brick, COUNT(DISTINCT o.UserId) AS Buyers, CAST(1.0 * COUNT(*) / NULLIF(COUNT(DISTINCT o.UserId),0) AS decimal(5,2)) AS PurchasesPerBuyer
            FROM sales.OrderLine ol JOIN sales.[Order] o ON o.OrderId = ol.OrderId JOIN catalog.GpcBrick b ON b.BrickCode = ol.BrickCode
            WHERE o.TenantId = @t AND o.PlacedAt > DATEADD(day, -90, SYSUTCDATETIME()) GROUP BY b.Title ORDER BY PurchasesPerBuyer DESC", new { t = ctx.TenantId });
        return new { threshold, combos, bySegment, excluded, repeatPurchase = repeat };
    }

    public async Task<object> SetThresholdAsync(RequestContext ctx, int committed)
    {
        if (committed < 1) throw new DomainException("threshold", "Threshold must be positive.");
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        await c.ExecuteAsync(@"MERGE pulse.Threshold AS t USING (SELECT @tid AS TenantId) s ON t.TenantId = s.TenantId
            WHEN MATCHED THEN UPDATE SET CommittedBuyers = @committed WHEN NOT MATCHED THEN INSERT (TenantId, CommittedBuyers) VALUES (@tid, @committed);", new { tid = ctx.TenantId, committed }, tx);
        await Audit.WriteAsync(c, tx, ctx, "pulse.threshold", "Threshold", ctx.TenantId, new { committed });
        await tx.CommitAsync();
        return new { committed };
    }

    /// <summary>Trust queue action: reinstate an excluded vote (audited).</summary>
    public async Task ReinstateAsync(RequestContext ctx, long voteId)
    {
        await using var c = await db.OpenPlatformAsync();
        await using var tx = await c.BeginTransactionAsync();
        var t = await c.QuerySingleOrDefaultAsync<int?>("SELECT TenantId FROM pulse.VoteExclusion WHERE VoteId = @voteId", new { voteId }, tx) ?? throw new NotFoundException("Excluded vote");
        await c.ExecuteAsync("UPDATE pulse.VoteExclusion SET Reinstated = 1, ReviewedBy = @a WHERE VoteId = @voteId", new { a = ctx.Actor, voteId }, tx);
        await Audit.WriteAsync(c, tx, t, ctx.Actor, "pulse.vote.reinstated", "Vote", voteId);
        await tx.CommitAsync();
    }
}
