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
                {
                    if (model.GetDeclaredSymbol(declaration, token) is { TypeKind: TypeKind.Class } type)
                        classes.TryAdd(ids.Type(type), (project, type));
                    if (repository != null && classes.Count > 2500)
                        throw new InvalidDataException("This snapshot exceeds the 2,500 class limit.");
                }
                resolver.IndexRegistrations(model, root);
            }
        }
        if (repository != null && classes.Count == 0)
            throw new InvalidDataException("No classes found inside the C# project directories.");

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
            var (dependencies, references) = Dependencies(models, type, ids, classes.Keys);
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
                    SourceLocation.At(body.Locations[0]), SourceRange.Of(body.DeclaringSyntaxReferences),
                    references.TryGetValue(id, out var types) ? types.Order(StringComparer.Ordinal).ToArray() : []));
                if (controller)
                    foreach (var endpoint in ControllerRoutes.Read(method, id, diagnostics))
                    {
                        if (repository != null && endpoints.Count >= 10000)
                            throw new InvalidDataException("This snapshot exceeds the 10,000 route limit.");
                        endpoints.Add(endpoint);
                    }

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
                methods, dependencies.Order(StringComparer.Ordinal).ToArray(), project,
                SourceRange.Of(ClassParts(type)), Surface(type)));
        }

        if (diagnostics.Count > 100)
            diagnostics = [..diagnostics.Take(100), "Additional diagnostics omitted."];
        return new(repository?.Name ?? projects.Keys.Single(), buildings,
            calls.Where(c => methodIds.Contains(c.To)).ToArray(), endpoints.Distinct().ToArray(), diagnostics,
            projects.Keys.Order(StringComparer.Ordinal).ToArray(), sources, repository);
    }

    // With top-level statements, partial Program also refers to the compilation
    // unit. That synthetic part spans unrelated declarations in the same file.
    private static IEnumerable<SyntaxReference> ClassParts(INamedTypeSymbol type) =>
        type.DeclaringSyntaxReferences.Where(r => r.GetSyntax() is TypeDeclarationSyntax);

    // Separate fields, properties, constructors and type headers from ordinary methods.
    // A changed method must not seed impact for every other method in the class.
    private static string Surface(INamedTypeSymbol type)
    {
        var parts = ClassParts(type).Select(r => (TypeDeclarationSyntax)r.GetSyntax())
            .Select(t => t.WithMembers(SyntaxFactory.List(t.Members.Where(m =>
                m is not (MethodDeclarationSyntax or TypeDeclarationSyntax)))))
            .Select(t => string.Join('\0', t.DescendantTokens().Select(token => token.Text)))
            .Order(StringComparer.Ordinal);
        return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(
            System.Text.Encoding.UTF8.GetBytes(string.Join("\n", parts))));
    }

    // Type references are dependencies, not evidence of an invocation.
    private static (HashSet<string>, Dictionary<string, HashSet<string>>) Dependencies(
        Dictionary<SyntaxTree, SemanticModel> models,
        INamedTypeSymbol type, SymbolIds ids, ICollection<string> classes)
    {
        var dependencies = new HashSet<string>();
        var references = new Dictionary<string, HashSet<string>>();
        foreach (var part in ClassParts(type))
        {
            var model = models[part.SyntaxTree];
            var declaration = part.GetSyntax();
            var names = declaration.DescendantNodes(n => n == declaration || n is not TypeDeclarationSyntax)
                .OfType<SimpleNameSyntax>();
            foreach (var name in names)
            {
                var symbol = model.GetSymbolInfo(name).Symbol;
                var target = symbol switch
                {
                    INamedTypeSymbol named => named,
                    IPropertySymbol or IFieldSymbol => symbol.ContainingType,
                    _ => null
                };
                if (target == null || !ids.IsProject(target)) continue;
                var id = ids.Type(target.OriginalDefinition);
                if (!classes.Contains(id)) continue;
                if (!SymbolEqualityComparer.Default.Equals(type, target.OriginalDefinition) &&
                    symbol is INamedTypeSymbol) dependencies.Add(id);
                if (name.FirstAncestorOrSelf<MethodDeclarationSyntax>() is { } method &&
                    model.GetDeclaredSymbol(method) is { } owner && ids.Method(owner) is { } methodId)
                {
                    if (!references.TryGetValue(methodId, out var targets)) references[methodId] = targets = [];
                    targets.Add(id);
                }
            }
        }
        return (dependencies, references);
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
