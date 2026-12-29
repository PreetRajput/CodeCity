using Microsoft.AspNetCore.Mvc;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace CodeCity.Analyzer;

internal static class ProjectSources
{
    // Reuse only the analyzer's own .NET and ASP.NET Core framework metadata.
    // Never load a project's assemblies, build targets, analyzers or source generators.
    private static readonly Lazy<MetadataReference[]> References = new(() =>
    {
        var directories = new[] { typeof(object).Assembly, typeof(ControllerBase).Assembly }
            .Select(a => Path.GetDirectoryName(a.Location)).ToHashSet();
        return ((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!)
            .Split(Path.PathSeparator)
            .Where(file => directories.Contains(Path.GetDirectoryName(file)))
            .Select(file => MetadataReference.CreateFromFile(file))
            .ToArray();
    });

    public static CSharpCompilation Read(string projectFile)
    {
        if (!File.Exists(projectFile) ||
            !Path.GetExtension(projectFile).Equals(".csproj", StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException($"Expected an existing .csproj file: {projectFile}");

        var root = Path.GetDirectoryName(Path.GetFullPath(projectFile))!;
        var trees = SourceFiles(root)
            .Select(file => CSharpSyntaxTree.ParseText(File.ReadAllText(file),
                path: Path.GetRelativePath(root, file).Replace('\\', '/')))
            .OrderBy(tree => tree.FilePath, StringComparer.Ordinal).ToArray();
        if (trees.Length == 0)
            throw new ArgumentException("No C# source files found under the project directory.");

        return Compile(Path.GetFileNameWithoutExtension(projectFile), trees, []);
    }

    internal static CSharpCompilation Compile(string name, SyntaxTree[] trees, IEnumerable<MetadataReference> references)
    {
        var topLevel = trees.Any(tree => tree.GetCompilationUnitRoot().Members.Any(m => m is GlobalStatementSyntax));
        var kind = topLevel ? OutputKind.ConsoleApplication : OutputKind.DynamicallyLinkedLibrary;
        return CSharpCompilation.Create(name, trees, References.Value.Concat(references), new CSharpCompilationOptions(kind));
    }

    private static IEnumerable<string> SourceFiles(string directory)
    {
        var options = new EnumerationOptions
        {
            AttributesToSkip = FileAttributes.Hidden | FileAttributes.ReparsePoint,
            IgnoreInaccessible = false
        };
        foreach (var file in Directory.EnumerateFiles(directory, "*.cs", options))
            yield return file;
        foreach (var child in Directory.EnumerateDirectories(directory, "*", options))
        {
            var name = Path.GetFileName(child);
            if (name.StartsWith('.') || name is "bin" or "obj" ||
                Directory.EnumerateFiles(child, "*.csproj").Any())
                continue;
            foreach (var file in SourceFiles(child))
                yield return file;
        }
    }
}
