using System.Text.Json;
using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging;
using MyShop.Application.Modules;
using MyShop.Domain.Identity;
using MyShop.Domain.Loyalty;
using MyShop.Domain.Orders;
using MyShop.Domain.Pricing;

namespace MyShop.Infrastructure.Sandbox.Seed;

public sealed partial class DemoSeeder
{
    private sealed class TenantRow
    {
        public int TenantId { get; set; }
        public string Code { get; set; } = "";
        public string TemplateCode { get; set; } = "";
        public string Market { get; set; } = "";
        public string Currency { get; set; } = "";
        public string ClientName { get; set; } = "";
        public string PrimaryColour { get; set; } = "";
        public string? LogoPath { get; set; }
        public string Segments { get; set; } = "";
        public int SeedValue { get; set; }
        public DateTime AnchorDate { get; set; }
        public string DemoPassword { get; set; } = "";
    }

    private sealed record ListingRow(string Gtin, string Name, string Brand, int BrickCode, int ClassCode, int FamilyCode, decimal Price);
    private sealed record Shopper(int Index, string Email, string? Phone, string Name, int District, bool Verified, DateTime CreatedAt, string? Skin, string? Age, string? Persona)
    {
        public int UserId { get; set; }
    }
    private sealed class GenLine { public required ListingRow P; public int Qty; public decimal Unit; public int? SellerIdx; public long Id; }
    private sealed class GenOrder
    {
        public required string No; public required Shopper U; public DateTime At; public string Status = "Delivered"; public string Delivery = "Home";
        public int Store; public (int Day, int Slot)? Slot; public List<GenLine> Lines = []; public OrderTotals Totals = null!;
        public int Earned; public int Burned; public string Method = "Card"; public long Id; public bool InFlight; public string? PickStatus; public string? ShipStatus;
    }

    // Districts: 35 % / 35 % / 30 % of the synthetic shoppers (700 / 700 / 600 for 2,000).
    // Pulse plan (committed buyers after exclusions) → exactly five campaign × district combinations reach the 500 threshold.
    private static readonly int[][] PulsePlan =
    [
        [560, 530, 410], // C1 sunscreen      → D1, D2 cross
        [515, 498, 520], // C2 baby wipes     → D1, D3 cross; D2 stays at 498 because 20 device-burst votes are excluded
        [505, 300, 200], // C3 protein bar    → D1 crosses
        [150, 120, 90],  // C4 brand concept  → none (brand-funded, live)
    ];

    public async Task SeedTenantAsync(int tenantId, CancellationToken ct = default)
    {
        await EnsureGlobalAsync(ct);
        var sw = System.Diagnostics.Stopwatch.StartNew();
        await using var conn = await db.OpenPlatformAsync(ct);
        var c = (SqlConnection)conn;
        var t = await c.QuerySingleAsync<TenantRow>(@"SELECT t.TenantId, t.Code, t.TemplateCode, t.Market, t.Currency, d.ClientName, d.PrimaryColour, d.LogoPath, d.Segments,
                d.SeedValue, CAST(d.AnchorDate AS datetime2) AS AnchorDate, d.DemoPassword
            FROM platform.Tenant t JOIN ops.DemoClient d ON d.TenantId = t.TenantId WHERE t.TenantId = @tenantId", new { tenantId });
        var tpl = SeedReference.Templates.FirstOrDefault(x => x.Code == t.TemplateCode) ?? SeedReference.Templates.FirstOrDefault(x => x.Country == t.Market) ?? SeedReference.Templates[0];
        var city = SeedReference.Cities.TryGetValue(t.Market, out var cty) ? cty : SeedReference.Cities[tpl.Country];
        var families = t.Segments.Split(',', StringSplitOptions.RemoveEmptyEntries).Select(int.Parse).ToArray();
        var cfg = ConfigFor(tpl, t.ClientName, t.PrimaryColour, t.LogoPath, families);
        var rng = new Random(t.SeedValue);
        var anchor = DateTime.SpecifyKind(t.AnchorDate.Date, DateTimeKind.Utc);
        var cur = t.Currency;
        var last = t.Code.Split('-', StringSplitOptions.RemoveEmptyEntries).Last();
        var prefix = last[..Math.Min(4, last.Length)].ToUpperInvariant();

        await using var tx = (SqlTransaction)await c.BeginTransactionAsync(ct);
        object P(object o) => o;

        // 1. Configuration v1 (published).
        await c.ExecuteAsync(@"INSERT config.TenantConfigVersion(TenantId, Version, Status, Json, Comment, CreatedBy, CreatedAt, PublishedBy, PublishedAt)
            VALUES (@tenantId, 1, 'Published', @json, N'Seeded from template', 'seed', @anchor, 'seed', @anchor)", P(new { tenantId, json = cfg.ToJson(), anchor }), tx);

        // 2. Stores: two shops and a locker bank, one per district.
        var storeIds = new int[3];
        for (var i = 0; i < 3; i++)
        {
            var (district, lat, lon) = city.Districts[i];
            var type = i == 2 ? "LockerBank" : "Shop";
            storeIds[i] = await c.ExecuteScalarAsync<int>(@"INSERT tenant.Store(TenantId, Code, Name, Type, District, Address, Latitude, Longitude, OpeningHours, LockerCompartments)
                OUTPUT inserted.StoreId VALUES (@tenantId, @code, @name, @type, @district, @address, @lat, @lon, @hours, @lockers)",
                new { tenantId, code = $"S{i + 1}", name = i == 2 ? $"{district} lockers" : $"{t.ClientName} {district}", type, district,
                      address = $"Sandbox address, {district}, {city.Name}", lat, lon, hours = i == 2 ? "24/7" : "Mon-Sat 09:00-20:00", lockers = i == 2 ? (int?)24 : null }, tx);
        }
        var priceListId = await c.ExecuteScalarAsync<int>("INSERT tenant.PriceList(TenantId, Name, Channel, Currency) OUTPUT inserted.PriceListId VALUES (@tenantId, N'Online', 'Online', @cur)", new { tenantId, cur }, tx);

        // 3. Listings, prices and stock: every catalogue product in the tenant's families that the market rules allow.
        var listings = (await c.QueryAsync<(string Gtin, string Name, string Brand, int BrickCode, int ClassCode, int FamilyCode, decimal ReferencePrice)>(@"
            SELECT p.Gtin, p.Name, p.Brand, p.BrickCode, b.ClassCode, cl.FamilyCode, p.ReferencePrice FROM catalog.Product p
            JOIN catalog.GpcBrick b ON b.BrickCode = p.BrickCode JOIN catalog.GpcClass cl ON cl.ClassCode = b.ClassCode
            JOIN catalog.fn_VisibleInMarket(@m) v ON v.Gtin = p.Gtin
            WHERE cl.FamilyCode IN @families ORDER BY p.Gtin", new { m = t.Market, families }, tx))
            .Select(x => new ListingRow(x.Gtin, x.Name, x.Brand, x.BrickCode, x.ClassCode, x.FamilyCode, ReferencePricing.ShelfPrice(x.ReferencePrice, cur, tpl.Multiplier))).ToList();
        var listedAt = anchor.AddDays(-120);
        var bl = new Bulk("tenant.Listing", ("TenantId", typeof(int)), ("Gtin", typeof(string)), ("Status", typeof(string)), ("ListedAt", typeof(DateTime)), ("ListedBy", typeof(string)));
        var bp = new Bulk("tenant.Price", ("TenantId", typeof(int)), ("PriceListId", typeof(int)), ("Gtin", typeof(string)), ("Amount", typeof(decimal)), ("Currency", typeof(string)),
            ("ValidFrom", typeof(DateTime)), ("ChangedBy", typeof(string)));
        var bs = new Bulk("tenant.StockLevel", ("TenantId", typeof(int)), ("StoreId", typeof(int)), ("Gtin", typeof(string)), ("OnHand", typeof(int)), ("Reserved", typeof(int)));
        foreach (var l in listings)
        {
            bl.Add(tenantId, l.Gtin, "Active", listedAt, "seed");
            bp.Add(tenantId, priceListId, l.Gtin, l.Price, cur, listedAt, "seed");
            for (var s = 0; s < 2; s++) bs.Add(tenantId, storeIds[s], l.Gtin, rng.NextDouble() < 0.05 ? 0 : rng.Next(4, 80), 0);
        }
        await bl.WriteAsync(c, tx, ct); await bp.WriteAsync(c, tx, ct); await bs.WriteAsync(c, tx, ct);
        var byBrick = listings.GroupBy(l => l.BrickCode).ToDictionary(g => g.Key, g => g.ToList());
        var byFamily = listings.GroupBy(l => l.FamilyCode).ToDictionary(g => g.Key, g => g.ToList());

        // 4. People: 15 tenant personas (platform personas are global, guest is anonymous) + synthetic shoppers.
        var staffHash = Passwords.Hash(t.DemoPassword);
        var partnerIds = (await c.QueryAsync<(string Code, int PartnerId)>("SELECT Code, PartnerId FROM sourcing.Partner", transaction: tx)).ToDictionary(x => x.Code, x => x.PartnerId);
        var supplierPartner = tpl.Country switch { "DE" => "SUP-ALPENA", "US" => "SUP-LAKESIDE", "IN" => "SUP-SAFFRON", _ => "SUP-NORTHWIND" };
        var personaUsers = new Dictionary<string, int>();
        var phoneBase = 10_000_000 + tenantId * 100_000;
        foreach (var p in Personas.All.Where(p => !p.IsPlatform && p.Code != "guest"))
        {
            var shopper = p.IsShopper;
            int? partner = p.Code switch
            {
                "supplier" => partnerIds[supplierPartner], "brand" or "advisor" => partnerIds["BRD-SOLENNE"], "rider" => partnerIds["CUR-SWIFT"], _ => null,
            };
            var district = p.Code switch { "parent" => city.Districts[1].District, "reviewer" => city.Districts[2].District, _ => city.Districts[0].District };
            var traits = p.Code is "everyday" or "loyal" or "reviewer";
            var id = await c.ExecuteScalarAsync<int>(@"INSERT idn.[User](TenantId, PersonaCode, DisplayName, Email, Phone, PasswordHash, IsVerified, IsSynthetic, District, SkinType, AgeBand, TraitsConsent, PartnerId, CreatedAt)
                OUTPUT inserted.UserId VALUES (@tenantId, @code, @name, @email, @phone, @hash, 1, 1, @district, @skin, @age, @traits, @partner, @created)",
                new { tenantId, code = p.Code, name = PersonaName(p, city), email = $"{p.Code}@{t.Code}.myshop.test", phone = shopper ? $"+999{phoneBase + personaUsers.Count:D8}" : null,
                      hash = shopper ? null : staffHash, district, skin = traits ? (p.Code == "reviewer" ? "Sensitive" : "Combination") : null, age = traits ? "25-34" : null, traits,
                      partner, created = anchor.AddDays(-400) }, tx);
            await c.ExecuteAsync("INSERT idn.UserRole(UserId, RoleCode) VALUES (@id, @role)", new { id, role = p.Role }, tx);
            personaUsers[p.Code] = id;
        }

        var shopperCount = Math.Max(2000, options.SyntheticShoppers);
        var dSize = new[] { (int)(shopperCount * 0.35), (int)(shopperCount * 0.35), 0 };
        dSize[2] = shopperCount - dSize[0] - dSize[1];
        string[] skins = ["Dry", "Oily", "Combination", "Normal", "Sensitive"]; string[] ages = ["18-24", "25-34", "35-44", "45-54", "55+"];
        var shoppers = new List<Shopper>(shopperCount);
        var bu = new Bulk("idn.[User]", ("TenantId", typeof(int)), ("DisplayName", typeof(string)), ("Email", typeof(string)), ("Phone", typeof(string)), ("IsVerified", typeof(bool)),
            ("IsSynthetic", typeof(bool)), ("District", typeof(string)), ("SkinType", typeof(string)), ("AgeBand", typeof(string)), ("TraitsConsent", typeof(bool)), ("CreatedAt", typeof(DateTime)));
        for (var i = 0; i < shopperCount; i++)
        {
            var d = i < dSize[0] ? 0 : i < dSize[0] + dSize[1] ? 1 : 2;
            var consent = rng.NextDouble() < 0.6;
            // The last 10 shoppers of D3 are brand-new accounts (created three hours before the anchor) — the NEW_ACCOUNT exclusion demo.
            var isNew = i >= shopperCount - 10;
            var s = new Shopper(i, $"shopper{i + 1:D4}@{t.Code}.example.com", rng.NextDouble() < 0.4 ? $"+999{phoneBase + 1000 + i:D8}" : null,
                $"{city.FirstNames[rng.Next(city.FirstNames.Length)]} {city.LastNames[rng.Next(city.LastNames.Length)][0]}.", d,
                isNew || rng.NextDouble() > 0.02, isNew ? anchor.AddHours(-3) : anchor.AddDays(-rng.Next(95, 700)).AddMinutes(rng.Next(1440)),
                consent ? skins[rng.Next(skins.Length)] : null, consent ? ages[rng.Next(ages.Length)] : null, null);
            shoppers.Add(s);
            bu.Add(tenantId, s.Name, s.Email, s.Phone, s.Verified, true, city.Districts[d].District, s.Skin, s.Age, consent, s.CreatedAt);
        }
        await bu.WriteAsync(c, tx, ct);
        var ids = (await c.QueryAsync<(string Email, int UserId)>("SELECT Email, UserId FROM idn.[User] WHERE TenantId = @tenantId AND PersonaCode IS NULL", new { tenantId }, tx)).ToDictionary(x => x.Email, x => x.UserId);
        var br = new Bulk("idn.UserRole", ("UserId", typeof(int)), ("RoleCode", typeof(string)));
        foreach (var s in shoppers) { s.UserId = ids[s.Email]; br.Add(s.UserId, "shopper"); }
        await br.WriteAsync(c, tx, ct);
        var personaShoppers = new[] { "everyday", "loyal", "parent", "reviewer" }
            .Select(code => new Shopper(-1, $"{code}@{t.Code}.myshop.test", null, code, code == "parent" ? 1 : code == "reviewer" ? 2 : 0, true, anchor.AddDays(-400),
                code is "everyday" or "loyal" ? "Combination" : code == "reviewer" ? "Sensitive" : null, code is "parent" ? null : "25-34", code) { UserId = personaUsers[code] })
            .ToDictionary(s => s.Persona!);

        // 5. Loyalty programme, tiers and rules (base earn, brand-funded bonus, a draft rule for the publish demo).
        var programId = await c.ExecuteScalarAsync<int>("INSERT loyalty.Program(TenantId, Name, PointValue, ExpiryMonths) OUTPUT inserted.ProgramId VALUES (@tenantId, @n, @v, 12)",
            new { tenantId, n = tpl.LoyaltyName, v = tpl.PointValue }, tx);
        var tiers = new List<Tier> { new("MEMBER", "Member", 0, 1m), new("SILVER", "Silver", 1000, 1.25m), new("GOLD", "Gold", 3000, 1.5m) };
        foreach (var tr in tiers)
            await c.ExecuteAsync("INSERT loyalty.Tier(TenantId, ProgramId, Code, Name, MinPoints, Multiplier) VALUES (@tenantId, @programId, @Code, @Name, @MinPoints, @Multiplier)",
                new { tenantId, programId, tr.Code, tr.Name, tr.MinPoints, tr.Multiplier }, tx);
        var ruleFrom = anchor.AddDays(-365); var ruleTo = anchor.AddDays(365);
        async Task<LoyaltyRule> Rule(string name, string cond, decimal rate, string funded, string? brand, string status, DateTime from, DateTime to)
        {
            var id = await c.ExecuteScalarAsync<int>(@"INSERT loyalty.[Rule](TenantId, ProgramId, Name, ConditionJson, EarnRate, Multiplier, FundedBy, FundingBrand, ValidFrom, ValidTo, Status)
                OUTPUT inserted.RuleId VALUES (@tenantId, @programId, @name, @cond, @rate, 1, @funded, @brand, @from, @to, @status)", new { tenantId, programId, name, cond, rate, funded, brand, from, to, status }, tx);
            return new LoyaltyRule(id, name, RuleCondition.Parse(cond), rate, 1, funded, brand, from, to);
        }
        var baseRule = await Rule("Base earn", "{}", tpl.PointsPerUnit, "Tenant", null, "Published", ruleFrom, ruleTo);
        var brandRule = await Rule("Solenne double points", "{\"brand\":\"Solenne\"}", tpl.PointsPerUnit, "Brand", "Solenne", "Published", anchor.AddDays(-60), anchor.AddDays(30));
        await Rule("Sun care summer boost (draft)", "{\"bricks\":[91010301]}", tpl.PointsPerUnit * 2, "Tenant", null, "Draft", anchor, anchor.AddDays(60));
        var rules = new[] { baseRule, brandRule };

        // 6. Marketplace sellers and offers.
        var sellerIds = new List<(int Id, decimal TakeRate, bool House)>();
        foreach (var (name, rating, take, house, store) in new[] { (t.ClientName, 4.7m, 0m, true, 0), ($"{city.Name} Beauty Corner", 4.4m, 0.12m, false, 1), ("Green Basket Wellness", 4.1m, 0.15m, false, -1), ("Nordic Pharma Outlet", 3.9m, 0.10m, false, -1) })
            sellerIds.Add((await c.ExecuteScalarAsync<int>("INSERT market.Seller(TenantId, Name, Rating, PickupStoreId, TakeRate, IsHouse) OUTPUT inserted.SellerId VALUES (@tenantId, @name, @rating, @store, @take, @house)",
                new { tenantId, name, rating, store = store >= 0 ? (int?)storeIds[store] : null, take, house }, tx), take, house));
        var offerGtins = listings.Where((_, i) => i % 9 == 0).Take(220).ToList();
        var bo = new Bulk("market.Offer", ("TenantId", typeof(int)), ("SellerId", typeof(int)), ("Gtin", typeof(string)), ("Price", typeof(decimal)), ("Currency", typeof(string)),
            ("DeliveryDays", typeof(int)), ("Stock", typeof(int)));
        var offersBySeller = new Dictionary<string, int>();
        foreach (var l in offerGtins)
        {
            var sIdx = 1 + rng.Next(3);
            offersBySeller[l.Gtin] = sIdx;
            bo.Add(tenantId, sellerIds[sIdx].Id, l.Gtin, Money.Round(l.Price * (decimal)(0.88 + rng.NextDouble() * 0.2), cur), cur, rng.Next(1, 6), rng.Next(5, 60));
        }
        await bo.WriteAsync(c, tx, ct);

        // 7. Ninety days of order history + today's in-flight queue.
        var orders = new List<GenOrder>();
        var orderSerial = 10000;
        var payments = tpl.Payments.Where(p => p != "Points").ToArray();
        var balances = new Dictionary<int, (int Balance, int Lifetime)>();
        string NextNo(DateTime at) => $"{prefix}-{at:yyMMdd}-{++orderSerial}";
        var preferredBricks = listings.Select(l => l.BrickCode).Distinct().OrderBy(b => b).ToList();
        GenOrder MakeOrder(Shopper u, DateTime at, List<ListingRow> favourites)
        {
            var o = new GenOrder { No = NextNo(at), U = u, At = at };
            var lines = rng.Next(1, 5);
            for (var k = 0; k < lines; k++)
            {
                var p = favourites.Count > 0 && rng.NextDouble() < 0.6 ? favourites[rng.Next(favourites.Count)] : listings[rng.Next(listings.Count)];
                if (o.Lines.Any(x => x.P.Gtin == p.Gtin)) continue;
                int? seller = offersBySeller.TryGetValue(p.Gtin, out var sIdx) && rng.NextDouble() < 0.5 ? sIdx : null;
                o.Lines.Add(new GenLine { P = p, Qty = p.BrickCode is 91060101 or 91060102 or 92010102 ? rng.Next(1, 4) : rng.NextDouble() < 0.85 ? 1 : 2, Unit = p.Price, SellerIdx = seller });
            }
            var r = rng.NextDouble();
            o.Delivery = r < 0.55 ? "Home" : r < 0.85 || !tpl.Lockers ? "ClickCollect" : "Locker";
            o.Store = o.Delivery == "ClickCollect" ? (u.District == 1 ? 1 : 0) : o.Delivery == "Locker" ? 2 : 0;
            o.Method = payments[rng.Next(payments.Length)];
            if (o.Method == "PayAtPickup" && o.Delivery == "Home") o.Method = "Card";
            if (o.Method == "COD" && o.Delivery != "Home") o.Method = "Card";
            return o;
        }
        void Finish(GenOrder o, bool allowBurn)
        {
            var subtotal = o.Lines.Sum(l => l.Qty * l.Unit);
            var fee = o.Delivery == "Home" && subtotal < tpl.FreeAbove ? tpl.HomeFee : 0m;
            var bal = balances.GetValueOrDefault(o.U.UserId);
            if (allowBurn && bal.Balance > 300 && rng.NextDouble() < 0.12)
                o.Burned = Math.Min(LoyaltyEngine.MaxBurn(bal.Balance, subtotal, tpl.PointValue), 100 * rng.Next(2, 6));
            o.Totals = OrderCalculator.Compute(o.Lines.Select(l => new CartLineInput(l.P.Gtin, l.Qty, l.Unit)).ToList(), fee, o.Burned * tpl.PointValue, tpl.TaxRate, cur);
            o.Burned = o.Totals.Discount == 0 ? 0 : o.Burned;
        }
        // Synthetic shoppers: 62 % active, 1-6 orders each across the 90 days, favouring a few products (so reorder predictions make sense).
        foreach (var u in shoppers.Where(s => s.CreatedAt < anchor.AddDays(-1)))
        {
            if (rng.NextDouble() > 0.62) continue;
            var favBricks = Enumerable.Range(0, 3).Select(_ => preferredBricks[rng.Next(preferredBricks.Count)]).Distinct().ToList();
            var fav = favBricks.SelectMany(b => byBrick[b].Skip(rng.Next(Math.Max(1, byBrick[b].Count - 2))).Take(2)).ToList();
            var n = 1 + (int)Math.Floor(-Math.Log(1 - rng.NextDouble()) * 1.6);
            for (var k = 0; k < Math.Min(n, 6); k++)
                orders.Add(MakeOrder(u, anchor.AddDays(-rng.Next(2, 91)).AddMinutes(rng.Next(7 * 60, 21 * 60)), fav));
        }
        // Persona histories.
        List<ListingRow> Pick(params int[] bricks) => bricks.Where(byBrick.ContainsKey).SelectMany(b => byBrick[b].Take(2)).ToList();
        var everydayFav = Pick(91030101, 91020101, 91040201, 91010101, 91040101);
        if (everydayFav.Count == 0) everydayFav = listings.Take(4).ToList();
        foreach (var daysAgo in new[] { 84, 55, 26, 22 })
        {
            var o = MakeOrder(personaShoppers["everyday"], anchor.AddDays(-daysAgo).AddHours(18), []);
            o.Lines = everydayFav.Take(3).Select(p => new GenLine { P = p, Qty = 1, Unit = p.Price }).ToList();
            orders.Add(o);
        }
        var loyalFav = Pick(91010103, 91010101, 91010301, 91050103, 91050201);
        if (loyalFav.Count == 0) loyalFav = listings.Take(6).ToList();
        var solenne = listings.Where(l => l.Brand == "Solenne").Take(3).ToList();
        for (var k = 0; k < 14; k++)
        {
            var o = MakeOrder(personaShoppers["loyal"], anchor.AddDays(-88 + k * 6).AddHours(12), loyalFav);
            if (solenne.Count > 0 && k % 2 == 0) o.Lines.Add(new GenLine { P = solenne[k / 2 % solenne.Count], Qty = 1, Unit = solenne[k / 2 % solenne.Count].Price });
            orders.Add(o);
        }
        var parentFav = Pick(91060101, 91060102, 91060201);
        if (parentFav.Count == 0) parentFav = Pick(91010201, 91040101);
        foreach (var daysAgo in new[] { 40, 28, 15, 6 })
        {
            var o = MakeOrder(personaShoppers["parent"], anchor.AddDays(-daysAgo).AddHours(9), []);
            o.Lines = parentFav.Take(3).Select(p => new GenLine { P = p, Qty = 2, Unit = p.Price }).ToList();
            o.Delivery = "Home"; o.Store = 0;
            if (o.Method is "PayAtPickup") o.Method = "Card";
            orders.Add(o);
        }
        for (var k = 0; k < 6; k++)
            orders.Add(MakeOrder(personaShoppers["reviewer"], anchor.AddDays(-80 + k * 12).AddHours(20), []));
        orders.RemoveAll(o => o.Lines.Count == 0);

        // Chronological pass: statuses, points earned / burned, tiers.
        orders.Sort((a, b) => a.At.CompareTo(b.At));
        foreach (var o in orders)
        {
            if (o.Method == "COD" && o.Delivery != "Home") o.Method = "Card";
            o.Status = rng.NextDouble() < 0.03 ? "Cancelled" : o.Delivery == "Home" ? "Delivered" : "Collected";
            Finish(o, o.Status != "Cancelled");
            if (o.Status == "Cancelled") continue;
            var bal = balances.GetValueOrDefault(o.U.UserId);
            var tier = LoyaltyEngine.TierFor(bal.Lifetime, tiers);
            var eval = new EvalOrder(o.At, storeIds[o.Store], "Online", o.Lines.Select(l => new EvalLine(l.P.Gtin, l.P.Brand, l.P.BrickCode, l.P.FamilyCode, l.Qty * l.Unit)).ToList());
            o.Earned = LoyaltyEngine.Evaluate(eval, rules, tier).Sum(e => e.Points);
            balances[o.U.UserId] = (bal.Balance + o.Earned - o.Burned, bal.Lifetime + o.Earned);
        }

        // Today's in-flight queue (manual: UpdatedBy = 'seed', so the pick simulator leaves it for the staff personas).
        var queue = new (string Delivery, string Order, string? Pick, string? Ship)[]
        {
            ("Home", "Paid", "Open", null), ("ClickCollect", "Paid", "Open", null), ("Locker", "Paid", "Open", null),
            ("Home", "Picking", "Picked", null), ("ClickCollect", "Ready", "Ready", null), ("Locker", "Ready", "Ready", null),
            ("Home", "Shipped", "HandedOver", "Assigned"), ("Home", "Shipped", "HandedOver", "PickedUp"),
        };
        var queueShoppers = shoppers.Where(s => s.Verified && s.CreatedAt < anchor.AddDays(-30)).Take(queue.Length).ToList();
        for (var k = 0; k < queue.Length; k++)
        {
            var (delivery, status, pick, ship) = queue[k];
            var o = MakeOrder(queueShoppers[k], anchor.AddHours(-6 + k * 0.5), []);
            o.Delivery = delivery; o.Store = delivery == "Locker" ? 2 : delivery == "ClickCollect" && k == 4 ? 1 : 0; o.Status = status;
            o.InFlight = true; o.PickStatus = pick; o.ShipStatus = ship;
            if (o.Method is "COD" && delivery != "Home") o.Method = "Card";
            if (o.Method is "PayAtPickup" && delivery == "Home") o.Method = "Card";
            o.Lines.ForEach(l => l.SellerIdx = null);
            Finish(o, false);
            orders.Add(o);
        }

        // Delivery slots: past slots that history references, and the next seven days for checkout.
        var slotKeys = new HashSet<(int Day, int Slot)>();
        foreach (var o in orders.Where(o => o.Delivery == "Home"))
        {
            var day = (int)Math.Floor((o.At.Date - anchor).TotalDays);
            o.Slot = (day + 1, o.At.Hour < 14 ? 2 : 0);
            slotKeys.Add(o.Slot.Value);
        }
        for (var d = 0; d < 7; d++) for (var s = 0; s < 4; s++) slotKeys.Add((d, s));
        var booked = orders.Where(o => o.Slot is not null).GroupBy(o => o.Slot!.Value).ToDictionary(g => g.Key, g => g.Count());
        var bsl = new Bulk("sales.DeliverySlot", ("TenantId", typeof(int)), ("StoreId", typeof(int)), ("StartsAt", typeof(DateTime)), ("EndsAt", typeof(DateTime)), ("Capacity", typeof(int)),
            ("Booked", typeof(int)), ("Fee", typeof(decimal)));
        foreach (var k in slotKeys.OrderBy(k => k.Day).ThenBy(k => k.Slot))
        {
            var start = anchor.AddDays(k.Day).AddHours(9 + 3 * k.Slot);
            var b = booked.GetValueOrDefault(k);
            bsl.Add(tenantId, storeIds[0], start, start.AddHours(3), Math.Max(cfg.Delivery.SlotCapacity, b), b, tpl.HomeFee);
        }
        await bsl.WriteAsync(c, tx, ct);
        var slotIds = (await c.QueryAsync<(DateTime StartsAt, int SlotId)>("SELECT StartsAt, SlotId FROM sales.DeliverySlot WHERE TenantId = @tenantId", new { tenantId }, tx))
            .ToDictionary(x => x.StartsAt, x => x.SlotId);

        var bord = new Bulk("sales.[Order]", ("TenantId", typeof(int)), ("OrderNo", typeof(string)), ("UserId", typeof(int)), ("Status", typeof(string)), ("DeliveryType", typeof(string)),
            ("StoreId", typeof(int)), ("SlotId", typeof(int)), ("District", typeof(string)), ("Subtotal", typeof(decimal)), ("Discount", typeof(decimal)), ("DeliveryFee", typeof(decimal)),
            ("Tax", typeof(decimal)), ("Total", typeof(decimal)), ("Currency", typeof(string)), ("PointsEarned", typeof(int)), ("PointsBurned", typeof(int)), ("IdempotencyKey", typeof(string)),
            ("PlacedAt", typeof(DateTime)), ("UpdatedAt", typeof(DateTime)));
        foreach (var o in orders)
        {
            int? slotId = o.Slot is { } sk ? slotIds[anchor.AddDays(sk.Day).AddHours(9 + 3 * sk.Slot)] : null;
            bord.Add(tenantId, o.No, o.U.UserId, o.Status, o.Delivery, storeIds[o.Store], slotId, city.Districts[o.U.District].District, o.Totals.Subtotal, o.Totals.Discount,
                o.Totals.DeliveryFee, o.Totals.Tax, o.Totals.Total, cur, o.Earned, o.Burned, $"seed-{o.No}", o.At, o.InFlight ? o.At : o.At.AddDays(1));
        }
        await bord.WriteAsync(c, tx, ct);
        var orderIds = (await c.QueryAsync<(string OrderNo, long OrderId)>("SELECT OrderNo, OrderId FROM sales.[Order] WHERE TenantId = @tenantId", new { tenantId }, tx)).ToDictionary(x => x.OrderNo, x => x.OrderId);
        var bol = new Bulk("sales.OrderLine", ("TenantId", typeof(int)), ("OrderId", typeof(long)), ("Gtin", typeof(string)), ("Brand", typeof(string)), ("BrickCode", typeof(int)), ("Qty", typeof(int)),
            ("UnitPrice", typeof(decimal)), ("LineTotal", typeof(decimal)), ("TaxRate", typeof(decimal)), ("SellerId", typeof(int)), ("TakeRate", typeof(decimal)));
        var bpay = new Bulk("sales.Payment", ("TenantId", typeof(int)), ("OrderId", typeof(long)), ("Method", typeof(string)), ("Amount", typeof(decimal)), ("Currency", typeof(string)),
            ("Status", typeof(string)), ("PspToken", typeof(string)), ("PspReference", typeof(string)), ("CreatedAt", typeof(DateTime)), ("UpdatedAt", typeof(DateTime)));
        foreach (var o in orders)
        {
            o.Id = orderIds[o.No];
            foreach (var l in o.Lines)
            {
                var s = l.SellerIdx is int si ? sellerIds[si] : default;
                bol.Add(tenantId, o.Id, l.P.Gtin, l.P.Brand, l.P.BrickCode, l.Qty, l.Unit, l.Qty * l.Unit, tpl.TaxRate, l.SellerIdx is null ? null : s.Id, l.SellerIdx is null ? null : s.TakeRate);
            }
            var payStatus = o.Status == "Cancelled" ? "Released" : o.Method is "COD" or "PayAtPickup" && o.InFlight ? "Pending" : "Captured";
            bpay.Add(tenantId, o.Id, o.Method, o.Totals.Total, cur, payStatus, o.Method == "Card" ? $"tok_seed_{o.No.ToLowerInvariant()}" : null, $"psp_seed_{o.No.ToLowerInvariant()}", o.At, o.At);
        }
        await bol.WriteAsync(c, tx, ct); await bpay.WriteAsync(c, tx, ct);
        var lineIds = (await c.QueryAsync<(long OrderId, string Gtin, long OrderLineId)>("SELECT OrderId, Gtin, OrderLineId FROM sales.OrderLine WHERE TenantId = @tenantId", new { tenantId }, tx))
            .ToDictionary(x => (x.OrderId, x.Gtin), x => x.OrderLineId);
        foreach (var o in orders) foreach (var l in o.Lines) l.Id = lineIds[(o.Id, l.P.Gtin)];

        // In-flight fulfilment rows.
        var compartment = 0;
        foreach (var o in orders.Where(o => o.InFlight))
        {
            var code = (100000 + rng.Next(900000)).ToString();
            await c.ExecuteAsync("INSERT fulfil.PickTask(TenantId, OrderId, StoreId, Status, CollectionCode, UpdatedAt, UpdatedBy) VALUES (@tenantId, @Id, @store, @PickStatus, @cc, @At, 'seed')",
                new { tenantId, o.Id, store = storeIds[o.Store == 2 ? 0 : o.Store], o.PickStatus, cc = o.PickStatus == "Ready" && o.Delivery == "ClickCollect" ? code : null, o.At }, tx);
            if (o.Delivery == "Locker")
                await c.ExecuteAsync("INSERT sales.LockerAllocation(TenantId, StoreId, Compartment, OrderId, PickupCode, AllocatedAt) VALUES (@tenantId, @s, @comp, @Id, @code, @At)",
                    new { tenantId, s = storeIds[2], comp = ++compartment, o.Id, code, o.At }, tx);
            if (o.ShipStatus is not null)
            {
                var sid = await c.ExecuteScalarAsync<long>(@"INSERT fulfil.Shipment(TenantId, OrderId, RiderUserId, Status, Simulated, CreatedAt, UpdatedAt) OUTPUT inserted.ShipmentId
                    VALUES (@tenantId, @Id, @rider, @ShipStatus, 0, @At, @At)", new { tenantId, o.Id, rider = personaUsers["rider"], o.ShipStatus, o.At }, tx);
                foreach (var st in o.ShipStatus == "Assigned" ? new[] { "Created", "Assigned" } : ["Created", "Assigned", "PickedUp"])
                    await c.ExecuteAsync("INSERT fulfil.ShipmentEvent(TenantId, ShipmentId, Status, At, Note) VALUES (@tenantId, @sid, @st, @At, N'Seeded')", new { tenantId, sid, st, o.At }, tx);
            }
        }

        // Loyalty accounts and ledger (earn, bonus, burn) computed by the same engine the API uses.
        var accountUsers = orders.Where(o => o.Status != "Cancelled").Select(o => o.U.UserId).Distinct().OrderBy(x => x).ToList();
        var ba = new Bulk("loyalty.Account", ("TenantId", typeof(int)), ("UserId", typeof(int)), ("TierCode", typeof(string)), ("CreatedAt", typeof(DateTime)));
        // Points carried over from a previous programme give a realistic tier mix (~10 % Silver, ~3 % Gold).
        var carried = new Dictionary<int, int> { [personaUsers["loyal"]] = 3200 };
        foreach (var uid in accountUsers.Where(u => u != personaUsers["loyal"]))
        {
            var r = rng.NextDouble();
            if (r < 0.03) carried[uid] = rng.Next(3000, 5200);
            else if (r < 0.13) carried[uid] = rng.Next(1000, 2900);
        }
        foreach (var uid in accountUsers)
        {
            var lifetime = balances.GetValueOrDefault(uid).Lifetime + carried.GetValueOrDefault(uid);
            ba.Add(tenantId, uid, LoyaltyEngine.TierFor(lifetime, tiers).Code, anchor.AddDays(-120));
        }
        await ba.WriteAsync(c, tx, ct);
        var accounts = (await c.QueryAsync<(int UserId, int AccountId)>("SELECT UserId, AccountId FROM loyalty.Account WHERE TenantId = @tenantId", new { tenantId }, tx)).ToDictionary(x => x.UserId, x => x.AccountId);
        var bled = new Bulk("loyalty.Ledger", ("TenantId", typeof(int)), ("AccountId", typeof(int)), ("At", typeof(DateTime)), ("Type", typeof(string)), ("Points", typeof(int)), ("OrderId", typeof(long)),
            ("RuleId", typeof(int)), ("FundedBy", typeof(string)), ("FundingBrand", typeof(string)), ("ExpiresAt", typeof(DateTime)), ("Note", typeof(string)));
        foreach (var (uid, pts) in carried.OrderBy(x => x.Key))
            bled.Add(tenantId, accounts[uid], anchor.AddDays(-100), "Bonus", pts, null, null, "Tenant", null, anchor.AddDays(265), "Points carried over from the previous programme");
        var replay = new Dictionary<int, int>();
        foreach (var o in orders.Where(o => o.Status != "Cancelled" && !o.InFlight))
        {
            var acc = accounts[o.U.UserId];
            if (o.Burned > 0) bled.Add(tenantId, acc, o.At, "Burn", -o.Burned, o.Id, null, null, null, null, $"Redeemed on {o.No}");
            var tier = LoyaltyEngine.TierFor(replay.GetValueOrDefault(o.U.UserId), tiers);
            var eval = new EvalOrder(o.At, storeIds[o.Store], "Online", o.Lines.Select(l => new EvalLine(l.P.Gtin, l.P.Brand, l.P.BrickCode, l.P.FamilyCode, l.Qty * l.Unit)).ToList());
            foreach (var e in LoyaltyEngine.Evaluate(eval, rules, tier))
            {
                bled.Add(tenantId, acc, o.At, e.Type, e.Points, o.Id, e.RuleId, e.FundedBy, e.FundingBrand, o.At.AddMonths(12), e.Note);
                replay[o.U.UserId] = replay.GetValueOrDefault(o.U.UserId) + e.Points;
            }
        }
        await bled.WriteAsync(c, tx, ct);

        // 8. Returns: policy + a handful of decided cases.
        var euMarket = t.Market is "FR" or "DE";
        await c.ExecuteAsync(@"INSERT returns.Policy(TenantId, Name, UnopenedWindowDays, OpenedHygieneReturnable, FaultyReplacementFirst, TransitDamageInstantReplace, PointsBonusPct)
            VALUES (@tenantId, N'Standard returns', @days, 0, 1, 1, 10)", new { tenantId, days = euMarket ? 30 : 15 }, tx);
        var returnable = orders.Where(o => !o.InFlight && o.Status is "Delivered" or "Collected" && o.At > anchor.AddDays(-25) && o.U.Persona is null).Take(6).ToList();
        string[] reasons = ["Unopened", "Faulty", "TransitDamage", "OpenedHygiene", "ChangedMind", "Unopened"];
        for (var k = 0; k < returnable.Count; k++)
        {
            var o = returnable[k]; var line = o.Lines[0]; var reason = reasons[k];
            var (outcome, status, refund, bonus, note) = reason switch
            {
                "Unopened" when k == 5 => ("Points", "Completed", 0m, (int)Math.Floor(line.Unit * 1.1m / tpl.PointValue), "Shopper chose points (+10 % bonus)"),
                "Unopened" or "ChangedMind" => ("Refund", "Completed", line.Unit, 0, "Unopened within window: refund"),
                "Faulty" or "TransitDamage" => ("Replacement", "Completed", 0m, 0, "Replacement order issued"),
                _ => ("Refused", "Refused", 0m, 0, "Opened hygiene product: not returnable (policy)"),
            };
            var caseId = await c.ExecuteScalarAsync<long>(@"INSERT returns.[Case](TenantId, OrderId, UserId, Reason, Outcome, Method, Status, RefundAmount, BonusPoints, DecisionNote, CreatedAt)
                OUTPUT inserted.CaseId VALUES (@tenantId, @Id, @uid, @reason, @outcome, @method, @status, @refund, @bonus, @note, @at)",
                new { tenantId, o.Id, uid = o.U.UserId, reason, outcome, method = outcome == "Refused" ? "None" : "StoreDropOff", status, refund, bonus, note, at = o.At.AddDays(3) }, tx);
            await c.ExecuteAsync("INSERT returns.CaseLine(TenantId, CaseId, OrderLineId, Qty) VALUES (@tenantId, @caseId, @lid, 1)", new { tenantId, caseId, lid = line.Id }, tx);
            if (outcome == "Points" && accounts.TryGetValue(o.U.UserId, out var acc))
                await c.ExecuteAsync("INSERT loyalty.Ledger(TenantId, AccountId, At, Type, Points, OrderId, Note) VALUES (@tenantId, @acc, @at, 'Refund', @bonus, @Id, N'Return as points')",
                    new { tenantId, acc, at = o.At.AddDays(3), bonus, o.Id }, tx);
        }

        // 9. Reviews with element scores (verified buyers only — the trigger enforces it). The reviewer persona has a dozen.
        var templates = SeedReference.ElementTemplates;
        var brv = new Bulk("reviews.Review", ("TenantId", typeof(int)), ("Gtin", typeof(string)), ("UserId", typeof(int)), ("OrderLineId", typeof(long)), ("Overall", typeof(byte)),
            ("Body", typeof(string)), ("SkinType", typeof(string)), ("AgeBand", typeof(string)), ("Status", typeof(string)), ("CreatedAt", typeof(DateTime)));
        var reviewed = new List<(GenOrder O, GenLine L)>();
        var seenReview = new HashSet<(int, string)>();
        foreach (var o in orders.Where(o => !o.InFlight && o.Status is "Delivered" or "Collected"))
            foreach (var l in o.Lines)
            {
                var chance = o.U.Persona == "reviewer" ? 1.0 : l.P.Brand == "Solenne" ? 0.45 : 0.14;
                if (rng.NextDouble() > chance || !seenReview.Add((o.U.UserId, l.P.Gtin))) continue;
                reviewed.Add((o, l));
            }
        string[] bodies = ["Does exactly what it says.", "Lovely texture, will buy again.", "Good value for the size.", "Gentle on my skin.", "Packaging could be better.", "Not for me, but fine quality.", "My go-to for months now."];
        foreach (var (o, l) in reviewed)
        {
            var overall = (byte)Math.Clamp(Math.Round(3.9 + (rng.NextDouble() - 0.4) * 2.6), 1, 5);
            brv.Add(tenantId, l.P.Gtin, o.U.UserId, l.Id, overall, bodies[rng.Next(bodies.Length)], o.U.Skin, o.U.Age, rng.NextDouble() < 0.01 ? "Flagged" : "Published", o.At.AddDays(rng.Next(3, 10)));
        }
        await brv.WriteAsync(c, tx, ct);
        var reviewIds = (await c.QueryAsync<(long OrderLineId, long ReviewId)>("SELECT OrderLineId, ReviewId FROM reviews.Review WHERE TenantId = @tenantId", new { tenantId }, tx)).ToDictionary(x => x.OrderLineId, x => x.ReviewId);
        var bes = new Bulk("reviews.ElementScore", ("ReviewId", typeof(long)), ("TenantId", typeof(int)), ("Element", typeof(string)), ("Score", typeof(byte)));
        foreach (var (_, l) in reviewed)
            if (templates.TryGetValue(l.P.ClassCode, out var tmpl))
                foreach (var e in tmpl.Elements) bes.Add(reviewIds[l.Id], tenantId, e, (byte)Math.Clamp(3 + rng.Next(-1, 3), 1, 5));
        await bes.WriteAsync(c, tx, ct);

        // 10. Pulse: threshold, campaigns, votes and exclusions (exactly five combinations ≥ 500).
        await c.ExecuteAsync("INSERT pulse.Threshold(TenantId, CommittedBuyers) VALUES (@tenantId, 500)", new { tenantId }, tx);
        ListingRow? First(params int[] bricks) => bricks.Where(byBrick.ContainsKey).Select(b => byBrick[b].OrderBy(x => x.Brand == "Solenne" ? 0 : 1).ThenBy(x => x.Gtin).First()).FirstOrDefault();
        var districtsCsv = string.Join(",", city.Districts.Select(d => d.District));
        var campaignDefs = new (string Title, ListingRow? Product, string Concept, string Brand, string Segment, decimal RefEur, string Funded)[]
        {
            ("Would you buy a mineral sunscreen SPF50 at this price?", First(91010301), "Mineral sunscreen SPF50", "Solenne", "Sun care", 16m, "Tenant"),
            ("Fragrance-free baby wipes, 3-pack", First(91060101), "Fragrance-free baby wipes 3-pack", "Little Sprout", "Baby care", 3.5m, "Tenant"),
            ("Vegan protein bar, 12-pack", First(92010102), "Vegan protein bar 12-pack", "Peak Fuel", "Sports nutrition", 17m, "Tenant"),
            ("New: Solenne refillable face cream (concept)", null, "Solenne refillable face cream", "Solenne", "Face care", 24m, "Brand"),
        };
        var campaignIds = new int[campaignDefs.Length];
        for (var k = 0; k < campaignDefs.Length; k++)
        {
            var d = campaignDefs[k];
            var target = d.Product is not null ? Money.Round(d.Product.Price * 0.85m, cur) : ReferencePricing.ShelfPrice(d.RefEur, cur, tpl.Multiplier); // concept or not listed in this market
            campaignIds[k] = await c.ExecuteScalarAsync<int>(@"INSERT pulse.Campaign(TenantId, Title, Gtin, ConceptName, Brand, SegmentName, Districts, StartsAt, EndsAt, TargetPrice, FundedBy, PartnerId, Status, CreatedAt)
                OUTPUT inserted.CampaignId VALUES (@tenantId, @Title, @gtin, @concept, @Brand, @Segment, @districtsCsv, @starts, @ends, @target, @Funded, @partner, 'Live', @starts)",
                new { tenantId, d.Title, gtin = d.Product?.Gtin, concept = d.Product is null ? d.Concept : null, d.Brand, d.Segment, districtsCsv, starts = anchor.AddDays(-21), ends = anchor.AddDays(14),
                      target, d.Funded, partner = d.Funded == "Brand" ? (int?)partnerIds["BRD-SOLENNE"] : null }, tx);
        }
        var bv = new Bulk("pulse.Vote", ("TenantId", typeof(int)), ("CampaignId", typeof(int)), ("UserId", typeof(int)), ("Answer", typeof(string)), ("StatedPrice", typeof(decimal)),
            ("Frequency", typeof(string)), ("District", typeof(string)), ("DeviceFingerprint", typeof(string)), ("VotedAt", typeof(DateTime)));
        var exclusions = new List<(int CampaignIdx, int UserId, string Rule, string Reason)>();
        string[] freqs = ["Weekly", "Monthly", "Quarterly", "Occasionally"];
        var targets = (await c.QueryAsync<decimal>("SELECT TargetPrice FROM pulse.Campaign WHERE TenantId = @tenantId ORDER BY CampaignId", new { tenantId }, tx)).ToArray();
        for (var k = 0; k < PulsePlan.Length; k++)
            for (var d = 0; d < 3; d++)
            {
                var pool = shoppers.Where(s => s.District == d && s.Verified && s.CreatedAt < anchor.AddDays(-1)).ToList();
                Shuffle(pool, rng);
                // C2 x D2: 20 votes from one device inside 10 minutes. The first five pass the DEVICE_BURST rule, the other 15
                // are excluded (kept for review). Effective committed buyers stay exactly at the plan figure.
                var burst = k == 1 && d == 1 ? 20 : 0;
                var kept = burst > 0 ? 5 : 0;
                var regular = PulsePlan[k][d] - kept;
                var notForMe = Math.Min(pool.Count - regular - burst - 25, PulsePlan[k][d] / 8);
                for (var v = 0; v < burst + regular + notForMe; v++)
                {
                    var s = pool[v];
                    var answer = v >= burst + regular ? "NotForMe" : rng.NextDouble() < 0.25 ? "WouldBuyLower" : "WouldBuy";
                    var device = v < burst ? "dev-burst-01" : $"dev-{StableHash($"{t.Code}:{s.Index}"):x8}";
                    var at = v < burst ? anchor.AddDays(-2).AddHours(14).AddSeconds(v * 20) : anchor.AddDays(-rng.Next(2, 20)).AddMinutes(rng.Next(1440));
                    bv.Add(tenantId, campaignIds[k], s.UserId, answer, answer == "WouldBuyLower" ? Money.Round(targets[k] * (decimal)(0.8 + rng.NextDouble() * 0.12), cur) : null,
                        answer == "NotForMe" ? null : freqs[rng.Next(freqs.Length)], city.Districts[d].District, device, at);
                    if (v >= kept && v < burst) exclusions.Add((k, s.UserId, "DEVICE_BURST", "More than five votes from one device within 10 minutes"));
                }
                if (k == 2 && d == 2) // ten brand-new accounts: excluded under NEW_ACCOUNT, kept for review
                    foreach (var s in shoppers.Where(s => s.CreatedAt >= anchor.AddDays(-1)))
                    {
                        bv.Add(tenantId, campaignIds[k], s.UserId, "WouldBuy", null, "Monthly", city.Districts[d].District, $"dev-{StableHash($"{t.Code}:{s.Index}"):x8}", anchor.AddHours(-1));
                        exclusions.Add((k, s.UserId, "NEW_ACCOUNT", "Account younger than 24 hours at vote time"));
                    }
            }
        await bv.WriteAsync(c, tx, ct);
        var voteIds = (await c.QueryAsync<(int CampaignId, int UserId, long VoteId)>("SELECT CampaignId, UserId, VoteId FROM pulse.Vote WHERE TenantId = @tenantId", new { tenantId }, tx))
            .ToDictionary(x => (x.CampaignId, x.UserId), x => x.VoteId);
        var bx = new Bulk("pulse.VoteExclusion", ("VoteId", typeof(long)), ("TenantId", typeof(int)), ("RuleCode", typeof(string)), ("Reason", typeof(string)), ("ExcludedAt", typeof(DateTime)), ("Reinstated", typeof(bool)));
        foreach (var x in exclusions) bx.Add(voteIds[(campaignIds[x.CampaignIdx], x.UserId)], tenantId, x.Rule, x.Reason, anchor.AddDays(-2).AddHours(15), false);
        await bx.WriteAsync(c, tx, ct);

        // 11. Sourcing: weights, one received PO (history), one closed round ready to award, one open sealed round.
        await c.ExecuteAsync("INSERT sourcing.Weighting(TenantId, WPrice, WLead, WMoq, WQuality) VALUES (@tenantId, 0.50, 0.20, 0.10, 0.20)", new { tenantId }, tx);
        var suppliers = new[] { "SUP-NORTHWIND", "SUP-ALPENA", "SUP-LAKESIDE", "SUP-SAFFRON" }.Select(code => partnerIds[code]).ToArray();
        async Task<(int RequestId, int RoundId)> Request(int k, int d, string status, DateTime created, DateTime closes, DateTime? closedAt)
        {
            var def = campaignDefs[k];
            var qty = PulsePlan[k][d];
            var unitTarget = Money.Round(targets[k] * SourcingService.CostTargetRatio, cur);
            var rid = await c.ExecuteScalarAsync<int>(@"INSERT sourcing.Request(TenantId, CampaignId, District, Title, Gtin, Quantity, TargetPrice, Status, CreatedAt, CreatedBy)
                OUTPUT inserted.RequestId VALUES (@tenantId, @cid, @district, @title, @gtin, @qty, @unitTarget, @status, @created, 'pulse-threshold-watcher')",
                new { tenantId, cid = campaignIds[k], district = city.Districts[d].District, title = $"{def.Concept} — {city.Districts[d].District}", gtin = def.Product?.Gtin, qty, unitTarget, status, created }, tx);
            var round = await c.ExecuteScalarAsync<int>("INSERT sourcing.Round(TenantId, RequestId, OpensAt, ClosesAt, ClosedAt) OUTPUT inserted.RoundId VALUES (@tenantId, @rid, @created, @closes, @closedAt)",
                new { tenantId, rid, created, closes, closedAt }, tx);
            return (rid, round);
        }
        async Task<List<(int BidId, int Partner, decimal Unit)>> Bids(int roundId, decimal target, int count, DateTime at, int skipPartner = -1)
        {
            var list = new List<(int, int, decimal)>();
            foreach (var p in suppliers.Where(p => p != skipPartner).Take(count))
            {
                var unit = Money.Round(target * (decimal)(0.78 + rng.NextDouble() * 0.3), cur);
                var bid = await c.ExecuteScalarAsync<int>(@"INSERT sourcing.Bid(TenantId, RoundId, PartnerId, UnitCost, LeadTimeDays, Moq, QualityScore, SubmittedAt, UpdatedAt)
                    VALUES (@tenantId, @roundId, @p, @unit, @lead, @moq, @q, @at, @at); SELECT CAST(SCOPE_IDENTITY() AS int);", new { tenantId, roundId, p, unit, lead = rng.Next(3, 21), moq = 50 * rng.Next(2, 8), q = Math.Round(3.5 + rng.NextDouble() * 1.4, 1), at }, tx);
                list.Add((bid, p, unit));
            }
            return list;
        }
        var received = await Request(2, 0, "Received", anchor.AddDays(-12), anchor.AddDays(-11), anchor.AddDays(-11));
        var rTarget = Money.Round(targets[2] * SourcingService.CostTargetRatio, cur);
        var rBids = await Bids(received.RoundId, rTarget, 4, anchor.AddDays(-11.5));
        var win = rBids.OrderBy(b => b.Unit).First();
        await c.ExecuteAsync(@"INSERT sourcing.PurchaseOrder(TenantId, PoNo, RequestId, BidId, PartnerId, Quantity, UnitCost, Total, Savings, Status, IssuedAt, ReceivedAt)
            VALUES (@tenantId, @no, @rid, @BidId, @Partner, @qty, @Unit, @total, @savings, 'Received', @issued, @recv)",
            new { tenantId, no = $"PO-{prefix}-0001", rid = received.RequestId, win.BidId, win.Partner, qty = PulsePlan[2][0], win.Unit, total = win.Unit * PulsePlan[2][0],
                  savings = MyShop.Domain.Sourcing.BidRanking.Savings(rTarget, win.Unit, PulsePlan[2][0]), issued = anchor.AddDays(-11), recv = anchor.AddDays(-3) }, tx);
        var closed = await Request(0, 0, "Closed", anchor.AddDays(-3), anchor.AddDays(-1), anchor.AddDays(-1));
        await Bids(closed.RoundId, Money.Round(targets[0] * SourcingService.CostTargetRatio, cur), 4, anchor.AddDays(-2));
        var open = await Request(1, 0, "Open", anchor.AddDays(-1), anchor.AddDays(2).AddHours(18), null);
        await Bids(open.RoundId, Money.Round(targets[1] * SourcingService.CostTargetRatio, cur), 2, anchor.AddDays(-0.5), skipPartner: partnerIds[supplierPartner]);
        // The two remaining combinations above threshold (C1 × D2, C2 × D3) are raised live by the threshold watcher.

        // 12. Group buys (one 9/10 waiting for the presenter, one unlocked) and retail-media placements.
        var gbProducts = listings.Where(l => l.Price > 5).Skip(17).Take(2).ToList();
        for (var k = 0; k < gbProducts.Count; k++)
        {
            var gp = gbProducts[k];
            var gb = await c.ExecuteScalarAsync<int>(@"INSERT market.GroupBuy(TenantId, Gtin, TargetCount, RegularPrice, UnlockedPrice, Currency, Deadline, Status) OUTPUT inserted.GroupBuyId
                VALUES (@tenantId, @Gtin, 10, @Price, @unlocked, @cur, @deadline, @status)",
                new { tenantId, gp.Gtin, gp.Price, unlocked = Money.Round(gp.Price * 0.8m, cur), cur, deadline = anchor.AddDays(k == 0 ? 3 : -5), status = k == 0 ? "Open" : "Unlocked" }, tx);
            foreach (var s in shoppers.Where(s => s.Verified && s.CreatedAt < anchor.AddDays(-1)).Skip(100 + k * 20).Take(k == 0 ? 9 : 12))
                await c.ExecuteAsync("INSERT market.GroupBuyMember(GroupBuyId, TenantId, UserId, Qty, JoinedAt) VALUES (@gb, @tenantId, @UserId, 1, @at)", new { gb, tenantId, s.UserId, at = anchor.AddDays(k == 0 ? -1 : -8) }, tx);
        }
        var cpc = ReferencePricing.ToLocal(0.35m, cur);
        foreach (var (l, i) in listings.Where(l => l.Brand == "Solenne").Take(3).Select((l, i) => (l, i)))
            await c.ExecuteAsync(@"INSERT media.Placement(TenantId, Type, Gtin, Brand, Budget, CostPerClick, Spent, Impressions, Clicks, StartsAt, EndsAt, Status)
                VALUES (@tenantId, 'SponsoredListing', @Gtin, @Brand, @budget, @cpc, @spent, @imp, @clicks, @from, @to, 'Live')",
                new { tenantId, l.Gtin, l.Brand, budget = cpc * 2000, cpc, spent = cpc * (180 + i * 40), imp = 5200 + i * 900, clicks = 180 + i * 40, from = anchor.AddDays(-20), to = anchor.AddDays(25) }, tx);
        await c.ExecuteAsync(@"INSERT media.Placement(TenantId, Type, CampaignId, Brand, Budget, CostPerClick, Spent, Impressions, Clicks, StartsAt, EndsAt, Status)
            VALUES (@tenantId, 'Pulse', @cid, N'Solenne', @budget, @cpc, @spent, 3100, 95, @from, @to, 'Live')",
            new { tenantId, cid = campaignIds[3], budget = cpc * 1500, cpc, spent = cpc * 95, from = anchor.AddDays(-21), to = anchor.AddDays(14) }, tx);

        // 13. Demo Inbox welcome message.
        await c.ExecuteAsync(@"INSERT ops.DemoMessage(TenantId, Channel, Recipient, Subject, Body, CreatedAt) VALUES (@tenantId, 'Email', @to, @subject, @body, @anchor)",
            new { tenantId, to = $"owner@{t.Code}.myshop.test", subject = $"{t.ClientName}: your sandbox demo is ready", anchor,
                  body = "[SANDBOX · test data] This shop runs on synthetic data. Messages (codes, order updates, Pulse alerts) appear in this Demo Inbox instead of real phones or mailboxes." }, tx);
        await MyShop.Application.Audit.WriteAsync(c, tx, tenantId, "seed", "tenant.seeded", "Tenant", tenantId, new { orders = orders.Count, shoppers = shoppers.Count, listings = listings.Count, seed = t.SeedValue });
        await tx.CommitAsync(ct);

        try { await c.ExecuteAsync("insight.usp_Refresh", new { Days = 100 }, commandType: System.Data.CommandType.StoredProcedure, commandTimeout: 180); }
        catch (SqlException ex) { log.LogWarning(ex, "Insight refresh after seeding failed; the 5-minute worker will retry."); }
        log.LogInformation("Seeded tenant {Code} in {Ms} ms: {Listings} listings, {Shoppers} shoppers, {Orders} orders", t.Code, sw.ElapsedMilliseconds, listings.Count, shoppers.Count, orders.Count);
    }

    private static string PersonaName(Persona p, SeedReference.City city) => p.Code switch
    {
        "everyday" => $"{city.FirstNames[0]} (everyday buyer)",
        "loyal" => $"{city.FirstNames[1]} (loyal member)",
        "parent" => $"{city.FirstNames[2]} (parent)",
        "reviewer" => $"{city.FirstNames[3]} (reviewer)",
        _ => $"{p.Name} (demo)",
    };
}
