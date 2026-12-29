using System.Text.Json;
using CodeCity.Analyzer;
using CodeCity.Analyzer.Import;

if (args is ["--import"]) return await ImportWorker.Run();

if (args.Length != 2 || !Path.GetExtension(args[1]).Equals(".json", StringComparison.OrdinalIgnoreCase))
{
    Console.Error.WriteLine("Usage: CodeCity.Analyzer <project.csproj> <output.json>");
    return 2;
}

try
{
    var analysis = SourceAnalyzer.Analyze(args[0]);
    var output = Path.GetFullPath(args[1]);
    Directory.CreateDirectory(Path.GetDirectoryName(output)!);
    File.WriteAllText(output, JsonSerializer.Serialize(analysis,
        new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true }) + "\n");
    foreach (var diagnostic in analysis.Diagnostics)
        Console.Error.WriteLine(diagnostic);
    Console.WriteLine($"{analysis.Project}: {analysis.Classes.Count} classes, " +
        $"{analysis.Calls.Count} calls, {analysis.Endpoints.Count} endpoints. Wrote {args[1]}");
    return 0;
}
catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
{
    Console.Error.WriteLine(ex.Message);
    return 1;
}
