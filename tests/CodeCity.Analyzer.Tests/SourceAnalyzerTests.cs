using Xunit;

namespace CodeCity.Analyzer.Tests;

public sealed class SourceAnalyzerTests : IDisposable
{
    private readonly string root = Directory.CreateDirectory(
        Path.Combine(AppContext.BaseDirectory, Guid.NewGuid().ToString("N"))).FullName;

    public void Dispose() => Directory.Delete(root, recursive: true);

    [Fact]
    public void ReadsSourceWithoutBuildingRunningOrIncludingGeneratedFiles()
    {
        var marker = Path.Combine(root, "executed.txt");
        var project = Write("Fixture.csproj", $"""
            <Project Sdk="Microsoft.NET.Sdk.Web" InitialTargets="Probe">
              <PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup>
              <Target Name="Probe">
                <WriteLinesToFile File="{marker}" Lines="built" />
              </Target>
            </Project>
            """);
        Write("Program.cs", $$"""
            System.IO.File.WriteAllText(@"{{marker}}", "ran");
            namespace Fixture { public class Visible {} }
            """);
        Write("bin/Generated.cs", "public class InBin {}");
        Write("obj/Generated.cs", "public class InObj {}");
        Write("Nested/Other.csproj", "<Project />");
        Write("Nested/Other.cs", "public class InOtherProject {}");

        var result = SourceAnalyzer.Analyze(project);

        Assert.False(File.Exists(marker));
        Assert.Equal("Fixture.Visible", Assert.Single(result.Classes).Id);
    }

    [Fact]
    public void ResolvesTheExactOverloadAndSkipsDeferredBodiesAndMethodGroups()
    {
        var result = Analyze("""
            namespace Fixture;
            public class Caller
            {
                public void Run()
                {
                    Target.Save(42);
                    System.Action<string> methodGroup = Target.Save;
                    System.Action deferred = () => Target.Save("lambda");
                    void Local() => Target.Save("local");
                }
            }
            public static class Target
            {
                public static void Save(int n) { }
                public static void Save(string text) { }
            }
            """);

        var call = Assert.Single(result.Calls);
        Assert.Equal("M:Fixture.Caller.Run", call.From);
        Assert.Equal("M:Fixture.Target.Save(System.Int32)", call.To);
        Assert.Equal("verified", call.Confidence);
        Assert.Equal("Fixture.cs", call.Location.File);
        Assert.Equal(6, call.Location.Line);
    }

    [Fact]
    public void ReportsAnUnboundCallWithoutLinkingAnUnrelatedMethodOfTheSameName()
    {
        var result = Analyze("""
            namespace Fixture;
            public class Caller { public void Run() => Missing.Save(); }
            public class Other { public static void Save() { } }
            """);

        Assert.Contains(result.Diagnostics, message => message.Contains("CS0103"));
        Assert.Empty(result.Calls);
    }

    [Fact]
    public void ExcludesNonActionsAndLookalikeHttpAttributes()
    {
        var result = Analyze("""
            using Microsoft.AspNetCore.Mvc;
            namespace Fixture;
            public class HttpGetAttribute : System.Attribute { }
            [ApiController, Route("api/items")]
            public class ItemsController : ControllerBase
            {
                [HttpGet] public void Lookalike() { }
                [HttpPost, NonAction] public void Helper() { }
                [HttpPut("{id}")] public void Update(int id) { }
            }
            """);

        Assert.Empty(result.Diagnostics);
        var endpoint = Assert.Single(result.Endpoints);
        Assert.Equal("PUT", endpoint.Verb);
        Assert.Equal("/api/items/{id}", endpoint.Route);
    }

    [Fact]
    public void UnresolvedTemplateDoesNotBecomeAnEndpointAtTheControllerPrefix()
    {
        var result = Analyze("""
            using Microsoft.AspNetCore.Mvc;
            namespace Fixture;
            [Route("api/items")]
            public class ItemsController : ControllerBase
            {
                [HttpGet(Unknown.Name)] public void Get() { }
            }
            """);

        Assert.NotEmpty(result.Diagnostics);
        Assert.Empty(result.Endpoints);
    }

    [Fact]
    public void ExpandsRouteTokensAndPreservesAbsoluteOverrides()
    {
        var result = Analyze("""
            using Microsoft.AspNetCore.Mvc;
            namespace Fixture;
            [Route("api/[controller]")]
            public class ItemsController : ControllerBase
            {
                [HttpPost("[action]")] public void Create() { }
                [HttpGet("~/absolute")] public void List() { }
            }
            """);

        Assert.Empty(result.Diagnostics);
        Assert.Equal(new[] { "GET /absolute", "POST /api/Items/Create" },
            result.Endpoints.Select(e => $"{e.Verb} {e.Route}").Order());
    }

    [Theory]
    [InlineData("")]
    [InlineData("services.AddScoped<IRepo, A>(); services.AddScoped<IRepo, B>();")]
    [InlineData("services.AddScoped<IRepo, A>(); services.AddScoped<IRepo>(_ => new B());")]
    public void DoesNotGuessAnImplementationWithoutAUniqueRegistration(string registrations)
    {
        var result = Analyze($$"""
            using Microsoft.Extensions.DependencyInjection;
            namespace Fixture;
            public interface IRepo { void Save(); }
            public class A : IRepo { public void Save() { } }
            public class B : IRepo { public void Save() { } }
            public class Consumer(IRepo repo) { public void Run() => repo.Save(); }
            public class Startup
            {
                public void Configure(IServiceCollection services) { {{registrations}} }
            }
            """);

        var consumer = Assert.Single(result.Classes, c => c.Name == "Consumer");
        var run = Assert.Single(consumer.Methods);
        Assert.Contains(result.Diagnostics, message => message.Contains("IRepo.Save"));
        Assert.DoesNotContain(result.Calls, c => c.From == run.Id);
        Assert.DoesNotContain("Fixture.A", consumer.Dependencies);
        Assert.DoesNotContain("Fixture.B", consumer.Dependencies);
    }

    private Analysis Analyze(string source)
    {
        Write("Fixture.cs", source);
        return SourceAnalyzer.Analyze(Write("Fixture.csproj", """<Project Sdk="Microsoft.NET.Sdk.Web" />"""));
    }

    private string Write(string file, string text)
    {
        var path = Path.Combine(root, file);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, text);
        return path;
    }
}
