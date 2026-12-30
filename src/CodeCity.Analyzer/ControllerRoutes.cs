using Microsoft.CodeAnalysis;

namespace CodeCity.Analyzer;

internal static class ControllerRoutes
{
    private const string Mvc = "Microsoft.AspNetCore.Mvc.";
    private static readonly string[] Verbs = ["Get", "Post", "Put", "Patch", "Delete", "Head", "Options"];

    public static bool IsController(INamedTypeSymbol type)
    {
        if (type.DeclaredAccessibility != Accessibility.Public || type.IsAbstract ||
            type.IsGenericType || type.ContainingType != null)
            return false;
        var controller = type.Name.EndsWith("Controller", StringComparison.OrdinalIgnoreCase);
        for (var current = type; current != null; current = current.BaseType)
        {
            if (Attributes(current, "NonController").Any()) return false;
            controller |= Attributes(current, "Controller").Any() || Attributes(current, "ApiController").Any();
        }
        return controller;
    }

    public static IEnumerable<Endpoint> Read(IMethodSymbol action, string id, List<string> diagnostics)
    {
        if (action.MethodKind != MethodKind.Ordinary || action.IsStatic || action.IsGenericMethod ||
            action.DeclaredAccessibility != Accessibility.Public || Attributes(action, "NonAction").Any())
            yield break;

        var controller = action.ContainingType.Name;
        if (controller.EndsWith("Controller", StringComparison.OrdinalIgnoreCase))
            controller = controller[..^"Controller".Length];
        var actionNameAttribute = Attributes(action, "ActionName").FirstOrDefault();
        if (actionNameAttribute != null && !Resolved(actionNameAttribute))
            yield break;
        var actionName = Template(actionNameAttribute) ??
            (action.Name.EndsWith("Async", StringComparison.Ordinal) ? action.Name[..^5] : action.Name);

        var selectors =
            from verb in Verbs
            from attribute in Attributes(action, $"Http{verb}").Where(Resolved)
            from prefix in Templates(action.ContainingType)
            from suffix in Template(attribute) is { } value ? new[] { value } : Templates(action)
            where prefix != null || suffix != null
            select (verb, prefix, suffix);
        var count = 0;
        foreach (var (verb, prefix, suffix) in selectors)
        {
            if (++count > 10000) throw new InvalidDataException("Too many route combinations in one action.");
            var path = suffix != null && (suffix.StartsWith('/') || suffix.StartsWith("~/", StringComparison.Ordinal))
                ? suffix.TrimStart('~')
                : $"{prefix?.TrimStart('~').TrimEnd('/')}/{suffix}";
            path = path.Replace("[controller]", controller, StringComparison.OrdinalIgnoreCase)
                .Replace("[action]", actionName, StringComparison.OrdinalIgnoreCase);
            if (path.Contains('[') || path.Contains(']'))
            {
                diagnostics.Add($"Unsupported route token in {path} on {action}.");
                continue;
            }
            yield return new(verb.ToUpperInvariant(), "/" + path.Trim('/'), id);
        }
    }

    private static IEnumerable<AttributeData> Attributes(ISymbol symbol, string name) =>
        symbol.GetAttributes().Where(a => a.AttributeClass?.ToDisplayString() == Mvc + name + "Attribute");

    // Only an omitted template can inherit a route. An invalid constant must not
    // silently turn into a different endpoint at the controller prefix.
    private static IEnumerable<string?> Templates(ISymbol symbol) =>
        Attributes(symbol, "Route").DefaultIfEmpty()
            .Where(a => a == null || Resolved(a)).Select(Template);

    private static bool Resolved(AttributeData attribute) =>
        attribute.AttributeConstructor != null &&
        (attribute.AttributeConstructor.Parameters.Length == 0 || Template(attribute) != null);

    private static string? Template(AttributeData? attribute) =>
        attribute?.ConstructorArguments.FirstOrDefault().Value as string;
}
