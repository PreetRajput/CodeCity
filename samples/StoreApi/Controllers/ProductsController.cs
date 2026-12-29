using System.Collections.Generic;
using Microsoft.AspNetCore.Mvc;
using StoreApi.Models;
using StoreApi.Services;

namespace StoreApi.Controllers;

[ApiController]
[Route("api/products")]
public sealed class ProductsController(ProductService products) : ControllerBase
{
    [HttpGet("{id}")]
    public ActionResult<Product> GetById(int id) =>
        products.GetById(id) is { } product ? Ok(product) : NotFound();

    [HttpGet]
    public IReadOnlyList<Product> Search([FromQuery] string name) =>
        products.Search(name);
}
