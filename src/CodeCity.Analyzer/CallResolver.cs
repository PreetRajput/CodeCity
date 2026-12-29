using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace CodeCity.Analyzer;

internal sealed class CallResolver(List<string> diagnostics)
{
    private sealed record Registration(INamedTypeSymbol Implementation, string Evidence);
    private readonly Dictionary<ITypeSymbol, Registration?> registrations = new(SymbolEqualityComparer.Default);

    public void IndexRegistrations(SemanticModel model, SyntaxNode root)
    {
        foreach (var syntax in root.DescendantNodes().OfType<InvocationExpressionSyntax>())
        {
            if (model.GetSymbolInfo(syntax).Symbol is not IMethodSymbol method ||
                method.Name is not ("AddScoped" or "AddTransient" or "AddSingleton") ||
                method.ContainingType.ToDisplayString() !=
                    "Microsoft.Extensions.DependencyInjection.ServiceCollectionServiceExtensions" ||
                method.TypeArguments is not [{ TypeKind: TypeKind.Interface } contract, ..])
                continue;

            // Any competing registration or factory makes the concrete target ambiguous.
            if (registrations.ContainsKey(contract) ||
                method.TypeArguments is not [_, INamedTypeSymbol implementation] ||
                (method.ReducedFrom ?? method).Parameters.Length != 1)
            {
                registrations[contract] = null;
                continue;
            }

            var at = SourceLocation.At(syntax.GetLocation());
            registrations[contract] = new(implementation,
                $"{method.Name}<{contract.Name}, {implementation.Name}> in {at.File}:{at.Line}");
        }
    }

    public IEnumerable<(Call Edge, INamedTypeSymbol Target)> ReadCalls(string from, SemanticModel model,
        SyntaxNode declaration, HashSet<INamedTypeSymbol> classes)
    {
        // Calls in nested functions belong to a different body. Their mere declaration
        // does not establish an edge from the enclosing method.
        var invocations = declaration.DescendantNodes(n =>
                n is not (AnonymousFunctionExpressionSyntax or LocalFunctionStatementSyntax or AttributeSyntax))
            .OfType<InvocationExpressionSyntax>();
        foreach (var syntax in invocations)
        {
            if (model.GetOperation(syntax) is not IInvocationOperation invocation)
                continue;
            var target = invocation.TargetMethod;
            var at = SourceLocation.At(syntax.GetLocation());
            var inferred = target.ContainingType.TypeKind == TypeKind.Interface;
            var evidence = $"Roslyn bound the invocation to {target.ToDisplayString()}";
            if (inferred)
            {
                if (target.ContainingType.Locations.All(l => !l.IsInSource))
                    continue;
                if (invocation.Instance is not IParameterReferenceOperation
                        { Parameter.ContainingSymbol: IMethodSymbol { MethodKind: MethodKind.Constructor } } ||
                    !registrations.TryGetValue(target.ContainingType, out var registration) ||
                    registration?.Implementation.FindImplementationForInterfaceMember(target)
                        is not IMethodSymbol implementation)
                {
                    diagnostics.Add($"{at.File}:{at.Line}: Cannot determine implementation of {target}.");
                    continue;
                }
                evidence = $"{target} via {registration.Evidence}";
                target = implementation;
            }

            target = (target.ReducedFrom ?? target).OriginalDefinition;
            target = target.PartialDefinitionPart ?? target;
            if (!classes.Contains(target.ContainingType) || target.IsImplicitlyDeclared ||
                target.MethodKind is not (MethodKind.Ordinary or MethodKind.ExplicitInterfaceImplementation) ||
                target.GetDocumentationCommentId() is not { } to)
                continue;

            yield return (new Call(from, to, inferred ? "inferred" : "verified", evidence, at),
                target.ContainingType);
        }
    }
}
