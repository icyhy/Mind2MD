# AGENTS.md

This file provides guidance to Agent like Codex (Codex.ai/code) or Antigravity when working with code in this repository.

## 项目概要

MindMap绘制工具（桌面程序），可以基于MarkMap加载markdown文件显示为mindmap，也支持将绘制的mindmap保存成markdown文件

## 技术栈

- 

## 仓库目录说明

```
src/          # C# source code (to be created)
docs/          # Documentation
test/    # Test code and scripts
ref/ 	# 参考代码或文档，不需要提交到git仓库
prototypes/ 原型
```


 ## codex约束
  - codex运行 PowerShell 命令时，始终使用 PowerShell 7
  - `rg` 在沙箱里无法启动WinGet shim；改用 PowerShell 7 的 `Get-ChildItem`/`Select-String`。
  - 不要使用codex内置浏览器，会造成codex自动退出
