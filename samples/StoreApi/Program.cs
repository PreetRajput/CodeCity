using System;
using System.Data.Common;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using StoreApi.Data;
using StoreApi.Services;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddControllers();
builder.Services.AddScoped<OrderService>();
builder.Services.AddScoped<ProductService>();
builder.Services.AddScoped<CustomerService>();
builder.Services.AddScoped<InventoryService>();
builder.Services.AddScoped<IOrderRepository, OrderRepository>();
builder.Services.AddScoped<ProductRepository>();
builder.Services.AddScoped<CustomerRepository>();
builder.Services.AddScoped<InventoryRepository>();
builder.Services.AddScoped<StoreDatabase>();

// This analysis fixture intentionally ships without a provider, schema or credentials.
builder.Services.AddScoped<DbConnection>(_ =>
{
    var provider = builder.Configuration["StoreProvider"]
        ?? throw new InvalidOperationException("A registered store provider is required.");
    var connection = DbProviderFactories.GetFactory(provider).CreateConnection()
        ?? throw new InvalidOperationException("The provider did not create a connection.");
    connection.ConnectionString = builder.Configuration.GetConnectionString("Store")
        ?? throw new InvalidOperationException("The Store connection string is required.");
    return connection;
});

var app = builder.Build();
app.MapControllers();
app.Run();
