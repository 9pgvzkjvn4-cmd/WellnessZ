namespace MyShop.Domain.Orders;

public enum OrderStatus { Created, Paid, Picking, Ready, Shipped, Delivered, Collected, Closed, Cancelled, Refunded }
public enum DeliveryType { Home, ClickCollect, Locker }

/// <summary>Created → Paid → Picking → Ready / Shipped → Delivered / Collected → Closed, with Cancelled and Refunded branches.</summary>
public static class OrderStateMachine
{
    private static readonly Dictionary<OrderStatus, OrderStatus[]> Allowed = new()
    {
        [OrderStatus.Created] = [OrderStatus.Paid, OrderStatus.Cancelled],
        [OrderStatus.Paid] = [OrderStatus.Picking, OrderStatus.Cancelled, OrderStatus.Refunded],
        [OrderStatus.Picking] = [OrderStatus.Ready, OrderStatus.Cancelled],
        [OrderStatus.Ready] = [OrderStatus.Shipped, OrderStatus.Collected, OrderStatus.Cancelled],
        [OrderStatus.Shipped] = [OrderStatus.Delivered],
        [OrderStatus.Delivered] = [OrderStatus.Closed, OrderStatus.Refunded],
        [OrderStatus.Collected] = [OrderStatus.Closed, OrderStatus.Refunded],
        [OrderStatus.Closed] = [OrderStatus.Refunded],
        [OrderStatus.Cancelled] = [],
        [OrderStatus.Refunded] = [],
    };

    public static bool CanMove(OrderStatus from, OrderStatus to) => Allowed[from].Contains(to);

    public static OrderStatus Move(OrderStatus from, OrderStatus to, DeliveryType delivery)
    {
        if (!CanMove(from, to))
            throw new DomainException("order_transition", $"An order cannot move from {from} to {to}.", 409);
        if (to == OrderStatus.Shipped && delivery != DeliveryType.Home)
            throw new DomainException("order_transition", "Only home-delivery orders are shipped.", 409);
        if (to == OrderStatus.Collected && delivery == DeliveryType.Home)
            throw new DomainException("order_transition", "Home-delivery orders are delivered, not collected.", 409);
        return to;
    }
}

public enum PickStatus { Open, Picked, Packed, Ready, HandedOver }
public enum ShipmentStatus { Created, Assigned, PickedUp, InTransit, Delivered, Failed }

public static class FulfilmentStateMachine
{
    public static PickStatus NextPick(PickStatus s) => s switch
    {
        PickStatus.Open => PickStatus.Picked,
        PickStatus.Picked => PickStatus.Packed,
        PickStatus.Packed => PickStatus.Ready,
        PickStatus.Ready => PickStatus.HandedOver,
        _ => throw new DomainException("pick_transition", "The pick task is already handed over.", 409),
    };

    public static ShipmentStatus NextShipment(ShipmentStatus s) => s switch
    {
        ShipmentStatus.Created => ShipmentStatus.Assigned,
        ShipmentStatus.Assigned => ShipmentStatus.PickedUp,
        ShipmentStatus.PickedUp => ShipmentStatus.InTransit,
        ShipmentStatus.InTransit => ShipmentStatus.Delivered,
        _ => throw new DomainException("shipment_transition", $"No next state after {s}.", 409),
    };
}
