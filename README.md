# Mind2MD

Mind2MD 是一个 Windows 桌面 Markdown 思维导图编辑器。左侧编辑 Markdown 原文，右侧通过 Markmap 显示标题和列表项。在任一侧编辑，另一侧会同步更新。应用内置画布资源，可以离线编辑本地文件。

## 运行

Windows x64 发布版只需分发 `Mind2MD.exe`。双击即可启动，也可以将 Markdown 文件拖到 EXE 上打开。Native AOT 已包含 .NET 运行时代码，画布使用系统安装的 Microsoft Edge WebView2 Runtime。启动时，应用会将内置的画布资源和原生库缓存到 `%LOCALAPPDATA%\Mind2MD\Assets`。

开发环境使用 .NET 10 SDK。在仓库根目录执行以下命令可以运行桌面程序。前端构建产物已经随源码提供。

```powershell
dotnet run --project src/Mind2MD
```

## 编辑与保存

- 单击节点进行选择，双击或按 F2 改名。在画布上按 Insert 添加子节点、Enter 添加同级节点、Delete 删除所选分支。键盘上下键切换可见节点。
- 拖到目标标签的中部成为其子节点，拖到上缘或下缘调整同级顺序。拖到画布空白处可移至顶层。拖动时，节点预览跟随指针。绿色插入线标出同级位置，节点轮廓和右侧虚线标出子节点位置，画布虚线边框表示文档顶层。无效位置不会显示落点，按 Esc 可取消。
- 段落、表格和代码块在源码区编辑。移动章节会一并移动它们。节点按源码位置定位，文档允许同名节点。
- 源码区和画布共用撤销历史。Ctrl+Z 撤销，Ctrl+Y 或 Ctrl+Shift+Z 重做。Ctrl+N 新建，Ctrl+O 打开，Ctrl+S 保存，Ctrl+Shift+S 另存为。
- 原文件的编码、BOM 和未编辑区域的换行会保留。支持 UTF-8 和带 BOM 的 UTF-16 / UTF-32。新文件使用无 BOM 的 UTF-8。覆盖原文件前会检查磁盘内容是否已更改。

## Markdown 层级

分行写下 `#root1` 和 `# root2`，画布会按文档顺序显示两棵独立的树。每个一级标题都可以作为根节点，其下的子标题和列表属于对应的树。选中根节点后按 Enter 可以再添加一个根节点。

普通标题、Setext 标题和有序、无序列表可以形成节点。块引用、代码块和 YAML 文件头中的标记按原文保留。画布以列表项的首行作为节点名称，同一行使用多个列表标记等紧凑写法可在源码区精细编辑。

将章节拖入列表项时，章节转为嵌套列表并调整正文缩进。移动后会重新解析文档，检查每个原有节点的父节点。若放置位置会改变其他分支的归属，编辑器会提示重新选择位置。

## 构建与验证

Windows x64 Native AOT 发布需要安装带有「使用 C++ 的桌面开发」工作负载和 Windows SDK 的 Visual Studio 或 Build Tools。

```powershell
npm ci
npm test
npm run build
dotnet build Mind2MD.sln -c Release
dotnet publish src/Mind2MD -c Release -o .artifacts/native-aot/win-x64
```

`src/editor/document.js` 负责 Markdown 范围编辑和撤销，`src/editor/app.js` 连接源码与 Markmap。修改这两处后运行 `npm run build`，再构建桌面项目。`src/Mind2MD` 包含 Avalonia 窗口、文件读写和 Windows WebView2 宿主。后续移植 macOS 或 Linux 时需要接入对应平台的 WebView。
