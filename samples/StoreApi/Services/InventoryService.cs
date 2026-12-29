using System.Collections.Generic;
using StoreApi.Data;
using StoreApi.Models;

namespace StoreApi.Services;

public sealed class InventoryService(InventoryRepository inventory)
{
    private const int ReorderThreshold = 5;

    public InventoryItem? GetByProduct(int productId) => inventory.FindByProduct(productId);

    public IReadOnlyList<InventoryItem> LowStock() => inventory.ListBelow(ReorderThreshold);

    public InventoryItem? SetQuantity(int productId, int quantity) =>
        inventory.UpdateQuantity(productId, quantity);
}
