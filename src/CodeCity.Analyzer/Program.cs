using System.Text.Json;
using CodeCity.Analyzer;
using CodeCity.Analyzer.Import;

if (args is ["--import"]) return await ImportWorker.Run();
if (args is ["--health"])
{
    Console.WriteLine("ready");
    return 0;
}

// Only the offline test fixture uses this path. It streams a Git archive into
// the same source reader and analyzer as public imports, without checking it out.
if (args is ["--fixture"] or ["--benchmark"])
{
    using var zip = new MemoryStream();
    using var input = Console.OpenStandardInput();
    var buffer = new byte[65536];
    int read;
    while ((read = input.Read(buffer)) != 0)
    {
        if (zip.Length + read > SourceArchive.MaxDownload) throw new InvalidDataException("Fixture too large.");
        zip.Write(buffer, 0, read);
    }
    zip.Position = 0;
    var files = SourceArchive.Read(zip, default);
    var snapshot = SourceAnalyzer.AnalyzeRepository(new("StoreApi", "fixture", ""), files);
    ImportWorker.WriteJsonLine(snapshot with { Repository = null }, new JsonSerializerOptions(JsonSerializerDefaults.Web));
    if (args[0] == "--benchmark")
        Console.Error.WriteLine(System.Diagnostics.Process.GetCurrentProcess().PeakWorkingSet64);
    return 0;
}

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
