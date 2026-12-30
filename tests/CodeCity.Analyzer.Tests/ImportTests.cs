using System.IO.Compression;
using System.Net;
using System.Xml;
using CodeCity.Analyzer.Import;
using Xunit;

namespace CodeCity.Analyzer.Tests;

public sealed class ImportTests
{
    private const string Url = "https://github.com/example/Store.git";
    private const string Sha = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    private const string Head = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    private static readonly Repository Repo = new("example/Store", "main", Sha);
    private static readonly Dictionary<string, string> Files = new()
    {
        ["Api/Api.csproj"] = """
            <Project Sdk="Microsoft.NET.Sdk.Web">
              <PropertyGroup><ImplicitUsings>enable</ImplicitUsings></PropertyGroup>
              <ItemGroup><ProjectReference Include="..\Core\Core.csproj"/></ItemGroup>
              <Target Name="Build"><Error Text="The importer must never execute this target."/></Target>
            </Project>
            """,
        ["Api/Items.cs"] = """
            using Microsoft.AspNetCore.Mvc;
            using Core;
            [Route("items")]
            public class ItemsController(ItemService service) : ControllerBase
            {
                [HttpGet] public string Get() => service.Read();
            }
            public static class Setup
            {
                public static void Register(IServiceCollection services) => services.AddScoped<IStore, Store>();
            }
            """,
        ["Core/Core.csproj"] = "<Project />",
        ["Core/Service.cs"] = """
            namespace Core;
            public interface IStore { string Load(); }
            public class Store : IStore { public string Load() => "item"; }
            public class ItemService
            {
                private readonly IStore store;
                public ItemService(IStore store) { this.store = store; }
                public string Read() => store.Load();
            }
            """,
        ["Other/Other.csproj"] = "<Project />",
        ["Other/Service.cs"] = "namespace Core; public class ItemService { public string Read() => \"other\"; }",
    };

    [Fact]
    public async Task HistoryIsPagedAndPinnedWithoutDownloadingCode()
    {
        var handler = new GitHubStub();
        using var http = new HttpClient(handler);
        var history = Assert.IsType<History>(await new GitHubImport(http).Run(
            new("history", Url, "main", Sha, 2), _ => { }, default));
        var commit = Assert.Single(history.Commits);
        Assert.Equal(Head, commit.Sha);
        Assert.Equal("Fixture Author", commit.Author);
        Assert.Equal("Subject\n\nDetails", commit.Message);
        Assert.Equal(DateTimeOffset.Parse("2025-02-03T12:00:00Z"), commit.Date);
        Assert.False(history.More);
        Assert.Equal($"https://api.github.com/repos/example/Store/commits?sha={Sha}&per_page=30&page=2",
            Assert.Single(handler.Requests));
    }

    [Fact]
    public void TopLevelStatementsAreNotASecondDeclarationOfPartialProgram()
    {
        var files = new Dictionary<string, string>
        {
            ["App.csproj"] = "<Project />",
            ["Program.cs"] = "System.Console.WriteLine(1);\npublic partial class Program {}\nclass Other {}"
        };
        var snapshot = SourceAnalyzer.AnalyzeRepository(Repo, files);
        var program = snapshot.Classes.Single(c => c.Name == "Program");
        var range = Assert.Single(program.Declarations);
        Assert.Equal("public partial class Program {}", files[range.File][range.Start..range.End]);
        Assert.Equal(2, range.Line);
    }

    [Fact]
    public void SourceRangesIsolateSharedFilesAndPreservePartialDeclarations()
    {
        var files = new Dictionary<string, string>
        {
            ["App.csproj"] = "<Project />",
            ["Shared.cs"] = "// 🌆\r\npublic partial class A { public int Read() => 1; }\r\npublic class B {}",
            ["Part.cs"] = "public partial class A { public int Size { get; set; } }"
        };
        var snapshot = SourceAnalyzer.AnalyzeRepository(Repo, files);
        var a = snapshot.Classes.Single(c => c.Name == "A");
        Assert.Equal(2, a.Declarations.Length);
        var range = Assert.Single(a.Methods).Declarations.Single();
        Assert.Equal("public int Read() => 1;", files[range.File][range.Start..range.End]);
        Assert.Equal(2, range.Line);
        files["Shared.cs"] = files["Shared.cs"].Replace("=> 1", "=> 2");
        var updated = SourceAnalyzer.AnalyzeRepository(Repo, files);
        Assert.Equal(a.Surface, updated.Classes.Single(c => c.Name == "A").Surface);
        files["Part.cs"] = files["Part.cs"].Replace("Size", "Count");
        Assert.NotEqual(a.Surface, SourceAnalyzer.AnalyzeRepository(Repo, files).Classes.Single(c => c.Name == "A").Surface);
    }

    [Fact]
    public void SeparatesProjectsAndPreservesSourceAndResolutionAcrossExplicitReferences()
    {
        var graph = SourceAnalyzer.AnalyzeRepository(Repo, Files);
        Assert.Empty(graph.Diagnostics);
        Assert.Equal(3, graph.Projects.Count);
        Assert.Equal(2, graph.Classes.Count(c => c.Name == "ItemService"));
        var entry = Assert.Single(graph.Endpoints);
        Assert.Equal("/items", entry.Route);
        var direct = Assert.Single(graph.Calls, c => c.From == entry.MethodId);
        Assert.Equal("verified", direct.Confidence);
        Assert.StartsWith("Core/Core.csproj::", direct.To);
        Assert.Contains("Core/Core.csproj::Core.ItemService", graph.Classes.Single(c => c.Kind == "controller").Dependencies);
        var inferred = Assert.Single(graph.Calls, c => c.From == direct.To);
        Assert.Equal("inferred", inferred.Confidence);
        Assert.Contains("Api/Items.cs:", inferred.Evidence);
        Assert.Equal("Core/Service.cs", inferred.Location.File);
        Assert.Contains("store.Load()", graph.Sources[inferred.Location.File].Split('\n')[inferred.Location.Line - 1]);
        Assert.DoesNotContain(graph.Calls, c => c.To.StartsWith("Other/"));
    }

    [Fact]
    public void NoImplicitLinkToUnreferencedProject()
    {
        var files = new Dictionary<string, string>(Files) { ["Api/Api.csproj"] = "<Project/>" };
        var graph = SourceAnalyzer.AnalyzeRepository(Repo, files);
        Assert.NotEmpty(graph.Diagnostics);
        Assert.Empty(graph.Calls);
    }

    [Fact]
    public void RejectsDoctypesAndCircularProjectReferences()
    {
        var files = new Dictionary<string, string>(Files) { ["Core/Core.csproj"] = "<!DOCTYPE Project><Project/>" };
        Assert.Throws<XmlException>(() => SourceAnalyzer.AnalyzeRepository(Repo, files));
        files["Core/Core.csproj"] = """<Project><ProjectReference Include="../Api/Api.csproj"/></Project>""";
        Assert.Throws<InvalidDataException>(() => SourceAnalyzer.AnalyzeRepository(Repo, files));
    }

    [Theory]
    [InlineData("http://github.com/x/y")]
    [InlineData("https://github.com.evil.test/x/y")]
    [InlineData("https://github.com@localhost/x/y")]
    [InlineData("https://github.com/x/..")]
    [InlineData("https://github.com/x/y?token=test")]
    [InlineData("file:///example")]
    [InlineData("https://github.com/example/store%2Fother")]
    [InlineData("https://github.com/example/store#main")]
    [InlineData("https://github.com:443/example/store")]
    [InlineData("https://github.com/owner/store/../data")]
    public async Task RejectsNonRepositoryUrlsBeforeNetworkAccess(string url)
    {
        var handler = new GitHubStub();
        using var http = new HttpClient(handler);
        await Assert.ThrowsAsync<ArgumentException>(() =>
            new GitHubImport(http).Run(new("branches", url), _ => { }, default));
        Assert.Empty(handler.Requests);
    }

    [Fact]
    public async Task ResolvesBranchesAndPinsArchiveToAnAncestor()
    {
        var handler = new GitHubStub();
        using var http = new HttpClient(handler);
        var importer = new GitHubImport(http);
        var list = Assert.IsType<BranchList>(await importer.Run(new("branches", Url), _ => { }, default));
        Assert.Equal(new Branch("main", Head), Assert.Single(list.Branches));
        var progress = new List<string>();
        var result = Assert.IsType<Analysis>(await importer.Run(new("analyze", Url, "main", Sha), progress.Add, default));
        Assert.Equal(Repo, result.Repository);
        Assert.Contains("Indexing 3/3", progress[^2]);
        Assert.StartsWith("Tracing calls", progress[^1]);
        Assert.Equal($"https://codeload.github.com/example/Store/zip/{Sha}", handler.Requests.Last());
        Assert.Equal(3, result.Projects.Count);
        Assert.DoesNotContain("obj/Hidden.cs", result.Sources.Keys);
    }

    [Fact]
    public async Task RejectsACommitOffTheBranchAndHonorsCancellation()
    {
        var handler = new GitHubStub();
        using var http = new HttpClient(handler);
        var importer = new GitHubImport(http);
        await Assert.ThrowsAsync<InvalidDataException>(() =>
            importer.Run(new("analyze", Url, "main", new string('c', 40)), _ => { }, default));
        Assert.DoesNotContain(handler.Requests, u => u.Contains("codeload"));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            importer.Run(new("branches", Url), _ => { }, new CancellationToken(true)));
    }

    [Fact]
    public async Task RejectsShortCommitIdsBeforeNetworkAccess()
    {
        var handler = new GitHubStub();
        using var http = new HttpClient(handler);
        await Assert.ThrowsAsync<ArgumentException>(() =>
            new GitHubImport(http).Run(new("analyze", Url, "main", "abc123"), _ => { }, default));
        Assert.Empty(handler.Requests);
    }

    [Fact]
    public void RejectsMissingAndOversizedProjectSets()
    {
        Assert.Throws<InvalidDataException>(() =>
            SourceAnalyzer.AnalyzeRepository(Repo, new Dictionary<string, string>()));
        var files = Enumerable.Range(0, 41).ToDictionary(i => $"{i}/P.csproj", _ => "<Project />");
        Assert.Throws<InvalidDataException>(() => SourceAnalyzer.AnalyzeRepository(Repo, files));
    }

    [Theory]
    [InlineData("root/../file.cs", false)]
    [InlineData("root/file.cs", true)]
    [InlineData("root/C:/file.cs", false)]
    [InlineData("root/large.cs", false)]
    public void RejectsUnsafeOrOversizedInputs(string entry, bool symlink)
    {
        using var stream = Zip(new() { [entry] = new string('x', entry.Contains("large") ? 524289 : 1) }, symlink);
        Assert.Throws<InvalidDataException>(() => SourceArchive.Read(stream, default));
    }

    private static MemoryStream Zip(Dictionary<string, string> files, bool link = false)
    {
        var bytes = new MemoryStream();
        using (var zip = new ZipArchive(bytes, ZipArchiveMode.Create, true))
            foreach (var pair in files)
            {
                var entry = zip.CreateEntry(pair.Key);
                if (link) entry.ExternalAttributes = unchecked((int)0xA0000000);
                using var writer = new StreamWriter(entry.Open());
                writer.Write(pair.Value);
            }
        bytes.Position = 0;
        return bytes;
    }

    private sealed class GitHubStub : HttpMessageHandler
    {
        public List<string> Requests { get; } = [];
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            token.ThrowIfCancellationRequested();
            Assert.Null(request.Headers.Authorization);
            Requests.Add(request.RequestUri!.AbsoluteUri);
            var files = Files.ToDictionary(p => "root/" + p.Key, p => p.Value);
            files.Add("root/obj/Hidden.cs", "class Hidden {}");
            HttpContent content = request.RequestUri.AbsolutePath switch
            {
                "/repos/example/Store" => new StringContent("""{"private":false,"default_branch":"main"}"""),
                "/repos/example/Store/commits" => new StringContent("""
                    [{"sha":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","commit":{"message":"Subject\n\nDetails",
                      "author":{"name":"Fixture Author","date":"2025-02-03T12:00:00Z"}}}]
                    """),
                "/repos/example/Store/branches" => new StringContent($"[{{\"name\":\"main\",\"commit\":{{\"sha\":\"{Head}\"}}}}]"),
                "/repos/example/Store/branches/main" => new StringContent($"{{\"commit\":{{\"sha\":\"{Head}\"}}}}"),
                var path when path.Contains("/compare/") => new StringContent($"{{\"merge_base_commit\":{{\"sha\":\"{Sha}\"}}}}"),
                _ => new StreamContent(Zip(files))
            };
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = content });
        }
    }
}
