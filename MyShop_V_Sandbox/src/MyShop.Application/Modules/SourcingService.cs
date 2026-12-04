using System.Data.Common;
using Dapper;
using MyShop.Domain;
using MyShop.Domain.Sourcing;

namespace MyShop.Application.Modules;

/// <summary>S11: sourcing requests from Pulse demand, timed sealed rounds (sealing enforced by SQL RLS), weighted ranking, one-click PO.</summary>
public sealed class SourcingService(IDbFactory db, IOutbox outbox, IClock clock)
{
    public static readonly TimeSpan DefaultRound = TimeSpan.FromMinutes(30);
    /// <summary>Target landed unit cost for a sourcing request = shopper target price × this ratio (sandbox assumption).</summary>
    public const decimal CostTargetRatio = 0.55m;

    /// <summary>Raised when a Pulse combination crosses the threshold (worker or the category manager).</summary>
    public async Task<int> RaiseRequestAsync(DbConnection c, DbTransaction tx, int tenantId, int campaignId, string district, int committed, string actor, TimeSpan roundLength)
    {
        var camp = await c.QuerySingleAsync("SELECT Title, Gtin, TargetPrice FROM pulse.Campaign WHERE CampaignId = @campaignId", new { campaignId }, tx);
        var now = clock.UtcNow;
        var rid = await c.ExecuteScalarAsync<int>(@"INSERT sourcing.Request(TenantId, CampaignId, District, Title, Gtin, Quantity, TargetPrice, Status, CreatedAt, CreatedBy)
            OUTPUT inserted.RequestId VALUES (@tenantId, @campaignId, @district, @title, @gtin, @qty, @price, 'Open', @now, @actor)",
            new { tenantId, campaignId, district, title = $"{(string)camp.Title} — {district}", gtin = (string?)camp.Gtin, qty = committed, price = Math.Round((decimal)camp.TargetPrice * CostTargetRatio, 2), now, actor }, tx);
        await c.ExecuteAsync("INSERT sourcing.Round(TenantId, RequestId, OpensAt, ClosesAt) VALUES (@tenantId, @rid, @now, @closes)", new { tenantId, rid, now, closes = now + roundLength }, tx);
        await Audit.WriteAsync(c, tx, tenantId, actor, "sourcing.request.raised", "Request", rid, new { campaignId, district, committed });
        await outbox.EnqueueAsync(c, tx, tenantId, "SourcingRequestRaised", new { requestId = rid, campaignId, district, committed });
        return rid;
    }

    public async Task<object> RaiseFromBoardAsync(RequestContext ctx, int campaignId, string district)
    {
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var committed = await c.ExecuteScalarAsync<int?>("SELECT CommittedBuyers FROM pulse.vDemandCombination WHERE TenantId = @t AND CampaignId = @campaignId AND District = @district", new { t = ctx.TenantId, campaignId, district }, tx)
                        ?? throw new NotFoundException("Demand combination");
        var exists = await c.ExecuteScalarAsync<int?>("SELECT RequestId FROM sourcing.Request WHERE TenantId = @t AND CampaignId = @campaignId AND District = @district", new { t = ctx.TenantId, campaignId, district }, tx);
        if (exists is int e) return new { requestId = e, existing = true };
        var rid = await RaiseRequestAsync(c, tx, ctx.TenantId, campaignId, district, committed, ctx.Actor, DefaultRound);
        await tx.CommitAsync();
        return new { requestId = rid, existing = false };
    }

    public async Task<object> RequestsAsync(RequestContext ctx)
    {
        await using var c = await db.OpenAsync(ctx);
        return await c.QueryAsync(@"SELECT r.RequestId, r.Title, r.District, r.Gtin, r.Quantity, r.TargetPrice, r.Status, r.CreatedAt, rd.RoundId, rd.ClosesAt, rd.ClosedAt, rd.BidCount,
                CASE WHEN rd.ClosedAt IS NOT NULL OR rd.ClosesAt <= SYSUTCDATETIME() THEN 1 ELSE 0 END AS IsClosed,
                po.PoNo, po.Status AS PoStatus, po.Total AS PoTotal, po.Savings
            FROM sourcing.Request r JOIN sourcing.Round rd ON rd.RequestId = r.RequestId LEFT JOIN sourcing.PurchaseOrder po ON po.RequestId = r.RequestId
            WHERE r.TenantId = @t ORDER BY r.RequestId DESC", new { t = ctx.TenantId });
    }

    public async Task<object> CloseRoundAsync(RequestContext ctx, int requestId)
    {
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var n = await c.ExecuteAsync("UPDATE sourcing.Round SET ClosedAt = @now WHERE TenantId = @t AND RequestId = @requestId AND ClosedAt IS NULL", new { now = clock.UtcNow, t = ctx.TenantId, requestId }, tx);
        await c.ExecuteAsync("UPDATE sourcing.Request SET Status = 'Closed' WHERE TenantId = @t AND RequestId = @requestId AND Status = 'Open'", new { t = ctx.TenantId, requestId }, tx);
        await Audit.WriteAsync(c, tx, ctx, "sourcing.round.closed", "Request", requestId);
        await tx.CommitAsync();
        return new { closed = n > 0 };
    }

    private async Task<Weights> WeightsAsync(DbConnection c, DbTransaction? tx, int tenantId)
    {
        var w = await c.QuerySingleOrDefaultAsync("SELECT WPrice, WLead, WMoq, WQuality FROM sourcing.Weighting WHERE TenantId = @tenantId", new { tenantId }, tx);
        return w is null ? new Weights(0.5m, 0.2m, 0.1m, 0.2m) : new Weights((decimal)w.WPrice, (decimal)w.WLead, (decimal)w.WMoq, (decimal)w.WQuality);
    }

    public async Task<object> SetWeightsAsync(RequestContext ctx, Weights w)
    {
        w.Validate();
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        await c.ExecuteAsync(@"MERGE sourcing.Weighting AS t USING (SELECT @tid AS TenantId) s ON t.TenantId = s.TenantId
            WHEN MATCHED THEN UPDATE SET WPrice = @Price, WLead = @Lead, WMoq = @Moq, WQuality = @Quality
            WHEN NOT MATCHED THEN INSERT (TenantId, WPrice, WLead, WMoq, WQuality) VALUES (@tid, @Price, @Lead, @Moq, @Quality);", new { tid = ctx.TenantId, w.Price, w.Lead, w.Moq, w.Quality }, tx);
        await Audit.WriteAsync(c, tx, ctx, "sourcing.weights", "Weighting", ctx.TenantId, w);
        await tx.CommitAsync();
        return w;
    }

    /// <summary>Ranking with line-by-line explanation. Before the round closes SQL returns no bids to the tenant (sealed).</summary>
    public async Task<object> RankingAsync(RequestContext ctx, int requestId)
    {
        await using var c = await db.OpenAsync(ctx);
        var req = await c.QuerySingleOrDefaultAsync(@"SELECT r.*, rd.RoundId, rd.ClosesAt, rd.ClosedAt, rd.BidCount FROM sourcing.Request r JOIN sourcing.Round rd ON rd.RequestId = r.RequestId
            WHERE r.TenantId = @t AND r.RequestId = @requestId", new { t = ctx.TenantId, requestId }) ?? throw new NotFoundException("Request");
        var bids = (await c.QueryAsync<BidRow>(@"SELECT b.BidId, p.Name AS Partner, b.UnitCost, b.LeadTimeDays, b.Moq, b.QualityScore FROM sourcing.Bid b JOIN sourcing.Partner p ON p.PartnerId = b.PartnerId
            WHERE b.RoundId = @rid", new { rid = (int)req.RoundId })).ToList();
        var w = await WeightsAsync(c, null, ctx.TenantId);
        var sealedNow = req.ClosedAt is null && (DateTime)req.ClosesAt > clock.UtcNow;
        var ranked = BidRanking.Rank(bids.Select(b => new BidInput(b.BidId, b.Partner, b.UnitCost, b.LeadTimeDays, b.Moq, b.QualityScore)).ToList(), w);
        var po = await c.QuerySingleOrDefaultAsync("SELECT * FROM sourcing.PurchaseOrder WHERE RequestId = @requestId", new { requestId });
        return new { request = req, weights = w, @sealed = sealedNow, bidsReceived = (int)req.BidCount, visibleBids = bids.Count, ranked, purchaseOrder = po };
    }

    /// <summary>One-click purchase order. Choosing a bid that is not ranked first needs a reason (audited).</summary>
    public async Task<object> AwardAsync(RequestContext ctx, int requestId, int bidId, string? overrideReason)
    {
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var req = await c.QuerySingleOrDefaultAsync(@"SELECT r.RequestId, r.Status, r.Quantity, r.TargetPrice, rd.RoundId, rd.ClosesAt, rd.ClosedAt FROM sourcing.Request r WITH (UPDLOCK) JOIN sourcing.Round rd ON rd.RequestId = r.RequestId
            WHERE r.TenantId = @t AND r.RequestId = @requestId", new { t = ctx.TenantId, requestId }, tx) ?? throw new NotFoundException("Request");
        if (req.ClosedAt is null && (DateTime)req.ClosesAt > clock.UtcNow) throw new DomainException("round_open", "Close the round before awarding.", 409);
        if ((string)req.Status is "Awarded" or "Received") throw new DomainException("already_awarded", "A purchase order already exists.", 409);
        var bids = (await c.QueryAsync<BidRow>("SELECT b.BidId, p.Name AS Partner, b.PartnerId, b.UnitCost, b.LeadTimeDays, b.Moq, b.QualityScore FROM sourcing.Bid b JOIN sourcing.Partner p ON p.PartnerId = b.PartnerId WHERE b.RoundId = @r", new { r = (int)req.RoundId }, tx)).ToList();
        var ranked = BidRanking.Rank(bids.Select(b => new BidInput(b.BidId, b.Partner, b.UnitCost, b.LeadTimeDays, b.Moq, b.QualityScore)).ToList(), await WeightsAsync(c, tx, ctx.TenantId));
        var chosen = bids.SingleOrDefault(b => b.BidId == bidId) ?? throw new NotFoundException("Bid");
        if (ranked[0].Bid.BidId != bidId && string.IsNullOrWhiteSpace(overrideReason))
            throw new DomainException("override_reason", "This bid is not ranked first: give a reason for the override.");
        var qty = Math.Max((int)req.Quantity, chosen.Moq);
        var now = clock.UtcNow;
        var poNo = $"PO-{requestId:D5}";
        var poId = await c.ExecuteScalarAsync<int>(@"INSERT sourcing.PurchaseOrder(TenantId, PoNo, RequestId, BidId, PartnerId, Quantity, UnitCost, Total, Savings, OverrideReason, Status, IssuedAt)
            OUTPUT inserted.PoId VALUES (@t, @poNo, @requestId, @bidId, @pid, @qty, @cost, @total, @savings, @overrideReason, 'Issued', @now)",
            new { t = ctx.TenantId, poNo, requestId, bidId, pid = chosen.PartnerId, qty, cost = chosen.UnitCost, total = qty * chosen.UnitCost,
                  savings = BidRanking.Savings((decimal)req.TargetPrice * 0.6m, chosen.UnitCost, qty), overrideReason, now }, tx);
        await c.ExecuteAsync("UPDATE sourcing.Request SET Status = 'Awarded' WHERE RequestId = @requestId", new { requestId }, tx);
        await Audit.WriteAsync(c, tx, ctx, ranked[0].Bid.BidId == bidId ? "sourcing.awarded" : "sourcing.awarded.override", "PurchaseOrder", poId, new { bidId, overrideReason });
        await outbox.EnqueueAsync(c, tx, ctx.TenantId, "PurchaseOrderIssued", new { poId, poNo, partnerId = chosen.PartnerId });
        await tx.CommitAsync();
        return new { poId, poNo, quantity = qty, total = qty * chosen.UnitCost };
    }

    /// <summary>Simulated goods receipt: stock arrives at the central store and every "would buy" voter is notified first.</summary>
    public async Task<object> ReceiveAsync(RequestContext ctx, int requestId)
    {
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var now = clock.UtcNow;
        var po = await c.QuerySingleOrDefaultAsync(@"SELECT po.PoId, po.PoNo, po.Quantity, po.Status, r.Gtin, r.CampaignId, r.District, r.Title FROM sourcing.PurchaseOrder po WITH (UPDLOCK) JOIN sourcing.Request r ON r.RequestId = po.RequestId
            WHERE po.TenantId = @t AND po.RequestId = @requestId", new { t = ctx.TenantId, requestId }, tx) ?? throw new NotFoundException("Purchase order");
        if ((string)po.Status == "Received") throw new DomainException("already_received", "Already received.", 409);
        await c.ExecuteAsync("UPDATE sourcing.PurchaseOrder SET Status = 'Received', ReceivedAt = @now WHERE PoId = @id", new { now, id = (int)po.PoId }, tx);
        await c.ExecuteAsync("UPDATE sourcing.Request SET Status = 'Received' WHERE RequestId = @requestId", new { requestId }, tx);
        if (po.Gtin is string gtin)
        {
            var central = await c.ExecuteScalarAsync<int>("SELECT TOP 1 StoreId FROM tenant.Store WHERE TenantId = @t AND Type = 'Shop' ORDER BY StoreId", new { t = ctx.TenantId }, tx);
            var listed = await c.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM tenant.Listing WHERE TenantId = @t AND Gtin = @gtin", new { t = ctx.TenantId, gtin }, tx);
            if (listed > 0)
                await c.ExecuteAsync(@"MERGE tenant.StockLevel AS s USING (SELECT @t AS TenantId, @central AS StoreId, @gtin AS Gtin) x ON s.TenantId = x.TenantId AND s.StoreId = x.StoreId AND s.Gtin = x.Gtin
                    WHEN MATCHED THEN UPDATE SET OnHand = s.OnHand + @q WHEN NOT MATCHED THEN INSERT (TenantId, StoreId, Gtin, OnHand) VALUES (@t, @central, @gtin, @q);",
                    new { t = ctx.TenantId, central, gtin, q = (int)po.Quantity }, tx);
        }
        // Yes-voters first: "would buy" voters get the message now, "would buy at a lower price" voters after them.
        var notified = await c.ExecuteAsync(@"INSERT ops.DemoMessage(TenantId, Channel, Recipient, Subject, Body, CreatedAt)
            SELECT v.TenantId, CASE WHEN u.Phone IS NOT NULL THEN 'SMS' ELSE 'Email' END, COALESCE(u.Phone, u.Email), N'It''s here',
                   CONCAT(N'You said you would buy it - ', @title, N' has just arrived. You are among the first to know.'),
                   DATEADD(millisecond, CASE v.Answer WHEN 'WouldBuy' THEN 0 ELSE 500 END, @now)
            FROM pulse.Vote v JOIN idn.[User] u ON u.UserId = v.UserId
            WHERE v.TenantId = @t AND v.CampaignId = @cid AND v.District = @district AND v.Answer IN ('WouldBuy','WouldBuyLower')
              AND NOT EXISTS (SELECT 1 FROM pulse.VoteExclusion x WHERE x.VoteId = v.VoteId AND x.Reinstated = 0)",
            new { t = ctx.TenantId, cid = (int?)po.CampaignId, district = (string?)po.District, title = (string)po.Title, now }, tx);
        await Audit.WriteAsync(c, tx, ctx, "sourcing.received", "PurchaseOrder", (int)po.PoId, new { notified });
        await tx.CommitAsync();
        return new { received = (int)po.Quantity, votersNotified = notified };
    }

    // ---------- Partner portal (supplier) ----------
    public async Task<object> OpenRequestsForPartnerAsync(RequestContext ctx)
    {
        await using var c = await db.OpenAsync(ctx);
        return await c.QueryAsync(@"SELECT r.RequestId, r.Title, r.District, r.Gtin, r.Quantity, r.TargetPrice, r.Status, rd.RoundId, rd.ClosesAt, rd.ClosedAt,
                b.BidId AS MyBidId, b.UnitCost AS MyUnitCost, b.LeadTimeDays AS MyLeadTime, b.Moq AS MyMoq, po.PoNo, CASE WHEN po.PartnerId = @pid THEN 1 ELSE 0 END AS Won
            FROM sourcing.Request r JOIN sourcing.Round rd ON rd.RequestId = r.RequestId
            LEFT JOIN sourcing.Bid b ON b.RoundId = rd.RoundId AND b.PartnerId = @pid
            LEFT JOIN sourcing.PurchaseOrder po ON po.RequestId = r.RequestId
            WHERE r.TenantId = @t ORDER BY r.RequestId DESC", new { t = ctx.TenantId, pid = ctx.PartnerId ?? 0 });
    }

    public sealed record BidInputDto(decimal UnitCost, int LeadTimeDays, int Moq);

    public async Task<object> SubmitBidAsync(RequestContext ctx, int requestId, BidInputDto b)
    {
        var pid = ctx.PartnerId ?? throw new DomainException("partner_required", "Only partners can bid.", 403);
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var round = await c.QuerySingleOrDefaultAsync("SELECT RoundId, ClosesAt, ClosedAt FROM sourcing.Round WHERE TenantId = @t AND RequestId = @requestId", new { t = ctx.TenantId, requestId }, tx)
                    ?? throw new NotFoundException("Request");
        if (round.ClosedAt is not null || (DateTime)round.ClosesAt <= clock.UtcNow) throw new DomainException("round_closed", "The round has closed.", 409);
        var quality = await c.ExecuteScalarAsync<decimal>("SELECT QualityScore FROM sourcing.Partner WHERE PartnerId = @pid", new { pid }, tx);
        var now = clock.UtcNow;
        var updated = await c.ExecuteAsync("UPDATE sourcing.Bid SET UnitCost = @UnitCost, LeadTimeDays = @LeadTimeDays, Moq = @Moq, UpdatedAt = @now WHERE RoundId = @r AND PartnerId = @pid",
            new { b.UnitCost, b.LeadTimeDays, b.Moq, now, r = (int)round.RoundId, pid }, tx);
        if (updated == 0)
            await c.ExecuteAsync(@"INSERT sourcing.Bid(TenantId, RoundId, PartnerId, UnitCost, LeadTimeDays, Moq, QualityScore, SubmittedAt, UpdatedAt) VALUES (@t, @r, @pid, @UnitCost, @LeadTimeDays, @Moq, @quality, @now, @now)",
                new { t = ctx.TenantId, r = (int)round.RoundId, pid, b.UnitCost, b.LeadTimeDays, b.Moq, quality, now }, tx);
        await Audit.WriteAsync(c, tx, ctx, updated == 0 ? "sourcing.bid.submitted" : "sourcing.bid.amended", "Request", requestId, new { pid });
        await tx.CommitAsync();
        return new { ok = true, amended = updated > 0 };
    }

    private sealed class BidRow { public int BidId { get; set; } public string Partner { get; set; } = ""; public int PartnerId { get; set; } public decimal UnitCost { get; set; } public int LeadTimeDays { get; set; } public int Moq { get; set; } public decimal QualityScore { get; set; } }
}
