namespace MyShop.Infrastructure.Sandbox.Seed;

/// <summary>
/// Sandbox reference data. Segment codes are real GS1 GPC segment codes; family/class/brick codes 91xxxxxx-93xxxxxx are
/// sandbox placeholder codes chosen to be illustrative (the official GPC schema can be loaded with `MyShop.Seed import-gpc`).
/// </summary>
internal static class SeedReference
{
    public sealed record Brick(int Code, int Class, string Title, int ReorderDays, string[] Nouns, string[] Sizes, decimal MinPrice, decimal MaxPrice, int Weight);

    public static readonly (int Code, string Title, bool IsMedicine)[] Segments =
    [
        (53000000, "Beauty/Personal Care/Hygiene", false),
        (50000000, "Food/Beverage/Tobacco", false),
        (51000000, "Healthcare", true),
    ];

    public static readonly (int Code, int Segment, string Title)[] Families =
    [
        (91010000, 53000000, "Skin care"), (91020000, 53000000, "Hair care"), (91030000, 53000000, "Oral care"),
        (91040000, 53000000, "Bath, shower and deodorant"), (91050000, 53000000, "Cosmetics and fragrance"),
        (91060000, 53000000, "Baby care"), (91070000, 53000000, "Health-adjacent"),
        (92010000, 50000000, "Sports nutrition"), (93010000, 51000000, "Medicines"),
    ];

    public static readonly (int Code, int Family, string Title)[] Classes =
    [
        (91010100, 91010000, "Face care"), (91010200, 91010000, "Body care"), (91010300, 91010000, "Sun care"),
        (91020100, 91020000, "Wash and care"), (91020200, 91020000, "Styling"),
        (91030100, 91030000, "Oral hygiene"),
        (91040100, 91040000, "Bath and shower"), (91040200, 91040000, "Deodorants"),
        (91050100, 91050000, "Make-up"), (91050200, 91050000, "Fragrance"),
        (91060100, 91060000, "Baby hygiene"), (91060200, 91060000, "Baby skin care"),
        (91070100, 91070000, "First aid and devices"),
        (92010100, 92010000, "Protein"),
        (93010100, 93010000, "Over-the-counter medicines"),
    ];

    public static readonly Brick[] Bricks =
    [
        new(91010101, 91010100, "Face moisturiser", 45, ["Hydrating Day Cream", "Rich Night Cream", "Gel Moisturiser", "Barrier Repair Cream", "Light Fluid SPF15"], ["50 ml", "75 ml"], 9, 39, 10),
        new(91010102, 91010100, "Face cleanser", 40, ["Gentle Foaming Cleanser", "Micellar Water", "Cleansing Oil", "Purifying Gel", "Cream Cleanser"], ["150 ml", "200 ml", "400 ml"], 6, 22, 8),
        new(91010103, 91010100, "Serum", 50, ["Vitamin C Serum", "Hyaluronic Serum", "Niacinamide Serum", "Retinol Night Serum", "Peptide Serum"], ["30 ml"], 14, 49, 8),
        new(91010201, 91010200, "Body lotion", 40, ["Body Lotion", "Body Milk", "Shea Body Butter", "Urea 10% Body Cream"], ["200 ml", "400 ml"], 5, 18, 6),
        new(91010202, 91010200, "Hand cream", 30, ["Hand Cream", "Repair Hand Balm", "Nourishing Hand Cream"], ["50 ml", "75 ml"], 3, 12, 5),
        new(91010301, 91010300, "Sunscreen", 60, ["Mineral Sunscreen SPF50", "Sun Fluid SPF50+", "Kids Sun Lotion SPF50", "Sun Spray SPF30", "Tinted Sun Cream SPF50"], ["50 ml", "100 ml", "200 ml"], 9, 29, 8),
        new(91020101, 91020100, "Shampoo", 30, ["Gentle Shampoo", "Anti-Dandruff Shampoo", "Repair Shampoo", "Volume Shampoo", "Solid Shampoo Bar"], ["250 ml", "400 ml", "75 g"], 4, 16, 8),
        new(91020102, 91020100, "Conditioner", 35, ["Conditioner", "Detangling Conditioner", "Hair Mask", "Leave-in Conditioner"], ["200 ml", "250 ml"], 4, 18, 5),
        new(91020201, 91020200, "Hair styling", 60, ["Styling Gel", "Curl Cream", "Hair Spray", "Texturising Paste"], ["100 ml", "150 ml", "250 ml"], 4, 16, 4),
        new(91030101, 91030100, "Toothpaste", 30, ["Whitening Toothpaste", "Sensitive Toothpaste", "Herbal Toothpaste", "Kids Toothpaste", "Enamel Care Toothpaste"], ["75 ml", "100 ml"], 2, 8, 8),
        new(91030102, 91030100, "Mouthwash", 30, ["Mouthwash", "Alcohol-free Mouthwash", "Gum Care Rinse"], ["250 ml", "500 ml"], 3, 10, 4),
        new(91040101, 91040100, "Shower gel", 25, ["Shower Gel", "Shower Oil", "Sensitive Shower Cream", "Energising Shower Gel"], ["250 ml", "500 ml"], 2, 10, 7),
        new(91040102, 91040100, "Soap", 30, ["Olive Oil Soap", "Liquid Hand Soap", "Surgras Soap Bar", "Aleppo Soap"], ["100 g", "250 ml", "300 ml"], 2, 8, 4),
        new(91040201, 91040200, "Deodorant", 30, ["48h Deodorant", "Mineral Deodorant", "Roll-on Antiperspirant", "Deodorant Spray"], ["50 ml", "150 ml"], 3, 12, 7),
        new(91050101, 91050100, "Lip", 90, ["Lip Balm", "Tinted Lip Balm", "Lipstick", "Lip Repair Stick"], ["4.8 g", "15 ml"], 3, 22, 5),
        new(91050102, 91050100, "Eye make-up", 90, ["Volume Mascara", "Eyeliner Pen", "Eyeshadow Palette", "Brow Gel"], ["8 ml", "1 pc"], 7, 32, 4),
        new(91050103, 91050100, "Face make-up", 90, ["Skin Tint", "Foundation", "Concealer", "Setting Powder", "Cream Blush"], ["30 ml", "10 g"], 9, 39, 5),
        new(91050201, 91050200, "Perfume", 120, ["Eau de Parfum", "Eau de Toilette", "Body Mist", "Solid Perfume"], ["30 ml", "50 ml", "100 ml"], 15, 95, 5),
        new(91060101, 91060100, "Baby wipes", 14, ["Fragrance-free Baby Wipes", "Water Wipes", "Sensitive Baby Wipes"], ["56 pcs", "3 x 64 pcs"], 2, 9, 6),
        new(91060102, 91060100, "Nappies", 10, ["Nappies Size 3", "Nappies Size 4", "Night Nappies Size 5", "Newborn Nappies"], ["40 pcs", "64 pcs"], 8, 24, 6),
        new(91060201, 91060200, "Baby lotion and oil", 30, ["Baby Lotion", "Baby Massage Oil", "Nappy Rash Cream", "Baby Wash"], ["200 ml", "100 ml"], 4, 14, 5),
        new(91070101, 91070100, "Plasters", 90, ["Waterproof Plasters", "Blister Plasters", "Sensitive Plasters"], ["20 pcs", "40 pcs"], 2, 9, 4),
        new(91070102, 91070100, "Thermometers", 365, ["Digital Thermometer", "Infrared Ear Thermometer", "Contactless Thermometer"], ["1 pc"], 8, 45, 3),
        new(92010101, 92010100, "Protein powder", 30, ["Whey Protein Vanilla", "Vegan Protein Chocolate", "Whey Isolate Unflavoured", "Plant Protein Berry"], ["500 g", "1 kg"], 15, 45, 6),
        new(92010102, 92010100, "Protein bar", 14, ["Protein Bar Peanut", "Vegan Protein Bar Cocoa", "Low-sugar Protein Bar", "Protein Crisp Bar"], ["12 x 45 g", "60 g"], 2, 28, 6),
        new(93010101, 93010100, "Pain relief", 30, [], [], 0, 0, 0),
        new(93010102, 93010100, "Cold and flu", 30, [], [], 0, 0, 0),
    ];

    public static readonly Dictionary<int, (string Name, string[] Elements)> ElementTemplates = new()
    {
        [91010100] = ("Face care", ["Texture", "Scent", "Absorption", "Packaging", "Value"]),
        [91010200] = ("Body care", ["Texture", "Scent", "Absorption", "Value"]),
        [91010300] = ("Sun care", ["Texture", "White cast", "Water resistance", "Value"]),
        [91020100] = ("Hair wash and care", ["Lather", "Scent", "Softness", "Value"]),
        [91020200] = ("Styling", ["Hold", "Finish", "Scent", "Value"]),
        [91030100] = ("Oral hygiene", ["Taste", "Freshness", "Sensitivity", "Value"]),
        [91040100] = ("Bath and shower", ["Lather", "Scent", "Skin feel", "Value"]),
        [91040200] = ("Deodorants", ["Protection", "Scent", "No marks", "Value"]),
        [91050100] = ("Make-up", ["Colour", "Wear time", "Finish", "Packaging", "Value"]),
        [91050200] = ("Fragrance", ["Scent", "Longevity", "Projection", "Bottle", "Value"]),
        [91060100] = ("Baby hygiene", ["Softness", "Moisture", "Fragrance", "Value"]),
        [91060200] = ("Baby skin care", ["Gentleness", "Texture", "Fragrance", "Value"]),
        [91070100] = ("First aid and devices", ["Ease of use", "Accuracy", "Durability", "Value"]),
        [92010100] = ("Protein", ["Taste", "Mixability", "Digestibility", "Value"]),
    };

    /// <summary>Invented sandbox brands (no real brand names). Brand at index 0 is the brand partner used by the brand persona.</summary>
    public static readonly string[] Brands =
    [
        "Solenne", "Aqualis", "Nordhaven", "Verdana Botanics", "Kairo Care", "BrightLeaf", "Pure Origin", "Medilane",
        "Atelier Doux", "Zenvia", "Hima Naturals", "Desert Rose Co.", "Peak Fuel", "Little Sprout", "Coralis", "Oakmere",
    ];

    public static readonly (string Code, string Name, string Type, string Country, decimal Quality)[] Partners =
    [
        ("SUP-NORTHWIND", "Northwind Health Distribution", "Distributor", "FR", 4.4m),
        ("SUP-ALPENA", "Alpena Wholesale GmbH", "Wholesaler", "DE", 4.1m),
        ("SUP-LAKESIDE", "Lakeside Supply Co.", "Wholesaler", "US", 3.8m),
        ("SUP-SAFFRON", "Saffron Trade Partners", "Distributor", "IN", 3.9m),
        ("BRD-SOLENNE", "Solenne", "BrandOwner", "FR", 4.6m),
        ("CUR-SWIFT", "Swift Demo Couriers", "Courier", "FR", 4.2m),
    ];

    public sealed record City(string Name, string TimeZone, (string District, decimal Lat, decimal Lon)[] Districts, string[] FirstNames, string[] LastNames);

    public static readonly Dictionary<string, City> Cities = new()
    {
        ["FR"] = new("Paris", "Europe/Paris", [("Le Marais", 48.8590m, 2.3620m), ("Montmartre", 48.8867m, 2.3431m), ("Bastille", 48.8532m, 2.3691m)],
            ["Camille", "Léa", "Manon", "Chloé", "Inès", "Lucas", "Hugo", "Louis", "Jules", "Gabriel", "Sarah", "Emma", "Nathan", "Zoé", "Adam"],
            ["Martin", "Bernard", "Dubois", "Moreau", "Laurent", "Simon", "Michel", "Lefebvre", "Leroy", "Roux", "David", "Fontaine"]),
        ["DE"] = new("Berlin", "Europe/Berlin", [("Mitte", 52.5200m, 13.4050m), ("Kreuzberg", 52.4986m, 13.4030m), ("Prenzlauer Berg", 52.5390m, 13.4240m)],
            ["Mia", "Emma", "Hannah", "Lena", "Lea", "Ben", "Paul", "Finn", "Jonas", "Leon", "Sophie", "Anna", "Felix", "Noah", "Marie"],
            ["Müller", "Schmidt", "Schneider", "Fischer", "Weber", "Meyer", "Wagner", "Becker", "Schulz", "Hoffmann", "Koch", "Richter"]),
        ["US"] = new("Austin", "America/Chicago", [("Downtown", 30.2672m, -97.7431m), ("East Austin", 30.2625m, -97.7200m), ("Hyde Park", 30.3050m, -97.7300m)],
            ["Olivia", "Emma", "Ava", "Sophia", "Isabella", "Liam", "Noah", "Elijah", "James", "Lucas", "Mia", "Harper", "Mateo", "Aria", "Ethan"],
            ["Smith", "Johnson", "Garcia", "Brown", "Davis", "Miller", "Rodriguez", "Martinez", "Lopez", "Wilson", "Anderson", "Thomas"]),
        ["AE"] = new("Dubai", "Asia/Dubai", [("Dubai Marina", 25.0805m, 55.1403m), ("Downtown Dubai", 25.1972m, 55.2744m), ("Deira", 25.2711m, 55.3075m)],
            ["Fatima", "Mariam", "Aisha", "Noora", "Layla", "Omar", "Ahmed", "Khalid", "Yousef", "Hamdan", "Sara", "Hessa", "Rashid", "Priya", "Arjun"],
            ["Al Mansoori", "Al Hashimi", "Al Suwaidi", "Al Falasi", "Haddad", "Nasser", "Khan", "Rahman", "Saleh", "Qasim", "Menon", "Farouk"]),
        ["IN"] = new("Pune", "Asia/Kolkata", [("Koregaon Park", 18.5362m, 73.8939m), ("Baner", 18.5590m, 73.7868m), ("Kothrud", 18.5074m, 73.8077m)],
            ["Aarav", "Vivaan", "Aditya", "Ishaan", "Sai", "Ananya", "Diya", "Saanvi", "Aadhya", "Kavya", "Rohan", "Priya", "Neha", "Arjun", "Meera"],
            ["Sharma", "Patil", "Deshpande", "Kulkarni", "Joshi", "Gupta", "Iyer", "Shah", "Mehta", "Rao", "Kapoor", "Nair"]),
    };

    public sealed record TemplateDef(string Code, string Name, string Country, string Currency, string[] Languages, int[] Families, string[] Payments,
        decimal Multiplier, decimal TaxRate, decimal PointsPerUnit, decimal PointValue, string LoyaltyName, decimal HomeFee, decimal FreeAbove, bool Lockers, string Tagline);

    public static readonly TemplateDef[] Templates =
    [
        new("parapharmacy-fr", "Parapharmacy (France)", "FR", "EUR", ["fr", "en"], [91010000, 91020000, 91030000, 91040000, 91050000, 91060000, 91070000, 92010000],
            ["Card", "Wallet", "PayAtPickup", "Points"], 1.00m, 0.20m, 1m, 0.01m, "Club Lumière", 4.90m, 49m, true, "Votre parapharmacie de quartier"),
        new("parapharmacy-de", "Parapharmacy (Germany)", "DE", "EUR", ["de", "en"], [91010000, 91020000, 91030000, 91040000, 91050000, 91060000, 91070000, 92010000],
            ["Card", "Wallet", "BankTransfer", "Points"], 0.97m, 0.19m, 1m, 0.01m, "Vital Punkte", 3.95m, 39m, true, "Ihre Apotheke um die Ecke"),
        new("wellness-us", "Wellness store (United States)", "US", "USD", ["en"], [91010000, 91020000, 91030000, 91040000, 91070000, 92010000],
            ["Card", "Wallet", "BNPL", "Points"], 1.05m, 0.0825m, 1m, 0.01m, "Wellness Rewards", 5.99m, 50m, true, "Everyday wellness, delivered"),
        new("beauty-ae", "Beauty store (UAE)", "AE", "AED", ["ar", "en"], [91010000, 91020000, 91040000, 91050000],
            ["Card", "COD", "Points"], 1.10m, 0.05m, 0.25m, 0.04m, "Noor Points", 15m, 150m, true, "Beauty that feels like home"),
        new("general-retail-in", "General retail (India)", "IN", "INR", ["hi", "en"], [91010000, 91020000, 91030000, 91040000, 91060000, 92010000],
            ["Card", "Instant", "COD", "Points"], 0.80m, 0.18m, 0.01m, 1m, "Sitara Coins", 49m, 799m, true, "Har ghar ki zaroorat"),
    ];

    public sealed record DefaultTenant(string Code, string Name, string Template, string Colour);

    /// <summary>The five default demo tenants (blueprint section 5). Names are invented.</summary>
    public static readonly DefaultTenant[] DefaultTenants =
    [
        new("demo-paris", "Pharmacie Lumière", "parapharmacy-fr", "#0E7C66"),
        new("demo-berlin", "Apotheke Vital", "parapharmacy-de", "#1F5FAD"),
        new("demo-austin", "Wellness Grove", "wellness-us", "#B4532A"),
        new("demo-dubai", "Noor Beauty", "beauty-ae", "#8A3FA0"),
        new("demo-pune", "Sitara Mart", "general-retail-in", "#C2410C"),
    ];
}
