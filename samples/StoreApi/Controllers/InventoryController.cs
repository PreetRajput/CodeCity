using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Mvc;
using StoreApi.Models;
using StoreApi.Services;

namespace StoreApi.Controllers;

[ApiController]
[Route("api/inventory")]
public sealed class InventoryController(InventoryService inventory) : ControllerBase
{
    [HttpGet("{productId}")]
    public ActionResult<InventoryItem> GetByProduct(int productId) =>
        inventory.GetByProduct(productId) is { } item ? Ok(item) : NotFound();

    [HttpGet("low-stock")]
    public IReadOnlyList<InventoryItem> LowStock() => inventory.LowStock();

    [HttpPut("{productId}")]
    public ActionResult<InventoryItem> SetQuantity(int productId, [FromBody, Range(0, int.MaxValue)] int quantity) =>
        inventory.SetQuantity(productId, quantity) is { } item ? Ok(item) : NotFound();
}
