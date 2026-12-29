using System.Runtime.CompilerServices;
using Xunit;

namespace CodeCity.Analyzer.Tests;

public sealed class StoreApiTests
{
    // Read the actual sample as text. It is deliberately absent from the project references.
    private static string SampleRoot([CallerFilePath] string testFile = "") =>
        Path.GetFullPath(Path.Combine(Path.GetDirectoryName(testFile)!, "../../samples/StoreApi"));

    private static readonly Analysis Store =
        SourceAnalyzer.Analyze(Path.Combine(SampleRoot(), "StoreApi.csproj"));

    [Fact]
    public void FindsTheFourDistrictsAndSourceBackedBuildings()
    {
        Assert.Empty(Store.Diagnostics);
        Assert.Equal("StoreApi", Store.Project);
        Assert.Equal(
            new[] { ("StoreApi.Controllers", 4), ("StoreApi.Data", 5), ("StoreApi.Models", 4), ("StoreApi.Services", 4) },
            Store.Classes.GroupBy(c => c.Namespace).OrderBy(g => g.Key).Select(g => (g.Key, g.Count())));
        Assert.Equal(4, Store.Classes.Count(c => c.Kind == "controller"));
        Assert.Equal(34, Store.Classes.Sum(c => c.Methods.Count));
        Assert.DoesNotContain(Store.Classes, c => c.Name == "IOrderRepository");

        var orders = Assert.Single(Store.Classes, c => c.Id == "StoreApi.Controllers.OrdersController");
        Assert.Equal("controller", orders.Kind);
        Assert.Contains("StoreApi.Services.OrderService", orders.Dependencies);
        Assert.Equal("Controllers/OrdersController.cs", orders.Location.File);
        Assert.Contains("class OrdersController", Line(orders.Location.File, orders.Location.Line));
        var action = Assert.Single(orders.Methods, m => m.Name == "GetById");
        Assert.Contains("GetById(", Line(action.Location.File, action.Location.Line));
    }

    [Fact]
    public void DiscoversOnlyTheDeclaredVerbAndRoutePairs()
    {
        string[] expected =
        [
            "GET /api/orders/{id}", "GET /api/orders", "POST /api/orders", "DELETE /api/orders/{id}",
            "GET /api/products/{id}", "GET /api/products", "GET /api/customers/{id}",
            "GET /api/inventory/{productId}", "PUT /api/inventory/{productId}", "GET /api/inventory/low-stock"
        ];

        Assert.Equal(expected.Order(), Store.Endpoints.Select(e => $"{e.Verb} {e.Route}").Order());
        var actions = Store.Classes.Where(c => c.Kind == "controller").SelectMany(c => c.Methods);
        Assert.All(Store.Endpoints, e => Assert.Single(actions, m => m.Id == e.MethodId));
    }

    [Fact]
    public void GetOrderFollowsOnlyItsOwnCallsAndMarksOnlyTheDiHopAsInferred()
    {
        var endpoint = Assert.Single(Store.Endpoints, e => e.Verb == "GET" && e.Route == "/api/orders/{id}");
        var action = MethodId("OrdersController", "GetById");
        var service = MethodId("OrderService", "GetById");
        var repository = MethodId("OrderRepository", "FindById");
        var database = MethodId("StoreDatabase", "Query");

        Assert.Equal(action, endpoint.MethodId);
        AssertHop(action, service, "verified", "GetById(");
        var inferred = AssertHop(service, repository, "inferred", "FindById(");
        Assert.Contains("AddScoped<IOrderRepository, OrderRepository>", inferred.Evidence);
        Assert.Contains("Program.cs:", inferred.Evidence);
        var dependencies = Store.Classes.Single(c => c.Name == "OrderService").Dependencies;
        Assert.DoesNotContain("StoreApi.Data.OrderRepository", dependencies);
        AssertHop(repository, database, "verified", "Query");
        Assert.DoesNotContain(Store.Calls, call => call.From == database);
    }

    [Fact]
    public void CreateOrderPreservesAllThreePossibleBranches()
    {
        var create = MethodId("OrderService", "Create");
        var endpoint = Assert.Single(Store.Endpoints, e => e.Verb == "POST" && e.Route == "/api/orders");
        AssertHop(endpoint.MethodId, create, "verified", "Create(");
        AssertHop(MethodId("OrderRepository", "Insert"), MethodId("StoreDatabase", "Query"), "verified", "Query");
        var branches = Store.Calls.Where(c => c.From == create).Select(c => (c.To, c.Confidence));
        var expected = new[]
        {
            (MethodId("CustomerService", "GetById"), "verified"),
            (MethodId("ProductService", "GetById"), "verified"),
            (MethodId("OrderRepository", "Insert"), "inferred")
        };
        Assert.Equal(expected.Order(), branches.Order());
    }

    [Theory]
    [InlineData("GET /api/customers/{id}", "Customer", "GetById", "FindById", "verified")]
    [InlineData("GET /api/products", "Product", "Search", "Search", "verified")]
    [InlineData("GET /api/products/{id}", "Product", "GetById", "FindById", "verified")]
    [InlineData("GET /api/inventory/{productId}", "Inventory", "GetByProduct", "FindByProduct", "verified")]
    [InlineData("GET /api/inventory/low-stock", "Inventory", "LowStock", "ListBelow", "verified")]
    [InlineData("PUT /api/inventory/{productId}", "Inventory", "SetQuantity", "UpdateQuantity", "verified")]
    [InlineData("GET /api/orders", "Order", "ListForCustomer", "ListForCustomer", "inferred")]
    [InlineData("DELETE /api/orders/{id}", "Order", "Delete", "Delete", "inferred")]
    public void FollowsEachRemainingActionThroughItsOwnServiceAndRepository(
        string request, string entity, string serviceMethod, string repositoryMethod, string confidence)
    {
        var endpoint = Assert.Single(Store.Endpoints, e => $"{e.Verb} {e.Route}" == request);
        var service = MethodId(entity + "Service", serviceMethod);
        var repository = MethodId(entity + "Repository", repositoryMethod);
        AssertHop(endpoint.MethodId, service, "verified", serviceMethod + "(");
        AssertHop(service, repository, confidence, repositoryMethod + "(");
        AssertHop(repository, MethodId("StoreDatabase", "Query"), "verified", "Query");
    }

    private static string MethodId(string type, string name) =>
        Store.Classes.Single(c => c.Name == type).Methods.Single(m => m.Name == name).Id;

    private static Call AssertHop(string from, string to, string confidence, string callText)
    {
        var hop = Assert.Single(Store.Calls, c => c.From == from);
        Assert.Equal(to, hop.To);
        Assert.Equal(confidence, hop.Confidence);
        Assert.False(string.IsNullOrWhiteSpace(hop.Evidence));
        Assert.Contains(callText, Line(hop.Location.File, hop.Location.Line));
        return hop;
    }

    private static string Line(string file, int number) =>
        File.ReadLines(Path.Combine(SampleRoot(), file)).ElementAt(number - 1);
}
