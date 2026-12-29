using System.Collections.Generic;
using StoreApi.Data;
using StoreApi.Models;

namespace StoreApi.Services;

public sealed class OrderService(IOrderRepository orders, CustomerService customers, ProductService products)
{
    public Order? GetById(int id) => orders.FindById(id);

    public IReadOnlyList<Order> ListForCustomer(int customerId) => orders.ListForCustomer(customerId);

    public Order? Create(Order draft)
    {
        if (customers.GetById(draft.CustomerId) is null || products.GetById(draft.ProductId) is null)
            return null;

        return orders.Insert(draft);
    }

    public bool Delete(int id) => orders.Delete(id);
}
