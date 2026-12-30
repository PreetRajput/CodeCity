using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace CodeCity.Analyzer.Import;

public sealed record ImportRequest(string Action, string Url, string? Branch = null, string? Commit = null, int Page = 1);
public sealed record Branch(string Name, string Sha);
public sealed record Repository(string Name, string Branch, string Commit);
public sealed record BranchList(string DefaultBranch, Branch[] Branches, bool More);
public sealed record Revision(string Sha, string Message, string Author, DateTimeOffset Date);
public sealed record History(Revision[] Commits, bool More);

public sealed partial class GitHubImport(HttpClient http)
{
    [GeneratedRegex(@"^https://github\.com/([a-z0-9][a-z0-9-]{0,38}/[a-z0-9_.-]{1,100}?)(?:\.git)?/?\z",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex UrlPattern();

    [GeneratedRegex(@"\A[0-9a-fA-F]{40}\z")]
    private static partial Regex ShaPattern();

    internal static string ParseUrl(string url)
    {
        var match = UrlPattern().Match(url.Trim());
        if (!match.Success || match.Groups[1].Value.Split('/')[1] is "." or "..")
            throw new ArgumentException("Enter a public repository URL like https://github.com/owner/repo.");
        return match.Groups[1].Value;
    }

    public async Task<object> Run(ImportRequest request, Action<string> progress, CancellationToken token)
    {
        if (request.Action == "pull") return await ReadPull(request.Url, progress, token);
        var name = ParseUrl(request.Url ?? "");
        var api = $"https://api.github.com/repos/{name}";
        if (request.Action == "pin")
        {
            // A PR branch can disappear after merge. The archive must always be
            // addressed by an exact commit, independently of moving branch names.
            var commit = CommitId(request.Commit);
            progress("Checking public repository access");
            var info = await Json(api, token);
            if (info.GetProperty("private").GetBoolean())
                throw new InvalidDataException("Only public GitHub repositories are supported.");
            return await Snapshot(new(name, "pinned", commit), progress, token);
        }
        if (request.Action == "branches")
        {
            if (request.Page is < 1 or > 100) throw new ArgumentException("Invalid branch page.");
            progress("Reading public branches");
            var info = await Json(api, token);
            if (info.GetProperty("private").GetBoolean())
                throw new InvalidDataException("Only public GitHub repositories are supported.");
            var list = await Json($"{api}/branches?per_page=100&page={request.Page}", token);
            var branches = list.EnumerateArray().Select(b => new Branch(
                b.GetProperty("name").GetString()!, b.GetProperty("commit").GetProperty("sha").GetString()!)).ToArray();
            if (request.Page == 1 && branches.Length == 0)
                throw new InvalidDataException("This repository has no branches.");
            return new BranchList(info.GetProperty("default_branch").GetString()!, branches, branches.Length == 100);
        }

        if (request.Action is not ("analyze" or "history") || string.IsNullOrWhiteSpace(request.Branch) ||
            request.Branch.Length > 255 || request.Branch.Contains("..") || request.Branch.Any(char.IsControl))
            throw new ArgumentException("Choose a branch first.");
        if (!ShaPattern().IsMatch(request.Commit ?? ""))
            throw new ArgumentException("Enter the full 40-character commit SHA.");

        var sha = request.Commit!.ToLowerInvariant();
        if (request.Action == "history")
        {
            if (request.Page < 1) throw new ArgumentException("Invalid commit page.");
            progress("Reading commit history");
            // Anchor every page at the imported commit, even if the branch advances.
            var list = await Json($"{api}/commits?sha={sha}&per_page=30&page={request.Page}", token);
            var commits = list.EnumerateArray().Select(item =>
            {
                var commit = item.GetProperty("commit");
                var author = commit.GetProperty("author");
                if (author.ValueKind == JsonValueKind.Null) author = commit.GetProperty("committer");
                return new Revision(item.GetProperty("sha").GetString()!, commit.GetProperty("message").GetString()!,
                    author.GetProperty("name").GetString()!, author.GetProperty("date").GetDateTimeOffset());
            }).ToArray();
            return new History(commits, commits.Length == 30);
        }

        progress("Verifying branch and commit");
        var branch = await Json($"{api}/branches/{Uri.EscapeDataString(request.Branch)}", token);
        var head = branch.GetProperty("commit").GetProperty("sha").GetString()!;
        if (head != sha)
        {
            // An older pin must still be an ancestor of this branch's current head.
            var compare = await Json($"{api}/compare/{sha}...{head}?per_page=1", token);
            if (compare.GetProperty("merge_base_commit").GetProperty("sha").GetString() != sha)
                throw new InvalidDataException("The commit is not on the selected branch. Check the SHA or reload branches.");
        }

        return await Snapshot(new(name, request.Branch, sha), progress, token);
    }

    private async Task<Analysis> Snapshot(Repository repository, Action<string> progress, CancellationToken token)
    {
        progress("Downloading the pinned archive");
        using var zip = await Download($"https://codeload.github.com/{repository.Name}/zip/{repository.Commit}",
            SourceArchive.MaxDownload, token);
        progress("Checking archive and indexing projects");
        var files = SourceArchive.Read(zip, token);
        progress("Resolving C# symbols and calls");
        return SourceAnalyzer.AnalyzeRepository(repository, files, token, progress);
    }

    private async Task<JsonElement> Json(string uri, CancellationToken token)
    {
        using var bytes = await Download(uri, 4 * 1024 * 1024, token);
        return await JsonSerializer.DeserializeAsync<JsonElement>(bytes, cancellationToken: token);
    }

    private async Task<MemoryStream> Download(string uri, int limit, CancellationToken token)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, uri);
        request.Headers.UserAgent.ParseAdd("CodeCity/0.5");
        using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token);
        if (!response.IsSuccessStatusCode)
            throw new InvalidDataException(response.StatusCode switch
            {
                HttpStatusCode.NotFound => "GitHub could not find that public repository, branch or commit. Check the URL and SHA.",
                HttpStatusCode.Forbidden or HttpStatusCode.TooManyRequests =>
                    "GitHub denied the request or its public API limit was reached. Try again later.",
                HttpStatusCode.MovedPermanently => "The repository or branch moved. Use its current GitHub URL and branch.",
                _ => $"GitHub returned HTTP {(int)response.StatusCode}. Check the branch and commit, then retry."
            });
        if (response.Content.Headers.ContentLength > limit)
            throw new InvalidDataException($"GitHub response exceeds the {limit / 1048576} MiB download limit.");
        await using var stream = await response.Content.ReadAsStreamAsync(token);
        var result = new MemoryStream();
        var buffer = new byte[65536];
        int count;
        while ((count = await stream.ReadAsync(buffer, token)) != 0)
        {
            if (result.Length + count > limit)
                throw new InvalidDataException($"GitHub response exceeds the {limit / 1048576} MiB download limit.");
            result.Write(buffer, 0, count);
        }
        result.Position = 0;
        return result;
    }
}
