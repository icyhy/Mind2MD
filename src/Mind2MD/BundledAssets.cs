using System.Runtime.InteropServices;
using System.Security.Cryptography;

namespace Mind2MD;

internal static class BundledAssets
{
    public static string WebDirectory { get; private set; } = "";

    public static void Initialize()
    {
        var assembly = typeof(BundledAssets).Assembly;
        var assets = assembly.GetManifestResourceNames()
            .Where(n => n.StartsWith("Web/") || n.StartsWith("Native/"))
            .Order(StringComparer.Ordinal)
            .Select(name => {
                using var stream = assembly.GetManifestResourceStream(name)!;
                return (Name: name, Hash: SHA256.HashData(stream));
            }).ToArray();
        var version = Convert.ToHexString(SHA256.HashData(assets.SelectMany(a => a.Hash).ToArray()));
        var cache = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Mind2MD", "Assets", version);
        WebDirectory = Path.Combine(cache, "Web");
        foreach (var asset in assets)
        {
            var path = Path.Combine(cache, asset.Name);
            if (!Matches(path, asset.Hash))
            {
                Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                var temporary = path + "." + Guid.NewGuid().ToString("N");
                try
                {
                    using (var output = File.Create(temporary))
                    using (var input = assembly.GetManifestResourceStream(asset.Name)!)
                        input.CopyTo(output);
                    try { File.Move(temporary, path, true); }
                    catch (IOException) when (Matches(path, asset.Hash)) { } // Another instance finished first.
                }
                finally { File.Delete(temporary); }
            }
            if (asset.Name.StartsWith("Native/")) NativeLibrary.Load(path);
        }
    }

    private static bool Matches(string path, byte[] hash)
    {
        if (!File.Exists(path)) return false;
        using var stream = File.OpenRead(path);
        return hash.AsSpan().SequenceEqual(SHA256.HashData(stream));
    }
}
