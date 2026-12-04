namespace MyShop.Domain.Orders;

public static class Money
{
    /// <summary>Rounds to the currency's minor unit, half away from zero (commercial rounding).</summary>
    public static decimal Round(decimal amount, string currency) =>
        Math.Round(amount, MinorUnits(currency), MidpointRounding.AwayFromZero);

    public static int MinorUnits(string currency) => currency switch { "JPY" or "KRW" => 0, _ => 2 };

    /// <summary>Prices are tax-inclusive; returns the tax part of a gross amount.</summary>
    public static decimal TaxOfGross(decimal gross, decimal rate, string currency) =>
        rate <= 0 ? 0 : Round(gross - gross / (1 + rate), currency);
}

public sealed record CartLineInput(string Gtin, int Qty, decimal UnitPrice);

public sealed record OrderTotals(decimal Subtotal, decimal Discount, decimal DeliveryFee, decimal Tax, decimal Total);

public static class OrderCalculator
{
    public static OrderTotals Compute(IReadOnlyList<CartLineInput> lines, decimal deliveryFee, decimal pointsDiscount, decimal taxRate, string currency)
    {
        if (lines.Count == 0) throw new DomainException("cart_empty", "The cart is empty.");
        if (lines.Any(l => l.Qty <= 0 || l.UnitPrice < 0)) throw new DomainException("cart_invalid", "Invalid cart line.");
        var subtotal = Money.Round(lines.Sum(l => l.Qty * l.UnitPrice), currency);
        var discount = Math.Min(Money.Round(pointsDiscount, currency), subtotal);
        var total = subtotal - discount + Money.Round(deliveryFee, currency);
        return new OrderTotals(subtotal, discount, Money.Round(deliveryFee, currency), Money.TaxOfGross(total, taxRate, currency), total);
    }
}
