# @scholar-space/pdf-viewer

变更日志。本文件由 `pnpm changeset version` 自动生成，手工编辑会在下次发版时被覆盖。

发布流程见 [PUBLISHING.md](./PUBLISHING.md)。

---

## 0.2.0

### Minor Changes

- 953708f: 导出带高亮的 PDF 时，每条高亮是一个独立批注

  之前导出时按页分组，一页的高亮全挤进一个 `/Highlight` 批注。在 PDF 阅读器里点其中一个，命中的就是那一个批注，整页所有高亮都会被选中，删除也是一起删。

  现在按高亮 id 分组（key 是"页码:高亮 id"），一条高亮一个批注。同一条高亮跨多行还是在一个批注里，跨页时每页各一个（PDF 的批注不能跨页）。

  顺带修了同页不同色高亮的颜色被写成第一条颜色的问题 —— 颜色之前取的是分组后第一条的。

  ### 破坏性变更：`PdfAnnot` 加了必填的 `id` 字段

  `PdfAnnot` 是从主入口导出的公开类型。外部如果自己构造这个对象，TypeScript 会报缺 `id`。用 `highlightsToPdfAnnots` / `highlightToPdfAnnots` 生成的则不受影响。

  ```ts
  const annot: PdfAnnot = {
    id: 'h1', // <- 新增
    pageNumber: 1,
    rect: [10, 20, 110, 40],
    text: '选中的文字',
    color: 'yellow',
  };
  ```
- 953708f: 批注弹窗的色板内置兜底，去掉和高亮重复的"文字高亮"按钮

  ### 色板内置兜底

  `AnnotationDialog` 和 `AnnotationPanel` 之前 `palette` / `textPalette` 没有默认值。宿主直接用这两个组件（从 `@scholar-space/pdf-viewer/dialog` 导入）而不传色板时：
  - "高亮"按钮根本不渲染 —— 工具栏构造时判断了色板才加这个按钮
  - "文字颜色"的面板是空的 —— 只有"无背景色"那一个色块

  包内部用的时候传的是合并后的配置（有兜底），所以包自己测不出来，只有宿主直接用组件时才中招。现在两个组件都有内置兜底，宿主什么都不传也能有完整的按钮和色板。

  内置的两个色板也从主入口导出了，宿主想用可以直接 import：`BUILTIN_ANNOTATION_PALETTE` / `BUILTIN_ANNOTATION_TEXT_PALETTE`。

  ### 去掉"文字高亮"命令

  这个命令和高亮重复 —— 实测两者输出的 HTML 完全一样，都是 `<span style="background-color: ...">`。命令类型、图标、i18n 文案、两个编辑器的分支、默认工具栏全部移除了。

  工具栏里现在只有两个颜色命令：背景色（`hiliteColor`）和文字颜色（`foreColor`）。
- 953708f: 宿主改 `initialPage` 能跳页了，句柄在 React 18 下也能拿到

  ### `initialPage` 改成别的值会跳过去

  之前 `initialPage` 只生效一次，而且打开文档时 `initialPage` 是 1 也会被打上"这份文档跳过了"的标记。之后宿主把 `initialPage` 从 1 改成 3，标记的 key 只有文档 id 没变，effect 直接返回，宿主传的页码被静默丢掉 —— 点引用卡片跳不过去。

  现在标记的 key 带上页码，且 `initialPage` 小于等于 1 时不打标记。用户自己翻页不会改 `initialPage`，所以不会被拉回去。

  ### 句柄：新增 `viewerRef` 和 `onReady`

  之前宿主只能通过 `ref` 拿句柄，但那是 React 19 的 `props.ref` 写法 —— React 18 的 `ref` 不会进 props，`useImperativeHandle` 拿到的是 undefined，宿主手里是 null，调用 `goToPage()` 什么都不会发生。

  新增 `viewerRef`，这是真的普通 prop，两个版本都能用：

  ```tsx
  const viewerRef = useRef<PdfViewerHandle>(null);
  <PdfViewer file={url} viewerRef={viewerRef} />;
  viewerRef.current?.goToPage(3);
  ```

  不想管 ref 的话还有回调形式：

  ```tsx
  <PdfViewer file={url} onReady={(handle) => { viewerRef.current = handle; }} />;
  ```

  原有的 `ref` 继续支持，React 19 下行为不变。

## 0.1.4

### Patch Changes

- CSS 完全隔离，不影响宿主

  ### 变量从 `:root` 挪到 `.scpdf-root`
  - 之前变量定义在 `:root` -> 那是 `<html>` -> **整页生效** - 宿主的 `<html>` 上会多出 20 个 `--scpdf-*` -> **污染全局命名空间** - 宿主如果也用 `--scpdf-color-primary`（抄了包的名字 ）-> **互相打架** - 现在挂在 `.scpdf-root` 上 -> 宿主的 `<html>` 上**一个都没有** - 包自己的规则照旧能用 （`.scpdf-root` 是祖先 -> 变量往下继承 ）
  - 宿主**覆盖**包样式的能力**不受影响** ### 删掉全局的 `@page`
  - `@page` 是**全局的** -> 改的是**整张打印纸** - 之前包设的 `size: auto; margin: 12mm` -> **宿主的打印被改掉了** - CSS 没有"只作用于某个组件的 `@page`" -> 只能不给全局设纸张 - 纸张和边距现在由**宿主**决定 （或用 `printPaper` / `printOrientation` / `printMargin` -> 包算成缩放和边距 ）

  ### 回归测试
  - 新增 `src/styles/styles.test.ts` -> 16 条断言 - 覆盖：没有 `:root` 、没有 `@page` 、所有选择器都在 `.scpdf-` 命名空间 、没有裸元素选择器 、没有通配 `*` 、没有裸伪元素 、`@keyframes` 都带前缀 - 验证过这个测试**确实能红** （故意加回 `:root` 和 `@page` -> 3 条失败 ）

- 文档
  - API 参考和使用指南里说明变量挂在 `.scpdf-root` 上 ## 0.1.3

### Patch Changes

- 清除全部高亮时先弹确认框
  - 清除全部高亮是**不可撤销**的 -> 先问一句 - **不用** `window.confirm` -> 用包**自研**的 `ConfirmDialog` - `window.confirm` 按钮文字跟随浏览器语言 ❌ -> 没法走 i18n ❌
    - 样式跟随系统 ❌ -> 深色模式下可能看不清 ❌
    - **没法截图** ❌ -> E2E 测不了 ❌
    - 阻塞整个页面 ❌ -> 渲染线程**卡住** ❌
  - 文案走 i18n -> 内置 zh / en / ja / fr - 确定按钮**红色** （危险操作 ）
  - **Esc** 关闭 -> 点遮罩关闭 -> 打开时自动聚焦"确定" - 宿主可以复用这个组件 -> `@scholar-space/pdf-viewer/dialog` - 内部
  - `dialog` 子路径改成导出 `AnnotationDialog` + `ConfirmDialog` - 主题补上 `--scpdf-color-danger` / `--scpdf-color-text-secondary` - 新增 E2E：确认框的完整流程（取消 / Esc / 确认）## 0.1.2

### Patch Changes

- 修复默认接线完全失效：文本层整个没了

  ### 现象

  -> 只传 `<PdfViewer file={url} />`（**不传** `getPage`）-> **页面能画出来** （canvas 在 ）
  -> 但**没有文本层** ❌ -> 选不了字 ❌ -> 高亮不了 ❌
  -> 而且**不报错** ❌ -> 白屏之外最难查的一种问题 ❌

  ### 根因

  -> 取可见页的 effect 里判断的是 `getPage`（**宿主的 prop**）-> 宿主**没传** `getPage` 时 -> 用**包内置的默认接线** -> 但这个判断**没传就早退** ❌ -> **一页都不取** ❌
  -> -> `pageProxies` 永远是空的 ❌ -> 文本层整个没了 ❌
  -> -> **默认接线等于白给** ❌
  -> 同样的问题也在 `getPageSizes` 上 -> 页尺寸一直是 A4 兜底 ❌

  ### 修法
  - 判断改成 `effectiveGetPage` / `effectiveGetPageSizes` -> 宿主的和默认的**都算** - `usePdfDocument` 里改成**先打开文档再给数据** -> 之前 `setData` 在 `open()` 之前 -> 取页可能早于打开 ❌
  - 默认接线的 `getPage()` 会**等文档打开完成** （兜底 ）

  ### 验证
  - 装到干净项目里测 -> 文本层 1814 项 （和自接线一致 ）
  - 选字 -> 浮层 -> 高亮 - 新增 `pdfjs-bridge.test.ts` 覆盖这个竞态 ## 0.1.1

### Patch Changes

- 选区：字符级精度 + 反向选择 + 跨栏不丢内容

  ### 选区不再"整块涂上"
  - 选区按 **Chrome 原生的字符级精度**绘制
  - 之前用文字项的矩形，选一个字符会把整块文字都涂上
  - 实测：选 1 个字符，之前涂 21 个字的宽度，现在和 Chrome 完全一致

  ### 支持反向选择（从后往前拖）
  - 选区改成按 **文档顺序**裁剪，和 Chrome 的语义一致
  - 反向拖选时不再丢失起点和终点所在的那一行
  - 跨栏拖选时不再丢掉第二栏上半部分

  ### 内部
  - 选区管线重写：文档顺序裁剪 -> 字符级矩形 -> 垂直过滤 -> 剔除离群项
  - 垂直过滤只在**浏览器自动滚动**时才生效，避免误删正确内容
  - 删除 `drag-origin.ts`（按行分段的启发式判断，双栏下不可靠）
  - E2E 判据改成**跟 Chrome 原生选区比**，不再靠肉眼判断

- 工具栏：统一按钮开关 + 新增清除高亮和导入高亮

  ### 统一的显示开关
  - `toolbar` 对象可以逐个关掉内置按钮
  - 语义三态：不传 = 保持默认，`true` = 强制显示，`false` = 强制隐藏
  - 新增 `showDownloadPdf` / `showExportAnnotatedPdf` / `showExportHighlights` /
    `showImportHighlights` / `showClearHighlights` / `showHighlight` / `showTheme`

  ### 清除全部高亮
  - 新增 `onClearHighlights` 回调和工具栏按钮
  - 图标是**橡皮擦**，和"清除文字格式"的"A + 斜杠"区分得开
  - 高亮数据在宿主手里，所以不传回调就不渲染按钮

  ### 导入高亮
  - 新增 `onImportHighlights` 回调和工具栏按钮
  - 图标重新设计成**文件 + 高亮块 + 向上箭头**，一眼能看出导入的是高亮
  - 下载 PDF 改用文件 + 向下箭头，不再像"下载云端文件"

- 高亮按钮没有选区时弹提示
  - 点工具栏的「🖍 高亮」按钮，**没有选中文字**时弹 toast「请先选中文字」
  - 选区是包内部的状态，只有包知道有没有选中，所以判断放在包里
  - 没有选区时**不调** `onToolbarHighlight`，免得宿主收到空回调后又弹一次提示

- 修复页面首次打开时文字挤成一团
  - pdf.js 缺 `standardFontDataUrl` -> 请求不到标准字体
  - 文档里**没内嵌字体**的页会画歪（字宽度不对 -> 位置全错）
  - 现在内置了标准字体目录，宿主不用管
  - 宿主可以覆盖：`pdfJsResourcePaths`（CMap 和 WASM 也在这配）

- 修复批注内容框离按钮太远 / 压住按钮
  - 内容框改成 `position: fixed` + JS 算视口坐标，不再被页面裁掉
  - 翻到左边时的定位改成**边缘对齐** + 18px 间距，不重叠也不太远
  - 量内容框用**真实渲染尺寸**，不再退回 CSS 上限（之前偏了 148px）

- 修复工具栏高亮色板下拉被裁 + 多出滚动条
  - 工具栏右侧有 `overflow-x: auto`，浏览器会强制把 `overflow-y` 也变成 auto
  - 色板在工具栏下面 -> 被裁掉 -> 容器多出一条纵向滚动条
  - 改成 `position: fixed` + JS 算坐标，和主题菜单同一套做法

- 性能：渲染队列 + 侧栏懒加载
  - 缩放时四个可见页的 canvas 挤在同一帧 -> 一次只渲染一页，每页让出一帧
  - 侧栏三个面板（搜索 / 缩略图 / 目录）改成懒加载，点开才加载

- 内部重构
  - `PdfViewer.tsx` 从 5911 行降到 4385 行，抽出 `useAnnotationPanel` /
    `useContainerRect` 两个 hook，逻辑一个字没改
  - 给 `<Page>` 的三个回调抽成 `useCallback`，消除 memo 失效的隐患
  - 全仓清理注释里的对号标记，新增 `AGENTS.md` 固化协作约定

- 文档
  - 按最新状态重写使用指南、API 参考、扩展开发三份文档
  - 包名从 `@scholar-club` 改回 `@scholar-space`（前者已被本账号占用）

## 0.1.0

首个版本。

> `package.json` 中当前版本为 `0.1.0`，尚未在 npm 上发布过（仓库无 git tag）。
> 本次发版时由 `pnpm changeset version` 决定实际版本号。

### 包做什么

包只负责 PDF 的加载、渲染、定位、缩放、选区与高亮绘制。不负责业务逻辑 —— 弹窗、AI 对话、笔记、持久化全部由宿主实现。包不请求任何后端接口，换后端不需要改包内任何一行代码。

| 职责 | 包的边界                 |
| ---- | ------------------------ |
| 加载 | 渲染 PDF 页面            |
| 渲染 | 绘制页面、文本层、高亮块 |
| 定位 | 跳页、搜索命中定位       |
| 缩放 | 缩放、适应宽度、适应页面 |
| 选区 | 输出选区的纯几何数据     |

### 三条消费契约

宿主与包之间只有三条数据通道，其余一律不碰。

| 契约 | 包负责                   | 宿主负责                                |
| ---- | ------------------------ | --------------------------------------- |
| 渲染 | 加载 / 渲染 / 定位       | 提供 pdf.js 的 `getPage` / `getDocInfo` |
| 数据 | 渲染高亮块和批注         | 存储（数据库 / 后端）                   |
| 动作 | 抛出事件（`onXxx` 回调） | 执行（翻译 / 提问 / 保存）              |

### 主要能力

#### 多子路径导入

按需引入，只加载用到的部分。

| 子路径     | 内容                    |
| ---------- | ----------------------- |
| `.`        | 主入口，含全部组件      |
| `./core`   | 纯逻辑层，无 React 依赖 |
| `./editor` | 富文本编辑器（TipTap）  |
| `./dialog` | 弹窗组件                |
| `./icons`  | 图标集                  |

同时导出 `styles.css` 和 `themes.css` 两个样式文件。

#### pdf.js 接线

pdf.js 渲染引擎由宿主侧提供，包只依赖最小接口：`getPage` / `getViewport` / `render`。

不传 `pdfDocument` 也能跑 —— 包会走内置默认接线。宿主完全传入自己的 pdf.js 实例时，会覆盖内置行为。

#### 主题

内置 7 套主题，每套都覆盖全部 CSS 变量，切换不会出现颜色半新半旧的问题。

| 主题       | 说明                 |
| ---------- | -------------------- |
| `light`    | 亮色（默认）         |
| `dark`     | 暗色                 |
| `auto`     | 跟随系统             |
| `paper`    | 纸张（米黄护眼）     |
| `sepia`    | 深色护眼（棕褐）     |
| `contrast` | 高对比度（无障碍）   |
| `minimal`  | 极简黑白（打印友好） |

主题分三层且互不冲突：整体风格（`theme` 属性）→ 结构开关（`appearance.density`）→ 像素微调（宿主覆盖 CSS 变量）。

#### 选区与高亮

支持跨页选区、形状贴合文本、缩放后保持位置不变。高亮块支持多色，并区分"我的高亮"和"他人高亮"两种配色。

#### 批注（便签）

富文本批注，支持合并同一条选区的多个批注、点击定位到原文位置。

#### 其它

| 能力     | 说明                                     |
| -------- | ---------------------------------------- |
| 缩略图   | 侧边栏缩略图导航                         |
| 目录     | PDF 大纲导航                             |
| 搜索     | 页内搜索并高亮命中位置                   |
| 打印     | 一页一张纸，支持竖向和横向               |
| 多语言   | 内置 zh / en / ja / fr，宿主可加任意语言 |
| RTL      | 从右到左排版支持                         |
| 可访问性 | 全部控件有可访问名称                     |

### 工程与发布

| 项目       | 说明                                                      |
| ---------- | --------------------------------------------------------- |
| 包体积门禁 | `size-limit` 限制产物体积                                 |
| 包结构检查 | `publint` 校验 `package.json` 与导出结构                  |
| 类型检查   | `attw` 校验 ESM / CJS 双格式下的类型解析                  |
| 覆盖率下限 | Vitest thresholds，低于阈值 CI 直接失败                   |
| 自动化发版 | GitHub Actions：合并 changeset → 升版本 → 打 tag → 发 npm |

### 兼容性

| 依赖       | 版本要求     | 说明                        |
| ---------- | ------------ | --------------------------- |
| Node       | `>= 22.13.0` |                             |
| React      | `>= 18 < 20` | peer dependency，由宿主提供 |
| pdfjs-dist | `6.x`        | 直接依赖                    |

可选 peer dependency：

| 包          | 缺了会怎样           |
| ----------- | -------------------- |
| `pdf-lib`   | 不能导出带高亮的 PDF |
| `@tiptap/*` | 不能使用富文本编辑器 |
| `react-dom` | 不能使用富文本编辑器 |

使用 TipTap 富文本编辑器时，宿主需要安装 `@tiptap/core`、`@tiptap/starter-kit`、`@tiptap/extension-text-style`、`@tiptap/extension-color`、`@tiptap/extension-highlight`、`@tiptap/extension-underline`、`@tiptap/extension-link`，少一个都会导致对应功能失效。
