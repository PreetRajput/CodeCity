using StoreApi.Data;
using StoreApi.Models;

namespace StoreApi.Services;

public sealed class CustomerService(CustomerRepository customers)
{
    public Customer? GetById(int id) => customers.FindById(id);
}
