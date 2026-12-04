-- S14: sandbox operations. Deletes every tenant-owned row of one tenant, in dependency order, in one transaction.
-- Used by "Reset demo" (followed by the deterministic seeder) and by tenant deletion. Other tenants are untouched.
CREATE PROCEDURE ops.usp_PurgeTenant @TenantId int, @IncludeIdentity bit = 1
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF ISNULL(CAST(SESSION_CONTEXT(N'IsPlatform') AS bit), 0) = 0
        THROW 51040, 'ops.usp_PurgeTenant requires a platform session.', 1;
    EXEC sys.sp_set_session_context @key = N'SandboxPurge', @value = 1;
    BEGIN TRAN;
        DELETE media.Placement            WHERE TenantId = @TenantId;
        DELETE market.GroupBuyMember      WHERE TenantId = @TenantId;
        DELETE market.GroupBuy            WHERE TenantId = @TenantId;
        DELETE market.Offer               WHERE TenantId = @TenantId;
        DELETE market.Seller              WHERE TenantId = @TenantId;
        DELETE reviews.ElementScore       WHERE TenantId = @TenantId;
        DELETE reviews.Review             WHERE TenantId = @TenantId;
        DELETE sourcing.PurchaseOrder     WHERE TenantId = @TenantId;
        DELETE sourcing.Bid               WHERE TenantId = @TenantId;
        DELETE sourcing.Round             WHERE TenantId = @TenantId;
        DELETE sourcing.Request           WHERE TenantId = @TenantId;
        DELETE sourcing.Weighting         WHERE TenantId = @TenantId;
        DELETE pulse.VoteExclusion        WHERE TenantId = @TenantId;
        DELETE pulse.Vote                 WHERE TenantId = @TenantId;
        DELETE pulse.Threshold            WHERE TenantId = @TenantId;
        DELETE pulse.Campaign             WHERE TenantId = @TenantId;
        DELETE returns.Evidence           WHERE TenantId = @TenantId;
        DELETE returns.CaseLine           WHERE TenantId = @TenantId;
        DELETE returns.[Case]             WHERE TenantId = @TenantId;
        DELETE returns.Policy             WHERE TenantId = @TenantId;
        DELETE loyalty.Ledger             WHERE TenantId = @TenantId;
        DELETE loyalty.Account            WHERE TenantId = @TenantId;
        DELETE loyalty.[Rule]             WHERE TenantId = @TenantId;
        DELETE loyalty.Tier               WHERE TenantId = @TenantId;
        DELETE loyalty.Program            WHERE TenantId = @TenantId;
        DELETE fulfil.ShipmentEvent       WHERE TenantId = @TenantId;
        DELETE fulfil.Shipment            WHERE TenantId = @TenantId;
        DELETE fulfil.PickTask            WHERE TenantId = @TenantId;
        DELETE sales.LockerAllocation     WHERE TenantId = @TenantId;
        DELETE sales.Payment              WHERE TenantId = @TenantId;
        DELETE sales.OrderLine            WHERE TenantId = @TenantId;
        DELETE sales.[Order]              WHERE TenantId = @TenantId;
        DELETE sales.DeliverySlot         WHERE TenantId = @TenantId;
        DELETE sales.CartLine             WHERE TenantId = @TenantId;
        DELETE sales.Cart                 WHERE TenantId = @TenantId;
        DELETE tenant.StockLevel          WHERE TenantId = @TenantId;
        DELETE tenant.Price               WHERE TenantId = @TenantId;
        DELETE tenant.PriceList           WHERE TenantId = @TenantId;
        DELETE tenant.Listing             WHERE TenantId = @TenantId;
        DELETE tenant.Store               WHERE TenantId = @TenantId;
        DELETE insight.KpiDaily           WHERE TenantId = @TenantId;
        DELETE insight.RevenueStreamDaily WHERE TenantId = @TenantId;
        DELETE ops.DemoMessage            WHERE TenantId = @TenantId;
        DELETE config.TenantConfigVersion WHERE TenantId = @TenantId;
        IF @IncludeIdentity = 1
        BEGIN
            DELETE idn.OneTimeCode WHERE TenantId = @TenantId;
            DELETE ur FROM idn.UserRole ur JOIN idn.[User] u ON u.UserId = ur.UserId WHERE u.TenantId = @TenantId;
            DELETE idn.Passkey WHERE UserId IN (SELECT UserId FROM idn.[User] WHERE TenantId = @TenantId);
            DELETE idn.[User] WHERE TenantId = @TenantId;
        END;
    COMMIT;
    EXEC sys.sp_set_session_context @key = N'SandboxPurge', @value = 0;
END;
GO
