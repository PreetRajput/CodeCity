using System.IO.Compression;

namespace CodeCity.Analyzer.Import;

// Entries are never extracted. Only bounded text buffers cross into Roslyn or the XML reader.
public static class SourceArchive
{
    public const int MaxDownload = 32 * 1024 * 1024;
    private const int MaxFile = 512 * 1024;
    private const int MaxSources = 8 * 1024 * 1024;

    public static Dictionary<string, string> Read(Stream archive, CancellationToken token)
    {
        using var zip = new ZipArchive(archive, ZipArchiveMode.Read, leaveOpen: true);
        if (zip.Entries.Count > 25000) throw new InvalidDataException("More than 25,000 archive entries.");
        var files = new Dictionary<string, string>(StringComparer.Ordinal);
        string? root = null;
        long total = 0, sources = 0;
        var buffer = new byte[MaxFile + 1];
        foreach (var entry in zip.Entries)
        {
            token.ThrowIfCancellationRequested();
            var parts = entry.FullName.TrimEnd('/').Split('/');
            root ??= parts[0];
            if (root != parts[0] || parts.Any(s => s is "" or ".." or ".") ||
                entry.FullName.Length > 1024 || entry.FullName.IndexOfAny(['\\', ':']) >= 0 ||
                entry.FullName.Any(char.IsControl) || ((entry.ExternalAttributes >> 16) & 0xF000) == 0xA000)
                throw new InvalidDataException("Unsafe archive path or symbolic link.");
            if (entry.Length > 128 * 1024 * 1024 - total)
                throw new InvalidDataException("Archive exceeds 128 MiB uncompressed.");
            total += entry.Length;
            if (entry.Name.Length == 0 || parts.Length < 2 ||
                parts.Skip(1).Any(s => s.StartsWith('.') || s is "bin" or "obj" or "node_modules") ||
                !(entry.Name.EndsWith(".cs", StringComparison.OrdinalIgnoreCase) ||
                  entry.Name.EndsWith(".csproj", StringComparison.OrdinalIgnoreCase))) continue;

            if (entry.Length > MaxFile || (sources += entry.Length) > MaxSources || files.Count >= 2500)
                throw new InvalidDataException("Source limit reached (2,500 files, 512 KiB each, 8 MiB total).");
            using var input = entry.Open();
            var size = input.ReadAtLeast(buffer, buffer.Length, throwOnEndOfStream: false);
            if (size != entry.Length) throw new InvalidDataException("Invalid source file size in archive.");
            using var reader = new StreamReader(new MemoryStream(buffer, 0, size), detectEncodingFromByteOrderMarks: true);
            if (!files.TryAdd(string.Join('/', parts.Skip(1)), reader.ReadToEnd()))
                throw new InvalidDataException("Duplicate source path in archive.");
        }
        return files;
    }
}
