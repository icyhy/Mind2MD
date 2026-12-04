using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Serialization;
using Avalonia.Controls;
using Avalonia.Platform;
using Avalonia.Threading;
using DirectN;
using DirectN.Extensions.Com;
using WebView2;
using WebView2.Utilities;

namespace Mind2MD;

internal sealed record EditorMessage(string Type, string? Name, string? Text, string? Message);

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase,
    DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull)]
[JsonSerializable(typeof(EditorMessage))]
internal partial class EditorJson : JsonSerializerContext;

internal sealed class EditorView : NativeControlHost
{
    private const string Page = "https://mind2md.invalid/index.html";
    private IComObject<ICoreWebView2Controller>? controller;
    private IComObject<ICoreWebView2>? web;
    private CoreWebView2Events? events;
    private IntPtr host;
    public event Action<JsonElement>? Message;
    public event Action<string>? Failed;

    [DllImport("user32.dll")]
    private static extern bool GetClientRect(IntPtr window, out RECT rect);

    public EditorView()
    {
        LayoutUpdated += (_, _) => Dispatcher.UIThread.Post(Resize, DispatcherPriority.Background);
        GotFocus += (_, _) => controller?.MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON.COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC, false);
    }

    protected override IPlatformHandle CreateNativeControlCore(IPlatformHandle parent)
    {
        var child = base.CreateNativeControlCore(parent);
        host = child.Handle;
        Dispatcher.UIThread.Post(() => Initialize(child.Handle));
        return child;
    }

    private async void Initialize(IntPtr handle)
    {
        try
        {
            var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Mind2MD", "WebView2");
            using var environment = await WebView2.Functions.CreateCoreWebView2EnvironmentWithOptionsAsync(null, profile, null)
                ?? throw new InvalidOperationException("无法创建 WebView2 环境。");
            if (host != handle) return;
            var created = await environment.CreateCoreWebView2ControllerAsync(handle)
                ?? throw new InvalidOperationException("无法创建编辑器窗口。");
            if (host != handle) { created.Close(); created.Dispose(); return; }
            controller = created;
            web = controller.CoreWebView2 ?? throw new InvalidOperationException("无法获取 WebView2。");
            using var settings = web.Settings!;
            settings.AreDefaultContextMenusEnabled = false;
            settings.AreBrowserAcceleratorKeysEnabled = false;
            settings.IsZoomControlEnabled = false;
            settings.IsStatusBarEnabled = false;
            web.SetVirtualHostNameToFolderMapping("mind2md.invalid", BundledAssets.WebDirectory,
                COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND.COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_DENY);
            events = new CoreWebView2Events(web);
            events.NavigationStarting += (_, e) => e.Cancel = e.Uri != Page;
            events.NewWindowRequested += (_, e) => e.Handled = true;
            events.WebMessageReceived += (_, e) => {
                if (e.Source != Page) return;
                using var json = JsonDocument.Parse(e.WebMessageAsJson!);
                Message?.Invoke(json.RootElement.Clone());
            };
            Resize();
            controller.IsVisible = true;
            web.Navigate(Page);
        }
        catch (Exception ex) { if (host == handle) Failed?.Invoke(ex.Message); }
    }

    private void Resize()
    {
        if (controller != null && GetClientRect(host, out var rect) && !rect.Equals(controller.Bounds))
            controller.Bounds = rect;
    }

    public void Send(string type, string? name = null, string? text = null, string? message = null) =>
        web?.PostWebMessageAsJson(JsonSerializer.Serialize(new EditorMessage(type, name, text, message), EditorJson.Default.EditorMessage));

    protected override void DestroyNativeControlCore(IPlatformHandle control)
    {
        host = IntPtr.Zero;
        events?.Dispose();
        events = null;
        web?.Dispose();
        web = null;
        controller?.Close();
        controller?.Dispose();
        controller = null;
        base.DestroyNativeControlCore(control);
    }
}
