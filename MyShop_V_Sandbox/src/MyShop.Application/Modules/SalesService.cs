using System.Data.Common;
using System.Security.Cryptography;
using Dapper;
using MyShop.Domain;
using MyShop.Domain.Catalogue;
using MyShop.Domain.Config;
using MyShop.Domain.Loyalty;
using MyShop.Domain.Orders;

namespace MyShop.Application.Modules;

/// <summary>S6: cart, delivery options, checkout, payments (FakePsp), 3-D Secure challenge, shopper orders and tracking.</summary>
public sealed class SalesService(IDbFactory db, ConfigService config, IPaymentProvider psp, IOutbox outbox,
    LoyaltyService loyalty, IClock clock)
{
    public const int MaxOrdersPerTenantPerDay = 500;

    // ---------- Cart ----------
    public async Task<object> CartAsync(RequestContext ctx)
    {
        var uid = ctx.RequireUser();
        await using var c = await db.OpenAsync(ctx);
        var lines = await CartLinesAsync(c, null, ctx, uid);
        var cfg = await config.GetPublishedAsync(ctx.Tenant!);
        var points = await c.ExecuteScalarAsync<int?>("SELECT Balance FROM loyalty.vBalance WHERE TenantId = @t AND UserId = @uid", new { t = ctx.TenantId, uid }) ?? 0;
        var subtotal = lines.Sum(l => l.LineTotal);
        return new
        {
            lines, subtotal, currency = ctx.Tenant!.Currency, pointsBalance = points,
            maxPointsBurn = cfg.Modules.Loyalty ? LoyaltyEngine.MaxBurn(points, subtotal, cfg.Pricing.PointValue) : 0, pointValue = cfg.Pricing.PointValue,
        };
    }

    public sealed class CartLineView
    {
        public string Gtin { get; set; } = ""; public string Name { get; set; } = ""; public string Brand { get; set; } = "";
        public int BrickCode { get; set; } public int Qty { get; set; } public int? OfferId { get; set; } public string? Seller { get; set; }
        public int? SellerId { get; set; } public decimal? TakeRate { get; set; } public decimal UnitPrice { get; set; }
        public decimal LineTotal => UnitPrice * Qty; public string? ImageUrl { get; set; }
    }

    private static async Task<List<CartLineView>> CartLinesAsync(DbConnection c, DbTransaction? tx, RequestContext ctx, int uid) =>
        (await c.QueryAsync<CartLineView>(@"SELECT cl.Gtin, p.Name, p.Brand, p.BrickCode, cl.Qty, cl.OfferId, s.Name AS Seller, s.SellerId, CASE WHEN s.IsHouse = 1 THEN NULL ELSE s.TakeRate END AS TakeRate,
                COALESCE(o.Price, pr.Amount) AS UnitPrice, (SELECT TOP 1 Url FROM catalog.ProductImage i WHERE i.Gtin = p.Gtin ORDER BY SortOrder) AS ImageUrl
            FROM sales.Cart ca JOIN sales.CartLine cl ON cl.CartId = ca.CartId
            JOIN tenant.Listing l ON l.TenantId = ca.TenantId AND l.Gtin = cl.Gtin AND l.Status = 'Active'
            JOIN catalog.Product p ON p.Gtin = cl.Gtin
            JOIN catalog.fn_VisibleInMarket(@country) v ON v.Gtin = cl.Gtin
            LEFT JOIN market.Offer o ON o.OfferId = cl.OfferId
            LEFT JOIN market.Seller s ON s.SellerId = o.SellerId
            LEFT JOIN tenant.PriceList pl ON pl.TenantId = ca.TenantId AND pl.Channel = 'Online'
            LEFT JOIN tenant.Price pr ON pr.PriceListId = pl.PriceListId AND pr.Gtin = cl.Gtin AND pr.ValidTo = '9999-12-31'
            WHERE ca.TenantId = @t AND ca.UserId = @uid", new { t = ctx.TenantId, uid, country = ctx.Tenant!.Market }, tx)).ToList();

    public async Task<object> SetCartLineAsync(RequestContext ctx, string gtin, int qty, int? offerId)
    {
        var uid = ctx.RequireUser();
        gtin = Gtin.Normalize(gtin);
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var visible = await c.ExecuteScalarAsync<int>(@"SELECT COUNT(*) FROM tenant.Listing l JOIN catalog.fn_VisibleInMarket(@country) v ON v.Gtin = l.Gtin WHERE l.TenantId = @t AND l.Gtin = @gtin AND l.Status = 'Active'",
            new { t = ctx.TenantId, gtin, country = ctx.Tenant!.Market }, tx);
        if (visible == 0) throw new DomainException("not_sellable", "This product is not available in this shop.", 409);
        var cartId = await c.QuerySingleOrDefaultAsync<Guid?>("SELECT CartId FROM sales.Cart WHERE TenantId = @t AND UserId = @uid", new { t = ctx.TenantId, uid }, tx);
        if (cartId is null)
        {
            cartId = Guid.NewGuid();
            await c.ExecuteAsync("INSERT sales.Cart(CartId, TenantId, UserId, UpdatedAt) VALUES (@cartId, @t, @uid, @now)", new { cartId, t = ctx.TenantId, uid, now = clock.UtcNow }, tx);
        }
        if (qty <= 0)
            await c.ExecuteAsync("DELETE sales.CartLine WHERE CartId = @cartId AND Gtin = @gtin", new { cartId, gtin }, tx);
        else
            await c.ExecuteAsync(@"MERGE sales.CartLine AS t USING (SELECT @cartId AS CartId, @gtin AS Gtin) s ON t.CartId = s.CartId AND t.Gtin = s.Gtin
                WHEN MATCHED THEN UPDATE SET Qty = @qty, OfferId = @offerId
                WHEN NOT MATCHED THEN INSERT (CartId, TenantId, Gtin, OfferId, Qty) VALUES (@cartId, @t, @gtin, @offerId, @qty);",
                new { cartId, gtin, qty = Math.Min(qty, 99), offerId, t = ctx.TenantId }, tx);
        await c.ExecuteAsync("UPDATE sales.Cart SET UpdatedAt = @now WHERE CartId = @cartId", new { now = clock.UtcNow, cartId }, tx);
        await tx.CommitAsync();
        return await CartAsync(ctx);
    }

    // ---------- Delivery and payment options ----------
    public async Task<object> CheckoutOptionsAsync(RequestContext ctx)
    {
        var uid = ctx.RequireUser();
        var cfg = await config.GetPublishedAsync(ctx.Tenant!);
        await using var c = await db.OpenAsync(ctx);
        var lines = await CartLinesAsync(c, null, ctx, uid);
        var house = lines.Where(l => l.OfferId is null || l.TakeRate is null).ToList();
        var slots = cfg.Delivery.Home ? await c.QueryAsync(@"SELECT TOP 12 SlotId, StartsAt, EndsAt, Capacity - Booked AS Free, Fee FROM sales.DeliverySlot
            WHERE TenantId = @t AND StartsAt > DATEADD(hour, 2, @now) AND Booked < Capacity ORDER BY StartsAt", new { t = ctx.TenantId, now = clock.UtcNow }) : [];
        var stores = cfg.Delivery.ClickCollect ? await c.QueryAsync(@"SELECT st.StoreId, st.Name, st.Address, st.OpeningHours,
                CASE WHEN NOT EXISTS (SELECT 1 FROM OPENJSON(@need) WITH (g char(14) '$.g', q int '$.q') n
                     LEFT JOIN tenant.StockLevel s ON s.TenantId = st.TenantId AND s.StoreId = st.StoreId AND s.Gtin = n.g
                     WHERE ISNULL(s.OnHand - s.Reserved, 0) < n.q) THEN 1 ELSE 0 END AS AllInStock
            FROM tenant.Store st WHERE st.TenantId = @t AND st.Type = 'Shop' ORDER BY st.StoreId",
            new { t = ctx.TenantId, need = System.Text.Json.JsonSerializer.Serialize(house.Select(l => new { g = l.Gtin, q = l.Qty })) }) : [];
        var lockers = cfg.Delivery.Lockers ? await c.QueryAsync(@"SELECT st.StoreId, st.Name, st.Address, st.LockerCompartments -
                (SELECT COUNT(*) FROM sales.LockerAllocation la WHERE la.StoreId = st.StoreId AND la.ReleasedAt IS NULL) AS FreeCompartments
            FROM tenant.Store st WHERE st.TenantId = @t AND st.Type = 'LockerBank'", new { t = ctx.TenantId }) : [];
        return new { slots, stores, lockers, payments = cfg.Payments, homeFee = cfg.Delivery.HomeFee, freeAbove = cfg.Delivery.FreeAbove,
            testCards = new[] { new { number = "4242 4242 4242 4242", outcome = "Approved" }, new { number = "4000 0000 0000 3220", outcome = "3-D Secure challenge" },
                new { number = "4000 0000 0000 0002", outcome = "Declined" }, new { number = "4000 0000 0000 9995", outcome = "Insufficient funds" } } };
    }

    public object Tokenize(string pan, string expiry, string cvc)
    {
        var (token, brand, last4) = psp.Tokenize(pan, expiry, cvc);
        return new { token, brand, last4, psp = psp.Name };
    }

    public sealed record CheckoutInput(string DeliveryType, int? SlotId, int? StoreId, string PaymentMethod, string? CardToken, int PointsToBurn, string IdempotencyKey);

    // ---------- Checkout ----------
    public async Task<object> PlaceOrderAsync(RequestContext ctx, CheckoutInput input)
    {
        var uid = ctx.RequireUser();
        var tenantId = ctx.TenantId;
        TenantAccess.Ensure(ctx, tenantId);
        if (string.IsNullOrWhiteSpace(input.IdempotencyKey) || input.IdempotencyKey.Length > 64) throw new DomainException("idempotency_key", "An idempotency key (max 64 chars) is required.", 400);
        var cfg = await config.GetPublishedAsync(ctx.Tenant!);
        if (!cfg.Payments.Contains(input.PaymentMethod)) throw new DomainException("payment_method", $"{input.PaymentMethod} is not offered by this shop.");
        var delivery = Enum.Parse<DeliveryType>(input.DeliveryType, ignoreCase: true);
        if ((delivery == DeliveryType.Home && !cfg.Delivery.Home) || (delivery == DeliveryType.ClickCollect && !cfg.Delivery.ClickCollect) || (delivery == DeliveryType.Locker && !cfg.Delivery.Lockers))
            throw new DomainException("delivery_option", "This delivery option is switched off.");

        await using var c = await db.OpenAsync(ctx);
        var existing = await c.QuerySingleOrDefaultAsync<long?>("SELECT OrderId FROM sales.[Order] WHERE TenantId = @tenantId AND IdempotencyKey = @k", new { tenantId, k = input.IdempotencyKey });
        if (existing is long eid) return await OrderAsync(ctx, eid, idempotentReplay: true);

        await using var tx = await c.BeginTransactionAsync(System.Data.IsolationLevel.ReadCommitted);
        var now = clock.UtcNow;
        var today = await c.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM sales.[Order] WHERE TenantId = @tenantId AND PlacedAt >= CAST(@now AS date)", new { tenantId, now }, tx);
        if (today >= MaxOrdersPerTenantPerDay) throw new DomainException("quota", "Sandbox quota reached: 500 orders per tenant per day.", 429);

        var lines = await CartLinesAsync(c, tx, ctx, uid);
        if (lines.Count == 0) throw new DomainException("cart_empty", "The cart is empty.");

        // Where the order is fulfilled from.
        int storeId; int? slotId = null; decimal fee = 0;
        var central = await c.ExecuteScalarAsync<int>("SELECT TOP 1 StoreId FROM tenant.Store WHERE TenantId = @tenantId AND Type = 'Shop' ORDER BY StoreId", new { tenantId }, tx);
        switch (delivery)
        {
            case DeliveryType.Home:
                var slot = await c.QuerySingleOrDefaultAsync<SlotRow>("SELECT SlotId, StoreId, Fee FROM sales.DeliverySlot WHERE TenantId = @tenantId AND SlotId = @s", new { tenantId, s = input.SlotId }, tx)
                           ?? throw new DomainException("slot_required", "Choose a delivery slot.");
                // Atomic capacity check: concurrent checkouts can never overbook a slot.
                if (await c.ExecuteAsync("UPDATE sales.DeliverySlot SET Booked = Booked + 1 WHERE SlotId = @s AND Booked < Capacity AND StartsAt > @now", new { s = slot.SlotId, now }, tx) == 0)
                    throw new DomainException("slot_full", "This delivery slot has just been taken. Pick another one.", 409);
                storeId = slot.StoreId; slotId = slot.SlotId;
                fee = lines.Sum(l => l.LineTotal) >= cfg.Delivery.FreeAbove ? 0 : slot.Fee;
                break;
            case DeliveryType.ClickCollect:
                storeId = await c.QuerySingleOrDefaultAsync<int?>("SELECT StoreId FROM tenant.Store WHERE TenantId = @tenantId AND StoreId = @s AND Type = 'Shop'", new { tenantId, s = input.StoreId }, tx)
                          ?? throw new DomainException("store_required", "Choose a pickup store.");
                break;
            default:
                storeId = central;
                break;
        }

        // Atomic stock reservation for house lines (row-level check; rowversion-protected rows).
        foreach (var l in lines.Where(l => l.TakeRate is null))
            if (await c.ExecuteAsync("UPDATE tenant.StockLevel SET Reserved = Reserved + @q WHERE TenantId = @tenantId AND StoreId = @storeId AND Gtin = @g AND OnHand - Reserved >= @q",
                    new { q = l.Qty, tenantId, storeId, g = l.Gtin }, tx) == 0)
                throw new DomainException("out_of_stock", $"{l.Name} is no longer in stock at this store.", 409);

        // Points as a payment method (burn), capped at 50 % of the subtotal.
        var subtotal = lines.Sum(l => l.LineTotal);
        var balance = await c.ExecuteScalarAsync<int?>("SELECT Balance FROM loyalty.vBalance WHERE TenantId = @tenantId AND UserId = @uid", new { tenantId, uid }, tx) ?? 0;
        var burn = cfg.Modules.Loyalty ? Math.Min(Math.Max(0, input.PointsToBurn), LoyaltyEngine.MaxBurn(balance, subtotal, cfg.Pricing.PointValue)) : 0;
        var totals = OrderCalculator.Compute(lines.Select(l => new CartLineInput(l.Gtin, l.Qty, l.UnitPrice)).ToList(), fee, burn * cfg.Pricing.PointValue, cfg.Pricing.TaxRate, ctx.Tenant!.Currency);
        var district = await c.ExecuteScalarAsync<string?>("SELECT District FROM idn.[User] WHERE UserId = @uid", new { uid }, tx);

        var orderNo = $"{ctx.Tenant.Code[..Math.Min(4, ctx.Tenant.Code.Length)].ToUpperInvariant()}-{now:yyMMdd}-{RandomNumberGenerator.GetInt32(10000, 99999)}";
        var orderId = await c.ExecuteScalarAsync<long>(@"INSERT sales.[Order](TenantId, OrderNo, UserId, Status, DeliveryType, StoreId, SlotId, District, Subtotal, Discount, DeliveryFee, Tax, Total, Currency, PointsBurned, IdempotencyKey, PlacedAt, UpdatedAt)
            OUTPUT inserted.OrderId VALUES (@tenantId, @orderNo, @uid, 'Created', @dt, @storeId, @slotId, @district, @Subtotal, @Discount, @DeliveryFee, @Tax, @Total, @cur, @burn, @key, @now, @now)",
            new { tenantId, orderNo, uid, dt = delivery.ToString(), storeId, slotId, district, totals.Subtotal, totals.Discount, totals.DeliveryFee, totals.Tax, totals.Total, cur = ctx.Tenant.Currency, burn, key = input.IdempotencyKey, now }, tx);
        foreach (var l in lines)
            await c.ExecuteAsync(@"INSERT sales.OrderLine(TenantId, OrderId, Gtin, Brand, BrickCode, Qty, UnitPrice, LineTotal, TaxRate, SellerId, TakeRate)
                VALUES (@tenantId, @orderId, @Gtin, @Brand, @BrickCode, @Qty, @UnitPrice, @lt, @rate, @SellerId, @TakeRate)",
                new { tenantId, orderId, l.Gtin, l.Brand, l.BrickCode, l.Qty, l.UnitPrice, lt = l.UnitPrice * l.Qty, rate = cfg.Pricing.TaxRate, l.SellerId, l.TakeRate }, tx);

        if (delivery == DeliveryType.Locker)
        {
            var locker = await c.QuerySingleOrDefaultAsync<LockerRow>(@"SELECT TOP 1 st.StoreId, n.Number AS Compartment FROM tenant.Store st
                CROSS APPLY (SELECT TOP (st.LockerCompartments) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS Number FROM sys.all_objects) n
                WHERE st.TenantId = @tenantId AND st.Type = 'LockerBank' AND (@s IS NULL OR st.StoreId = @s)
                  AND NOT EXISTS (SELECT 1 FROM sales.LockerAllocation la WITH (UPDLOCK, HOLDLOCK) WHERE la.StoreId = st.StoreId AND la.Compartment = n.Number AND la.ReleasedAt IS NULL)
                ORDER BY st.StoreId, n.Number", new { tenantId, s = input.StoreId }, tx)
                ?? throw new DomainException("locker_full", "No free locker compartment right now.", 409);
            await c.ExecuteAsync("INSERT sales.LockerAllocation(TenantId, StoreId, Compartment, OrderId, PickupCode, AllocatedAt) VALUES (@tenantId, @StoreId, @Compartment, @orderId, @code, @now)",
                new { tenantId, locker.StoreId, locker.Compartment, orderId, code = RandomNumberGenerator.GetInt32(100000, 999999).ToString(), now }, tx);
        }

        if (burn > 0)
        {
            var accountId = await LoyaltyService.EnsureAccountAsync(c, tx, tenantId, uid, now);
            await c.ExecuteAsync("INSERT loyalty.Ledger(TenantId, AccountId, At, Type, Points, OrderId, Note) VALUES (@tenantId, @accountId, @now, 'Burn', @p, @orderId, 'Points used at checkout')",
                new { tenantId, accountId, now, p = -burn, orderId }, tx);
            await InsertPaymentAsync(c, tx, tenantId, orderId, "Points", totals.Discount, ctx.Tenant.Currency, "Captured", null, null, null, now);
        }

        // Remaining amount with the chosen method.
        string orderStatus = "Created"; object? challenge = null; long paymentId = 0;
        if (input.PaymentMethod is "COD" or "PayAtPickup")
        {
            paymentId = await InsertPaymentAsync(c, tx, tenantId, orderId, input.PaymentMethod, totals.Total, ctx.Tenant.Currency, "Pending", null, null, null, now);
            orderStatus = "Paid"; // confirmed; money is captured on delivery / collection
        }
        else if (totals.Total == 0)
            orderStatus = "Paid";
        else
        {
            var result = psp.Authorize(input.PaymentMethod, input.CardToken, totals.Total, ctx.Tenant.Currency, input.IdempotencyKey);
            if (result.Status == "Declined")
                throw new DomainException("payment_declined", $"Payment declined: {result.DeclineReason}.", 402);
            paymentId = await InsertPaymentAsync(c, tx, tenantId, orderId, input.PaymentMethod, totals.Total, ctx.Tenant.Currency, result.Status, input.CardToken, result.PspReference, null, now);
            if (result.Status == "Captured") orderStatus = "Paid";
            else challenge = new { paymentId, result.ChallengeUrl, pspReference = result.PspReference };
        }
        await c.ExecuteAsync("DELETE cl FROM sales.CartLine cl JOIN sales.Cart ca ON ca.CartId = cl.CartId WHERE ca.TenantId = @tenantId AND ca.UserId = @uid", new { tenantId, uid }, tx);
        await Audit.WriteAsync(c, tx, ctx, "order.placed", "Order", orderId, new { orderNo, totals.Total, delivery = delivery.ToString(), input.PaymentMethod });
        if (orderStatus == "Paid") await MarkPaidAsync(c, tx, ctx.Tenant, orderId, uid, ctx.Actor);
        await tx.CommitAsync();
        return new { orderId, orderNo, status = orderStatus, totals, challenge, pointsBurned = burn };
    }

    private static Task<long> InsertPaymentAsync(DbConnection c, DbTransaction tx, int tenantId, long? orderId, string method, decimal amount, string cur, string status, string? token, string? pspRef, string? decline, DateTime now) =>
        c.ExecuteScalarAsync<long>(@"INSERT sales.Payment(TenantId, OrderId, Method, Amount, Currency, Status, PspToken, PspReference, DeclineReason, CreatedAt, UpdatedAt)
            OUTPUT inserted.PaymentId VALUES (@tenantId, @orderId, @method, @amount, @cur, @status, @token, @pspRef, @decline, @now, @now)",
            new { tenantId, orderId, method, amount, cur, status, token, pspRef, decline, now }, tx);

    /// <summary>Created → Paid: pick task, loyalty earn, outbox event (notification through the Demo Inbox).</summary>
    private async Task MarkPaidAsync(DbConnection c, DbTransaction tx, TenantInfo tenant, long orderId, int uid, string actor)
    {
        var now = clock.UtcNow;
        var o = await c.QuerySingleAsync<OrderHead>("SELECT OrderNo, Status, DeliveryType, StoreId FROM sales.[Order] WHERE OrderId = @orderId", new { orderId }, tx);
        OrderStateMachine.Move(Enum.Parse<OrderStatus>(o.Status), OrderStatus.Paid, Enum.Parse<DeliveryType>(o.DeliveryType));
        await c.ExecuteAsync("UPDATE sales.[Order] SET Status = 'Paid', UpdatedAt = @now WHERE OrderId = @orderId", new { now, orderId }, tx);
        await c.ExecuteAsync("INSERT fulfil.PickTask(TenantId, OrderId, StoreId, Status, UpdatedAt) VALUES (@t, @orderId, @s, 'Open', @now)", new { t = tenant.TenantId, orderId, s = o.StoreId, now }, tx);
        var cfg = await config.GetPublishedAsync(tenant);
        if (cfg.Modules.Loyalty) await loyalty.EarnForOrderAsync(c, tx, tenant.TenantId, orderId, uid);
        await Audit.WriteAsync(c, tx, tenant.TenantId, actor, "order.paid", "Order", orderId);
        await outbox.EnqueueAsync(c, tx, tenant.TenantId, "OrderPaid", new { orderId, o.OrderNo, userId = uid });
    }

    public async Task<object> CompleteChallengeAsync(RequestContext ctx, long paymentId, bool success)
    {
        var uid = ctx.RequireUser();
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var p = await c.QuerySingleOrDefaultAsync<PaymentRow>(@"SELECT p.PaymentId, p.OrderId, p.Status, p.PspReference, o.UserId FROM sales.Payment p JOIN sales.[Order] o ON o.OrderId = p.OrderId
            WHERE p.TenantId = @t AND p.PaymentId = @paymentId", new { t = ctx.TenantId, paymentId }, tx) ?? throw new NotFoundException("Payment");
        if (p.UserId != uid) throw new DomainException("forbidden", "Not your payment.", 403);
        if (p.Status != "Challenge") throw new DomainException("payment_state", "This payment is not waiting for authentication.", 409);
        var r = psp.CompleteChallenge(p.PspReference!, success);
        var now = clock.UtcNow;
        await c.ExecuteAsync("UPDATE sales.Payment SET Status = @s, DeclineReason = @d, UpdatedAt = @now WHERE PaymentId = @paymentId", new { s = r.Status, d = r.DeclineReason, now, paymentId }, tx);
        if (r.Status == "Captured") await MarkPaidAsync(c, tx, ctx.Tenant!, p.OrderId, uid, ctx.Actor);
        else await CancelAsync(c, tx, ctx, p.OrderId, "3-D Secure authentication failed");
        await tx.CommitAsync();
        return new { status = r.Status, orderId = p.OrderId };
    }

    /// <summary>Cancels and releases slot, stock reservations, locker and burned points.</summary>
    internal async Task CancelAsync(DbConnection c, DbTransaction tx, RequestContext ctx, long orderId, string reason)
    {
        var now = clock.UtcNow;
        var o = await c.QuerySingleAsync<OrderHead>("SELECT OrderNo, Status, DeliveryType, StoreId, SlotId, UserId, PointsBurned FROM sales.[Order] WHERE OrderId = @orderId", new { orderId }, tx);
        OrderStateMachine.Move(Enum.Parse<OrderStatus>(o.Status), OrderStatus.Cancelled, Enum.Parse<DeliveryType>(o.DeliveryType));
        await c.ExecuteAsync("UPDATE sales.[Order] SET Status = 'Cancelled', UpdatedAt = @now WHERE OrderId = @orderId", new { now, orderId }, tx);
        if (o.SlotId is int s) await c.ExecuteAsync("UPDATE sales.DeliverySlot SET Booked = Booked - 1 WHERE SlotId = @s AND Booked > 0", new { s }, tx);
        await c.ExecuteAsync(@"UPDATE sl SET Reserved = sl.Reserved - ol.Qty FROM tenant.StockLevel sl JOIN sales.OrderLine ol ON ol.Gtin = sl.Gtin AND ol.TenantId = sl.TenantId
            WHERE ol.OrderId = @orderId AND ol.TakeRate IS NULL AND sl.StoreId = @StoreId", new { orderId, o.StoreId }, tx);
        await c.ExecuteAsync("UPDATE sales.LockerAllocation SET ReleasedAt = @now WHERE OrderId = @orderId AND ReleasedAt IS NULL", new { now, orderId }, tx);
        if (o.PointsBurned > 0)
            await c.ExecuteAsync(@"INSERT loyalty.Ledger(TenantId, AccountId, At, Type, Points, OrderId, Note)
                SELECT TenantId, AccountId, @now, 'Refund', @p, @orderId, 'Points returned: order cancelled' FROM loyalty.Account WHERE TenantId = @t AND UserId = @u",
                new { now, p = o.PointsBurned, orderId, t = ctx.TenantId, u = o.UserId }, tx);
        await Audit.WriteAsync(c, tx, ctx, "order.cancelled", "Order", orderId, new { reason });
    }

    // ---------- Shopper orders ----------
    public async Task<object> MyOrdersAsync(RequestContext ctx)
    {
        var uid = ctx.RequireUser();
        await using var c = await db.OpenAsync(ctx);
        return await c.QueryAsync(@"SELECT TOP 30 o.OrderId, o.OrderNo, o.Status, o.DeliveryType, o.Total, o.Currency, o.PlacedAt, o.PointsEarned,
                (SELECT COUNT(*) FROM sales.OrderLine ol WHERE ol.OrderId = o.OrderId) AS Lines
            FROM sales.[Order] o WHERE o.TenantId = @t AND o.UserId = @uid ORDER BY o.PlacedAt DESC", new { t = ctx.TenantId, uid });
    }

    public async Task<object> OrderAsync(RequestContext ctx, long orderId, bool idempotentReplay = false)
    {
        await using var c = await db.OpenAsync(ctx);
        var o = await c.QuerySingleOrDefaultAsync(@"SELECT o.*, st.Name AS StoreName, st.Address AS StoreAddress, ds.StartsAt AS SlotStart, ds.EndsAt AS SlotEnd,
                pt.Status AS PickStatus, pt.CollectionCode, la.Compartment, la.PickupCode AS LockerCode, sh.ShipmentId, sh.Status AS ShipmentStatus, sh.Simulated
            FROM sales.[Order] o JOIN tenant.Store st ON st.StoreId = o.StoreId
            LEFT JOIN sales.DeliverySlot ds ON ds.SlotId = o.SlotId LEFT JOIN fulfil.PickTask pt ON pt.OrderId = o.OrderId
            LEFT JOIN sales.LockerAllocation la ON la.OrderId = o.OrderId AND la.ReleasedAt IS NULL LEFT JOIN fulfil.Shipment sh ON sh.OrderId = o.OrderId
            WHERE o.TenantId = @t AND o.OrderId = @orderId", new { t = ctx.TenantId, orderId }) ?? throw new NotFoundException("Order");
        var staff = ctx.Roles.Any(r => r.StartsWith("tenant.", StringComparison.Ordinal));
        if (!staff && (int)o.UserId != ctx.UserId) throw new DomainException("forbidden", "Not your order.", 403);
        var lines = await c.QueryAsync(@"SELECT ol.OrderLineId, ol.Gtin, p.Name, ol.Brand, ol.Qty, ol.UnitPrice, ol.LineTotal, s.Name AS Seller,
                (SELECT TOP 1 Url FROM catalog.ProductImage i WHERE i.Gtin = ol.Gtin ORDER BY SortOrder) AS ImageUrl,
                (SELECT COUNT(*) FROM reviews.Review r WHERE r.OrderLineId = ol.OrderLineId) AS Reviewed
            FROM sales.OrderLine ol JOIN catalog.Product p ON p.Gtin = ol.Gtin LEFT JOIN market.Seller s ON s.SellerId = ol.SellerId WHERE ol.OrderId = @orderId", new { orderId });
        var payments = await c.QueryAsync("SELECT PaymentId, Method, Amount, Currency, Status, DeclineReason, CreatedAt FROM sales.Payment WHERE OrderId = @orderId ORDER BY PaymentId", new { orderId });
        var timeline = await c.QueryAsync(@"SELECT At, Action AS Event, Actor FROM audit.AuditLog WHERE TenantId = @t AND Entity IN ('Order','PickTask') AND EntityId = @id
            UNION ALL SELECT e.At, CONCAT('shipment.', LOWER(e.Status)), ISNULL(e.Note, '') FROM fulfil.ShipmentEvent e JOIN fulfil.Shipment s ON s.ShipmentId = e.ShipmentId WHERE s.OrderId = @orderId
            ORDER BY At", new { t = ctx.TenantId, id = orderId.ToString(), orderId });
        return new { order = o, lines, payments, timeline, idempotentReplay };
    }

    private sealed class SlotRow { public int SlotId { get; set; } public int StoreId { get; set; } public decimal Fee { get; set; } }
    private sealed class LockerRow { public int StoreId { get; set; } public int Compartment { get; set; } }
    private sealed class PaymentRow { public long PaymentId { get; set; } public long OrderId { get; set; } public string Status { get; set; } = ""; public string? PspReference { get; set; } public int UserId { get; set; } }
    internal sealed class OrderHead { public string OrderNo { get; set; } = ""; public string Status { get; set; } = ""; public string DeliveryType { get; set; } = ""; public int StoreId { get; set; } public int? SlotId { get; set; } public int UserId { get; set; } public int PointsBurned { get; set; } }
}
