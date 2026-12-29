using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace CodeCity.Analyzer;

public static class SourceAnalyzer
{
    public static Analysis Analyze(string projectFile)
    {
        var compilation = ProjectSources.Read(projectFile);
        var diagnostics = compilation.GetDiagnostics()
            .Where(d => d.Severity == DiagnosticSeverity.Error)
            .Select(d => d.ToString()).ToList();
        var classes = new HashSet<INamedTypeSymbol>(SymbolEqualityComparer.Default);
        var resolver = new CallResolver(diagnostics);

        foreach (var tree in compilation.SyntaxTrees)
        {
            var model = compilation.GetSemanticModel(tree);
            var root = tree.GetRoot();
            foreach (var declaration in root.DescendantNodes().OfType<TypeDeclarationSyntax>())
                if (model.GetDeclaredSymbol(declaration) is { TypeKind: TypeKind.Class } type)
                    classes.Add(type);
            resolver.IndexRegistrations(model, root);
        }

        var buildings = new List<CodeClass>();
        var calls = new List<Call>();
        var endpoints = new List<Endpoint>();
        foreach (var type in classes.OrderBy(TypeId, StringComparer.Ordinal))
        {
            var controller = ControllerRoutes.IsController(type);
            var methods = new List<CodeMethod>();
            var dependencies = Dependencies(compilation, type, classes);
            foreach (var method in type.GetMembers().OfType<IMethodSymbol>())
            {
                if (method.IsImplicitlyDeclared ||
                    method.MethodKind is not (MethodKind.Ordinary or MethodKind.ExplicitInterfaceImplementation) ||
                    method.GetDocumentationCommentId() is not { } id)
                    continue;

                var body = method.PartialImplementationPart ?? method;
                methods.Add(new(id, method.Name, method.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat),
                    SourceLocation.At(body.Locations[0])));
                if (controller)
                    endpoints.AddRange(ControllerRoutes.Read(method, id, diagnostics));

                foreach (var reference in body.DeclaringSyntaxReferences)
                {
                    var model = compilation.GetSemanticModel(reference.SyntaxTree);
                    foreach (var (call, target) in resolver.ReadCalls(id, model, reference.GetSyntax(), classes))
                    {
                        calls.Add(call);
                        if (call.Confidence == "verified" && !SymbolEqualityComparer.Default.Equals(target, type))
                            dependencies.Add(TypeId(target));
                    }
                }
            }
            buildings.Add(new(TypeId(type), type.Name,
                type.ContainingNamespace.IsGlobalNamespace ? "(global)" : type.ContainingNamespace.ToDisplayString(),
                controller ? "controller" : "class", SourceLocation.At(type.Locations[0]),
                methods, dependencies.Order(StringComparer.Ordinal).ToArray()));
        }

        return new(compilation.AssemblyName!, buildings, calls, endpoints.Distinct().ToArray(), diagnostics);
    }

    // Type references are dependencies, not evidence of an invocation.
    private static HashSet<string> Dependencies(CSharpCompilation compilation,
        INamedTypeSymbol type, HashSet<INamedTypeSymbol> classes)
    {
        var dependencies = new HashSet<string>();
        foreach (var part in type.DeclaringSyntaxReferences)
        {
            var model = compilation.GetSemanticModel(part.SyntaxTree);
            var declaration = part.GetSyntax();
            var names = declaration.DescendantNodes(n => n == declaration || n is not TypeDeclarationSyntax)
                .OfType<SimpleNameSyntax>();
            foreach (var name in names)
            {
                if (model.GetSymbolInfo(name).Symbol is INamedTypeSymbol target &&
                    classes.Contains(target.OriginalDefinition) &&
                    !SymbolEqualityComparer.Default.Equals(type, target.OriginalDefinition))
                    dependencies.Add(TypeId(target.OriginalDefinition));
            }
        }
        return dependencies;
    }

    internal static string TypeId(INamedTypeSymbol type) => type.ToDisplayString();
}
