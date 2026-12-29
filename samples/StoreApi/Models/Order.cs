using System.ComponentModel.DataAnnotations;

namespace StoreApi.Models;

public sealed class Order
{
    public int Id { get; init; }
    public int CustomerId { get; init; }
    public int ProductId { get; init; }

    [Range(1, 1000)]
    public int Quantity { get; init; }
}
