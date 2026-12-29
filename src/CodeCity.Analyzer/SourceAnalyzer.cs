using CodeCity.Analyzer.Import;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace CodeCity.Analyzer;

public static class SourceAnalyzer
{
    public static Analysis Analyze(string projectFile)
    {
        var compilation = ProjectSources.Read(projectFile);
        return Analyze(new() { [compilation.AssemblyName!] = compilation }, null, [], CancellationToken.None);
    }

    public static Analysis AnalyzeRepository(Repository repository, IReadOnlyDictionary<string, string> files,
        CancellationToken token = default, Action<string>? progress = null)
    {
        var diagnostics = new List<string>();
        var projects = RepositoryProjects.Read(files, diagnostics, token);
        return Analyze(projects, repository, diagnostics, token, progress);
    }

    private static Analysis Analyze(Dictionary<string, CSharpCompilation> projects, Repository? repository,
        List<string> diagnostics, CancellationToken token, Action<string>? progress = null)
    {
        var ids = new SymbolIds(projects, repository != null);
        var sources = new Dictionary<string, string>();
        var classes = new Dictionary<string, (string Project, INamedTypeSymbol Type)>();
        var models = new Dictionary<SyntaxTree, SemanticModel>();
        var resolver = new CallResolver(diagnostics, ids);
        var index = 0;
        foreach (var (project, compilation) in projects)
        {
            token.ThrowIfCancellationRequested();
            progress?.Invoke($"Indexing {++index}/{projects.Count} · {project}");
            diagnostics.AddRange(compilation.GetDiagnostics(token)
                .Where(d => d.Severity == DiagnosticSeverity.Error)
                .Select(d => d.ToString()).Take(101));
            foreach (var tree in compilation.SyntaxTrees)
            {
                if (tree.FilePath == "") continue;
                sources.TryAdd(tree.FilePath, tree.GetText(token).ToString());
                var model = compilation.GetSemanticModel(tree);
                models.Add(tree, model);
                var root = tree.GetRoot(token);
                foreach (var declaration in root.DescendantNodes().OfType<TypeDeclarationSyntax>())
                    if (model.GetDeclaredSymbol(declaration, token) is { TypeKind: TypeKind.Class } type)
                        classes.TryAdd(ids.Type(type), (project, type));
                resolver.IndexRegistrations(model, root);
            }
        }
        if (repository != null && classes.Count == 0)
            throw new InvalidDataException("No classes found inside the C# project directories.");
        if (repository != null && classes.Count > 2500)
            throw new InvalidDataException("This snapshot exceeds the 2,500 class limit.");

        var buildings = new List<CodeClass>();
        var calls = new List<Call>();
        var endpoints = new List<Endpoint>();
        var methodIds = new HashSet<string>();
        progress?.Invoke($"Tracing calls across {classes.Count} classes");
        foreach (var (typeId, (project, type)) in classes.OrderBy(pair => pair.Key, StringComparer.Ordinal))
        {
            token.ThrowIfCancellationRequested();
            var controller = ControllerRoutes.IsController(type);
            var methods = new List<CodeMethod>();
            var dependencies = Dependencies(models, type, ids, classes.Keys);
            foreach (var method in type.GetMembers().OfType<IMethodSymbol>())
            {
                if (method.IsImplicitlyDeclared ||
                    method.MethodKind is not (MethodKind.Ordinary or MethodKind.ExplicitInterfaceImplementation) ||
                    ids.Method(method) is not { } id)
                    continue;
                if (!methodIds.Add(id))
                    throw new InvalidDataException($"Ambiguous method identity in {project}: {method.Name}.");

                var body = method.PartialImplementationPart ?? method;
                methods.Add(new(id, method.Name, method.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat),
                    SourceLocation.At(body.Locations[0])));
                if (controller)
                    endpoints.AddRange(ControllerRoutes.Read(method, id, diagnostics));

                foreach (var reference in body.DeclaringSyntaxReferences)
                {
                    var model = models[reference.SyntaxTree];
                    foreach (var (call, target) in resolver.ReadCalls(id, model, reference.GetSyntax(token), classes.Keys))
                    {
                        calls.Add(call);
                        if (call.Confidence == "verified" && target != typeId)
                            dependencies.Add(target);
                    }
                }
            }
            buildings.Add(new(typeId, type.Name,
                type.ContainingNamespace.IsGlobalNamespace ? "(global)" : type.ContainingNamespace.ToDisplayString(),
                controller ? "controller" : "class", SourceLocation.At(type.Locations[0]),
                methods, dependencies.Order(StringComparer.Ordinal).ToArray(), project));
        }

        if (diagnostics.Count > 100)
            diagnostics = [..diagnostics.Take(100), "Additional diagnostics omitted."];
        return new(repository?.Name ?? projects.Keys.Single(), buildings,
            calls.Where(c => methodIds.Contains(c.To)).ToArray(), endpoints.Distinct().ToArray(), diagnostics,
            projects.Keys.Order(StringComparer.Ordinal).ToArray(), sources, repository);
    }

    // Type references are dependencies, not evidence of an invocation.
    private static HashSet<string> Dependencies(Dictionary<SyntaxTree, SemanticModel> models,
        INamedTypeSymbol type, SymbolIds ids, ICollection<string> classes)
    {
        var dependencies = new HashSet<string>();
        foreach (var part in type.DeclaringSyntaxReferences)
        {
            var model = models[part.SyntaxTree];
            var declaration = part.GetSyntax();
            var names = declaration.DescendantNodes(n => n == declaration || n is not TypeDeclarationSyntax)
                .OfType<SimpleNameSyntax>();
            foreach (var name in names)
            {
                if (model.GetSymbolInfo(name).Symbol is INamedTypeSymbol target &&
                    !SymbolEqualityComparer.Default.Equals(type, target.OriginalDefinition))
                {
                    var id = ids.Type(target.OriginalDefinition);
                    if (classes.Contains(id)) dependencies.Add(id);
                }
            }
        }
        return dependencies;
    }
}

// Two projects may legally declare the same fully qualified type. Compilation references
// retain the target assembly identity, including when Roslyn retargets the symbol.
internal sealed class SymbolIds(Dictionary<string, CSharpCompilation> projects, bool qualify)
{
    private readonly Dictionary<string, string> projectNames =
        projects.ToDictionary(p => p.Value.AssemblyName!, p => p.Key);

    private string Prefix(ISymbol symbol) => !qualify ? "" :
        projectNames.GetValueOrDefault(symbol.ContainingAssembly?.Name ?? "", "<external>") + "::";

    public string Type(INamedTypeSymbol type) => Prefix(type) + type.ToDisplayString();
    public bool IsProject(ISymbol symbol) => projectNames.ContainsKey(symbol.ContainingAssembly?.Name ?? "");
    public string? Method(IMethodSymbol method) =>
        method.GetDocumentationCommentId() is { } id ? Prefix(method) + id : null;
}
