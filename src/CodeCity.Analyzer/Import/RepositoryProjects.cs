using System.Xml;
using System.Xml.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

namespace CodeCity.Analyzer.Import;

internal static class RepositoryProjects
{
    // The project file is data. Do not evaluate MSBuild expressions, imports or targets.
    public static Dictionary<string, CSharpCompilation> Read(
        IReadOnlyDictionary<string, string> files, List<string> diagnostics, CancellationToken token)
    {
        var projects = files.Keys.Where(k => k.EndsWith(".csproj", StringComparison.OrdinalIgnoreCase))
            .Order(StringComparer.Ordinal).ToArray();
        if (projects.Length == 0) throw new InvalidDataException("No C# projects (.csproj) found in this repository.");
        if (projects.Length > 40) throw new InvalidDataException("More than 40 C# projects. Choose a smaller repository.");
        var roots = projects.GroupBy(DirectoryOf).OrderByDescending(g => g.Key.Length).ToArray();
        var sources = projects.ToDictionary(p => p, _ => new List<SyntaxTree>());
        foreach (var file in files.Keys.Where(k => k.EndsWith(".cs", StringComparison.OrdinalIgnoreCase))
            .Order(StringComparer.Ordinal))
        {
            var root = roots.FirstOrDefault(g => file.StartsWith(g.Key, StringComparison.Ordinal));
            if (root == null) continue;
            foreach (var project in root)
                sources[project].Add(CSharpSyntaxTree.ParseText(files[file], path: file, cancellationToken: token));
        }

        var compilations = new Dictionary<string, CSharpCompilation>();
        var visiting = new HashSet<string>();
        CSharpCompilation Compile(string path)
        {
            token.ThrowIfCancellationRequested();
            if (compilations.TryGetValue(path, out var cached)) return cached;
            if (!visiting.Add(path)) throw new InvalidDataException($"Circular project reference at {path}.");
            using var reader = XmlReader.Create(new StringReader(files[path]),
                new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null });
            var xml = XDocument.Load(reader);
            var references = new HashSet<string>();
            foreach (var reference in xml.Descendants().Where(e => e.Name.LocalName == "ProjectReference"))
            {
                var include = reference.Attribute("Include")?.Value;
                var target = include == null ? null : Resolve(DirectoryOf(path), include);
                if (target == null || !sources.ContainsKey(target) ||
                    reference.AncestorsAndSelf().Any(e => e.Attribute("Condition") != null))
                    diagnostics.Add($"{path}: skipped conditional or unresolved reference {include}.");
                else references.Add(target);
            }

            var trees = sources[path];
            if (xml.Descendants().Any(e => e.Name.LocalName == "ImplicitUsings" &&
                e.Value.Trim().ToLowerInvariant() is "enable" or "true" &&
                !e.AncestorsAndSelf().Any(a => a.Attribute("Condition") != null)))
            {
                var usings = "global using System; global using System.Collections.Generic; global using System.IO;" +
                    "global using System.Linq; global using System.Net.Http; global using System.Threading; global using System.Threading.Tasks;";
                if (xml.Root?.Attribute("Sdk")?.Value == "Microsoft.NET.Sdk.Web")
                    usings += "global using Microsoft.AspNetCore.Builder; global using Microsoft.AspNetCore.Hosting;" +
                        "global using Microsoft.AspNetCore.Http; global using Microsoft.AspNetCore.Routing;" +
                        "global using Microsoft.Extensions.Configuration; global using Microsoft.Extensions.DependencyInjection;" +
                        "global using Microsoft.Extensions.Hosting; global using Microsoft.Extensions.Logging;";
                trees.Add(CSharpSyntaxTree.ParseText(usings));
            }
            var refs = references.Select(p => Compile(p).ToMetadataReference()).ToArray();
            var compilation = ProjectSources.Compile("CodeCity_" + Array.IndexOf(projects, path), trees.ToArray(), refs);
            visiting.Remove(path);
            compilations.Add(path, compilation);
            return compilation;
        }

        foreach (var path in projects) Compile(path);
        return compilations;
    }

    private static string DirectoryOf(string path) => path[..(path.LastIndexOf('/') + 1)];

    private static string? Resolve(string directory, string include)
    {
        var parts = new List<string>();
        foreach (var part in (directory + include.Replace('\\', '/')).Split('/'))
        {
            if (part is "." or "") continue;
            if (part == "..")
            {
                if (parts.Count == 0) return null;
                parts.RemoveAt(parts.Count - 1);
            }
            else parts.Add(part);
        }
        return string.Join('/', parts);
    }
}
