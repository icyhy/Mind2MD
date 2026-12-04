using System.Drawing;
using System.Runtime.InteropServices;
using System.Text.Json;
using Avalonia.Controls;
using Avalonia.Platform;
using Avalonia.Threading;
using Microsoft.Web.WebView2.Core;

namespace Mind2MD;

internal sealed class EditorView : NativeControlHost
{
    private const string Origin = "https://mind2md.invalid";
    private CoreWebView2Controller? controller;
    private IntPtr host;
    public event Action<JsonElement>? Message;
    public event Action<string>? Failed;

    [StructLayout(LayoutKind.Sequential)]
    private struct ClientRect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")]
    private static extern bool GetClientRect(IntPtr window, out ClientRect rect);

    public EditorView()
    {
        LayoutUpdated += (_, _) => Dispatcher.UIThread.Post(Resize, DispatcherPriority.Background);
        GotFocus += (_, _) => controller?.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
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
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            if (host != handle) return;
            var created = await environment.CreateCoreWebView2ControllerAsync(handle);
            if (host != handle) { created.Close(); return; }
            controller = created;
            var web = controller.CoreWebView2;
            web.Settings.AreDefaultContextMenusEnabled = false;
            web.Settings.AreBrowserAcceleratorKeysEnabled = false;
            web.Settings.IsZoomControlEnabled = false;
            web.Settings.IsStatusBarEnabled = false;
            web.SetVirtualHostNameToFolderMapping("mind2md.invalid", Path.Combine(AppContext.BaseDirectory, "Web"), CoreWebView2HostResourceAccessKind.Deny);
            web.NavigationStarting += (_, e) => e.Cancel = e.Uri != Origin + "/index.html";
            web.NewWindowRequested += (_, e) => e.Handled = true;
            web.WebMessageReceived += (_, e) => {
                if (e.Source != Origin + "/index.html") return;
                using var json = JsonDocument.Parse(e.WebMessageAsJson);
                Message?.Invoke(json.RootElement.Clone());
            };
            Resize();
            controller.IsVisible = true;
            web.Navigate(Origin + "/index.html");
        }
        catch (Exception ex) { if (host == handle) Failed?.Invoke(ex.Message); }
    }

    private void Resize()
    {
        if (controller != null && GetClientRect(host, out var rect))
        {
            var bounds = new Rectangle(0, 0, rect.Right, rect.Bottom);
            if (controller.Bounds != bounds) controller.Bounds = bounds;
        }
    }

    public void Send(object message) => controller?.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(message));

    protected override void DestroyNativeControlCore(IPlatformHandle control)
    {
        host = IntPtr.Zero;
        controller?.Close();
        controller = null;
        base.DestroyNativeControlCore(control);
    }
}
