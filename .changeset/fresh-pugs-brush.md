---
'@scholar-space/pdf-viewer': minor
---

批注弹窗的色板内置兜底，去掉和高亮重复的"文字高亮"按钮

### 色板内置兜底

`AnnotationDialog` 和 `AnnotationPanel` 之前 `palette` / `textPalette` 没有默认值。宿主直接用这两个组件（从 `@scholar-space/pdf-viewer/dialog` 导入）而不传色板时：

- "高亮"按钮根本不渲染 —— 工具栏构造时判断了色板才加这个按钮
- "文字颜色"的面板是空的 —— 只有"无背景色"那一个色块

包内部用的时候传的是合并后的配置（有兜底），所以包自己测不出来，只有宿主直接用组件时才中招。现在两个组件都有内置兜底，宿主什么都不传也能有完整的按钮和色板。

内置的两个色板也从主入口导出了，宿主想用可以直接 import：`BUILTIN_ANNOTATION_PALETTE` / `BUILTIN_ANNOTATION_TEXT_PALETTE`。

### 去掉"文字高亮"命令

这个命令和高亮重复 —— 实测两者输出的 HTML 完全一样，都是 `<span style="background-color: ...">`。命令类型、图标、i18n 文案、两个编辑器的分支、默认工具栏全部移除了。

工具栏里现在只有两个颜色命令：背景色（`hiliteColor`）和文字颜色（`foreColor`）。
