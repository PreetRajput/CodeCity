using System.Net;
using System.Text.Json;
using CodeCity.Analyzer.Import;
using Xunit;

namespace CodeCity.Analyzer.Tests;

public sealed class PullRequestTests
{
    private const string Url = "https://github.com/example/Store/pull/42";
    private static readonly string Tip = new('a', 40);
    private static readonly string Ancestor = new('b', 40);
    private static readonly string Head = new('c', 40);

    private sealed class GitHub(string? fork = "author/Store", bool secret = false, bool missing = false)
        : HttpMessageHandler
    {
        public List<string> Requests { get; } = [];
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            token.ThrowIfCancellationRequested();
            Assert.Equal(HttpMethod.Get, request.Method);
            Assert.Null(request.Headers.Authorization);
            var uri = request.RequestUri!;
            Requests.Add(uri.AbsoluteUri);
            object value = uri.AbsolutePath switch
            {
                "/repos/example/Store/pulls/42" => new
                {
                    number = 42, title = "Tighten lookup", user = new { login = "dev" }, body = "Review this change.",
                    @base = new { repo = new { full_name = "example/Store", @private = false }, sha = Tip },
                    head = new { repo = fork == null ? null : new { full_name = fork, @private = secret }, sha = Head }
                },
                "/repos/example/Store" => new { @private = secret },
                var path when path.Contains("/compare/") => new
                {
                    merge_base_commit = missing ? null : new { sha = Ancestor }
                },
                _ => new { }
            };
            return Task.FromResult(new HttpResponseMessage(uri.Host == "codeload.github.com" ?
                HttpStatusCode.NotFound : HttpStatusCode.OK) { Content = new StringContent(JsonSerializer.Serialize(value)) });
        }
    }

    [Theory]
    [InlineData("author/Store", "/files")]
    [InlineData("example/Store", "")]
    public async Task UsesTheMergeBaseNotTheBaseTipAndPinsForkHead(string fork, string suffix)
    {
        var handler = new GitHub(fork);
        using var client = new HttpClient(handler);
        var pull = Assert.IsType<PullRequest>(await new GitHubImport(client).Run(new("pull", Url + suffix), _ => {}, default));
        Assert.Equal(new PullRequest("example/Store", 42, "Tighten lookup", "dev", "Review this change.",
            Tip, Ancestor, fork, Head), pull);
        Assert.Equal(new[] {
            "https://api.github.com/repos/example/Store/pulls/42",
            $"https://api.github.com/repos/example/Store/compare/{Tip}...{Head}?per_page=1"
        }, handler.Requests);
    }

    [Theory]
    [InlineData("https://example.org/example/Store/pull/1")]
    [InlineData("https://github.com/example/Store/pull/0")]
    [InlineData("https://github.com/example/Store/pull/1?access_token=sensitive")]
    [InlineData("https://github.com/example/../pull/42")]
    [InlineData("https://github.com/example/Store/issues/42")]
    [InlineData("https://github.com/example/Store/pull/42/../../x")]
    [InlineData("https://github.com/example/Store/pull/2147483648")]
    [InlineData("https://github.com/example/Store/pull/42#fragment")]
    [InlineData("https://github.com/example/Store/pull/42%2Ffiles")]
    public async Task InvalidPullUrlsNeverReachGitHub(string url)
    {
        var handler = new GitHub();
        using var client = new HttpClient(handler);
        await Assert.ThrowsAsync<ArgumentException>(() =>
            new GitHubImport(client).Run(new("pull", url), _ => {}, default));
        Assert.Empty(handler.Requests);
    }

    [Theory]
    [InlineData(null, false)]
    [InlineData("author/Store", true)]
    public async Task MissingOrPrivateForkStopsBeforeComparison(string? fork, bool secret)
    {
        var handler = new GitHub(fork, secret);
        using var client = new HttpClient(handler);
        var error = await Assert.ThrowsAsync<InvalidDataException>(() =>
            new GitHubImport(client).Run(new("pull", Url), _ => {}, default));
        Assert.Contains("fork", error.Message);
        Assert.Single(handler.Requests);
    }

    [Fact]
    public async Task MissingAncestorDoesNotFallBackToBranchTip()
    {
        var handler = new GitHub(missing: true);
        using var client = new HttpClient(handler);
        var error = await Assert.ThrowsAsync<InvalidDataException>(() =>
            new GitHubImport(client).Run(new("pull", Url), _ => {}, default));
        Assert.Contains("common ancestor", error.Message);
    }

    [Fact]
    public async Task UnavailablePinDoesNotRetryAtHead()
    {
        var handler = new GitHub();
        using var client = new HttpClient(handler);
        var error = await Assert.ThrowsAsync<InvalidDataException>(() =>
            new GitHubImport(client).Run(new("pin", "https://github.com/example/Store", Commit: Ancestor), _ => {}, default));
        Assert.Contains("commit", error.Message);
        Assert.Equal($"https://codeload.github.com/example/Store/zip/{Ancestor}", handler.Requests.Last());
        Assert.Equal(2, handler.Requests.Count);
    }
}
