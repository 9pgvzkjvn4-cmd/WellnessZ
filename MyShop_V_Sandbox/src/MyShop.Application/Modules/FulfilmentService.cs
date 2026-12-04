using System.Data.Common;
using System.Security.Cryptography;
using Dapper;
using MyShop.Domain;
using MyShop.Domain.Orders;

namespace MyShop.Application.Modules;

/// <summary>S7: pick, pack, ready (QR collection code), hand-over to rider, rider app, collection, courier simulator.</summary>
public sealed class FulfilmentService(IDbFactory db, IOutbox outbox, IClock clock)
{
    public async Task<object> OrdersAsync(RequestContext ctx, string? status)
    {
        await using var c = await db.OpenAsync(ctx);
        return await c.QueryAsync(@"SELECT TOP 100 o.OrderId, o.OrderNo, o.Status, o.DeliveryType, o.Total, o.Currency, o.PlacedAt, u.DisplayName AS Customer, st.Name AS Store, pt.Status AS PickStatus
            FROM sales.[Order] o JOIN idn.[User] u ON u.UserId = o.UserId JOIN tenant.Store st ON st.StoreId = o.StoreId LEFT JOIN fulfil.PickTask pt ON pt.OrderId = o.OrderId
            WHERE o.TenantId = @t AND (@status IS NULL OR o.Status = @status) ORDER BY o.PlacedAt DESC", new { t = ctx.TenantId, status });
    }

    public async Task<object> PickListAsync(RequestContext ctx, int? storeId)
    {
        await using var c = await db.OpenAsync(ctx);
        var tasks = (await c.QueryAsync(@"SELECT pt.PickTaskId, pt.OrderId, pt.Status, pt.CollectionCode, pt.UpdatedAt, o.OrderNo, o.DeliveryType, o.PlacedAt, st.Name AS Store, st.StoreId,
                u.DisplayName AS Customer, ds.StartsAt AS SlotStart, sh.Status AS ShipmentStatus, la.Compartment
            FROM fulfil.PickTask pt JOIN sales.[Order] o ON o.OrderId = pt.OrderId JOIN tenant.Store st ON st.StoreId = pt.StoreId JOIN idn.[User] u ON u.UserId = o.UserId
            LEFT JOIN sales.DeliverySlot ds ON ds.SlotId = o.SlotId LEFT JOIN fulfil.Shipment sh ON sh.OrderId = o.OrderId
            LEFT JOIN sales.LockerAllocation la ON la.OrderId = o.OrderId AND la.ReleasedAt IS NULL
            WHERE pt.TenantId = @t AND pt.Status <> 'HandedOver' AND (@storeId IS NULL OR pt.StoreId = @storeId) ORDER BY o.PlacedAt", new { t = ctx.TenantId, storeId })).ToList();
        var ids = tasks.Select(x => (long)x.OrderId).DefaultIfEmpty(-1).ToList();
        var lines = await c.QueryAsync("SELECT ol.OrderId, ol.Gtin, p.Name, ol.Qty FROM sales.OrderLine ol JOIN catalog.Product p ON p.Gtin = ol.Gtin WHERE ol.OrderId IN @ids", new { ids });
        return new { tasks, lines };
    }

    /// <summary>Open → Picked → Packed → Ready. Ready creates the collection code / locker message / shipment.</summary>
    public async Task<object> AdvancePickAsync(RequestContext ctx, long pickTaskId)
    {
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var r = await AdvancePickInTxAsync(c, tx, ctx.TenantId, ctx.Actor, pickTaskId);
        await tx.CommitAsync();
        return r;
    }

    private async Task<object> AdvancePickInTxAsync(DbConnection c, DbTransaction tx, int tenantId, string actor, long pickTaskId)
    {
        var now = clock.UtcNow;
        var pt = await c.QuerySingleOrDefaultAsync<PickRow>(@"SELECT pt.PickTaskId, pt.OrderId, pt.Status, o.Status AS OrderStatus, o.DeliveryType, o.UserId, o.OrderNo
            FROM fulfil.PickTask pt WITH (UPDLOCK) JOIN sales.[Order] o ON o.OrderId = pt.OrderId WHERE pt.TenantId = @tenantId AND pt.PickTaskId = @pickTaskId", new { tenantId, pickTaskId }, tx)
            ?? throw new NotFoundException("Pick task");
        var next = FulfilmentStateMachine.NextPick(Enum.Parse<PickStatus>(pt.Status));
        if (next == PickStatus.HandedOver) throw new DomainException("handover", "Use hand-over to rider or collection for this step.", 409);
        var delivery = Enum.Parse<DeliveryType>(pt.DeliveryType);
        string? code = null;
        if (next == PickStatus.Picked) await MoveOrderAsync(c, tx, tenantId, actor, pt.OrderId, OrderStatus.Picking);
        if (next == PickStatus.Ready)
        {
            await MoveOrderAsync(c, tx, tenantId, actor, pt.OrderId, OrderStatus.Ready);
            if (delivery == DeliveryType.ClickCollect) code = RandomNumberGenerator.GetInt32(100000, 999999).ToString();
            if (delivery == DeliveryType.Home)
            {
                var sid = await c.ExecuteScalarAsync<long>("INSERT fulfil.Shipment(TenantId, OrderId, Status, CreatedAt, UpdatedAt) OUTPUT inserted.ShipmentId VALUES (@tenantId, @o, 'Created', @now, @now)", new { tenantId, o = pt.OrderId, now }, tx);
                await c.ExecuteAsync("INSERT fulfil.ShipmentEvent(TenantId, ShipmentId, Status, At, Note) VALUES (@tenantId, @sid, 'Created', @now, 'Parcel ready for a rider')", new { tenantId, sid, now }, tx);
            }
            await outbox.EnqueueAsync(c, tx, tenantId, "OrderReady", new { orderId = pt.OrderId, pt.OrderNo, userId = pt.UserId, delivery = pt.DeliveryType, collectionCode = code });
        }
        await c.ExecuteAsync("UPDATE fulfil.PickTask SET Status = @s, CollectionCode = ISNULL(@code, CollectionCode), UpdatedAt = @now, UpdatedBy = @actor WHERE PickTaskId = @pickTaskId",
            new { s = next.ToString(), code, now, actor, pickTaskId }, tx);
        await Audit.WriteAsync(c, tx, tenantId, actor, $"pick.{next.ToString().ToLowerInvariant()}", "Order", pt.OrderId);
        return new { status = next.ToString(), collectionCode = code };
    }

    private async Task MoveOrderAsync(DbConnection c, DbTransaction tx, int tenantId, string actor, long orderId, OrderStatus to)
    {
        var o = await c.QuerySingleAsync<(string Status, string DeliveryType)>("SELECT Status, DeliveryType FROM sales.[Order] WHERE OrderId = @orderId", new { orderId }, tx);
        OrderStateMachine.Move(Enum.Parse<OrderStatus>(o.Status), to, Enum.Parse<DeliveryType>(o.DeliveryType));
        await c.ExecuteAsync("UPDATE sales.[Order] SET Status = @s, UpdatedAt = @now WHERE OrderId = @orderId", new { s = to.ToString(), now = clock.UtcNow, orderId }, tx);
        await Audit.WriteAsync(c, tx, tenantId, actor, $"order.{to.ToString().ToLowerInvariant()}", "Order", orderId);
    }

    /// <summary>Stock leaves the store: reservation and on-hand both drop.</summary>
    private static Task ConsumeStockAsync(DbConnection c, DbTransaction tx, long orderId) =>
        c.ExecuteAsync(@"UPDATE sl SET OnHand = sl.OnHand - ol.Qty, Reserved = sl.Reserved - ol.Qty
            FROM tenant.StockLevel sl JOIN sales.OrderLine ol ON ol.Gtin = sl.Gtin AND ol.TenantId = sl.TenantId JOIN sales.[Order] o ON o.OrderId = ol.OrderId
            WHERE ol.OrderId = @orderId AND ol.TakeRate IS NULL AND sl.StoreId = o.StoreId", new { orderId }, tx);

    private static Task CapturePendingAsync(DbConnection c, DbTransaction tx, long orderId, DateTime now) =>
        c.ExecuteAsync("UPDATE sales.Payment SET Status = 'Captured', UpdatedAt = @now WHERE OrderId = @orderId AND Status = 'Pending'", new { orderId, now }, tx);

    /// <summary>Click-and-collect or locker: the shopper shows the code; stock leaves; pay-at-pickup is captured.</summary>
    public async Task<object> CollectAsync(RequestContext ctx, long orderId, string code)
    {
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var now = clock.UtcNow;
        var ok = await c.ExecuteScalarAsync<int>(@"SELECT COUNT(*) FROM sales.[Order] o LEFT JOIN fulfil.PickTask pt ON pt.OrderId = o.OrderId LEFT JOIN sales.LockerAllocation la ON la.OrderId = o.OrderId AND la.ReleasedAt IS NULL
            WHERE o.TenantId = @t AND o.OrderId = @orderId AND pt.Status = 'Ready' AND (pt.CollectionCode = @code OR la.PickupCode = @code)", new { t = ctx.TenantId, orderId, code }, tx);
        if (ok == 0) throw new DomainException("collection_code", "The order is not ready or the code does not match.", 409);
        await MoveOrderAsync(c, tx, ctx.TenantId, ctx.Actor, orderId, OrderStatus.Collected);
        await c.ExecuteAsync("UPDATE fulfil.PickTask SET Status = 'HandedOver', UpdatedAt = @now, UpdatedBy = @a WHERE OrderId = @orderId", new { now, a = ctx.Actor, orderId }, tx);
        await c.ExecuteAsync("UPDATE sales.LockerAllocation SET ReleasedAt = @now WHERE OrderId = @orderId AND ReleasedAt IS NULL", new { now, orderId }, tx);
        await ConsumeStockAsync(c, tx, orderId);
        await CapturePendingAsync(c, tx, orderId, now);
        await tx.CommitAsync();
        return new { status = "Collected" };
    }

    // ---------- Rider (partner portal) ----------
    public async Task<object> RiderJobsAsync(RequestContext ctx)
    {
        var uid = ctx.RequireUser();
        await using var c = await db.OpenAsync(ctx);
        return await c.QueryAsync(@"SELECT sh.ShipmentId, sh.Status, sh.Simulated, sh.RiderUserId, o.OrderNo, o.OrderId, st.Name AS PickupFrom, st.Address AS PickupAddress, o.District AS DropDistrict,
                u.DisplayName AS Customer, ds.StartsAt AS SlotStart, ds.EndsAt AS SlotEnd, pt.Status AS PickStatus
            FROM fulfil.Shipment sh JOIN sales.[Order] o ON o.OrderId = sh.OrderId JOIN tenant.Store st ON st.StoreId = o.StoreId JOIN idn.[User] u ON u.UserId = o.UserId
            LEFT JOIN sales.DeliverySlot ds ON ds.SlotId = o.SlotId LEFT JOIN fulfil.PickTask pt ON pt.OrderId = o.OrderId
            WHERE sh.TenantId = @t AND sh.Status <> 'Delivered' AND (sh.Status = 'Created' OR sh.RiderUserId = @uid) ORDER BY sh.CreatedAt", new { t = ctx.TenantId, uid });
    }

    /// <summary>Rider: accept (Created→Assigned), picked up (hand-over: order Shipped, stock leaves), in transit, delivered (photo).</summary>
    public async Task<object> RiderAdvanceAsync(RequestContext ctx, long shipmentId, string? photoPath)
    {
        var uid = ctx.RequireUser();
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var s = await AdvanceShipmentInTxAsync(c, tx, ctx.TenantId, ctx.Actor, shipmentId, uid, photoPath, simulated: false);
        await tx.CommitAsync();
        return new { status = s };
    }

    private async Task<string> AdvanceShipmentInTxAsync(DbConnection c, DbTransaction tx, int tenantId, string actor, long shipmentId, int? riderId, string? photo, bool simulated)
    {
        var now = clock.UtcNow;
        var sh = await c.QuerySingleOrDefaultAsync<ShipRow>(@"SELECT sh.ShipmentId, sh.OrderId, sh.Status, sh.RiderUserId, o.UserId, o.OrderNo, pt.Status AS PickStatus
            FROM fulfil.Shipment sh WITH (UPDLOCK) JOIN sales.[Order] o ON o.OrderId = sh.OrderId LEFT JOIN fulfil.PickTask pt ON pt.OrderId = o.OrderId
            WHERE sh.TenantId = @tenantId AND sh.ShipmentId = @shipmentId", new { tenantId, shipmentId }, tx) ?? throw new NotFoundException("Shipment");
        if (!simulated && sh.Status != "Created" && sh.RiderUserId != riderId) throw new DomainException("forbidden", "This delivery is assigned to another rider.", 403);
        var next = FulfilmentStateMachine.NextShipment(Enum.Parse<ShipmentStatus>(sh.Status));
        if (next == ShipmentStatus.PickedUp)
        {
            if (sh.PickStatus != "Ready") throw new DomainException("not_ready", "The parcel is not packed yet.", 409);
            await MoveOrderAsync(c, tx, tenantId, actor, sh.OrderId, OrderStatus.Shipped);
            await c.ExecuteAsync("UPDATE fulfil.PickTask SET Status = 'HandedOver', UpdatedAt = @now, UpdatedBy = @actor WHERE OrderId = @o", new { now, actor, o = sh.OrderId }, tx);
            await ConsumeStockAsync(c, tx, sh.OrderId);
        }
        if (next == ShipmentStatus.Delivered)
        {
            await MoveOrderAsync(c, tx, tenantId, actor, sh.OrderId, OrderStatus.Delivered);
            await CapturePendingAsync(c, tx, sh.OrderId, now);
            await outbox.EnqueueAsync(c, tx, tenantId, "OrderDelivered", new { orderId = sh.OrderId, sh.OrderNo, userId = sh.UserId });
        }
        await c.ExecuteAsync(@"UPDATE fulfil.Shipment SET Status = @s, RiderUserId = CASE WHEN @next = 'Assigned' AND @sim = 0 THEN @riderId ELSE RiderUserId END,
                Simulated = CASE WHEN @next = 'Assigned' THEN @sim ELSE Simulated END, ProofPhoto = ISNULL(@photo, ProofPhoto), UpdatedAt = @now WHERE ShipmentId = @shipmentId",
            new { s = next.ToString(), next = next.ToString(), sim = simulated, riderId, photo, now, shipmentId }, tx);
        var note = next switch
        {
            ShipmentStatus.Assigned => simulated ? "Simulated courier accepted the job" : "Rider accepted the job",
            ShipmentStatus.PickedUp => "Parcel picked up at the store",
            ShipmentStatus.InTransit => "On the way",
            ShipmentStatus.Delivered => photo is null ? "Delivered" : "Delivered (photo taken)",
            _ => null,
        };
        await c.ExecuteAsync("INSERT fulfil.ShipmentEvent(TenantId, ShipmentId, Status, At, Note) VALUES (@tenantId, @shipmentId, @s, @now, @note)", new { tenantId, shipmentId, s = next.ToString(), now, note }, tx);
        return next.ToString();
    }

    /// <summary>
    /// Courier simulator tick (ICourier sandbox adapter): auto-advances pick tasks older than <paramref name="pickAfter"/> that no person has touched
    /// (seeded queue items, UpdatedBy = 'seed', and tasks a staff member has started stay manual),
    /// and moves unassigned / simulated shipments one state per tick so the demo always shows live tracking.
    /// </summary>
    public async Task<int> SimulateTickAsync(TimeSpan pickAfter, TimeSpan shipAfter, CancellationToken ct)
    {
        var moved = 0;
        await using var c = await db.OpenPlatformAsync(ct);
        var cutoffPick = clock.UtcNow - pickAfter; var cutoffShip = clock.UtcNow - shipAfter;
        var picks = (await c.QueryAsync<(long PickTaskId, int TenantId)>(@"SELECT TOP 50 pt.PickTaskId, pt.TenantId FROM fulfil.PickTask pt JOIN platform.Tenant t ON t.TenantId = pt.TenantId
            WHERE t.Status = 'Active' AND pt.Status IN ('Open','Picked','Packed') AND pt.UpdatedAt < @cutoffPick
              AND (pt.UpdatedBy IS NULL OR pt.UpdatedBy = 'simulator')", new { cutoffPick })).ToList();
        foreach (var p in picks)
        {
            await using var tx = await c.BeginTransactionAsync(ct);
            try { await AdvancePickInTxAsync(c, tx, p.TenantId, "simulator", p.PickTaskId); await tx.CommitAsync(ct); moved++; }
            catch (DomainException) { await tx.RollbackAsync(ct); }
        }
        var ships = (await c.QueryAsync<(long ShipmentId, int TenantId)>(@"SELECT TOP 50 sh.ShipmentId, sh.TenantId FROM fulfil.Shipment sh JOIN platform.Tenant t ON t.TenantId = sh.TenantId
            LEFT JOIN fulfil.PickTask pt ON pt.OrderId = sh.OrderId
            WHERE t.Status = 'Active' AND sh.UpdatedAt < @cutoffShip AND (sh.Status = 'Created' OR (sh.Simulated = 1 AND sh.Status IN ('Assigned','PickedUp','InTransit')))
              AND (sh.Status <> 'Assigned' OR pt.Status = 'Ready')", new { cutoffShip })).ToList();
        foreach (var s in ships)
        {
            await using var tx = await c.BeginTransactionAsync(ct);
            try { await AdvanceShipmentInTxAsync(c, tx, s.TenantId, "courier-simulator", s.ShipmentId, null, null, simulated: true); await tx.CommitAsync(ct); moved++; }
            catch (DomainException) { await tx.RollbackAsync(ct); }
        }
        return moved;
    }

    private sealed class PickRow { public long PickTaskId { get; set; } public long OrderId { get; set; } public string Status { get; set; } = ""; public string OrderStatus { get; set; } = ""; public string DeliveryType { get; set; } = ""; public int UserId { get; set; } public string OrderNo { get; set; } = ""; }
    private sealed class ShipRow { public long ShipmentId { get; set; } public long OrderId { get; set; } public string Status { get; set; } = ""; public int? RiderUserId { get; set; } public int UserId { get; set; } public string OrderNo { get; set; } = ""; public string? PickStatus { get; set; } }
}
