using System.Collections.Generic;
using StoreApi.Models;

namespace StoreApi.Data;

public interface IOrderRepository
{
    Order? FindById(int id);
    IReadOnlyList<Order> ListForCustomer(int customerId);
    Order Insert(Order draft);
    bool Delete(int id);
}
