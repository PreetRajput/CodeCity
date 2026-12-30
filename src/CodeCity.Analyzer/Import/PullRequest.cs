using System.Text.Json;
using System.Text.RegularExpressions;

namespace CodeCity.Analyzer.Import;

public sealed record PullRequest(string Repository, int Number, string Title, string Author,
    string Description, string BaseTip, string MergeBase, string HeadRepository, string Head);

public sealed partial class GitHubImport
{
    [GeneratedRegex(@"\A(https://github\.com/[^/?#]+/[^/?#]+)/pull/([1-9][0-9]{0,9})(?:/files|/commits)?/?\z",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex PullPattern();

    private static string CommitId(string? value) => ShaPattern().IsMatch(value ?? "")
        ? value!.ToLowerInvariant() : throw new InvalidDataException("Expected a full GitHub commit SHA.");

    private static string PublicRepository(JsonElement side)
    {
        if (!side.TryGetProperty("repo", out var repo) || repo.ValueKind != JsonValueKind.Object ||
            !repo.TryGetProperty("private", out var isPrivate) || isPrivate.ValueKind != JsonValueKind.False)
            throw new InvalidDataException("The pull request needs two accessible public repositories. The fork may be private or deleted.");
        return ParseUrl("https://github.com/" + repo.GetProperty("full_name").GetString());
    }

    private async Task<PullRequest> ReadPull(string? url, Action<string> progress, CancellationToken token)
    {
        var match = PullPattern().Match(url?.Trim() ?? "");
        if (!match.Success || !int.TryParse(match.Groups[2].Value, out var number))
            throw new ArgumentException("Enter a public URL like https://github.com/owner/repo/pull/123.");
        var name = ParseUrl(match.Groups[1].Value);
        var api = $"https://api.github.com/repos/{name}";
        progress("Reading public pull request");
        var pr = await Json($"{api}/pulls/{number}", token);
        var target = pr.GetProperty("base");
        var source = pr.GetProperty("head");
        var repository = PublicRepository(target);
        var fork = PublicRepository(source);
        if (!repository.Equals(name, StringComparison.OrdinalIgnoreCase) || pr.GetProperty("number").GetInt32() != number)
            throw new InvalidDataException("GitHub returned a different pull request. Check the repository URL.");

        // Use both captured tips in the same repository network. The base tip
        // and the synthetic merge commit are not the start of the PR diff.
        var tip = CommitId(target.GetProperty("sha").GetString());
        var head = CommitId(source.GetProperty("sha").GetString());
        progress("Finding the common ancestor");
        var comparison = await Json($"{api}/compare/{tip}...{head}?per_page=1", token);
        if (!comparison.TryGetProperty("merge_base_commit", out var ancestor) ||
            ancestor.ValueKind != JsonValueKind.Object || !ancestor.TryGetProperty("sha", out var sha))
            throw new InvalidDataException("No common ancestor was available for this pull request.");
        var mergeBase = CommitId(sha.GetString());
        var author = pr.TryGetProperty("user", out var user) && user.ValueKind == JsonValueKind.Object
            ? user.GetProperty("login").GetString() : null;
        return new(repository, number, pr.GetProperty("title").GetString() ?? "", author ?? "unknown",
            pr.GetProperty("body").GetString() ?? "", tip, mergeBase, fork, head);
    }
}
