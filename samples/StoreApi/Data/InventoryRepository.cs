using System.Collections.Generic;
using System.Data.Common;
using System.Linq;
using StoreApi.Models;

namespace StoreApi.Data;

public sealed class InventoryRepository(StoreDatabase database)
{
    public InventoryItem? FindByProduct(int productId) => database.Query(
        "SELECT product_id, quantity FROM inventory WHERE product_id = @product",
        Read, ("@product", productId)).SingleOrDefault();

    public IReadOnlyList<InventoryItem> ListBelow(int threshold) => database.Query(
        "SELECT product_id, quantity FROM inventory WHERE quantity < @threshold",
        Read, ("@threshold", threshold));

    public InventoryItem? UpdateQuantity(int productId, int quantity) => database.Query(
        "UPDATE inventory SET quantity = @quantity WHERE product_id = @product RETURNING product_id, quantity",
        Read, ("@quantity", quantity), ("@product", productId)).SingleOrDefault();

    private static InventoryItem Read(DbDataReader row) => new()
    {
        ProductId = row.GetInt32(0),
        Quantity = row.GetInt32(1)
    };
}
