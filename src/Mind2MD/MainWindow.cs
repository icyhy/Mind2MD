using System.Reflection;
using System.Text.Json;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Layout;
using Avalonia.Platform.Storage;

namespace Mind2MD;

internal sealed class MainWindow : Window
{
    private readonly EditorView editor = new();
    private MarkdownFile? current;
    private string? startupPath;
    private bool ready, allowClose, busy;
    private static readonly FilePickerFileType Markdown = new("Markdown") { Patterns = ["*.md", "*.markdown"] };

    public MainWindow(string? path)
    {
        startupPath = path;
        Width = 1240; Height = 800; MinWidth = 790; MinHeight = 520;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Title = "Mind2MD";
        using var icon = typeof(MainWindow).Assembly.GetManifestResourceStream("Web/icon.png")!;
        Icon = new WindowIcon(icon);
        Content = editor;
        editor.Message += Receive;
        editor.Failed += message => {
            ready = false;
            Content = new TextBlock { Text = "编辑器启动失败\n" + message,
                Margin = new Thickness(32), TextWrapping = Avalonia.Media.TextWrapping.Wrap,
                VerticalAlignment = VerticalAlignment.Center };
        };
        Closing += (_, e) => {
            if (ready && !allowClose) { e.Cancel = true; editor.Send("requestClose"); }
        };
    }

    private async void Receive(JsonElement message)
    {
        string? action = message.GetProperty("action").GetString();
        if (action == "title")
        {
            Title = (message.GetProperty("dirty").GetBoolean() ? "● " : "") + (Path.GetFileName(current?.Path) ?? "未命名.md") + " · Mind2MD";
            return;
        }
        if (busy) return;
        busy = true;
        try
        {
            switch (action)
            {
                case "ready":
                    ready = true;
                    var version = typeof(MainWindow).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()!.InformationalVersion;
                    editor.Send("version", text: version.Split('+')[0]);
                    if (startupPath is {} path) { startupPath = null; await LoadFile(Path.GetFullPath(path)); }
                    else editor.Send("new");
                    break;
                case "new":
                    current = null;
                    editor.Send("new");
                    break;
                case "open":
                    var files = await StorageProvider.OpenFilePickerAsync(new() { Title = "打开 Markdown", FileTypeFilter = [Markdown, FilePickerFileTypes.All] });
                    if (files.FirstOrDefault()?.TryGetLocalPath() is {} selected) await LoadFile(selected);
                    else editor.Send("cancel");
                    break;
                case "save":
                case "saveAs":
                    string? output = action == "save" ? current?.Path : null;
                    if (output == null)
                    {
                        var target = await StorageProvider.SaveFilePickerAsync(new() { Title = "保存 Markdown", SuggestedFileName = Path.GetFileName(current?.Path) ?? "未命名.md", DefaultExtension = "md", FileTypeChoices = [Markdown], ShowOverwritePrompt = true });
                        output = target?.TryGetLocalPath();
                    }
                    if (output == null) { editor.Send("cancel"); break; }
                    current = await MarkdownFile.Save(output, message.GetProperty("text").GetString()!, current);
                    editor.Send("saved", name: Path.GetFileName(output));
                    break;
                case "exportPng":
                    var png = await StorageProvider.SaveFilePickerAsync(new() {
                        Title = "导出 PNG", SuggestedFileName = Path.ChangeExtension(Path.GetFileName(current?.Path) ?? "未命名", ".png"),
                        DefaultExtension = "png", FileTypeChoices = [FilePickerFileTypes.ImagePng], ShowOverwritePrompt = true
                    });
                    if (png?.TryGetLocalPath() is not {} pngPath) { editor.Send("cancel"); break; }
                    await MarkdownFile.WriteAtomic(pngPath, message.GetProperty("png").GetBytesFromBase64());
                    editor.Send("exported", name: Path.GetFileName(pngPath));
                    break;
                case "close":
                    allowClose = true;
                    Close();
                    break;
            }
        }
        catch (Exception ex) { editor.Send("error", message: ex.Message); }
        finally { busy = false; }
    }

    private async Task LoadFile(string path)
    {
        var loaded = await MarkdownFile.Open(path);
        current = loaded.File;
        editor.Send("opened", name: Path.GetFileName(path), text: loaded.Text);
    }
}
