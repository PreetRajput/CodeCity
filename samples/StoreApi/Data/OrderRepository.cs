using System.Collections.Generic;
using System.Data.Common;
using System.Linq;
using StoreApi.Models;

namespace StoreApi.Data;

public sealed class OrderRepository(StoreDatabase database) : IOrderRepository
{
    public Order? FindById(int id) => database.Query(
        "SELECT id, customer_id, product_id, quantity FROM orders WHERE id = @id",
        Read, ("@id", id)).SingleOrDefault();

    public IReadOnlyList<Order> ListForCustomer(int customerId) => database.Query(
        "SELECT id, customer_id, product_id, quantity FROM orders WHERE customer_id = @customer",
        Read, ("@customer", customerId));

    public Order Insert(Order draft) => database.Query(
        """
        INSERT INTO orders (customer_id, product_id, quantity) VALUES (@customer, @product, @quantity)
        RETURNING id, customer_id, product_id, quantity
        """,
        Read, ("@customer", draft.CustomerId), ("@product", draft.ProductId), ("@quantity", draft.Quantity)).Single();

    public bool Delete(int id) => database.Query(
        "DELETE FROM orders WHERE id = @id RETURNING id",
        row => row.GetInt32(0), ("@id", id)).Count == 1;

    private static Order Read(DbDataReader row) => new()
    {
        Id = row.GetInt32(0),
        CustomerId = row.GetInt32(1),
        ProductId = row.GetInt32(2),
        Quantity = row.GetInt32(3)
    };
}
