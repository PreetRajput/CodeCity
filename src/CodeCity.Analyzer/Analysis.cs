namespace CodeCity.Analyzer;

public sealed record Analysis(
    string Project, IReadOnlyList<CodeClass> Classes, IReadOnlyList<Call> Calls,
    IReadOnlyList<Endpoint> Endpoints, IReadOnlyList<string> Diagnostics,
    IReadOnlyList<string> Projects, IReadOnlyDictionary<string, string> Sources,
    Import.Repository? Repository);

public sealed record CodeClass(
    string Id, string Name, string Namespace, string Kind, SourceLocation Location,
    IReadOnlyList<CodeMethod> Methods, IReadOnlyList<string> Dependencies, string Project);

public sealed record CodeMethod(string Id, string Name, string Signature, SourceLocation Location);

public sealed record SourceLocation(string File, int Line)
{
    internal static SourceLocation At(Microsoft.CodeAnalysis.Location location)
    {
        var span = location.GetLineSpan();
        return new(span.Path, span.StartLinePosition.Line + 1);
    }
}

public sealed record Call(
    string From, string To, string Confidence, string Evidence, SourceLocation Location);

public sealed record Endpoint(string Verb, string Route, string MethodId);
