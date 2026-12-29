using Microsoft.AspNetCore.Mvc;
using StoreApi.Models;
using StoreApi.Services;

namespace StoreApi.Controllers;

[ApiController]
[Route("api/customers")]
public sealed class CustomersController(CustomerService customers) : ControllerBase
{
    [HttpGet("{id}")]
    public ActionResult<Customer> GetById(int id) =>
        customers.GetById(id) is { } customer ? Ok(customer) : NotFound();
}
