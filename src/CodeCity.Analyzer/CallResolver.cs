using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace CodeCity.Analyzer;

internal sealed class CallResolver(List<string> diagnostics, SymbolIds ids)
{
    private sealed record Registration(INamedTypeSymbol Implementation, string Evidence);
    private readonly Dictionary<string, Registration?> registrations = new();

    public void IndexRegistrations(SemanticModel model, SyntaxNode root)
    {
        foreach (var syntax in root.DescendantNodes().OfType<InvocationExpressionSyntax>())
        {
            var name = syntax.Expression switch
            {
                SimpleNameSyntax simple => simple,
                MemberAccessExpressionSyntax access => access.Name,
                MemberBindingExpressionSyntax binding => binding.Name,
                _ => null
            };
            if (name != null && name.Identifier.ValueText is not ("AddScoped" or "AddTransient" or "AddSingleton"))
                continue;
            if (model.GetSymbolInfo(syntax).Symbol is not IMethodSymbol method ||
                method.Name is not ("AddScoped" or "AddTransient" or "AddSingleton") ||
                method.ContainingType.ToDisplayString() !=
                    "Microsoft.Extensions.DependencyInjection.ServiceCollectionServiceExtensions" ||
                method.TypeArguments is not [INamedTypeSymbol { TypeKind: TypeKind.Interface } contract, ..])
                continue;

            var key = ids.Type(contract);
            // Any competing registration or factory makes the concrete target ambiguous.
            if (registrations.ContainsKey(key) ||
                method.TypeArguments is not [_, INamedTypeSymbol implementation] ||
                (method.ReducedFrom ?? method).Parameters.Length != 1)
            {
                registrations[key] = null;
                continue;
            }

            var at = SourceLocation.At(syntax.GetLocation());
            registrations[key] = new(implementation,
                $"{method.Name}<{contract.Name}, {implementation.Name}> in {at.File}:{at.Line}");
        }
    }

    public IEnumerable<(Call Edge, string Target)> ReadCalls(string from, SemanticModel model,
        SyntaxNode declaration, ICollection<string> classes)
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
            if (!ids.IsProject(target)) continue;
            var at = SourceLocation.At(syntax.GetLocation());
            var inferred = target.ContainingType.TypeKind == TypeKind.Interface;
            var evidence = $"Roslyn bound the invocation to {target.ToDisplayString()}";
            if (inferred)
            {
                if (!IsInjected(invocation.Instance, model.Compilation) ||
                    !registrations.TryGetValue(ids.Type(target.ContainingType), out var registration) ||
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
            var targetId = ids.Type(target.ContainingType);
            if (!ids.IsProject(target) || !classes.Contains(targetId) || target.IsImplicitlyDeclared ||
                target.MethodKind is not (MethodKind.Ordinary or MethodKind.ExplicitInterfaceImplementation) ||
                ids.Method(target) is not { } to)
                continue;

            yield return (new Call(from, to, inferred ? "inferred" : "verified", evidence, at),
                targetId);
        }
    }

    private static bool IsInjected(IOperation? receiver, Compilation compilation)
    {
        if (receiver is IParameterReferenceOperation
            { Parameter.ContainingSymbol: IMethodSymbol { MethodKind: MethodKind.Constructor } }) return true;
        if (receiver is not IFieldReferenceOperation { Field: { IsReadOnly: true, IsStatic: false } field } ||
            field.ContainingType.InstanceConstructors.Length != 1) return false;
        // Recognize the conventional single-constructor "_store = store" pattern only.
        var constructor = field.ContainingType.InstanceConstructors.Single();
        var declaration = constructor.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax();
        if (declaration is not ConstructorDeclarationSyntax ctor) return false;
        var model = compilation.GetSemanticModel(ctor.SyntaxTree);
        var writes = ctor.DescendantNodes().OfType<AssignmentExpressionSyntax>()
            .Where(a => SymbolEqualityComparer.Default.Equals(model.GetSymbolInfo(a.Left).Symbol, field)).ToArray();
        return writes is [var assignment] &&
            model.GetSymbolInfo(assignment.Right).Symbol is IParameterSymbol parameter &&
            SymbolEqualityComparer.Default.Equals(parameter.ContainingSymbol, constructor);
    }
}
