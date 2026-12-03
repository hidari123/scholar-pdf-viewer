<!--
 * @Author: hidari
 * @Date: 2026-10-30 16:58:10
 * @LastEditors: hidari
 * @LastEditTime: 2026-11-20 22:30:00
 * Copyright (c) 2026 by hidari, All Rights Reserved.
-->

# @scholar-space/pdf-viewer

<div align="center">

<img src="./assets/icon-square-256.png" width="96" height="96" alt="@scholar-space/pdf-viewer" />

**零 LLM 依赖、后端无关**的 PDF 查看器组件
**Zero-LLM, backend-agnostic** PDF viewer component

</div>

<div align="center">

| 语言 / Language               | 文档 / Docs                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------ |
| **[🇨🇳 中文](#中文--chinese)** | [使用指南](./docs/GUIDE.md) · [API 参考](./docs/API.md) · [扩展开发](./docs/EXTENDING.md)              |
| **[🇬🇧 English](#english)**    | [Getting Started](./docs/GUIDE.md) · [API Reference](./docs/API.md) · [Extending](./docs/EXTENDING.md) |

</div>

---

<a name="中文--chinese"></a>

# 中文

**零 LLM 依赖、后端无关**的 PDF 查看器组件。pdfjs-dist 6 直连，React 18/19 兼容，SSR 安全，零 UI 库。

包只做 PDF 的事：**加载 → 渲染 → 缩放 → 定位 → 选中 → 高亮绘制**。
弹窗、AI 对话、笔记、持久化——**全是宿主的事**（包只输出几何数据）。

```
主入口 41.5 kB（tree-shaken） · core 子路径 1.2 kB · icons 1.9 kB · editor 10.2 kB
```

## 📖 文档

| 文档                                | 内容                                          |
| ----------------------------------- | --------------------------------------------- |
| **[使用指南](./docs/GUIDE.md)**     | 怎么接进来、完整接线示例、常见问题            |
| **[API 参考](./docs/API.md)**       | 全部 92 个 props、12 个 handle 方法、类型定义 |
| **[扩展开发](./docs/EXTENDING.md)** | 加按钮、加语言、换主题、换编辑器              |

## 设计原则（硬约束）

| 原则         | 说明                                                                          |
| ------------ | ----------------------------------------------------------------------------- |
| 零 LLM       | 无模型、无 agent、无 AI API                                                   |
| 零业务 API   | 包**永不请求宿主后端**；数据经 props 注入，经回调流出                         |
| 零 UI 库     | 包 / demo 均不使用 antd 等；样式为自制 CSS（`scpdf-` 前缀 + CSS 变量主题）    |
| 后端无关     | 包只认 `file`（URL / Blob / ArrayBuffer）——换后端不影响包内任何一行           |
| 渲染引擎可换 | pdf.js 在**宿主侧**，包只依赖最小接口（`getPage` / `getViewport` / `render`） |
| SSR 安全     | core 层零 React、零顶层 DOM 访问；任何框架可 import（有测试守卫）             |

## 安装

```sh
pnpm add @scholar-space/pdf-viewer
```

Peer：`react >=18 <20`（由宿主提供）。
可选 peer：`pdf-lib`（导出带高亮的 PDF）、`@tiptap/*`（富文本编辑器）、`react-dom`。

> ⚠️ **用 TipTap 富文本编辑器时，宿主要装这些包**（少一个都会导致某个功能失效）：
>
> | 包                              | 少了会怎样                                 |
> | ------------------------------- | ------------------------------------------ |
> | `@tiptap/core`                  | 编辑器起不来                               |
> | `@tiptap/starter-kit`           | 基础格式（加粗/列表…）没了                 |
> | `@tiptap/extension-text-style`  | **文字颜色完全失效**（`Color` 扩展依赖它） |
> | `@tiptap/extension-color`       | 文字颜色没了                               |
> | `@tiptap/extension-highlight`   | 高亮底色没了                               |
> | `@tiptap/extension-underline`   | 下划线没了                                 |
> | `@tiptap/extension-link`        | 链接没了                                   |
> | `@tiptap/extension-placeholder` | 占位符没了                                 |
>
> -> **没装 TipTap** 时会自动**回退到包内置的轻量编辑器** （功能少一点，但能用）

## 最小接入

```tsx
import { PdfViewer } from '@scholar-space/pdf-viewer';
import '@scholar-space/pdf-viewer/styles.css';

<PdfViewer file="/docs/paper.pdf" />;
```

**就这样**——没有 provider、没有 store 初始化、没有后端配置。

> ⚠️ **容器必须有高度**（包会填满父容器）。
>
> 💡 **pdf.js 的接线是【内置的】**
> -> 包会**自动加载** `pdfjs-dist` 并设好 worker
> -> 宿主**什么都不用做**
> -> 想自己控制（版本 / worker / 沙箱）-> 传 `getPage` / `getDocInfo` / `getPageSizes`
> -> **完全覆盖**内置的

## 三条消费契约

| 契约     | 包负责             | 宿主负责                                |
| -------- | ------------------ | --------------------------------------- |
| **渲染** | 加载 / 渲染 / 定位 | 提供 pdf.js 的 `getPage` / `getDocInfo` |
| **数据** | 渲染高亮和批注     | **存储**（数据库 / 后端）               |
| **动作** | 抛事件（`onXxx`）  | **执行**（翻译 / 提问 / 保存）          |

> 💡 **包不碰你的后端**。换后端不用改包。

## 批注（便签）接线

批注有三个入口，**宿主必须传对应的回调**，否则对应按钮**不会渲染**：

| 入口       | 触发                | 必须传的 prop                               |
| ---------- | ------------------- | ------------------------------------------- |
| 写新批注   | 选区浮层 → "加批注" | `onAnnotationCreate`                        |
| 看详情     | 便签 hover → "展开" | `onAnnotationExpand` + `onAnnotationChange` |
| 改已有批注 | 便签 hover → "编辑" | `onAnnotationEdit`                          |

```tsx
<PdfViewer
  stickyNotes={notes}
  onAnnotationCreate={(id, html, plain, highlightId, text) => {
    setNotes((prev) => [...prev, { id, content: html, highlightId, text }]);
  }}
  /* "展开" -> 打开便签详情（只读）-> 点"编辑"进编辑器 */
  onAnnotationExpand={(note) => console.log('展开', note.id)}
  /* 编辑器里的内容变化（实时） */
  onAnnotationChange={(id, html) => {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, content: html } : n)));
  }}
  onAnnotationSave={(id, html) => {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, content: html } : n)));
  }}
  onAnnotationDelete={(id) => setNotes((prev) => prev.filter((n) => n.id !== id))}
/>;
```

> ⚠️ **`onAnnotationChange` 不传 → 详情面板永远是只读**（"编辑"按钮点不动）。
> ⚠️ **`onAnnotationExpand` 不传 → 便签上没有"展开"按钮**（看起来像按钮坏了）。

## 工具栏定制

工具栏上的按钮**按需出现** —— 宿主不传对应的回调，包就不渲染那个按钮，
避免和宿主自己的 UI 重复。

### 高亮按钮（**默认隐藏**）

-> 传 `onToolbarHighlight` -> 工具栏出现 **🖍 + ▾** 的分裂按钮
-> 点**主按钮** -> 用"当前色"高亮；点 **▾** -> 选颜色
-> 和选区浮层的分裂按钮**完全一致**（飞书 / WPS）
-> **不传 -> 不显示** （宿主自己已经有"加高亮"按钮就不重复）

```tsx
<PdfViewer
  onToolbarHighlight={(color) => {
    // color 是**语义 key**（'yellow' / 'green' / …）
  }}
/>;
```

### 主题：内置 7 个，工具栏就能切

-> 包**内置** 7 个主题（`light` / `dark` / `auto` / `paper` / `sepia` / `contrast` / `minimal`）
-> 传 `onThemeChange` -> 工具栏出现 **🎨 按钮** -> 点它选主题
-> 不传 -> **不显示**（宿主自己已经有切换 UI -> 不重复）
-> 主题列表宿主可自定义（`themeOptions`）

```tsx
<PdfViewer
  theme={theme}
  onThemeChange={setTheme}
  themeOptions={['light', 'dark', 'sepia']} // ← 只给这三个
/>;
```

### 缩放：比例可以**填写**，上下限宿主可配

-> 工具栏的比例**点一下就能填**（回车生效，Esc 放弃）
-> 填的值会**夹到上下限** + **量化到 10% 一档**（和 +/- 按钮一致）
-> 上下限**宿主可配**

```tsx
<PdfViewer
  minScale={0.1} // ← 最小 10%（默认 20%）
  maxScale={4} // ← 最大 400%（默认 250%）
  allowScaleInput={false} // ← 不让用户填（默认 true）
/>;
```

### 高亮：不用每次都选颜色

-> 选区浮层的 **🖍 按钮** = **直接用"当前色"高亮**
-> 旁边的 **▾ 箭头** = 展开颜色下拉
-> "当前色" = 上次选的；没选过 = **默认色**
-> 默认色**宿主可配**

```tsx
<PdfViewer
  highlightPalette={{ yellow: '#ffd54a', green: '#c8e6c9' }}
  defaultHighlightColor: "green" // ← 不选颜色时用这个（**在 config 里**）
/>;
```

### 高亮的 id 必须唯一

`onHighlight` 返回的 id 会被包用于**改色 / 删除 / 关联批注**。同一个 id 出现两次时，
包只能激活其中一条，"改色 / 删除"可能命中错的那一条。

**用 `crypto.randomUUID()` 生成**：

```tsx
onHighlight={({ text, color, position }) => {
  const id = `h-${crypto.randomUUID()}`;
  setHighlights((prev) => [...prev, { id, selectedText: text, position, color }]);
  return id;
}}
```

> ⚠️ **不要用自增计数器**（`h-1`、`h-2`…）：刷新后计数器归零，
> 而**持久化恢复**的高亮还带着旧 id，两者会撞。
>
> 💡 包已经能容忍重复 id（只激活真正点到的那一个），但**改色 / 删除**仍可能命中错的那条。

### 富文本的两个色板

| 配置                    | 用途         | 内置值                                |
| ----------------------- | ------------ | ------------------------------------- |
| `annotationPalette`     | **高亮底色** | 浅色（`#fff3a3` 黄 / `#c8e6c9` 绿 …） |
| `annotationTextPalette` | **文字颜色** | 深色（`#c62828` 红 / `#1565c0` 蓝 …） |

-> 工具栏里有**两个**颜色命令：**背景色** / **文字颜色** （外加**清除格式** ）
-> 宿主不传也有内置的 传了**覆盖**内置
-> ⚠️ **宿主传自定义 `annotationToolbar`** 时 面板的色板从这两个 prop 取
**不传的话面板是空的**

### LaTeX 公式（批注里写公式）

工具栏上有个 **∑** 按钮 → 打开**自研的公式输入框**（不是 `window.prompt`，也不是系统默认的框）

```
┌────────────────────────────────────┐
│  插入公式            [行内] [块级]   │
│  ┌────────────────────────────────┐ │
│  │ \frac{a}{b}                    │ │  ← 等宽字体，边框/圆角全是自绘
│  └────────────────────────────────┘ │
│  预览                                │
│  ┌────────────────────────────────┐ │
│  │            a/b                 │ │  ← 实时渲染
│  └────────────────────────────────┘ │
│  [常用符号 ▾]        [取消] [插入]   │
└────────────────────────────────────┘
```

**用法**

1. 装两个 peer（见下）
2. 引 KaTeX 的 CSS
3. 用 TipTap 编辑器（公式只在 TipTap 那条路可用）

```bash
npm i katex @tiptap/extension-mathematics
```

```tsx
import { PdfViewer } from '@scholar-space/pdf-viewer';
import { TipTapEditor } from '@scholar-space/pdf-viewer/editor';
import '@scholar-space/pdf-viewer/styles.css';
import '@scholar-space/pdf-viewer/katex.css'; // ← 公式的样式

<PdfViewer annotationEditor={TipTapEditor} />;
```

**存的是源码，不是渲染结果**

```html
<span data-type="inline-math" data-latex="E = mc^2"></span>
```

-> 几十字节，换主题 / 改字号**跟着走**
-> 点已插入的公式 → **重新打开输入框编辑**

**字体默认走 CDN**

| 方式                                     | 用在哪                                 |
| ---------------------------------------- | -------------------------------------- |
| **默认**（jsDelivr CDN）                 | 公网环境                               |
| `katexAssetsBase="/static/katex/fonts/"` | **内网 / 离线**（`PdfViewer` 的 prop） |
| `--scpdf-katex-fonts: "…"`               | 直接写 CSS                             |

-> ⚠️ **不部署字体也能正常显示**（KaTeX 回退到系统字体，只是字形不是 Computer Modern）
-> ⚠️ `katexAssetsBase` **结尾要带 `/`**（是前缀，不是完整目录）

**没装 KaTeX 也不会崩** —— 公式降级显示成 LaTeX 源码

## 宿主接线（完整示例）

```tsx
import { useCallback, useRef, useState } from 'react';
import { PdfViewer, type PdfViewerHandle } from '@scholar-space/pdf-viewer';
import '@scholar-space/pdf-viewer/styles.css';

export function Reader({ url, paperId }: { url: string; paperId: string }) {
  const viewerRef = useRef<PdfViewerHandle>(null);
  const [highlights, setHighlights] = useState<any[]>([]);

  const handleHighlight = useCallback((ctx: any) => {
    const id = `hl_${Date.now()}`;
    setHighlights((prev) => [
      ...prev,
      { id, selectedText: ctx.text, position: ctx.position, color: 'my-1' },
    ]);
    return id; // ← 返回 id，批注可以挂上去
  }, []);

  return (
    <PdfViewer
      viewerRef={viewerRef}
      file={url}
      documentId={paperId} // ⚠️ 换文档时必须变
      highlights={highlights}
      onHighlight={handleHighlight}
      onExternalLink={(u) => window.open(u, '_blank', 'noopener')}
      /*
       * ⚠️ **包自己跳** -> 这里只被"通知"，**不要再调 goToPage**（会跳两次）。
       * -> ctx.targetPage = 目标页（不是链接所在页）
       * -> 想自己接管（比如弹确认框）-> 调 ctx.cancel()
       */
      onInternalLink={(ctx) => {
        console.log('跳到第', ctx.targetPage, '页');
      }}
      onError={(e) => console.error(e.code, e.message)}
    />
  );
}
```

## 功能一览

| 功能                 | 说明                                                           |
| -------------------- | -------------------------------------------------------------- |
| 渲染                 | canvas + 文字层，逐 item 渲染，`scaleX` 精确对齐 pdf.js        |
| 高亮 / 批注绘制      | 正片叠底（`multiply`）混合，与 WPS 一致                        |
| 选区浮层             | 自研定位，不依赖任何 UI 库                                     |
| 高亮浮层             | 点击高亮块浮出操作条（编辑 / 复制 / 改色 / 删除）              |
| 富文本工具栏         | 颜色命令：**高亮底色 / 文字颜色 / 清除格式**（色板可分开配置） |
| **LaTeX 公式**       | 批注里写公式（KaTeX 渲染），自研输入框 + 实时预览 + 常用符号   |
| 便签（批注）         | hover 展开详情 → 点「编辑」就地编辑；同一行多条自动合并        |
| 缩放                 | 适应宽度 / 适应整页 / Ctrl+滚轮 / 就近取整到 10%               |
| 跳页                 | 按页尺寸精确计算；支持动画滚动                                 |
| 滚动到某段文字       | `scrollToHighlight(id)` 直接跳到某条高亮所在的位置             |
| 缩略图 / 目录 / 搜索 | 宿主注入渲染函数，组件只负责交互与布局                         |
| 打印                 | 原 PDF / 含高亮两种模式；纸张与边距可配                        |
| 导出带高亮的 PDF     | 生成真 PDF 批注（`/Subtype /Highlight`）                       |
| 多语言               | 内置 zh / en / ja / fr，宿主可添加任意语言                     |
| 主题                 | 内置 7 套 + CSS 变量，宿主可增删                               |
| 加密文档             | 内置密码框，或由宿主接管                                       |
| 键盘快捷键           | 翻页 / Home / End / 缩放                                       |
| RTL                  | `dir="rtl"` / `locale="ar"` 自动判断；界面镜像 + 箭头翻转      |

> 💡 **拖放文件、文件选择、AI 对话、笔记同步**等不在包的范围内 —— 这些完全由宿主实现。

## 坐标三空间（**存数据必看**）

| 空间       | 单位         | 用在哪                 |
| ---------- | ------------ | ---------------------- |
| **PDF 点** | pt（72dpi）  | 导出 PDF               |
| **归一化** | 0~1 相对位置 | **持久化**（存数据库） |
| **视口**   | 屏幕像素     | 渲染                   |

> 💡 **存高亮一定要用归一化坐标** —— 换缩放、换设备、换 PDF 大小，落点都对。

## 命令式句柄（`viewerRef`）

```tsx
const viewerRef = useRef<PdfViewerHandle>(null);

<PdfViewer file={url} viewerRef={viewerRef} />;

viewerRef.current?.zoomIn(); // 放大
viewerRef.current?.zoomOut(); // 缩小
viewerRef.current?.fitWidth(); // 适应宽度
viewerRef.current?.fitPage(); // 适应整页
viewerRef.current?.goToPage(5); // 跳页
viewerRef.current?.scrollToHighlight('h-abc'); // 跳到某条高亮所在的位置
viewerRef.current?.print(); // 打印
viewerRef.current?.clearSelection();
```

> ⚠️ **用 `viewerRef` 而不是 `ref`**
>
> -> React 19 才把 `ref` 当普通 prop 传，React 18 的 `<PdfViewer ref={r} />` 拿不到
> -> `viewerRef` 是真的普通 prop，两个版本都能用
> -> 不想管 ref 的话还有回调形式：`<PdfViewer onReady={(h) => { viewerRef.current = h; }} />`

### 跳到某一页

两种方式，任选一个：

```tsx
// ① 改 initialPage -> 包会跳
const [page, setPage] = useState(1);
<PdfViewer file={url} initialPage={page} />;
setPage(3); // -> 跳到第 3 页

// ② 拿句柄直接跳
viewerRef.current?.goToPage(3);
```

### 跳到某条高亮

`scrollToHighlight(id)` 跳到**某条高亮所在的位置**（不是页首，是那一段），
返回 `true` 表示找到了并跳过去了：

```tsx
viewerRef.current?.scrollToHighlight('h-abc');
```

> 💡 跳过去之后高亮落在视口上方约 100px 处 —— 这样上下文不会被切掉，看得出是哪一段。

### 滚动动画

跳页和跳高亮都是**动画滚动**，不是瞬移：

```tsx
<PdfViewer scrollDuration={350} /> // ← 毫秒，默认 350
<PdfViewer scrollDuration={0} /> // ← 0 = 关闭动画（瞬移）
```

动画可以被用户的滚轮 / 触摸打断，也尊重系统的「减少动效」设置。

全部 12 个方法见 [API 参考](./docs/API.md#3-pdfviewerhandle命令式句柄)。

## 自定义工具栏

**方式 A（推荐）—— 只加按钮，内置的都还在**：

```tsx
<PdfViewer toolbar={{ leftSlot: <SaveBtn />, rightSlot: <ShareBtn /> }} />;
```

**方式 B —— 整个替换**（靠 `viewerRef` 驱动）：

```tsx
<PdfViewer
  viewerRef={viewerRef}
  slots={{ toolbar: <MyToolbar onZoomIn={() => viewerRef.current?.zoomIn()} /> }}
/>;
```

详见 [扩展开发](./docs/EXTENDING.md#2-加一个工具栏按钮)。

## 打印

打印时页会**按纸张缩放**，保证一页 PDF 对应一张纸：

- **竖向 A4**：18 页 → **18 张纸**
- **横向 A4**：18 页 → **18 张纸**

```tsx
// 两种模式
<PdfViewer printMode="with-highlights" />  // 默认：打印带高亮
<PdfViewer printMode="original" />         // 只打印原 PDF（需要 documentUrl）

// 纸张（A4 / A3 / Letter / Legal，或自定义 mm）
<PdfViewer printPaper="Letter" />
<PdfViewer printPaper={{ width: 210, height: 297 }} />

// 边距（mm，部分覆盖；默认四边 12mm）
<PdfViewer printMargin={{ top: 20, bottom: 20 }} />

// 方向
<PdfViewer printOrientation="landscape" />  // 'portrait' | 'landscape' | 'auto'
```

```tsx
// original 模式需要原始文件地址
<PdfViewer printMode="original" documentUrl="/samples/paper.pdf" />;
```

> 💡 两种模式下，**工具栏 / 侧栏 / 浮层 / 文本层都不会被打印**。
>
> ⚠️ 打印按钮和缩放按钮**互相独立**（`showZoom: false` 不会隐藏打印按钮）。

### 打印只有前几页 / 后面的页是空白？

包本身的行为有回归测试守卫（`e2e-print-pagination.mjs` 断言「纸数 == PDF 页数」）。
出现这个问题时，按下面的顺序排查：

**① 宿主的全局 CSS 盖掉了包的打印样式**（最常见）

宿主常见的写法：

```css
@media print {
  .my-layout {
    height: 100vh;
  }
}
```

在打印时把宿主自己的布局也放开：

```css
@media print {
  .my-layout {
    height: auto !important;
    overflow: visible !important;
  }
}
```

**② 宿主把 `.scpdf-root` 的高度写成了内联 style**

包在打印时已经设了 `height: auto`，但**内联 style 的优先级更高**。
把宿主的高度改成内联时，打印样式需要用 `!important` 覆盖。

**③ 打印预览是缓存的**

Chrome 会缓存上一次的打印预览结果。关掉预览重新打开，或 `Ctrl+Shift+R` 硬刷新。

> 💡 **验证包本身没问题**：跑 `node scripts/e2e-print-pagination.mjs`。
> 断言「纸数 == PDF 页数」通过，就说明是宿主的问题。

## RTL（从右往左）

```tsx
// 显式指定
<PdfViewer dir="rtl" locale="ar" />

// 或者**自动判断**（locale 是阿拉伯语 / 希伯来语 -> 自动 rtl）
<PdfViewer locale="ar" />
```

>  **自动判断顺序**：显式 `dir` > `locale` > 宿主页面的 `document.dir` > `ltr`。
> 界面会**镜像**（工具栏、侧栏），**翻页箭头也会翻转**。

## 多语言

```tsx
// 加一个新语言
<PdfViewer locale="de" locales={{ de: { 'load.loading': 'Wird geladen…' } }} />

// 覆盖一两句
<PdfViewer messages={{ zh: { 'load.loading': '正在打开…' } }} />
```

> ⚠️ `locales` = **加一整个语言**；`messages` = **覆盖当前语言的个别句子**。

## 错误码

12 个，统一 `PdfViewerError`（带 `code` / `message` / `cause` / `retryable`）：

| 分类   | code                                                                                                               |
| ------ | ------------------------------------------------------------------------------------------------------------------ |
| 加载 7 | `E_LOAD_HTTP` `E_LOAD_NETWORK` `E_LOAD_TIMEOUT` `E_PDF_INVALID` `E_EMPTY` `E_PDF_ENCRYPTED` `E_PDF_PASSWORD_WRONG` |
| 渲染 2 | `E_RENDER_PAGE` `E_FONT_MISSING`                                                                                   |
| 缓存 2 | `E_CACHE_QUOTA` `E_CACHE_UNAVAILABLE`                                                                              |
| 交互 1 | `E_LINK_INVALID`                                                                                                   |

> 💡 `retryable` = 重试**有可能成功**。文件坏了 / 密码错 → `false`。

## 开发

```sh
pnpm install
pnpm dev        # demo（固定端口 5180）
pnpm test       # 单元测试
pnpm verify     # 8 个门禁（lint / type / test / build / size / publint / attw…）
pnpm test:coverage   # 覆盖率
node scripts/e2e-all.mjs   # E2E
```

## License

MIT © 2026 hidari — 见 [LICENSE](./LICENSE)。

---

<a name="english"></a>

# English

**Zero-LLM, backend-agnostic** PDF viewer component. Direct pdfjs-dist 6 integration, React 18/19 compatible, SSR-safe, zero UI libraries.

The package does **only** PDF: **load → render → zoom → position → select → draw highlights**.
Popovers, AI chat, notes, persistence — **all host responsibilities** (the package only emits geometry).

```
Main entry 41.5 kB (tree-shaken) · core subpath 1.2 kB · icons 1.9 kB · editor 10.2 kB
```

## 📖 Documentation

| Doc                                    | Contents                                              |
| -------------------------------------- | ----------------------------------------------------- |
| **[Getting Started](./docs/GUIDE.md)** | How to integrate, full wiring example, FAQ            |
| **[API Reference](./docs/API.md)**     | All 92 props, 12 handle methods, type definitions     |
| **[Extending](./docs/EXTENDING.md)**   | Add buttons, add languages, re-theme, swap the editor |

## Design principles (hard constraints)

| Principle         | Description                                                                                    |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| Zero LLM          | No models, no agents, no AI APIs                                                               |
| Zero backend APIs | The package **never calls your backend**; data flows in via props and out via callbacks        |
| Zero UI libraries | No antd & co. in the package or demo; hand-rolled CSS (`scpdf-` prefix + CSS-variable theming) |
| Backend-agnostic  | The package only knows `file` (URL / Blob / ArrayBuffer) — swapping backends changes nothing   |
| Swappable engine  | pdf.js lives on the **host** side; the package depends on a minimal interface                  |
| SSR-safe          | The core layer has zero React and zero top-level DOM access; any framework can import it       |

## Install

```sh
pnpm add @scholar-space/pdf-viewer
```

Peer: `react >=18 <20` (provided by the host).
Optional peers: `pdf-lib` (export annotated PDF), `@tiptap/*` (rich-text editor), `react-dom`.

> ⚠️ **When using the TipTap rich-text editor, the host must install these packages**
> (missing one breaks a feature):
>

| | Package |
| | ------------------------------- |
| | `@tiptap/core` |
| | `@tiptap/starter-kit` |
| | `@tiptap/extension-text-style` |
| | `@tiptap/extension-color` |
| | `@tiptap/extension-highlight` |
| | `@tiptap/extension-underline` |
| | `@tiptap/extension-link` |
| | `@tiptap/extension-placeholder` |

    >
> -> **Without TipTap** the package **falls back to its built-in lightweight editor**

## Minimal integration

```tsx
import { PdfViewer } from '@scholar-space/pdf-viewer';
import '@scholar-space/pdf-viewer/styles.css';

<PdfViewer file="/docs/paper.pdf" />;
```

**That's it** — no provider, no store setup, no backend configuration.

> ⚠️ **The container must have a height** (the package fills its parent).

## Three consumption contracts

| Contract      | Package owns              | Host owns                                 |
| ------------- | ------------------------- | ----------------------------------------- |
| **Rendering** | Load / render / position  | Provide pdf.js `getPage` / `getDocInfo`   |
| **Data**      | Render highlights & notes | **Persist** them (database / backend)     |
| **Actions**   | Emit events (`onXxx`)     | **Execute** them (translate / ask / save) |

> 💡 **The package never touches your backend.** Swapping backends requires no package changes.

## Annotation (sticky note) wiring

Annotations have three entry points. **The host must pass the matching callback**,
otherwise the matching button is **not rendered**:

| Entry point           | Trigger                       | Required props                              |
| --------------------- | ----------------------------- | ------------------------------------------- |
| Write a new note      | Selection popover → "Comment" | `onAnnotationCreate`                        |
| View details          | Sticky note hover → "Expand"  | `onAnnotationExpand` + `onAnnotationChange` |
| Edit an existing note | Sticky note hover → "Edit"    | `onAnnotationEdit`                          |

```tsx
<PdfViewer
  stickyNotes={notes}
  onAnnotationCreate={(id, html, plain, highlightId, text) => {
    setNotes((prev) => [...prev, { id, content: html, highlightId, text }]);
  }}
  /* "Expand" -> opens the read-only detail panel -> "Edit" turns it into an editor */
  onAnnotationExpand={(note) => console.log('expand', note.id)}
  /* Live content changes while editing */
  onAnnotationChange={(id, html) => {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, content: html } : n)));
  }}
  onAnnotationSave={(id, html) => {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, content: html } : n)));
  }}
  onAnnotationDelete={(id) => setNotes((prev) => prev.filter((n) => n.id !== id))}
/>;
```

> ⚠️ **Without `onAnnotationChange` the detail panel stays read-only** (the "Edit" button does nothing).
> ⚠️ **Without `onAnnotationExpand` the sticky note has no "Expand" button** (it looks broken).

## Toolbar customization

Toolbar buttons appear **on demand** — if the host doesn't pass the matching callback,
the package doesn't render that button, so it never duplicates the host's own UI.

### Highlight button (hidden by default)

-> Pass `onToolbarHighlight` -> the toolbar shows a split **🖍 + ▾** button
-> Click the **main button** -> highlight with the current color; click **▾** -> pick a color
-> Identical to the selection popover's split button (Feishu / WPS)
-> **Not passed -> not rendered** (no duplicate if the host has its own highlight button)

```tsx
<PdfViewer
  onToolbarHighlight={(color) => {
    // color is a **semantic key** ('yellow' / 'green' / …)
  }}
/>;
```

### The two rich-text palettes

| Config                  | Purpose            | Built-in values                                |
| ----------------------- | ------------------ | ---------------------------------------------- |
| `annotationPalette`     | **Highlight fill** | Light (`#fff3a3` yellow / `#c8e6c9` green / …) |
| `annotationTextPalette` | **Text color**     | Dark (`#c62828` red / `#1565c0` blue / …)      |

-> The toolbar has **three** color commands: **highlight fill** / **text highlight**
(background only, text color unchanged) / **text color**
-> Both palettes ship with the package and are **overridable** by the host

### LaTeX formulas (write math in annotations)

The toolbar has a **∑** button → opens a **self-built formula input** (not `window.prompt`,
not the browser's default box)

```
┌────────────────────────────────────┐
│  Insert formula         [Inline][Block]│
│  ┌────────────────────────────────┐ │
│  │ \frac{a}{b}                    │ │  ← monospace, fully custom styling
│  └────────────────────────────────┘ │
│  Preview                              │
│  ┌────────────────────────────────┐ │
│  │            a/b                 │ │  ← live rendering
│  └────────────────────────────────┘ │
│  [Common symbols ▾]    [Cancel][Insert]│
└────────────────────────────────────┘
```

**Usage**

1. Install the two peers (below)
2. Import KaTeX's CSS
3. Use the TipTap editor (formulas are only available on the TipTap path)

```bash
npm i katex @tiptap/extension-mathematics
```

```tsx
import { PdfViewer } from '@scholar-space/pdf-viewer';
import { TipTapEditor } from '@scholar-space/pdf-viewer/editor';
import '@scholar-space/pdf-viewer/styles.css';
import '@scholar-space/pdf-viewer/katex.css'; // ← formula styles

<PdfViewer annotationEditor={TipTapEditor} />;
```

**The source is stored, not the rendered result**

```html
<span data-type="inline-math" data-latex="E = mc^2"></span>
```

-> A few dozen bytes, and it **follows** theme / font-size changes
-> Click an inserted formula → **the input opens again for editing**

**Fonts default to the CDN**

| Way                                      | Where                                     |
| ---------------------------------------- | ----------------------------------------- |
| **Default** (jsDelivr CDN)               | Public internet                           |
| `katexAssetsBase="/static/katex/fonts/"` | **Intranet / offline** (`PdfViewer` prop) |
| `--scpdf-katex-fonts: "…"`               | Write CSS directly                        |

-> ⚠️ **It still displays without the fonts** (KaTeX falls back to system fonts,
just not Computer Modern glyphs)
-> ⚠️ `katexAssetsBase` **needs a trailing `/`** (it's a prefix, not a full directory)

**No crash when KaTeX is missing** — the formula degrades to its LaTeX source

### Theme: 7 built in, switchable from the toolbar

-> The package ships **7 themes** (`light` / `dark` / `auto` / `paper` / `sepia` / `contrast` / `minimal`)
-> Pass `onThemeChange` -> the toolbar shows a **🎨 button** -> click it to pick a theme
-> Not passed -> **not rendered** (no duplicate if the host has its own theme switcher)
-> The theme list is host-configurable (`themeOptions`)

```tsx
<PdfViewer
  theme={theme}
  onThemeChange={setTheme}
  themeOptions={['light', 'dark', 'sepia']} // ← only these three
/>;
```

### Zoom: the ratio is editable, and the limits are host-configurable

-> Click the toolbar's ratio to **type a value** (Enter applies, Esc cancels)
-> The value is **clamped to the limits** and **snapped to 10% steps** (same as the +/- buttons)
-> The limits are **host-configurable**

```tsx
<PdfViewer
  minScale={0.1} // ← minimum 10% (default 20%)
  maxScale={4} // ← maximum 400% (default 250%)
  allowScaleInput={false} // ← don't let the user type it (default true)
/>;
```

### Highlight ids must be unique

The id returned by `onHighlight` is used by the package for **recoloring / deleting /
attaching notes**. When the same id appears twice, the package can only activate one of
them, so "recolor / delete" may hit the wrong one.

**Generate it with `crypto.randomUUID()`**:

```tsx
onHighlight={({ text, color, position }) => {
  const id = `h-${crypto.randomUUID()}`;
  setHighlights((prev) => [...prev, { id, selectedText: text, position, color }]);
  return id;
}}
```

> ⚠️ **Don't use an incrementing counter** (`h-1`, `h-2`, …): it resets on reload while
> **restored** highlights keep their old ids, so the two collide.
>
> 💡 The package tolerates duplicate ids (it activates the one you actually clicked),
> but "recolor / delete" may still hit the wrong one.

## Full wiring example

```tsx
import { useCallback, useRef, useState } from 'react';
import { PdfViewer, type PdfViewerHandle } from '@scholar-space/pdf-viewer';
import '@scholar-space/pdf-viewer/styles.css';

export function Reader({ url, paperId }: { url: string; paperId: string }) {
  const viewerRef = useRef<PdfViewerHandle>(null);
  const [highlights, setHighlights] = useState<any[]>([]);

  const handleHighlight = useCallback((ctx: any) => {
    const id = `hl_${Date.now()}`;
    setHighlights((prev) => [
      ...prev,
      { id, selectedText: ctx.text, position: ctx.position, color: 'my-1' },
    ]);
    return id; // ← returning the id lets notes attach to it
  }, []);

  return (
    <PdfViewer
      viewerRef={viewerRef}
      file={url}
      documentId={paperId} // ⚠️ must change when the document changes
      highlights={highlights}
      onHighlight={handleHighlight}
      onExternalLink={(u) => window.open(u, '_blank', 'noopener')}
      /*
       * ⚠️ **The package jumps by itself** -> this is only a notification,
       *    do NOT call goToPage again (it would jump twice).
       * -> ctx.targetPage = the target page (not the page the link is on)
       * -> To take over (e.g. show your own confirmation) -> call ctx.cancel()
       */
      onInternalLink={(ctx) => {
        console.log('jumping to page', ctx.targetPage);
      }}
      onError={(e) => console.error(e.code, e.message)}
    />
  );
}
```

## Feature overview

| Feature                          | Notes                                                                        |
| -------------------------------- | ---------------------------------------------------------------------------- |
| Rendering                        | Canvas + text layer, per-item rendering, `scaleX` aligned to pdf.js          |
| Highlight / annotation rendering | Multiply blend mode, matches WPS                                             |
| Selection popover                | Hand-rolled positioning (no UI library)                                      |
| Highlight popover                | Action bar on click (edit / copy / recolor / delete)                         |
| Rich-text toolbar                | Color commands: **highlight fill** / **text color** / **clear format**       |
| **LaTeX formulas**               | Write math in annotations (KaTeX); self-built input + live preview + symbols |
| Sticky notes (annotations)       | Hover for details → click "Edit" to edit in place; same-line ones merge      |
| Zoom                             | Fit width / fit page / Ctrl+wheel / snapped to 10%                           |
| Page navigation                  | Accurate (needs `getPageSizes`); animated scrolling                          |
| Scroll to a highlight            | `scrollToHighlight(id)` jumps to the paragraph holding that highlight        |
| Thumbnails / outline / search    | Host injects the render functions                                            |
| Print                            | Original-PDF / keep-highlights modes; paper size configurable                |
| Export annotated PDF             | Real PDF annotations (`/Subtype /Highlight`)                                 |
| i18n                             | zh/en/ja/fr built in, hosts can add any language                             |
| Themes                           | 7 built in + CSS variables; hosts can add more                               |
| Encrypted documents              | Built-in dialog or host-handled                                              |
| Keyboard shortcuts               | Navigate / Home / End / zoom                                                 |
| RTL (right-to-left)              | `dir="rtl"` / `locale="ar"` auto-detected; layout mirrored, arrows flipped   |

> 💡 **Drag & drop, file pickers, AI chat, note sync** are out of scope — entirely up to the host.

## Three coordinate spaces (read before persisting)

| Space          | Unit          | Used for                   |
| -------------- | ------------- | -------------------------- |
| **PDF points** | pt (72dpi)    | Exporting PDFs             |
| **Normalized** | 0~1 relative  | **Persistence** (database) |
| **Viewport**   | screen pixels | Rendering                  |

> 💡 **Always persist normalized coordinates** — highlights stay put across zoom levels, devices and page sizes.

## Imperative handle (`ref`)

```tsx
const viewerRef = useRef<PdfViewerHandle>(null);

viewerRef.current?.zoomIn(); // zoom in
viewerRef.current?.zoomOut(); // zoom out
viewerRef.current?.fitWidth(); // fit width
viewerRef.current?.fitPage(); // fit page
viewerRef.current?.goToPage(5); // jump to page
viewerRef.current?.scrollToHighlight('h-abc'); // jump to the highlight's paragraph
viewerRef.current?.print(); // print
viewerRef.current?.clearSelection();
```

### Jump to a highlight

`scrollToHighlight(id)` scrolls to **the position of a given highlight** — not to the
top of its page, but to that exact paragraph. Returns `true` when it found and scrolled to it.

```tsx
viewerRef.current?.scrollToHighlight('h-abc');
```

> 💡 The highlight lands about 100px below the top of the viewport, so the surrounding
> context stays visible.

### Scroll animation

Page jumps and highlight jumps are **animated**, not instant:

```tsx
<PdfViewer scrollDuration={350} /> // ← milliseconds, default 350
<PdfViewer scrollDuration={0} /> // ← 0 disables the animation (instant jump)
```

The animation is interruptible by the user's wheel or touch, and respects the
system's "reduce motion" preference.

All 12 methods: [API Reference](./docs/API.md#3-pdfviewerhandle命令式句柄).

## Custom toolbar

**Option A (recommended) — add buttons, keep the built-ins**:

```tsx
<PdfViewer toolbar={{ leftSlot: <SaveBtn />, rightSlot: <ShareBtn /> }} />;
```

**Option B — replace it entirely** (drive it through `viewerRef`):

```tsx
<PdfViewer
  viewerRef={viewerRef}
  slots={{ toolbar: <MyToolbar onZoomIn={() => viewerRef.current?.zoomIn()} /> }}
/>;
```

See [Extending](./docs/EXTENDING.md#2-加一个工具栏按钮).

## Print

Pages are scaled to the paper size, so one PDF page maps to exactly one sheet
(18 pages → 18 sheets, in both portrait and landscape).

```tsx
// two modes
<PdfViewer printMode="with-highlights" />  // default: keep highlights
<PdfViewer printMode="original" />         // print the original PDF only

// paper size (A4 / A3 / Letter / Legal, or custom mm)
<PdfViewer printPaper="Letter" />
<PdfViewer printPaper={{ width: 210, height: 297 }} />

// margins (mm, partial override; default 12mm on all sides)
<PdfViewer printMargin={{ top: 20, bottom: 20 }} />

// orientation
<PdfViewer printOrientation="landscape" />  // 'portrait' | 'landscape' | 'auto'
```

`printMode="original"` also needs the source file:

```tsx
<PdfViewer printMode="original" documentUrl="/samples/paper.pdf" />;
```

> 💡 In both modes the **toolbar / side panels / popovers / text layer are never printed**.
>
> ⚠️ The print button and the zoom controls are **independent** (`showZoom: false` does not hide print).

### Only the first few pages print / the rest come out blank

The package's own behaviour is guarded by a regression test (`e2e-print-pagination.mjs`
asserts _sheet count == PDF page count_). When this happens, check in this order:

**① The host's global CSS overrides the package's print styles** (most common)

A common host pattern:

```css
@media print {
  .my-layout {
    height: 100vh;
  }
}
```

Relax the host's own layout while printing:

```css
@media print {
  .my-layout {
    height: auto !important;
    overflow: visible !important;
  }
}
```

**② The host pins `.scpdf-root` to an inline height**

The package already sets `height: auto` for printing, but **inline styles win**.
If the host sets the height inline, override it with `!important`.

**③ The print preview is cached**

Chrome caches the previous preview. Close and reopen it, or hard-reload with `Ctrl+Shift+R`.

> 💡 **To check the package itself**: run `node scripts/e2e-print-pagination.mjs`.
> If the sheet-count assertion passes, the problem is on the host side.

## RTL (right-to-left)

```tsx
// explicit
<PdfViewer dir="rtl" locale="ar" />

// or **auto-detected** (an Arabic / Hebrew locale turns it on)
<PdfViewer locale="ar" />
```

>  **Detection order**: explicit `dir` > `locale` > the host page's `document.dir` > `ltr`.
> The layout is **mirrored** (toolbar, side panels) and the **page arrows are flipped**.

## Multiple languages

```tsx
// add a new language
<PdfViewer locale="de" locales={{ de: { 'load.loading': 'Wird geladen…' } }} />

// override a couple of strings
<PdfViewer messages={{ en: { 'load.loading': 'Loading…' } }} />
```

> ⚠️ `locales` = **add a whole language**; `messages` = **override individual strings** for the current locale.

## Error codes

12 codes, unified `PdfViewerError` (with `code` / `message` / `cause` / `retryable`):

| Category        | code                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------ |
| Load × 7        | `E_LOAD_HTTP` `E_LOAD_NETWORK` `E_LOAD_TIMEOUT` `E_PDF_INVALID` `E_EMPTY` `E_PDF_ENCRYPTED` `E_PDF_PASSWORD_WRONG` |
| Render × 2      | `E_RENDER_PAGE` `E_FONT_MISSING`                                                                                   |
| Cache × 2       | `E_CACHE_QUOTA` `E_CACHE_UNAVAILABLE`                                                                              |
| Interaction × 1 | `E_LINK_INVALID`                                                                                                   |

> 💡 `retryable` means **a retry might succeed**. Broken file / wrong password → `false`.

## Development

```sh
pnpm install
pnpm dev        # demo (fixed port 5180)
pnpm test       # unit tests
pnpm verify     # 8 gates (lint / type / test / build / size / publint / attw…)
pnpm test:coverage   # coverage
node scripts/e2e-all.mjs   # E2E
```

## License

MIT © 2026 hidari — see [LICENSE](./LICENSE).
