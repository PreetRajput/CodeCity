using System.Linq;
using StoreApi.Models;

namespace StoreApi.Data;

public sealed class CustomerRepository(StoreDatabase database)
{
    public Customer? FindById(int id) => database.Query(
        "SELECT id, name FROM customers WHERE id = @id",
        row => new Customer { Id = row.GetInt32(0), Name = row.GetString(1) },
        ("@id", id)).SingleOrDefault();
}
