# Mind2MD

Mind2MD 是一个 Windows 桌面 Markdown 思维导图编辑器。左侧编辑 Markdown 原文，右侧通过 Markmap 显示标题和列表项。在任一侧编辑，另一侧会同步更新。应用内置画布资源，可以离线编辑本地文件。

## 运行

Windows x64 需要 .NET 8 x64 运行时及 Microsoft Edge WebView2 Runtime。打开发布目录中的 `Mind2MD.exe`，也可以将 Markdown 文件拖到该可执行文件上启动。

开发环境使用 .NET 8 或更新的 SDK。在仓库根目录执行以下命令可以运行桌面程序。前端构建产物已经随源码提供。

```powershell
dotnet run --project src/Mind2MD
```

## 编辑与保存

- 单击节点进行选择，双击或按 F2 改名。在画布上按 Insert 添加子节点、Enter 添加同级节点、Delete 删除所选分支。键盘上下键切换可见节点。
- 拖到目标标签的中部成为其子节点，拖到上缘或下缘调整同级顺序。拖到画布空白处可移至顶层。松开前，底部状态栏显示本次操作。
- 段落、表格和代码块在源码区编辑。移动章节会一并移动它们。节点按源码位置定位，文档允许同名节点。
- 源码区和画布共用撤销历史。Ctrl+Z 撤销，Ctrl+Y 或 Ctrl+Shift+Z 重做。Ctrl+N 新建，Ctrl+O 打开，Ctrl+S 保存，Ctrl+Shift+S 另存为。
- 原文件的编码、BOM 和未编辑区域的换行会保留。支持 UTF-8 和带 BOM 的 UTF-16 / UTF-32。新文件使用无 BOM 的 UTF-8。覆盖原文件前会检查磁盘内容是否已更改。

## Markdown 层级

普通标题、Setext 标题和有序、无序列表可以形成节点。块引用、代码块和 YAML 文件头中的标记按原文保留。画布以列表项的首行作为节点名称，同一行使用多个列表标记等紧凑写法可在源码区精细编辑。

将章节拖入列表项时，章节转为嵌套列表并调整正文缩进。移动后会重新解析文档，检查每个原有节点的父节点。若放置位置会改变其他分支的归属，编辑器会提示重新选择位置。

## 构建与验证

```powershell
npm ci
npm test
npm run build
dotnet build Mind2MD.sln -c Release
dotnet publish src/Mind2MD -c Release -r win-x64 --self-contained false -o .artifacts/win-x64
```

`src/editor/document.js` 负责 Markdown 范围编辑和撤销，`src/editor/app.js` 连接源码与 Markmap。修改这两处后运行 `npm run build`，再构建桌面项目。`src/Mind2MD` 包含 Avalonia 窗口、文件读写和 Windows WebView2 宿主。后续移植 macOS 或 Linux 时需要接入对应平台的 WebView。
