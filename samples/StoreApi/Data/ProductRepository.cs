using System.Collections.Generic;
using System.Data.Common;
using System.Linq;
using StoreApi.Models;

namespace StoreApi.Data;

public sealed class ProductRepository(StoreDatabase database)
{
    public Product? FindById(int id) => database.Query(
        "SELECT id, name, price FROM products WHERE id = @id",
        Read, ("@id", id)).SingleOrDefault();

    public IReadOnlyList<Product> Search(string name) => database.Query(
        "SELECT id, name, price FROM products WHERE name LIKE @name",
        Read, ("@name", $"%{name}%"));

    private static Product Read(DbDataReader row) => new()
    {
        Id = row.GetInt32(0),
        Name = row.GetString(1),
        Price = row.GetDecimal(2)
    };
}
