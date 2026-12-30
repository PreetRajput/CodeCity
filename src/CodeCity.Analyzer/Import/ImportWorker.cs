using System.Text.Json;
using System.Xml;

namespace CodeCity.Analyzer.Import;

internal static class ImportWorker
{
    public static async Task<int> Run()
    {
        var json = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        static void Write(object message, JsonSerializerOptions options) =>
            Console.WriteLine(JsonSerializer.Serialize(message, options));
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(115));
            using var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });
            var request = JsonSerializer.Deserialize<ImportRequest>(await Console.In.ReadToEndAsync(), json)
                ?? throw new ArgumentException("Missing import request.");
            var result = await new GitHubImport(client).Run(request,
                progress => Write(new { progress }, json), timeout.Token);
            timeout.Token.ThrowIfCancellationRequested();
            WriteJsonLine(new { result }, json);
            return 0;
        }
        catch (Exception ex)
        {
            var error = ex switch
            {
                OperationCanceledException => "Import timed out. Try a smaller repository.",
                HttpRequestException => "Could not reach GitHub. Check your connection and retry.",
                XmlException => "Malformed or unsafe project XML. Project files must be plain XML.",
                InvalidDataException or ArgumentException => ex.Message,
                _ => "Could not process this snapshot. Check the repository and its C# projects."
            };
            Write(new { error }, json);
            return 1;
        }
    }

    // Large graphs contain full source. Avoid a second snapshot-sized UTF-16 string.
    internal static void WriteJsonLine(object message, JsonSerializerOptions json)
    {
        using var output = Console.OpenStandardOutput();
        JsonSerializer.Serialize(output, message, json);
        output.WriteByte((byte)'\n');
        output.Flush();
    }
}
