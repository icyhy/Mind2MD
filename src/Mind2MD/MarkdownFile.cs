using System.Text;

namespace Mind2MD;

internal sealed record MarkdownFile(string Path, Encoding Encoding, byte[] Original)
{
    private static readonly Encoding Utf8 = new UTF8Encoding(false, true);
    private static readonly Encoding[] WithBom = [
        new UTF32Encoding(true, true, true), new UTF32Encoding(false, true, true),
        new UTF8Encoding(true, true), new UnicodeEncoding(true, true, true),
        new UnicodeEncoding(false, true, true)
    ];

    public static async Task<(MarkdownFile File, string Text)> Open(string path)
    {
        var bytes = await System.IO.File.ReadAllBytesAsync(path);
        var encoding = WithBom.FirstOrDefault(e => bytes.AsSpan().StartsWith(e.GetPreamble())) ?? Utf8;
        int skip = encoding.GetPreamble().Length;
        return (new(path, encoding, bytes), encoding.GetString(bytes, skip, bytes.Length - skip));
    }

    public static async Task<MarkdownFile> Save(string path, string text, MarkdownFile? previous)
    {
        var encoding = previous?.Encoding ?? Utf8;
        byte[] bytes = [.. encoding.GetPreamble(), .. encoding.GetBytes(text)];
        await WriteAtomic(path, bytes, previous);
        return new(path, encoding, bytes);
    }

    public static async Task WriteAtomic(string path, byte[] bytes, MarkdownFile? previous = null)
    {
        var temp = System.IO.Path.Combine(System.IO.Path.GetDirectoryName(path)!, $".mind2md-{Guid.NewGuid():N}.tmp");
        try
        {
            await System.IO.File.WriteAllBytesAsync(temp, bytes);
            if (previous != null && StringComparer.OrdinalIgnoreCase.Equals(path, previous.Path))
            {
                if (!System.IO.File.Exists(path) || !(await System.IO.File.ReadAllBytesAsync(path)).AsSpan().SequenceEqual(previous.Original))
                    throw new IOException("磁盘上的文件已更改。请另存为新文件以保留两个版本。");
            }
            System.IO.File.Move(temp, path, true);
        }
        finally { System.IO.File.Delete(temp); }
    }
}
