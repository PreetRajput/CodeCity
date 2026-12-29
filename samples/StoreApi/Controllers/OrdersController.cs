using System.Collections.Generic;
using Microsoft.AspNetCore.Mvc;
using StoreApi.Models;
using StoreApi.Services;

namespace StoreApi.Controllers;

[ApiController]
[Route("api/orders")]
public sealed class OrdersController(OrderService orders) : ControllerBase
{
    [HttpGet("{id}")]
    public ActionResult<Order> GetById(int id) =>
        orders.GetById(id) is { } order ? Ok(order) : NotFound();

    [HttpGet]
    public IReadOnlyList<Order> ListForCustomer([FromQuery] int customerId) =>
        orders.ListForCustomer(customerId);

    [HttpPost]
    public ActionResult<Order> Create(Order draft) =>
        orders.Create(draft) is { } order
            ? CreatedAtAction(nameof(GetById), new { id = order.Id }, order)
            : BadRequest("Unknown customer or product.");

    [HttpDelete("{id}")]
    public IActionResult Delete(int id) =>
        orders.Delete(id) ? NoContent() : NotFound();
}
