using System.Collections.Generic;
using StoreApi.Data;
using StoreApi.Models;

namespace StoreApi.Services;

public sealed class ProductService(ProductRepository products)
{
    public Product? GetById(int id) => products.FindById(id);

    public IReadOnlyList<Product> Search(string name) => products.Search(name.Trim());
}
