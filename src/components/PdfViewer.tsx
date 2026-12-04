/**
 * PdfViewer —— 主组件。
 *
 * 职责：把 core 的能力组装成一个可用的阅读器。
 *
 * **边界（v2）**：组件只做 PDF 的事——加载、渲染、缩放、滚动、定位、选择、高亮绘制。
 * 弹窗、AI、笔记、持久化全在宿主（通过受控 props 与回调）。
 *
 * 结构：
 *   PdfViewer
 *   ├─ Toolbar（内置，零依赖；左右有 slots 给宿主塞内容）
 *   ├─ ScrollContainer（滚动容器 = 页面流）
 *   │   └─ Page（每页：占位 + PageCanvas + AnnotationLayer）
 *   └─ 状态层（loading / empty / error）
 */

import type { ReactNode } from 'react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { LinkAnnotationLike } from '../core/annotation/links';
import type { AnnotationRecord } from '../core/annotation/sticky-note';
import type { DocumentCache } from '../core/cache/store';
import type { Features, PdfViewerConfig } from '../core/config';
import { mergeConfig } from '../core/config';
import type { DocumentSource, LoadOptions } from '../core/document/loader';
import {
  createDefaultPdfJsBridge,
  type PdfJsBridge,
  type PdfJsResourcePaths,
} from '../core/document/pdfjs-bridge';
import { KATEX_FONTS_VAR } from '../core/editor/formula';
import type { RichTextPalette, RichTextToolbarItem } from '../core/editor/rich-text';
import type { PdfViewerError } from '../core/errors';
import { pdfViewerError } from '../core/errors';
import type { HighlightRect as HitRect } from '../core/highlight/hit-test';
import { pickHighlightAtPoint, pickHighlightByRect } from '../core/highlight/hit-test';
import type { HighlightPalette } from '../core/highlight/palette';
import type { InternalLinkContext } from '../core/outline/link-context';
import type { OutlineItemLike } from '../core/outline/outline';
import { resolveOutlinePageNumbers } from '../core/outline/resolve';
import type { PAPER_SIZES, PaperSize, PrintMargin, PrintOrientation } from '../core/print';
import { createScrollAnimator, type ScrollAnimator } from '../core/scroll/animate';
import type { IndexOffset } from '../core/search/align';
import { alignRenderedToIndex } from '../core/search/align';
import type { SearchHitRect } from '../core/search/highlight';
import { hitsToRects } from '../core/search/highlight';
import type { PdfSearch, SearchHit } from '../core/search/search';
import type { SelectionAction, SelectionActionContext } from '../core/selection/actions';
import { BUILTIN_ACTION_KEYS, mergeSelectionActions } from '../core/selection/actions';
import { copyTextToClipboard } from '../core/selection/clipboard';
import { buildHighlightActions, HIGHLIGHT_ACTION_KEYS } from '../core/selection/highlight-actions';
import type { BaselinesByPage, PageBaselines, PageSelectionShape } from '../core/selection/shape';
import { buildSelectionShapes } from '../core/selection/shape';
import { normalizeText } from '../core/selection/text-rebuild';
import { measureAscentRatio } from '../core/text-layer/font-metrics';
import type { PositionedTextItem } from '../core/text-layer/layout';
import type { PdfViewerAppearance, PdfViewerSlots, PdfViewerTheme } from '../core/theme';
import { appearanceStyles, themeClasses } from '../core/theme';
import type { Direction } from '../core/theme/direction';
import { resolveDirection } from '../core/theme/direction';
import type {
  HighlightRecord,
  NewHighlight,
  NormPosition,
  PdfDocInfo,
  SelectionData,
} from '../core/types';
import { EMPTY_NORM_POSITION } from '../core/types';
import { useAnnotationPanel } from '../hooks/useAnnotationPanel';
import { useContainerRect } from '../hooks/useContainerRect';
import { useCurrentPage } from '../hooks/useCurrentPage';
import { useInternalHighlights } from '../hooks/useInternalHighlights';
import { usePdfDocument } from '../hooks/usePdfDocument';
import { usePrint } from '../hooks/usePrint';
import { usePrintOriginal } from '../hooks/usePrintOriginal';
import { useSelectionPreservation } from '../hooks/useSelectionPreservation';
import { useTextSelection } from '../hooks/useTextSelection';
import { useVisiblePages } from '../hooks/useVisiblePages';
import { useZoom } from '../hooks/useZoom';
import type { Locale, LocaleMessagesMap, LocaleTable, Messages } from '../i18n/messages';
import { resolveMessage } from '../i18n/messages';
import { ConfirmDialog } from './ConfirmDialog';
import type { IconName } from './Icon';
import { Page } from './Page';
import type { PageProxyLike } from './PageCanvas';
import { PasswordDialog } from './PasswordDialog';
import { SelectionPopover } from './SelectionPopover';
import type { ToastContent, ToastController } from './Toast';
import { useToastController } from './Toast';
import type { ToolbarConfig } from './Toolbar';
import { Toolbar } from './Toolbar';

/**
 * **便利贴面板**（懒加载）。
 *
 * ⚠️ **为什么要懒加载**（实测踩过的坑：体积超预算）：
 * → 便利贴面板 + 富文本编辑器约 **1.5 kB**（brotli 后）
 * → 但**只有"打开批注"时才需要**
 * → 静态 import → 每个宿主都要背这 1.5 kB ❌
 * → 懒加载 → **不打开批注就永远不加载**
 */
const AnnotationPanel = lazy(() =>
  import('./AnnotationPanel').then((mod) => ({ default: mod.AnnotationPanel })),
);

/**
 * **写批注的富文本弹窗**（懒加载）。
 *
 * ⚠️ **为什么要懒加载**（实测踩过的坑：体积超预算）：
 * → 弹窗 + 富文本编辑器约 **1.4 kB**（brotli 后）
 * → 但**只有"点加批注"时才需要**
 * → 静态 import → 每个宿主都要背 ❌
 * → 懒加载 → **不用就不加载**
 */
/**
 * **Toast 容器**（懒加载）。
 *
 * ⚠️ **为什么要懒加载**（实测踩过的坑：体积超预算）：
 * -> Toast 的组件 + 样式约 1.5 kB（brotli 后）
 * -> 但**只有弹提示时才需要**
 * -> 静态 import -> 每个宿主都要背 ❌
 * -> 懒加载 -> **不弹就不加载**
 */
const Toast = lazy(() => import('./Toast').then((mod) => ({ default: mod.Toast })));

/*
 * ⚠️⚠️ **侧栏三个面板**（懒加载）。
 *
 * ## 为什么懒加载
 *
 * -> 搜索面板 + 缩略图面板 + 目录面板 合计约 **13 kB**（brotli 后）
 * -> 但**只有用户点开才需要**
 * -> 静态 import -> 每个宿主都要背这 13 kB ❌
 * -> 懒加载 -> **不点就不加载**
 *
 * ## 什么时候会加载
 *
 * -> `SearchPanel` -> 点【搜索】
 * -> `ThumbnailPanel` -> 点【缩略图】
 * -> `OutlinePanel` -> 点【目录】
 */
const SearchPanel = lazy(() =>
  import('./SearchPanel').then((mod) => ({ default: mod.SearchPanel })),
);

const ThumbnailPanel = lazy(() =>
  import('./ThumbnailPanel').then((mod) => ({ default: mod.ThumbnailPanel })),
);

const OutlinePanel = lazy(() =>
  import('./OutlinePanel').then((mod) => ({ default: mod.OutlinePanel })),
);

const AnnotationDialog = lazy(() =>
  import('./AnnotationDialog').then((mod) => ({ default: mod.AnnotationDialog })),
);

/**
 * `PdfViewer` 的**命令式句柄**（宿主用 `ref` 拿）。
 *
 * ## 为什么需要
 *
 * 宿主可能自己实现 UI（比如工具栏插槽里的"高亮"按钮），
 * 那时**绕过**了包的浮层动作 → 包不知道"高亮做完了"
 * → **选区不会被清掉**（选区的蓝色块一直浮在高亮上）。
 *
 * ```tsx
 * const viewerRef = useRef<PdfViewerHandle>(null);
 *
 * <button onClick={() => {
 *   saveHighlight(...);
 *   viewerRef.current?.clearSelection();   // ← 告诉包"高亮做完了"
 * }}>高亮</button>
 *
 * <PdfViewer ref={viewerRef} ... />
 * ```
 */
export interface PdfViewerHandle {
  /**
   * **清掉当前选区**（自绘蓝色块 + 浏览器原生选区 + 浮层）。
   *
   * 宿主自己做了"高亮"这类**消费选区**的操作后调它。
   */
  clearSelection: () => void;
  /**
   * **宿主自己创建了高亮**（自己的工具栏按钮）→ 通知包。
   *
   * → 包会调 `onHighlightCreate`（宿主存高亮）+ **清掉选区**。
   *
   * ⚠️ **包内置的"高亮"按钮不要用这个**（它自己会走 `onHighlight`）
   *    → 两个都走 → 宿主会保存两次。
   */
  createHighlight: (highlight: NewHighlight) => void;
  /** 当前页码（1 起） */
  getCurrentPage: () => number;
  /** 总页数 */
  getNumPages: () => number;
  /**
   * 每页的**点尺寸**（72dpi，如 A4 = 595 × 842）。
   *
   * ⚠️ **导出带高亮的 PDF 时需要它**（归一化坐标 → PDF 点坐标要按页尺寸换算）。
   *
   * @example
   * ```ts
   * const bytes = await exportHighlightedPdf({
   *   pdfBytes,
   *   highlights,
   *   pageSizesPt: viewerRef.current.getPageSizesPt(),
   * });
   * ```
   */
  getPageSizesPt: () => { width: number; height: number }[];
  /** 跳到某页 */
  goToPage: (page: number) => void;
  /**
   * **滚到某条高亮**（精确到高亮所在的**那一段**，不是那一页）。
   *
   * ⚠️ **和 `goToPage` 的区别**：
   *
   * -> `goToPage(12)` -> 只把**第 12 页的顶部**滚到视口顶部
   *    -> 那条高亮可能在第 12 页的**最底下** -> 用户还得自己找。
   * -> `scrollToHighlight(id)` -> 直接滚到**高亮那一行**，上方留 100px 余量。
   *
   * @param id 高亮的 id
   * @returns 是否找到并跳转了（找不到返回 false）
   *
   * @example
   * ```ts
   * viewerRef.current?.scrollToHighlight('hl-123');
   * ```
   */
  scrollToHighlight: (id: string) => boolean;
  /**
   * **放大**（和工具栏的"+"一样）。
   *
   * ⚠️ **宿主替换了内置工具栏（`slots.toolbar`）时靠它驱动缩放**
   *    （之前文档写了但方法**根本不存在** -> 宿主照做点按钮没反应 ❌）
   */
  zoomIn: () => void;
  /** **缩小**（和工具栏的"-"一样） */
  zoomOut: () => void;
  /**
   * **适配宽度**（和工具栏的"适应宽度"一样）。
   *
   * -> 页的**左右留白**由包处理
   */
  fitWidth: () => void;
  /** **适配整页**（整页完整可见） */
  fitPage: () => void;
  /**
   * **打印**（和工具栏的"打印"一样）。
   *
   * -> 走包内置的 \`@media print\` 样式（高亮保留 / 只打原 PDF 由 \`printMode\` 决定）
   */
  print: () => void;
}

/** PdfViewer props */
export interface PdfViewerProps {
  /** 文档来源（URL / Blob / ArrayBuffer） */
  file: DocumentSource | null;
  /** 宿主业务 id（缓存键） */
  documentId?: string;
  /** 受控高亮 */
  highlights?: HighlightRecord[];
  /**
   * 高亮色板：语义 key → CSS 颜色值。
   *
   * **包的边界**：包只负责"把颜色渲染出来"（纯视觉）。
   * 取色器 UI、语义含义、持久化 → 归宿主。
   *
   * 例：`{ yellow: '#ffd54a', 'my-1': '#ff6b6b' }`
   * → 高亮记录的 `color: 'my-1'` 会渲染成 `#ff6b6b`。
   */
  highlightPalette?: HighlightPalette;
  /** 缓存实例 */
  cache?: DocumentCache | null;
  /** 加载选项 */
  loadOptions?: LoadOptions;
  /** 密码 */
  password?: string;
  /** 初始页 */
  initialPage?: number;
  /**
   * **组件实例句柄**（**普通 prop** ）。
   *
   * ⚠️ **为什么不用 `ref`**
   *
   * -> React 19 才把 `ref` 当成**普通 prop** 传
   * -> React 18 的 `<PdfViewer ref={r} />` **不会进 props**
   *    -> `useImperativeHandle(undefined, ...)` -> **宿主拿到 null**
   *    -> 宿主没法调 `goToPage()`  -> 点卡片不跳转
   *
   * -> 这个 prop **React 18 / 19 都能用**
   *
   * @example
   * ```tsx
   * const viewerRef = useRef<PdfViewerHandle>(null);
   * <PdfViewer file={url} viewerRef={viewerRef} />;
   * viewerRef.current?.goToPage(3);
   * ```
   */
  viewerRef?: React.Ref<PdfViewerHandle>;
  /**
   * **组件实例准备好了**（回调形式 ）。
   *
   * -> 和 `viewerRef` 二选一  —— 两个都提供
   * -> 适合**不想管 ref** 的宿主
   *
   * @param handle 实例句柄
   */
  onReady?: (handle: PdfViewerHandle) => void;
  /** 初始缩放（'width' = 适配宽度） */
  initialScale?: 'width' | number;
  /** 工具栏配置 */
  toolbar?: ToolbarConfig;
  /** 功能开关 */
  features?: Partial<Features>;
  /** 语言 */
  locale?: Locale;
  /**
   * **文案覆盖（按语言绑定）**。
   *
   * ⚠️⚠️ **之前是"不绑语言"的**（审计发现的**真 bug**）：
   *
   * ```tsx
   * // ❌ 之前：这些句子在【任何语言】下都生效
   * <PdfViewer locale="en" messages={{ 'search.placeholder': '全文检索' }} />
   * //   -> 切到 en 还是"全文检索"（中文）❌
   * ```
   *
   * -> 宿主切语言 -> **被覆盖的 key 还是中文** -> **中英文混杂** ❌
   * -> 而且宿主每次切换重建 `messages` 对象 -> **新引用** -> 重新渲染
   *   -> **tooltip 在两次渲染之间取值不同** -> **"语言自己会动来动去"** ❌
   *
   * ⚠️ **现在按语言绑定**（和 `locales` 同一个概念）：
   *
   * ```tsx
   * <PdfViewer
   *   locale="en"
   *   messages={{ en: { 'search.placeholder': 'Full-text search' } }}
   * />
   * ```
   */
  messages?: LocaleMessagesMap;
  /**
   * **宿主注册的语言表**（可添加任意语言）。
   *
   * ⚠️ 用户的诉求："页面要支持多种语言，先配置中英文，
   *    这个可以宿主通过固定json进行添加 要给出接口"
   *
   * → 内置 zh / en；宿主用这个 prop **加**别的语言
   *
   * ```tsx
   * const locales = {
   *   ja: { 'load.loading': '読み込み中…', 'page.of': '{page} / {total} ページ' },
   * };
   * <PdfViewer locale="ja" locales={merged.locales} />
   * ```
   *
   * → **不用写全** → 缺的自动回退到内置文案
   */
  locales?: LocaleTable;
  /**
   * **toast 提示**（宿主接管）。
   *
   * ⚠️ 用户需求："需要设计一套toast 失败成功这种 具体照着antd设计"
   *
   * → 包**内置**一套（antd 风格）→ 宿主不干预也能用
   * → 宿主传了 `onToast` → **完全接管**（用自己的 toast 组件）
   */
  onToast?: (toast: ToastController) => void;
  /**
   * **批注的富文本编辑器**（宿主可换）。
   *
   * ⚠️ 用户需求："自研的很多问题 不要自研的富文本了 用一个现成的吧 集成进来 选配需要的工具"
   *
   * → 不传 → 用**包内置的轻量编辑器**（contenteditable，零依赖）
   * → 传了 → 用**宿主的编辑器**（比如 TipTapEditor）
   *
   * 用法：`import { TipTapEditor } from '@scholar-space/pdf-viewer/editor'`
   * 然后 `<PdfViewer annotationEditor={TipTapEditor} />`
   *
   * ⚠️ **TipTap 是可选 peerDependency** → 主入口体积不变（25 kB）
   */
  annotationEditor?: React.ComponentType<{
    value?: string;
    onChange?: (html: string, plain: string) => void;
    toolbar?: RichTextToolbarItem[];
    palette?: RichTextPalette;
    placeholder?: string;
    icons?: Partial<Record<IconName, ReactNode>>;
    locale?: Locale;
    locales?: LocaleTable;
    messages?: LocaleMessagesMap;
  }>;
  /**
   * **统一配置对象**（"万物可配置"）。
   *
   * ⚠️ 用户需求："需要万物可配置 比如说图标、高亮颜色等很多功能都要能支持宿主自主配置。"
   *
   * → 之前可配置项**散落在十几个 props** 上 → 啰嗦、容易漏 ❌
   * → 现在：**一个 config 对象** → 宿主能整体替换 / 合并 / 做预设
   *
   * ⚠️ **优先级：单独的 prop > config 里的同名项**
   * → 已有代码（`<PdfViewer theme="paper" />`）**行为完全不变**
   */
  config?: PdfViewerConfig;
  /** 主题 */
  theme?: PdfViewerTheme;
  /**
   * **外观配置**（结构开关，不是颜色）。
   *
   * ⚠️ **和 `theme` 的分工**：
   * - `theme` → **整体风格**（颜色、阴影、圆角）
   * - `appearance` → **结构**（显示哪些按钮、密度）
   *
   * ```tsx
   * <PdfViewer
   *   theme="paper"                              // 米黄护眼
   *   appearance={{ density: 'compact' }}        // 紧凑
   * />
   * ```
   */
  appearance?: PdfViewerAppearance;
  /**
   * **打印模式**。
   *
   * - `'with-highlights'`（默认）：打印**带高亮**（用户要求"保留"）
   * - `'original'`：**只打印原 PDF**（不带高亮 / 不带标注）
   *
   * ⚠️ 高亮是 DOM（`.scpdf-annotation`）→ 默认会被打印
   * → `'original'` 模式用 CSS 隐藏它们（见 `viewer.css` 的 `@media print`）。
   *
   * ⚠️ 无论哪种模式，**工具栏 / 侧栏 / 浮层 / 文本层都不会被打印**
   *    （见 `@media print` 里的隐藏规则）。
   */
  printMode?: 'with-highlights' | 'original';
  /**
   * **文档的 URL**  （"打印原 PDF" 用）
   *
   * ⚠️ **只在 `printMode="original"`** 时需要
   *
   * -> **为什么需要**
   *    -> 我们是**用 DOM + canvas 打印**的
   *    -> -> **Chrome 的打印【不等】canvas**  （实测）
   *    -> -> 打印快照时只有前几页画完 -> **后面全是空白页** ❌
   *    -> -> **Chrome 原生 PDF 阅读器**  不打印 DOM  -> **直接打印 PDF 文件**
   *    -> -> **我们也这样**  -> **每一页都完整**
   *
   * -> 宿主有 URL  -> 传上来  -> 我们用**隐藏 iframe**  加载它
   * -> 不传  -> **退回 DOM 打印**
   */
  documentUrl?: string;
  /**
   * **文字方向**（`'ltr' | 'rtl'`）。
   *
   * ⚠️ **之前完全没有 RTL 支持**（审计发现的）：
   * -> 阿拉伯语 / 希伯来语的宿主**没法用** ❌
   *   -> 界面还是从左往右 ❌
   *   -> **上一页 / 下一页的箭头方向也是反的** ❌
   * -> 现在：**镜像整个界面**
   *
   * ```tsx
   * <PdfViewer dir="rtl" locale="ar" />
   * ```
   *
   * ⚠️ **不传 = 自动判断**：
   * -> 先看 `locale`（阿拉伯语 / 希伯来语等 -> rtl）
   * -> 再看 `document.dir`
   * -> 都没有 -> `'ltr'`
   */
  dir?: 'ltr' | 'rtl';
  /**
   * **打印纸张**（默认 `'A4'`）。
   *
   * ⚠️ **之前写死 A4**（审计发现的）：
   * -> 美洲市场用 **Letter**（215.9 × 279.4mm）❌
   *   -> 包按 A4 算缩放 -> 打印出来**可能超出页面** ❌
   * -> 现在：**宿主可以指定**
   *
   * ```tsx
   * <PdfViewer printPaper="Letter" />
   * <PdfViewer printPaper={{ width: 210, height: 297 }} />  // 自定义
   * ```
   *
   * 内置：`'A4'` `'A3'` `'Letter'` `'Legal'`
   */
  printPaper?: keyof typeof PAPER_SIZES | PaperSize;
  /**
   * **打印方向**（用户确认："允许"）。
   *
   * - `portrait` 纵向（默认）
   * - `landscape` 横向（**竖版 PDF 旋转 90° 打印**，像 WPS / Word）
   * - `auto` 跟着用户打印对话框走
   *
   * ⚠️ **横向时缩放必须按【横向纸张】算**
   * -> 不算的话 -> 每页占 **2 张纸** ❌（用户反馈："横向打印有很多空白页"）
   */
  printOrientation?: PrintOrientation;
  /**
   * **打印边距**（mm，**部分覆盖**）。
   *
   * ```tsx
   * <PdfViewer printMargin={{ top: 20, bottom: 20 }} />
   * ```
   *
   * ⚠️ **不传就用 `DEFAULT_PRINT_MARGIN`（四边 12mm）**
   */
  printMargin?: Partial<PrintMargin>;
  /**
   * **下载原 PDF**  （用户需求："包需要内置 PDF 下载"）
   *
   * ⚠️ **包不自己下载**
   * -> 包**拿不到原始字节**  （宿主是通过 URL / ArrayBuffer 加载的）
   * -> 宿主给回调  -> 包在工具栏渲染按钮
   * -> 不传 -> **按钮不渲染**
   */
  onDownloadPdf?: () => void;
  /**
   * **导出带高亮的 PDF**  （用户需求）
   *
   * ⚠️ **包不自己导出**
   * -> 需要 `pdf-lib`  -> **宿主决定版本和打包方式**
   * -> 宿主可以先用 `exportHighlightedPdf`  （包已导出）
   */
  onExportAnnotatedPdf?: () => void;
  /**
   * **导出高亮 JSON**  （用户需求）
   *
   * -> 宿主可以先用 `exportHighlights`  （包已导出）
   */
  onExportHighlights?: () => void;
  /**
   * **导出批注（便签）JSON**（和 `onExportHighlights` **一起**导出 ）。
   *
   * -> 高亮和批注**在一个文件**里
   * -> 不传 -> 菜单里不出现
   */
  onExportAnnotations?: () => void;
  /**
   * **导出批注为 Markdown**（纯文本 -> 贴到笔记软件 ）。
   *
   * -> 不传 -> 菜单里不出现
   */
  onExportAnnotationsMarkdown?: () => void;
  /**
   * **导出带批注和高亮的 PDF**
   *
   * -> 和 `onExportAnnotatedPdf`（**只有高亮** ）的区别
   * -> 不传 -> 菜单里不出现
   */
  onExportAnnotatedPdfWithNotes?: () => void;
  /**
   * **导出带批注的 PDF**（**只有批注** ）。
   *
   * -> 批注写成 PDF 的 `/Subtype /Text` -> Acrobat / WPS 里是**黄色便签**
   * -> 不传 -> 菜单里不出现
   */
  onExportNotesPdf?: () => void;
  /**
   * **清除全部高亮**（用户需求："包也内置一个清除高亮按钮吧"）。
   *
   * -> 高亮数据在**宿主手里** -> 包只给按钮
   * -> 不传 -> 工具栏**不渲染**这个按钮
   */
  onClearHighlights?: () => void;
  /**
   * **导入高亮**（用户反馈："导入高亮的icon重新设计一个能看得出是导入高亮的"）。
   *
   * -> 高亮数据在**宿主手里** -> 包只给按钮
   * -> 不传 -> 工具栏**不渲染**这个按钮
   */
  onImportHighlights?: () => void;
  /**
   * **pdf.js 静态资源的路径**（标准字体 / CMap / WASM）。
   *
   * -> 标准字体**包已经内置** -> 一般不用传
   * -> 宿主有自己的字体子集 / CMap 目录 -> 传这里**覆盖** （浅覆盖 ）
   * -> 只在用**默认接线**（没传 `getDocInfo`）时生效
   */
  pdfJsResourcePaths?: PdfJsResourcePaths;
  /**
   * **KaTeX 字体的地址**（公式渲染用）。
   *
   * ⚠️ **默认走 CDN**（`https://cdn.jsdelivr.net/npm/katex@.../dist/fonts/`）
   * -> 字体有 **20 个 woff2（254 KB）** -> 打进 npm 包的话每个装的人都得多下 254 KB
   * -> CDN 有浏览器缓存，**跨站点还能共享**
   *
   * ⚠️ **不传字体也能正常显示**（KaTeX 会回退到系统字体，只是字形不是 Computer Modern）
   *
   * → **内网 / 离线环境**：传自己的地址
   *
   * ```tsx
   * <PdfViewer katexAssetsBase="/static/katex/fonts/" />
   * ```
   *
   * ⚠️ **结尾要带 `/`**（是**前缀**，不是完整目录）
   */
  katexAssetsBase?: string;
  /**
   * **插槽**（方案 D：完全自定义）。
   *
   * 每个槽给了就**替换**内置的那块；不给就用内置的。
   *
   * | 槽            | 替换什么         | 宿主要自己负责什么                       |
   * | ------------- | ---------------- | ---------------------------------------- |
   * | `toolbar`     | 整个工具栏       | 翻页 / 缩放 / 搜索 / 打印 等所有按钮      |
   * | `panel`       | 侧栏（缩略图/目录） | 缩略图 / 目录的全部逻辑                   |
   * | `pageOverlay` | 页内叠加层       | 盖在页上的任意内容（批注、印章…）         |
   *
   * ⚠️ **替换掉的部分，包不再负责它的功能**：
   * 比如替换了 `toolbar` → 包**不会**再渲染缩放按钮 → 宿主自己接 `viewerRef`。
   *
   * @example
   * ```tsx
   * <PdfViewer
   *   slots={{
   *     toolbar: <MyToolbar onZoomIn={() => viewerRef.current?.zoomIn()} />,
   *   }}
   * />
   * ```
   */
  slots?: PdfViewerSlots;
  /** 取页（由宿主注入 pdf.js） */
  getPage?: (pageNumber: number) => Promise<PageProxyLike | undefined>;
  /**
   * 取各页尺寸（pt）。
   *
   * 不传则用 A4（595×842）——**滚动条长度会不准**（不同 PDF 尺寸不同）。
   * 有真实尺寸时一定要传：它决定页顶边数组，进而决定"跳页"和"当前页"的准确性。
   */
  getPageSizes?: (numPages: number) => Promise<{ width: number; height: number }[]>;
  /** 取文档信息（页数/元数据） */
  getDocInfo?: (data: Uint8Array) => Promise<PdfDocInfo>;
  /** 取目录（宿主注入 pdf.js 的 getOutline） */
  getOutline?: () => Promise<OutlineItemLike[] | null>;
  /**
   * **异步**解析页引用 → 页码（推荐用这个）。
   *
   * ## 为什么加这个（用户反馈："目录还是无法点击跳转"）
   *
   * → pdf.js 的 `getPageIndex(ref)` 是**异步**的
   * → 之前只有**同步**的 `pageRefToNumber` → 宿主得自己：
   *   收集页引用 → 异步解析 → 建 Map → 再通知包（`outlineResolveToken`）
   * → **宿主漏了最后一步 → 目录点了没反应** ❌（用户看到的现象）
   *
   * → 现在：**包自己解析** → 宿主只要给一个 async 函数就行
   *
   * ```tsx
   * <PdfViewer
   *   getOutline={() => doc.getOutline()}
   *   resolvePageRef={(ref) => doc.getPageIndex(ref).then((i) => i + 1)}
   * />
   * ```
   *
   * ⚠️ **优先级**：`pageRefToNumber`（同步）> `resolvePageRef`（异步）> 都不给（跳不了）
   */
  resolvePageRef?: (ref: unknown) => Promise<number | null>;
  /** 页引用 → 页码的映射（解析目录目标用） */
  pageRefToNumber?: (ref: unknown) => number | null;
  /**
   * 目录页码映射就绪标记（宿主解析完 +1）。
   *
   * 宿主解析页引用→页码通常是异步的（pdf.js 的 getPageIndex 是 async），
   * 包拿不到"什么时候好了"的通知 → 宿主用这个标记告诉包"重新解析一次"。
   */
  outlineResolveToken?: number;
  /** 渲染缩略图（宿主注入；返回图片 URL） */
  renderThumbnail?: (pageNumber: number, width: number) => Promise<string | null>;
  /** 搜索引擎（宿主注入 core 的 PdfSearch 实例） */
  searchEngine?: PdfSearch | null;
  /** 加载成功 */
  onDocumentLoad?: (doc: PdfDocInfo) => void;
  /** 出错 */
  onError?: (error: PdfViewerError) => void;
  /** 选区变化（**纯几何**） */
  onSelectionChange?: (selection: SelectionData | null) => void;
  /**
   * 选区浮层的动作（宿主注入）。
   *
   * - **覆盖**同名内置动作
   * - **追加**新动作
   * - 传 `undefined` → 只显示内置的"高亮 + 复制"
   *
   * ⚠️ **包的边界**：包只提供 UI + 事件，
   * 翻译/提问/笔记的**业务实现全在宿主**。
   */
  selectionActions?: SelectionAction[];
  /**
   * **图标覆盖**（宿主 → 包）。
   *
   * ⚠️ 用户反馈："按钮不好看 上传下载 添加高亮这些 都不好看 再找一些图标插件"
   *
   * → 包**自带**一套现代图标（24×24 / stroke 1.75，零依赖）
   * → 但宿主可能有自己的图标体系（`lucide-react` / `heroicons` …）
   * → 所以**逐个图标可覆盖** → 风格统一
   *
   * ```tsx
   * <PdfViewer icons={{ upload: <Upload />, download: <Download /> }} />
   * ```
   */
  icons?: Partial<Record<IconName, ReactNode>>;
  /** 宿主实现了"翻译"→ 显示翻译按钮（等价于在 selectionActions 里配一个 translate） */
  onTranslate?: (ctx: SelectionActionContext) => void;
  /** 宿主实现了"提问" */
  onAsk?: (ctx: SelectionActionContext) => void;
  /** 宿主实现了"笔记" */
  onNote?: (ctx: SelectionActionContext) => void;
  /** 宿主实现了"解释" */
  onExplain?: (ctx: SelectionActionContext) => void;
  /** 宿主实现了"复制"（不传则用内置的剪贴板实现） */
  onCopy?: (ctx: SelectionActionContext) => void;
  /**
   * 浮层里"高亮"按钮点击（宿主决定颜色与是否保存）。
   *
   * ⚠️ **可以返回"新建的高亮 id"**（可选）。
   *
   * → "加批注"流程需要这个 id（批注要挂在高亮上）
   * → 宿主返回它 → 包用它建批注
   * → 不返回 → 包自己生成一个 id（宿主需要自己对齐）
   */
  onHighlight?: (ctx: SelectionActionContext) => string | undefined;
  /** 新建高亮（宿主决定是否保存） */
  onHighlightCreate?: (highlight: NewHighlight) => void;
  /**
   * **宿主自己创建了高亮之后**调一下（可选）。
   *
   * ⚠️ **为什么要这个**：
   * 宿主可能自己实现"高亮"按钮（不走包的浮层动作）
   * → 那时包的浮层动作不会触发 → **选区不会被清掉**
   * → 选区的蓝色块一直浮在高亮上（用户反馈"无法取消选中状态"）。
   *
   * → 宿主调这个 → 包负责清选区（"清选区"是 UI 行为，属于包）。
   *
   * ```tsx
   * <PdfViewer
   *   onHighlightCreate={(h) => save(h)}
   *   onHighlightCreated={() => console.log('包已清选区')}
   * />
   * ```
   */
  onHighlightCreated?: () => void;
  /** 更新高亮 */
  onHighlightUpdate?: (id: string, highlight: NewHighlight) => void;
  /** 删除高亮 */
  onHighlightRemove?: (id: string) => void;
  /** 点击高亮 */
  onHighlightClick?: (highlight: HighlightRecord) => void;
  /**
   * **高亮块操作条**的回调（宿主实现）。
   *
   * ⚠️ **宿主没传 ⇒ 对应按钮不渲染**（和选区浮层一致）。
   */
  /**
   * **添加批注**（WPS 式小便签）。
   *
   * ⚠️ **宿主没传 ⇒ "添加批注"按钮不渲染**。
   *
   * → 包只负责：按钮 + 抛事件 + 渲染小便签
   * → 批注**内容怎么存、怎么编辑** → 宿主的事
   */
  onHighlightComment?: (id: string) => void;
  /**
   * **批注列表**（受控）。
   *
   * ⚠️ **不传 ⇒ 不渲染任何批注**（包不自己存数据）。
   */
  stickyNotes?: AnnotationRecord[];
  /**
   * **点击批注**（宿主实现：打开编辑框 / 弹详情）。
   */
  onAnnotationClick?: (annotation: AnnotationRecord) => void;
  /**
   * **点批注上的"编辑"按钮**（宿主实现：打开编辑框）。
   *
   * → 用户需求："hover之后会出现编辑按钮，点击可以进行编辑"
   * → **不传 ⇒ 不渲染编辑按钮**
   */
  onAnnotationEdit?: (annotation: AnnotationRecord) => void;
  /**
   * **点批注上的"展开"按钮**（宿主实现：打开详情）。
   *
   * → 用户需求："也可以点击展开，查看批注详情"
   * → **不传 ⇒ 不渲染展开按钮**
   */
  onAnnotationExpand?: (annotation: AnnotationRecord) => void;
  /**
   * **批注内容变化**（富文本 HTML + 纯文本）。
   *
   * ⚠️ **不传 → 包只读展示**（不显示编辑框）。
   */
  onAnnotationChange?: (id: string, html: string, plain: string) => void;
  /**
   * **保存批注**（富文本 HTML + 纯文本）。
   *
   * ⚠️ HTML 已经过 `sanitizeRichText` 清洗（防 XSS）
   */
  onAnnotationSave?: (id: string, html: string, plain: string) => void;
  /**
   * **新建批注**（从选区浮层的"加批注"触发）。
   *
   * ⚠️ 用户需求："需要在框选的时候工具栏弹窗就要有加批注这个，
   *   写了批注之后用默认高亮。"
   *
   * → 包已经把**高亮**建好了（用默认颜色）
   * → 这个回调告诉宿主：**这个批注挂在哪个高亮上**
   * → 宿主只需要 `setStickyNotes([...])` 就行
   *
   * @param id 批注 id
   * @param html 富文本 HTML（已清洗）
   * @param plain 纯文本
   * @param highlightId 关联的高亮 id
   * @param selectedText 选中的原文
   */
  onAnnotationCreate?: (
    id: string,
    html: string,
    plain: string,
    highlightId: string,
    selectedText: string,
  ) => void;
  /**
   * **删除批注**。
   */
  onAnnotationDelete?: (id: string) => void;
  /**
   * **批注面板的富文本工具栏**（宿主可配）。
   *
   * → 不传 → 用默认的（高亮 / 加粗 / 颜色 / 链接 …）
   */
  annotationToolbar?: RichTextToolbarItem[];
  /** 批注面板的高亮色板 */
  annotationPalette?: RichTextPalette;
  /**
   * **批注编辑器的"文字颜色"色板**（**深色**）。
   *
   * ⚠️ **和 `annotationPalette` 分开**（用户反馈：
   * "富文本的那个文字颜色 如果是放在文字上 就太浅了 文字可以适当加深颜色"）。
   *
   * -> `annotationPalette` = 浅色 -> 当**高亮底色**
   * -> **文字颜色必须深色**
   */
  annotationTextPalette?: RichTextPalette;
  /** 换色 */
  onHighlightColorChange?: (id: string, color: string) => void;
  /**
   * **最小缩放**（宿主可配）。
   *
   * → 不传 → **20%**
   * → 用户需求："这个上限下限宿主也可以配置"
   */
  minScale?: number;
  /**
   * **最大缩放**（宿主可配）。
   *
   * → 不传 → **250%**
   */
  maxScale?: number;
  /**
   * **允许用户直接填写缩放比例**。
   *
   * → `true`（默认）→ 工具栏比例**可以点一下改成输入框**
   * → 用户需求："是可以用户进行填写比例的"
   */
  allowScaleInput?: boolean;
  /**
   * **滚动动画时长**（ms）。
   *
   * → 不传 → **350ms**
   * → `0` → **关闭动画**（瞬移）
   *
   * ⚠️ **跳页 / 跳高亮 / 跳搜索命中**都走这套动画。
   *
   * → 用户反馈："页面在跳转滚动的时候 现在过于死板了 想要一个动画滚动过去"
   * → 自写的 rAF 动画**按时间**而不是按距离
   *    → 跳 1 页和跳 50 页都是 350ms → 手感一致
   * → 用户中途滚轮/拖动 → 动画**立刻让位** → 不和用户抢滚动
   * → 系统开了"减少动效"（`prefers-reduced-motion`）→ 自动瞬移（无障碍）
   */
  scrollDuration?: number;
  /**
   * **切换主题**（宿主改 `theme` prop）。
   *
   * ⚠️ **不传就不显示工具栏的主题按钮**
   * -> 宿主自己已经有主题切换 UI -> 不要重复
   * -> 传了 -> 工具栏出现 🎨 按钮 -> 点它选主题
   * -> 用户需求："包在工具栏那里也可以加上一个按钮让用户进行选择"
   */
  onThemeChange?: (theme: PdfViewerTheme) => void;
  /**
   * **可选的主题列表**（宿主可自定义）。
   *
   * -> 不传 -> 用**内置的全部 7 个**
   */
  themeOptions?: readonly PdfViewerTheme[];
  /**
   * **点工具栏的"高亮"按钮**（用户需求：
   * "包工具栏的高亮也需要加个下拉箭头 可以选择颜色
   *  如果没有选就是默认的高亮色"）。
   *
   * ⚠️ **不传 -> 不显示**  （用户确认："默认隐藏吧"）
   * -> 宿主自己已经有"加高亮"按钮 -> 不要重复
   *
   * @param color 语义 key（宿主用 key 存"用户选的颜色"）
   */
  onToolbarHighlight?: (color: string) => void;
  /** 复制高亮的文字 */
  onHighlightCopy?: (text: string) => void;
  /** 更多（宿主自定义） */
  onHighlightMore?: (id: string) => void;
  /** 当前页 */
  onPageChange?: (page: number, total: number) => void;
  /** 缩放变化 */
  onZoomChange?: (scale: number) => void;
  /** 加密文档：宿主接管密码输入 */
  onRequestPassword?: (info: { retry: (password: string) => void; cancel: () => void }) => void;
  /**
   * 用包内置的密码框（宿主不接管时用）。
   *
   * 加密 PDF 是**通用场景**（不是业务）→ 包提供默认 UI；
   * 但**弹不弹、怎么弹**宿主说了算 → 传了这个回调就以宿主为准。
   */
  showPasswordDialog?: boolean;
  /** 外部链接点击（宿主决定怎么开） */
  onExternalLink?: (url: string) => void;
  /**
   * **内部链接点击**（包内跳转 + 宿主可拦截）。
   *
   * ## ⚠️⚠️ **语义变更**（用户明确要求："包都自动跳 但是提供取消回调给宿主
   *   宿主可以自己控制不让他跳 目标页=当前页 如果定位行数不一样也是要跳转的"）
   *
   * ### 现在的契约
   *
   * ```ts
   * onInternalLink?: (ctx: InternalLinkContext) => void;
   * ```
   *
   * -> 字段见 `InternalLinkContext`
   *
   * ### 流程（**跳转只有一个执行者** -> 不会跳两次）
   *
   * ```
   * 点内部链接
   *   → 包用 resolvePageRef 解析 dest -> targetPage
   *   → 调 onInternalLink({ dest, targetPage, currentPage, cancel })
   *       → 宿主不调 cancel() -> **包跳**
   *       → 宿主调 cancel()     -> **包不跳**
   * ```
   *
   * ### ⚠️ **为什么"目标页 == 当前页"也要跳**
   *
   * -> dest 里还有 **y 坐标**（\`dest[3]\`）-> 目标在当前页的**某一行**
   * -> 只跳页顶的话 -> **看不到目标** ❌
   * -> 所以：**跳到那一行**（不是页顶）
   */
  onInternalLink?: (ctx: InternalLinkContext) => void;
  /** 自定义内容（渲染在工具栏下方，宿主可放自己的面板） */
  children?: ReactNode;
}

/**
 * PDF 查看器。
 *
 * @param props 参数（React 19：`ref` 是普通 prop）
 */
export function PdfViewer(props: PdfViewerProps & { ref?: React.Ref<PdfViewerHandle> }) {
  const {
    ref,
    /*
     * ⚠️ **`viewerRef` 和 `ref` 都支持**
     *
     * -> `ref` 是 React 19 的普通 prop  -> React 18 **拿不到**
     * -> `viewerRef` 是**真的普通 prop**  -> 两个版本都能用
     */
    viewerRef,
    onReady,
    file,
    documentId,
    /**
     * ⚠️ **不能给默认值**
     *
     * -> `highlights = []` -> **分不清"宿主传了空数组"** 和 "**宿主没传**"
     * -> -> 包内兜底 -> **永远不生效**
     * -> -> 用户反馈："点高亮 宿主如果什么也没传 需要兜底"
     */
    highlights,
    cache,
    loadOptions,
    password,
    initialPage = 1,
    initialScale = 'width',
    printMode = 'with-highlights',
    documentUrl,
    dir,
    printPaper = 'A4',
    printOrientation = 'auto',
    printMargin,
    onDownloadPdf,
    onExportAnnotatedPdf,
    onExportHighlights,
    onExportAnnotations,
    onExportAnnotationsMarkdown,
    onExportAnnotatedPdfWithNotes,
    onExportNotesPdf,
    onClearHighlights,
    onImportHighlights,
    pdfJsResourcePaths,
    katexAssetsBase,
    slots,
    getPage,
    getPageSizes,
    getDocInfo,
    getOutline,
    resolvePageRef,
    pageRefToNumber,
    outlineResolveToken,
    renderThumbnail,
    searchEngine,
    onDocumentLoad,
    onError,
    onSelectionChange,
    onTranslate,
    onAsk,
    onNote,
    onExplain,
    onCopy,
    onHighlight,
    onHighlightCreate,
    onHighlightCreated,
    onHighlightUpdate,
    onHighlightRemove,
    onHighlightClick,
    onHighlightComment,
    stickyNotes,
    onAnnotationClick,
    onAnnotationEdit,
    onAnnotationExpand,
    onAnnotationChange,
    onAnnotationSave,
    onAnnotationCreate,
    annotationEditor,
    onToast,
    onAnnotationDelete,
    onHighlightColorChange,
    onThemeChange,
    themeOptions,
    onToolbarHighlight,
    onHighlightCopy,
    onHighlightMore,
    onPageChange,
    onZoomChange,
    onRequestPassword,
    showPasswordDialog = false,
    onExternalLink,
    onInternalLink,
    children,
  } = props;

  /*
   * ⚠️ **合并"统一配置对象"和"单独 props"**（"万物可配置"）。
   *
   * → 宿主可以两种写法混用：
   *   `<PdfViewer config={{ theme: 'paper' }} theme="dark" />`
   *   → **单独的 prop 优先** → theme = 'dark'
   * → 已有代码（只用单独 props）**行为完全不变**
   */
  const merged = useMemo(
    () =>
      mergeConfig(props.config, {
        theme: props.theme,
        appearance: props.appearance,
        icons: props.icons,
        highlightPalette: props.highlightPalette,
        locale: props.locale,
        locales: props.locales,
        messages: props.messages,
        selectionActions: props.selectionActions,
        annotationToolbar: props.annotationToolbar,
        annotationPalette: props.annotationPalette,
        annotationTextPalette: props.annotationTextPalette,
        toolbar: props.toolbar,
        features: props.features,
        printPaper: props.printPaper,
        printMargin: props.printMargin,
        /*
         * ⚠️ **缩放上下限 / 能不能填写**（用户需求：
         * "这个上限下限宿主也可以配置，包括是否用户可以填写"）。
         */
        minScale: props.minScale,
        maxScale: props.maxScale,
        allowScaleInput: props.allowScaleInput,
        /*
         * ⚠️ **滚动动画时长**（用户反馈："页面在跳转滚动的时候 现在过于死板了
         * 想要一个动画滚动过去"）。
         */
        scrollDuration: props.scrollDuration,
      }),
    [
      props.config,
      props.theme,
      props.appearance,
      props.icons,
      props.highlightPalette,
      props.locale,
      props.locales,
      props.messages,
      props.selectionActions,
      props.annotationToolbar,
      props.annotationPalette,
      props.annotationTextPalette,
      props.toolbar,
      props.features,
      props.printPaper,
      props.printMargin,
      props.minScale,
      props.maxScale,
      props.allowScaleInput,
      props.scrollDuration,
    ],
  );

  /*
   * ⚠️⚠️ **包内兜底的高亮管理**
   *
   * -> 宿主**传了** `highlights` -> **完全用宿主的**
   * -> 宿主**没传** -> **包自己管**
   *    -> 高亮能显示 能改色 能删除 能加批注
   *    -> 用户反馈："点高亮 宿主如果什么也没传 现在是什么什么效果 需要兜底"
   */
  const internalHighlights = useInternalHighlights({
    highlights,
    callbacks: {
      onCreate: onHighlightCreate,
      onUpdate: onHighlightUpdate,
      onRemove: onHighlightRemove,
      onClick: onHighlightClick,
      onColorChange: onHighlightColorChange,
      onCopy: onHighlightCopy,
      onComment: onHighlightComment,
    },
  });

  /** **实际要渲染的高亮** （宿主的 或包内兜底的 ） */
  const effectiveHighlights = internalHighlights.highlights;

  /*
   * ⚠️ **兜底管理的引用**
   *
   * -> `internalHighlights` **每次渲染都是新对象**
   * -> 放进 `useCallback` 的依赖 -> **回调每次都变**
   *    -> 依赖它的 effect **每次都重跑**
   * -> 用 ref -> 依赖数组**干净**
   */
  const internalHighlightsRef = useRef(internalHighlights);
  internalHighlightsRef.current = internalHighlights;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const pageElementsRef = useRef(new Map<number, HTMLElement>());

  /*
   * ⚠️ **这次点击是不是来自浮层内部**（批注弹窗 / 便利贴面板）。
   *
   * ### 为什么需要它
   *
   * -> 浮层在 React 树里是 container 的后代 -> 点击会冒泡到容器
   * -> 容器上有**高亮的点击委托**（按鼠标坐标命中）
   * -> 在浮层里点按钮 -> 坐标可能正好落在**下面的高亮**上 ❌
   *    -> 高亮被误激活 -> **蓝色选中态** ❌
   *
   * ### 为什么不能在捕获阶段 `stopPropagation`
   *
   * -> 捕获阶段 `stopPropagation()` -> 事件**到不了它自己的 target** ❌
   *    -> 浮层里的"新建批注 / 关闭 / 取消 / 保存"**全部点不动** ❌
   *    -> 用户反馈："新建批注这个按钮现在无法点击了"
   *
   * -> 所以：**捕获阶段只打标记**，**冒泡阶段自己跳过**
   */
  const clickFromFloatingRef = useRef(false);

  /*
   * ⚠️⚠️ **"这次点击是不是拖选的结果"**（实测踩到的坑）。
   *
   * ### 为什么需要
   *
   * -> 拖选结束时浏览器**也会触发 `click`**（target 是文本层）
   *    -> 如果那时正好点在高亮 / 链接上 -> 会误触发。
   * -> 以前的判断依据是"**浏览器选区非空**"
   *    （`!selection.isCollapsed && selection.toString().trim().length > 0`）。
   *
   * ### 这个判断不可靠（实测）
   *
   * -> Chrome 里**单击**文本层的 span，浏览器**也会建一个小选区**（选中了那个词）。
   * -> 于是：**点第二条高亮**（第一条的浮层还开着）时：
   *    1. `mousedown` -> 浏览器建了一个小选区
   *    2. 浮层的"点外面"处理 -> 关掉浮层
   *    3. `click` -> 看到"选区非空" -> **当成拖选的结果** -> 直接 return ❌
   *    -> 结果：**什么都没激活**（用户以为点了没反应）
   *
   * -> 真正的判据是"**鼠标有没有移动**"：
   *    拖选 = mousedown 和 mouseup 之间**移动过**；
   *    单击 = 没移动（哪怕浏览器建了选区）。
   *
   * -> 所以这里记 mousedown 的坐标，和 mouseup 比一下。
   */
  const dragStartPointRef = useRef<{ x: number; y: number } | null>(null);
  /** 这次 click 是不是"拖选的结果" */
  const wasDragRef = useRef(false);
  /** 鼠标移动超过这个距离（px）才算拖选 */
  const DRAG_THRESHOLD = 4;

  /*
   * ⚠️⚠️ **"这次 mousedown 点在高亮上"**（实测踩到的坑）。
   *
   * ### 问题
   *
   * -> 点**第二条高亮**（第一条的浮层还开着）-> 浮层**没打开**（用户以为点了没反应）。
   *
   * ### 原因
   *
   * -> 浮层的"点外面就关"逻辑：`mousedown` 时排一个 `setTimeout(0)`，
   *    稍后看"还有没有选区" -> 没有就关。
   * -> 这次点击的时序：
   *    1. `mousedown`（第一条的浮层开着）-> **排了一个 setTimeout(0)**
   *    2. `click` -> 包的点击委托 -> 打开**新**的浮层（第二条高亮的）
   *    3. 第 1 步排的 `setTimeout(0)` **这时才执行** -> 看到没选区 -> **关掉浮层**
   *    -> 刚打开的浮层被**自己之前排的定时器**关掉了 ❌
   *
   * ### 修法
   *
   * -> 让浮层知道"**这次点击是我的**" -> 不关。
   * -> 这里在 `mousedown` 的**捕获阶段**判断坐标有没有落在高亮上 -> 打标记。
   * -> 浮层的 `onClose` 收到这个标记 -> **跳过关闭**。
   */
  const mousedownHitHighlightRef = useRef(false);

  const [scale, setScale] = useState<number>(typeof initialScale === 'number' ? initialScale : 1);
  const [page, setPage] = useState(initialPage);
  const [numPages, setNumPages] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(null);

  /*
   * ⚠️⚠️ **打印中**（beforeprint -> afterprint）。
   *
   * ### 为什么需要（用户反馈："打印的时候只能展示前几张
   *   后面是只有标题没有内容 是因为你还没缓存是吗"）
   *
   * -> 实测：18 页里**只有 4 页**渲染了 canvas ❌
   *    -> 打印时**没渲染的页 = 白页** ❌
   *    -> 用户看到"只有标题没有内容"
   * -> 根因：`renderCanvas={isVisible}` -> 只渲染**可见**的页 ❌
   *
   * ### 修法
   *
   * -> 打印前（`beforeprint`）-> **临时**渲染全部页
   * -> 打印完（`afterprint`）-> **恢复**虚拟化
   * -> 平时**不受影响**（性能不变）
   */
  const [printing, setPrinting] = useState(false);

  /**
   * ⚠️⚠️ **打印时临时渲染全部页**。
   *
   * ### 为什么需要（用户反馈）
   *
   * > "打印的时候只能展示前几张 后面是只有标题没有内容
   * >  是因为你还没缓存是吗"
   *
   * ### 实测（修复前）
   *
   * ```
   * 总页数:            18
   * 渲染了 canvas 的页: 4     ← ❌ 只有 4 页！
   * 打印出的 PDF 页数:  18    ← 页数对，但 14 页是空白的
   * ```
   *
   * -> 根因：`<Page renderCanvas={isVisible} />` -> 只渲染**可见**的页 ❌
   * -> 打印时**没渲染的页 = 白页** ❌ -> 用户看到"只有标题没有内容"
   * -> **不是缓存问题**（缓存是浏览器的事，和这个无关）
   *
   * ### 修法
   *
   * -> 打印前（`beforeprint`）-> **临时**渲染全部页
   * -> 打印完（`afterprint`）-> **恢复**虚拟化
   * -> 平时**完全不受影响**（性能不变）
   *
   * ### ⚠️ 为什么用 `beforeprint` 而不是"一直全渲染"
   *
   * -> 18 页全渲染 = 18 个 canvas 同时画 -> **卡顿** ❌
   * -> 虚拟化是**性能的核心**  -> 只能在打印这个**短窗口**里放开
   */
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const onBeforePrint = () => {
      setPrinting(true);
    };
    const onAfterPrint = () => {
      setPrinting(false);
    };

    /*
     * ⚠️⚠️⚠️ **打印意图检测**（用户反馈："后面的页全是空白"）
     *
     * ## 根因
     *
     * -> `beforeprint`  触发时  -> `setPrinting(true)`  -> 开始渲染**所有页**
     * -> -> **但 canvas 渲染是异步的**
     * -> -> **Chrome 的打印【不等】** （实测：`page.pdf()` 和 **CDP** 都一样 ❌）
     * -> -> 打印快照的时刻 -> **只有前 2~4 页画完** -> 后面**全是空白页** ❌
     *
     * ## 解法：**提前【一点】开始渲染**
     *
     * -> 用户按 **Ctrl+P**  之前  -> 我们**先猜**
     * -> -> 捕获 `keydown`  （Ctrl+P  / Cmd+P）
     * -> -> **提前**打开 `printing`  -> 开始渲染所有页
     * -> -> Chrome 的打印对话框**要弹出来**  -> **这中间有几百毫秒**
     * -> -> 够渲染几页
     *
     * ⚠️ **只是"提前"**  -> 不保证全部
     * -> -> **最可靠**：**用工具栏的"打印"按钮**  -> 走 `print()`  -> **等全部画完**
     */
    const onKeyDown = (event: KeyboardEvent) => {
      // ⚠️ **Ctrl+P（Win/Linux）或 Cmd+P（Mac）**
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') {
        setPrinting(true);
      }
    };

    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  /*
   * ⚠️⚠️ **当前激活的那个矩形**（视口 px）。
   *
   * ### 为什么需要（实测踩到的坑）
   *
   * -> 宿主可能传了**重复的 id** ❌
   *    （实测：刷新页面 -> 旧高亮从持久化恢复 -> 新建的高亮**又拿到同一个 id**）
   * -> 激活态只按 id 判断 -> **两个高亮都加激活态** ❌
   *    -> 用户反馈："点击一个高亮 两个高亮都会被选中"
   * -> 加上**矩形** -> **只激活真正点到的那一个**
   */
  const [activeHighlightRect, setActiveHighlightRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  /*
   * ⚠️ **激活高亮的"自动消失定时器"已删除**（用户反馈："选中态 1.5 秒就没"）。
   *
   * 以前：点击后 1.5s 自动清掉 `activeHighlightId`（"一直都有外边框"的应对）。
   * 现在：激活态的**生命周期 = 浮层的生命周期**
   *      → 浮层开着 -> 边框在；浮层关了 -> 边框消失（`handleHighlightPopoverClose`）。
   *      → 不会出现"浮层还在、边框先没了"的割裂。
   */

  /**
   * **高亮块操作条**的状态。
   *
   * 用户要求："点击高亮之后 应该也会出现那个选择的弹框 可以选择颜色等"
   * → 点高亮块 → 在高亮的位置弹出浮层 → 复用选区浮层的样式。
   *
   * ⚠️ **`rect` 可能为 `null`**（高亮被删了 / 还没渲染出来）
   * → 浮层这时不显示（而不是显示在 0,0）。
   */
  const [highlightPopover, setHighlightPopover] = useState<{
    id: string;
    text: string;
    rect: { left: number; top: number; right: number; bottom: number } | null;
    /*
     * ⚠️ **这条高亮的颜色**（语义 key）。
     *
     * -> 用于在颜色下拉里**标出当前色**
     * -> （用户需求："如果没有选择颜色 也按照默认颜色来展示高亮"）
     */
    color?: string | null;
  } | null>(null);

  /** 侧栏：'none' | 'thumbnails' | 'outline' */
  const [sidebar, setSidebar] = useState<'none' | 'thumbnails' | 'outline'>('none');

  /** 目录数据（宿主注入） */
  const [outline, setOutline] = useState<OutlineItemLike[] | null>(null);

  /**
   * **包自己解析出来的页码映射**（用 `resolvePageRef` 时）。
   *
   * → 宿主没给 `pageRefToNumber` 时用它
   */
  const [outlinePageMapper, setOutlinePageMapper] = useState<
    ((ref: unknown) => number | null) | null
  >(null);

  /** 解析完成标记（每次解析完 +1 → 触发目录重渲染） */
  const [internalResolveToken, setInternalResolveToken] = useState(0);

  /** 搜索命中（由 SearchPanel 回调） */
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);

  /*
   * **待写的批注**（选区 → 打开富文本弹窗）。
   *
   * ⚠️ 用户需求：
   * > "需要在框选的时候工具栏弹窗就要有加批注这个，写了批注之后用默认高亮。"
   * > "写批注的时候不要用系统默认的alert，设计一个富文本弹窗来写批注"
   *
   * → 存的是**整个选区上下文**（文本 + 归一化位置 + 事件）
   * → 提交时直接丢给 `onHighlight` → 宿主拿到的和高亮按钮**完全一致**
   */
  const [pendingNote, setPendingNote] = useState<SelectionActionContext | null>(null);

  /**
   * **批注期间冻结的选区形状**（自绘层）。
   *
   * ⚠️⚠️ **必须是 ref，不能是 state**（审计修复的关键细节）。
   *
   * -> 用途：编辑器 focus 会塌缩原生选区 -> \`selectionchange\` -> 清形状 ❌
   *    -> 批注期间**不清** -> 蓝色块保留
   *
   * ⚠️ **为什么不能加进 \`handleSelectionChange\` 的依赖数组**：
   * -> \`handleSelectionChange\` 是 \`useTextSelection\` 的回调 ❌
   * -> 加进去 -> 每次批注开关都**重新绑定 document 监听器** ❌
   *    -> 监听器反复解绑/重绑 -> 选区状态错乱 ❌
   * -> 用 ref -> **不触发重渲染** -> 依赖数组不动
   */
  const pendingNoteShapesRef = useRef<Map<number, PageSelectionShape> | null>(null);

  /**
   * **"正在批注"的标志**（ref，不参与渲染）。
   *
   * ⚠️ 同样**不能进依赖数组**（理由同 \`pendingNoteShapesRef\`）
   */
  const isPendingNoteRef = useRef(false);

  /**
   * **批注弹窗的锚点**（视口坐标）。
   *
   * ⚠️ 用户反馈："这个富文本编辑框没有定位到批注旁边啊
   *   你这个编辑框定位到文档最上面谁看得到啊"
   *
   * → 打开弹窗时记下**选区的视口矩形** → 弹窗贴着它显示
   */
  const [noteAnchor, setNoteAnchor] = useState<{
    left: number;
    top: number;
    right: number;
    bottom: number;
  } | null>(null);

  /*
   * **toast**（antd 风格）。
   *
   * → 包内置一套 → 宿主不干预也能用
   * → 宿主传 `onToast` → **完全接管**
   */
  const [toastItems, setToastItems] = useState<ToastContent[]>([]);
  const toast = useToastController(setToastItems, merged.locale, merged.locales, merged.messages);

  // 宿主接管 → 把控制器交给它（宿主自己决定怎么弹）
  useEffect(() => {
    if (onToast) {
      onToast(toast);
    }
  }, [onToast, toast]);

  /** 当前激活的搜索命中下标 */
  const [activeSearchIndex, setActiveSearchIndex] = useState(0);

  /**
   * 各页的文本项（用于把搜索命中的字符偏移转成矩形）。
   *
   * ⚠️ 必须与**搜索索引**用的是同一份 items，
   * 否则偏移错位 → 高亮跑到别的字上。
   * 这里从 `Page` 渲染时用的 textContent 来（宿主注入的 getTextContent）。
   */
  const [textItemsByPage, setTextItemsByPage] = useState<Map<number, PositionedTextItem[]>>(
    new Map(),
  );

  /**
   * 选区的**形状**（每页一组矩形，页内坐标）—— 自绘选区层用。
   *
   * ⚠️ 为什么单独存一份：
   * - `SelectionData.rects` 是**合并同行后**的矩形 → 形状细节丢失
   * - 自绘层需要**原始 client rects** → 精确贴合文字
   */
  const [selectionShapes, setSelectionShapes] = useState<Map<number, PageSelectionShape>>(
    new Map(),
  );

  /** 选区浮层是否打开 */
  const [popoverOpen, setPopoverOpen] = useState(false);

  /** 选区浮层的锚点（选区矩形，视口坐标） */
  const [popoverAnchor, setPopoverAnchor] = useState<{
    left: number;
    top: number;
    right: number;
    bottom: number;
  } | null>(null);

  /**
   * **浮层锚点的"版本号"** —— 用来强制浮层重算位置。
   *
   * 浮层自己会实时读 DOM 选区算锚点（滚动/缩放都跟得上），
   * 但有些变化它感知不到（比如选区被**恢复**了）。
   * → 用版本号把这些时刻通知给它。
   */
  const [anchorVersion, setAnchorVersion] = useState(0);

  /** 当前选区（浮层动作的上下文） */
  const [currentSelection, setCurrentSelection] = useState<SelectionData | null>(null);

  /**
   * 浮层里"高亮"当前用的颜色 key。
   *
   * 颜色下拉选完会记到这里 → 点 🖍 主按钮时用它。
   */
  const [pickedColor, setPickedColor] = useState<string | null>(null);

  /** 密码框是否打开 */
  const [passwordOpen, setPasswordOpen] = useState(false);

  /**
   * **"清除全部高亮"的确认框是否打开**。
   *
   * ⚠️ **清除全部高亮是不可撤销的** -> 必须先问一句
   * -> 不用 `window.confirm` -> 那个**没法定制**
   *    -> 按钮文字跟随浏览器语言 ❌ -> 没法走 i18n ❌
   *    -> 样式跟随系统 ❌ -> 深色模式下可能看不清 ❌
   *    -> **没法截图** ❌ -> E2E 测不了 ❌
   *    -> 阻塞整个页面 ❌ -> 渲染线程**卡住** ❌
   * -> 用包**自研**的 `ConfirmDialog`
   */
  const [clearHighlightsOpen, setClearHighlightsOpen] = useState(false);

  /** 上次密码是否错误（用于提示） */
  const [passwordWrong, setPasswordWrong] = useState(false);

  /** 当前使用的密码（内置密码框提交后更新 → 触发重新加载） */
  const [currentPassword, setCurrentPassword] = useState(password);

  const t = useCallback(
    (key: keyof Messages, vars?: Record<string, string | number>) =>
      resolveMessage(merged.locale ?? 'zh', key, merged.messages, vars, merged.locales),
    [merged.locale, merged.messages, merged.locales],
  );

  // 1) 加载文档
  /*
   * ⚠️⚠️ **pdf.js 的默认接线**（审核发现的最重要的易用性问题）。
   *
   * ### 问题
   *
   * -> README 的"最小接入"是 `<PdfViewer file={url} />`
   * -> 但**照抄是不工作的** ❌（实测 `pages: 0` + **无任何报错** ❌）
   * -> 因为宿主必须自己接 pdf.js（`getDocInfo` / `getPage` / `getPageSizes`）
   * -> 漏了就**白屏且不知道原因** ❌
   *
   * ### 修法
   *
   * -> 宿主**不传** -> 用**包内置的默认接线**  -> **开箱即用**
   * -> 宿主**传了** -> 用**宿主的**  （完全覆盖）
   *
   * ⚠️ **默认接线是【动态 import】的**
   * -> `pdfjs-dist` 体积不小  -> 不该拖慢没用 PDF 的页面
   */
  const [defaultBridge, setDefaultBridge] = useState<PdfJsBridge | null>(null);

  /**
   * ⚠️ **默认桥接的"就绪"信号**。
   *
   * ### 为什么需要（实测踩到的坑）
   *
   * -> 加载文档的 effect 依赖是 `[file, documentId, reloadSignal]` ❌
   *    -> 它**只跑一次**
   * -> 如果这时候**桥接还没加载好** ❌
   *    -> `getDocInfo` 会抛"引擎没准备好" ❌
   *    -> -> 加载**失败** ❌ -> **永远不重试** ❌ -> **白屏** ❌
   *
   * -> 修法：**让加载等桥接**
   *    -> `defaultBridgePromise` 是**模块级**的
   *    -> `effectiveGetDocInfo` 里 **await 它**
   *    -> -> 不管加载时机如何，都能拿到桥接
   */
  const defaultBridgePromise = useRef<Promise<PdfJsBridge> | null>(null);

  /**
   * ⚠️ **只在宿主没传自己的接线时**才加载默认的
   *
   * ⚠️ **资源路径用 ref 拿**
   * -> 桥接是**模块级缓存**的 （pdf.js 只能初始化一次 ）
   * -> 路径变了**不能重建** -> 会重复初始化 pdf.js ❌
   * -> -> 放进 ref -> effect 不依赖它 -> 不会反复重建
   */
  const pdfJsResourcePathsRef = useRef(pdfJsResourcePaths);
  pdfJsResourcePathsRef.current = pdfJsResourcePaths;

  useEffect(() => {
    if (getDocInfo) {
      // 宿主有自己的 -> 不用默认的
      return;
    }
    let cancelled = false;
    if (!defaultBridgePromise.current) {
      defaultBridgePromise.current = createDefaultPdfJsBridge(pdfJsResourcePathsRef.current);
    }
    void defaultBridgePromise.current
      .then((bridge) => {
        if (!cancelled) {
          setDefaultBridge(bridge);
        }
      })
      .catch(() => {
        // ⚠️ **加载失败也不要炸**（宿主可能自己有别的方案）
      });
    return () => {
      cancelled = true;
    };
  }, [getDocInfo]);

  /**
   * ⚠️ **实际的"取页"回调**（宿主的优先）
   */
  const effectiveGetPage = useCallback(
    async (pageNumber: number) => {
      if (getPage) {
        return getPage(pageNumber);
      }
      const bridge = defaultBridge ?? (await defaultBridgePromise.current?.catch(() => null));
      if (!bridge) {
        return undefined;
      }
      return (await bridge.getPage(pageNumber)) as PageProxyLike | undefined;
    },
    [getPage, defaultBridge],
  );

  /**
   * ⚠️ **实际的"取文档信息"回调**
   */
  const effectiveGetDocInfo = useCallback(
    async (bytes: Uint8Array) => {
      if (getDocInfo) {
        return getDocInfo(bytes);
      }
      /*
       * ⚠️ **加密文档要把密码传给桥接**
       * -> 不传 -> 加密 PDF 打不开 ❌
       */
      const password = currentPassword;
      /*
       * ⚠️ **等桥接就绪**（实测踩到的坑）
       * -> 加载 effect 只跑一次 ❌ -> 桥接没好就**永远失败** ❌
       * -> -> 这里 **await** 桥接的 promise
       */
      const bridge = defaultBridge ?? (await defaultBridgePromise.current?.catch(() => null));
      if (!bridge) {
        throw pdfViewerError('E_LOAD_NETWORK', {
          message: 'PDF 引擎还没准备好（pdfjs-dist 加载失败）',
        });
      }
      const info = await bridge.open(bytes, password);
      return {
        numPages: info.numPages,
        metadata: info.metadata,
      };
    },
    [getDocInfo, defaultBridge, currentPassword],
  );

  /**
   * ⚠️ **实际的"取各页尺寸"回调**
   */
  const effectiveGetPageSizes = useCallback(
    async (numPages: number) => {
      if (getPageSizes) {
        return getPageSizes(numPages);
      }
      const bridge = defaultBridge ?? (await defaultBridgePromise.current?.catch(() => null));
      if (!bridge) {
        return [];
      }
      return bridge.getPageSizes(numPages);
    },
    [getPageSizes, defaultBridge],
  );

  const { data, loading, progress, error, reload } = usePdfDocument({
    file,
    documentId,
    cache,
    loadOptions,
    password: currentPassword,
    /**
     * 密码请求：
     * - 宿主接管（传了 onRequestPassword）→ 转发给宿主
     * - 宿主没接管 + 开了内置密码框 → 打开内置对话框
     * - 都没有 → 忽略（错误会走 onError）
     */
    onRequestPassword: (info) => {
      if (onRequestPassword) {
        onRequestPassword(info);
        return;
      }
      if (showPasswordDialog) {
        setPasswordWrong(false);
        setPasswordOpen(true);
      }
    },
    getDocInfo: effectiveGetDocInfo,
    onDocumentLoad: (doc) => {
      setNumPages(doc.numPages);
      onDocumentLoad?.(doc);
    },
    onError,
  });

  /** 页面代理缓存（pageNumber → page proxy） */
  const [pageProxies, setPageProxies] = useState<Map<number, PageProxyLike>>(new Map());

  /** 链接注解缓存（pageNumber → 注解列表） */
  const [annotations, setAnnotations] = useState<Map<number, LinkAnnotationLike[]>>(new Map());

  /**
   * 页面尺寸（pt，scale=1 时的物理尺寸）。
   *
   * 默认用 A4（595×842）；宿主可传 `getPageSizes` 覆盖（不同 PDF 尺寸不同，
   * A4 假设会让滚动条长度不准）。
   */
  const [pageSizesPt, setPageSizesPt] = useState<{ width: number; height: number }[]>([]);

  // 2) 页面尺寸（当前缩放下的像素尺寸）
  const pageSizes = useMemo(() => {
    const sizes: { width: number; height: number }[] = [];
    for (let i = 0; i < numPages; i += 1) {
      const pt = pageSizesPt[i] ?? { width: PAGE_WIDTH_PT, height: PAGE_HEIGHT_PT };
      sizes.push({ width: pt.width * scale, height: pt.height * scale });
    }
    return sizes;
  }, [numPages, scale, pageSizesPt]);

  /**
   * 页面尺寸表（页码 → **视口 px** 尺寸，搜索高亮归一化用）。
   *
   * ⚠️ 必须用**视口 px**（不是 pt）：文本项的 left/top/width 也是视口 px，
   * 单位不一致会让归一化结果差一个缩放倍数。
   */
  const pageSizesByPage = useMemo(() => {
    const map = new Map<number, { width: number; height: number }>();
    for (let i = 0; i < numPages; i += 1) {
      const size = pageSizes[i];
      if (size) {
        map.set(i + 1, { width: size.width, height: size.height });
      }
    }
    return map;
  }, [numPages, pageSizes]);

  /**
   * **页左边距**（滚动内容坐标）。
   *
   * ⚠️⚠️ **不能假设 `left = 0`**（实测踩过的坑）。
   *
   * 页元素是**居中**的（`.scpdf-page` 用 `margin-inline: auto`）。
   * → 当页宽 < 容器宽时（低缩放 / 适合页面），页会**居中偏移**。
   *
   * 实测（100% 缩放，容器 1384px 宽，页 612px 宽）：
   * ```
   * 页实际 left = 386（居中后）
   * 选区矩形 centerX = 681.5
   * 若按 left=0 判定：  681.5 > 0 + 612  → **不属于任何页** ❌
   *                  → 选区被丢弃 → **自绘选区层为空**
   * ```
   *
   * → **直接量页元素的实际 left**（比算准：能自动处理 padding、滚动条、
   *   居中规则的变化）。
   */
  const [pageLeft, setPageLeft] = useState(0);

  /**
   * 页顶边数组（末项为文档总高哨兵）。
   *
   * **必须取整**：浏览器的 scrollTop 是整数（Device Pixel 会对齐），
   * 而页顶边是小数（1390.63 × 16 累加 → 29050.24）。
   * 不取整的话：滚到 tops[16]=29050.24 → 浏览器实际停在 29050
   * → `tops[i] <= scrollTop` 判 false → 明明在第 17 页却报第 16 页（差一页）。
   *
   * **必须含顶部留白**：`.scpdf-pages` 有 margin-top（16px），
   * 页元素相对容器内容原点的实际位置 = margin + 累加高度。
   * 漏掉 margin → 跳页差 16px、当前页判定偏一页。
   */
  const pageTops = useMemo(() => {
    const tops: number[] = [PAGES_MARGIN];
    let acc = PAGES_MARGIN;
    for (const size of pageSizes) {
      acc += size.height + PAGE_GAP;
      tops.push(Math.round(acc));
    }
    return tops;
  }, [pageSizes]);

  // 3) 虚拟化
  const { visiblePages } = useVisiblePages({
    containerRef,
    pageElements: pageElementsRef,
    totalPages: numPages,
    // 缩放后要立刻重算可见页（修"缩放后白屏"）
    scale,
  });

  /**
   * 已经渲染过的页（白屏兜底）。
   *
   * 为什么需要：可见页是**异步**算出来的（要等 DOM 重排 + 取页 proxy），
   * 这中间如果某页已经滚出缓冲区，它的 canvas 会被卸载 → **白屏一闪**。
   *
   * 规则：**渲染过的页保留渲染**，直到它离缓冲区足够远（再卸载）。
   * 多渲染一页的代价只是内存，白屏的代价是体验。
   */
  const renderedPagesRef = useRef<Set<number>>(new Set());

  /** 要渲染的页 = 当前可见页 ∪ 渲染过的页（但排除明显远离的） */
  const pagesToRender = useMemo(() => {
    const toRender = new Set<number>(visiblePages);

    // 记录本次要渲染的页
    for (const pageNumber of visiblePages) {
      renderedPagesRef.current.add(pageNumber);
    }

    // 把"渲染过但已不在缓冲区"的页也保留（防白屏）
    for (const pageNumber of renderedPagesRef.current) {
      toRender.add(pageNumber);
    }

    return toRender;
  }, [visiblePages]);

  /**
   * 要挂**文本层**的页。
   *
   * ⚠️ **比"要渲染 canvas 的页"更多**（实测踩过的坑）。
   *
   * ```
   * 用户从第 1 页底部拖到第 2 页顶部
   * → 第 2 页如果没挂文本层 → 浏览器的选区**到不了第 2 页**
   * → 浏览器只给一个"整页"的大矩形 → 自绘层画不出来 → **跨页选不了**
   * ```
   *
   * → 文本层**必须覆盖可见页 + 缓冲区**（比 canvas 多几页）。
   *
   * ⚠️ canvas 不跟着多渲染（canvas 要重绘 PDF，很贵）
   *    → 缓冲区内的页：**只挂文本层，不挂 canvas**。
   */
  const textLayerPages = useMemo(() => {
    const set = new Set<number>(pagesToRender);

    // 可见页的前后各多几页（跨页选择要够到相邻页）
    const visible = [...visiblePages].sort((a, b) => a - b);
    const first = visible[0] ?? 1;
    const last = visible[visible.length - 1] ?? 1;
    for (let p = Math.max(1, first - 2); p <= Math.min(numPages, last + 2); p++) {
      set.add(p);
    }

    return set;
  }, [pagesToRender, visiblePages, numPages]);

  /** 取目录（宿主注入；懒加载 —— 打开目录面板时才取） */
  useEffect(() => {
    if (!getOutline || sidebar !== 'outline' || outline !== null) {
      return;
    }

    let cancelled = false;

    void getOutline()
      .then(async (items) => {
        if (cancelled) {
          return;
        }
        const tree = items ?? [];

        /*
         * ⚠️⚠️ **包自己解析页码**（用户反馈："目录还是无法点击跳转"）。
         *
         * → 之前只有**同步**的 `pageRefToNumber` → 宿主得自己写：
         *   收集页引用 → 异步 `getPageIndex` → 建 Map → 再 `outlineResolveToken` +1
         * → 宿主漏了最后一步 → **目录点了没反应** ❌
         *
         * → 现在：宿主给一个**异步**的 `resolvePageRef` → 包自己解析
         * → 宿主的同步 `pageRefToNumber` **优先**（可能是同步的，更快）
         */
        if (!pageRefToNumber && resolvePageRef) {
          const mapper = await resolveOutlinePageNumbers(tree, resolvePageRef);
          if (!cancelled) {
            /*
             * ⚠️⚠️ **必须先 `setOutline(tree)`**（实测踩过的坑）。
             *
             * → 只 `setOutlinePageMapper` 的话 → \`outline\` 一直是 null
             *   → 面板渲染不出来（目录**空的**）❌
             * → 而且 effect 的依赖里有 \`outline\` → 它是 null 时 effect 会**重跑**
             *   → 又调一次 \`getOutline\` → 死循环 ❌
             */
            setOutline(tree);
            /*
             * ⚠️⚠️ **必须用函数包一层**！
             * -> \setOutlinePageMapper(mapper)\ -> mapper **是个函数**
             * -> React 会把它当成**惰性初始化器**调用 -> 返回 mapper(...) 的结果 -> null ❌
             * -> 所以要 \() => mapper\
             */
            setOutlinePageMapper(() => mapper);
            // 解析完 → 触发一次重渲染（目录项从"解析中"变成"可跳转"）
            setInternalResolveToken((n) => n + 1);
          }
          return;
        }

        if (!cancelled) {
          setOutline(tree);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOutline([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [getOutline, sidebar, outline, pageRefToNumber, resolvePageRef]);

  /** 取各页尺寸（宿主注入；失败则用 A4 兜底） */
  useEffect(() => {
    /*
     * ⚠️ **判断的是 `effectiveGetPageSizes`，不是 `getPageSizes`**（同上面的坑 ）。
     *
     * -> 宿主没传 `getPageSizes` 时 -> 用**包内置的默认接线**
     * -> 但这里判断的是 `getPageSizes` -> **没传就早退** ❌
     *    -> 页尺寸一直是 **A4 兜底** ❌ -> 滚动条长度不准 ❌ -> 打印缩放偏 ❌
     */
    if (!effectiveGetPageSizes || numPages <= 0) {
      return;
    }

    let cancelled = false;

    void effectiveGetPageSizes(numPages)
      .then((sizes) => {
        if (!cancelled && Array.isArray(sizes)) {
          setPageSizesPt(sizes);
        }
      })
      .catch(() => {
        // 取不到尺寸 → 保持 A4 兜底，不阻断渲染
      });

    return () => {
      cancelled = true;
    };
  }, [effectiveGetPageSizes, numPages]);

  /**
   * 取页（可见页才取，懒加载）。
   *
   * 放在 useVisiblePages 之后：依赖 visiblePages（顺序有讲究）。
   * 只取可见页 → 100 页文档首屏只加载 3~7 页，不是 100 页。
   */
  useEffect(() => {
    /*
     * ⚠️⚠️ **打印时要把【所有页】的 proxy 都取出来**（实测踩到的坑）。
     *
     * -> 页面元素虽然都在 DOM 里
     * -> 但 `pageProxies` 只有**可见页**的 ❌
     * -> -> 打印时 `renderCanvas` 打开了
     *    -> 但**没 proxy 的页渲染不出来** ❌ -> 还是白页 ❌
     * -> -> 打印时改成取**全部页**
     */
    const targetPages =
      printing && numPages > 0 ? Array.from({ length: numPages }, (_, i) => i + 1) : visiblePages;

    /*
     * ⚠️⚠️ **判断的是 `effectiveGetPage`，不是 `getPage`**（实测踩到的坑）。
     *
     * -> `getPage` 是**宿主的 prop**
     * -> 宿主**没传** `getPage` 时 -> 用**包内置的默认接线**
     *    -> 默认接线是**能用的** （动态 import pdf.js + 自动设 worker ）
     * -> 但这里判断的是 `getPage` -> **没传就早退** ❌
     *    -> 一页都**不取** ❌ -> `pageProxies` 永远是空的 ❌
     *    -> -> **文本层整个没了** ❌（canvas 还在 -> 不报错 -> 极难查 ❌）
     * -> -> **默认接线等于白给** ❌
     *
     * -> `effectiveGetPage` -> 宿主的和默认的**都算**
     */
    if (!effectiveGetPage || targetPages.length === 0 || !data) {
      return;
    }

    let cancelled = false;

    const load = async () => {
      const next = new Map(pageProxies);

      for (const pageNumber of targetPages) {
        if (next.has(pageNumber)) {
          continue;
        }
        try {
          const proxy = await effectiveGetPage(pageNumber);
          if (proxy && !cancelled) {
            next.set(pageNumber, proxy);
          }
        } catch {
          // 单页取不到不影响其它页
        }
      }

      if (!cancelled && next.size !== pageProxies.size) {
        setPageProxies(next);
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [effectiveGetPage, visiblePages, pageProxies, data, printing, numPages]);

  /**
   * 取链接注解（可见页才取）。
   *
   * 注解是链接层的几何来源；没有它链接就点不了。
   * 懒加载：跟页面一样，只取可见页。
   */
  useEffect(() => {
    if (visiblePages.length === 0 || !data) {
      return;
    }

    let cancelled = false;

    const load = async () => {
      const next = new Map(annotations);

      for (const pageNumber of visiblePages) {
        if (next.has(pageNumber)) {
          continue;
        }
        const proxy = pageProxies.get(pageNumber);
        if (!proxy?.getAnnotations) {
          continue;
        }
        try {
          const list = await proxy.getAnnotations();
          if (!cancelled) {
            next.set(pageNumber, list);
          }
        } catch {
          // 取不到注解不影响其它页
        }
      }

      if (!cancelled && next.size !== annotations.size) {
        setAnnotations(next);
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [visiblePages, pageProxies, annotations, data]);

  /*
   * ⚠️ **滚动动画控制器**（跳页 / 跳高亮 / 跳搜索命中共用一个）。
   *
   * -> 共用同一个 -> 新动画会**接管**旧动画（从当前位置继续）-> 不会"两条动画打架"
   * -> 用户中途滚轮 -> 动画立刻让位
   *
   * ⚠️ **用 state 而不是 ref**：
   * -> ref 的值在渲染之间**不变** -> `useCurrentPage` 拿到的会是**旧的**动画器 ❌
   * -> state -> 每次渲染都是最新的 -> 依赖能正确更新。
   */
  const [scrollAnimator, setScrollAnimator] = useState<ScrollAnimator | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const animator = createScrollAnimator(container);
    setScrollAnimator(animator);
    return () => {
      animator.cancel();
    };
    /*
     * ⚠️ **依赖数组是空的**。
     *
     * -> `containerRef` 是**稳定的 ref 对象** -> 加进依赖**没有意义**
     *    （ref.current 变了不会让 ref 对象本身变）
     * -> 容器在组件的整个生命周期里都是同一个 -> 只建一次就够。
     */
  }, []);

  /** 滚动动画时长（ms；0 = 瞬移） */
  const scrollDuration = merged.scrollDuration ?? 350;

  // 4) 当前页
  const { scrollToPage } = useCurrentPage({
    containerRef,
    pageTops,
    onPageChange: (next) => {
      setPage(next);
      onPageChange?.(next, numPages);
    },
    scrollDuration: merged.scrollDuration,
    animator: scrollAnimator,
  });

  /*
   * ⚠️⚠️ **`initialPage` 必须真的跳过去**（审计发现的真 bug）。
   *
   * ### 问题
   *
   * -> 之前 \`initialPage\` **只用来初始化 state**（\`useState(initialPage)\`）❌
   *   -> **没有任何地方调 \`scrollToPage(initialPage)\`** ❌
   *   -> 结果：**页码显示 5，但视口停在第 1 页** ❌
   *   -> 然后 \`useCurrentPage\` 的滚动监听**把 state 改回 1** ❌
   *   -> 宿主最常见的用法（"打开到我上次读到的地方"）**直接失效** ❌
   *
   * ### 修法
   *
   * -> 等**页尺寸算出来**（\`pageTops\` 有内容）-> 跳到 \`initialPage\`
   * -> **只跳一次**（用 ref 记住）-> 用户自己翻页后不会被拉回去
   * -> 换文档（\`documentId\` 变了）-> **重新跳一次**
   */
  const initialPageAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    // 页尺寸还没算出来 -> 等
    if (numPages <= 0 || pageTops.length <= 1) {
      return;
    }
    /*
     * ⚠️⚠️ **key 要带上页码**（实测踩到的坑）。
     *
     * ### 问题
     *
     * -> 之前 key 只有文档 id  -> **宿主改了 `initialPage` 也跳不了**
     *    -> 打开论文时 `initialPage=1`  -> 被打上"这份文档跳过了"的标记
     *    -> 之后点引用卡片 `initialPage` 从 1 变 3  -> key 没变  -> 直接 return
     *    -> **宿主传的页码被静默丢掉**
     *    -> 用户反馈："点卡片不跳转"
     *
     * ### 现在
     *
     * -> key = `文档:页码`  -> 宿主改了页码  -> key 变了  -> **能跳**
     * -> 用户自己翻页  -> `initialPage` 没变  -> key 不变  -> **不重复跳**
     */
    const key = `${documentId ?? 'default'}:${initialPage}`;
    if (initialPageAppliedRef.current === key) {
      return;
    }
    if (initialPage <= 1) {
      /*
       * ⚠️ **第 1 页不打标记**
       *
       * -> 打了标记  -> 之后宿主改成第 3 页  -> key 变了但被"跳过了"
       *    -> 之前就是这个标记把宿主的页码吞掉的
       * -> 不打标记  -> 之后改成第 3 页  -> **能跳**
       */
      return;
    }
    initialPageAppliedRef.current = key;
    // ⚠️ **不用平滑** -> 初次打开要"立刻到"（平滑滚几千像素要好几秒）
    scrollToPage(initialPage, { smooth: false });
  }, [numPages, pageTops, initialPage, documentId, scrollToPage]);

  /**
   * **缩放后保持选区**。
   *
   * ⚠️ 缩放会**销毁浏览器选区**（文本层重渲染 → span 全被替换）。
   * → 浮层依附的选区没了 → 浮层被关闭 → 用户看到"缩放后浮层消失 / 选择跑偏"。
   *
   * → 缩放前记住字符偏移，缩放后恢复。
   */
  /**
   * 选区恢复后的回调（**必须稳定**，否则会让恢复循环反复重启）。
   */
  const handleSelectionRestored = useCallback(() => {
    /*
     * 选区恢复了 → 浮层要**重新打开**。
     *
     * ⚠️ 缩放时浏览器**静默丢弃**选区（实测：不触发 `selectionchange`）
     *    → 所以 `handleSelectionChange` 不会被调用
     *    → 浮层的 open 状态没人改（这里要主动打开）。
     *
     * ⚠️ **必须等一帧**再打开：
     *    `onRestored` 触发的那一刻，选区虽然存在，但文本层可能**还在重排**
     *    → `getBoundingClientRect()` 拿到的坐标是**旧的**
     *    → 浮层会停在错误位置（实测偏 129.6px）。
     *    → 下一帧（文本层排版完）再算位置就准了。
     */
    requestAnimationFrame(() => {
      const domSelection = window.getSelection();
      if (domSelection && domSelection.rangeCount > 0 && !domSelection.isCollapsed) {
        const range = domSelection.getRangeAt(0);
        /*
         * ⚠️ **防一手**（审核补测发现的健壮性问题）
         * -> `Range.getBoundingClientRect` 在某些环境里**不存在** ❌
         * -> 抛在 rAF 回调里 ❌ -> **没人接** ❌ -> unhandled error ❌
         */
        if (typeof range.getBoundingClientRect !== 'function') {
          return;
        }
        const rect = range.getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) {
          setPopoverAnchor({
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
          });
          setPopoverOpen(true);
        }
      }
      // 触发浮层重新算锚点
      setAnchorVersion((v) => v + 1);
    });
  }, []);

  const selectionPreservation = useSelectionPreservation({
    containerRef,
    scale,
    onRestored: handleSelectionRestored,
  });

  /*
   * 缩放**前**保存选区。
   *
   * ⚠️ 必须在 `setScale` **之前**保存 ——
   *    `setScale` 会触发重渲染 → 文本层重建 → 浏览器选区就没了。
   */
  const handleZoomChange = useCallback(
    (next: number) => {
      selectionPreservation.save();
      setScale(next);
      onZoomChange?.(next);
    },
    [selectionPreservation, onZoomChange],
  );

  // 5) 缩放
  /**
   * **当前的适配模式**（`'width'` / `'page'` / `null` = 用户手动定的）。
   *
   * ⚠️ **用 state 而不是 ref** → ResizeObserver 的回调要读它 → 得是 state 才会重新订阅。
   */
  const [fitMode, setFitMode] = useState<'width' | 'page' | null>(
    initialScale === 'width' ? 'width' : null,
  );

  const zoom = useZoom({
    containerRef,
    scale,
    onScaleChange: handleZoomChange,
    fitMode,
    onFitModeChange: setFitMode,
    /*
     * ⚠️ **缩放上下限**（宿主可配）。
     *
     * -> 用户需求："这个上限下限宿主也可以配置"
     */
    minScale: merged.minScale,
    maxScale: merged.maxScale,
  });

  /**
   * **打印**（用 `usePrint` 编排，不自己手写）。
   *
   * ⚠️ **必须用 `usePrint`**（实测踩过的坑）：
   * 之前这里内联手写了一遍"算缩放 → setProperty → 双 rAF → print"
   * → **打印完不恢复**（`--scpdf-print-scale` 永久残留）
   * → 而且和 `usePrint` 的逻辑重复 → 修 bug 要改两处。
   *
   * → 现在统一走 `usePrint` → 它负责：算缩放 → 应用 → 等重排 → 打印 → **恢复**。
   */
  /*
   * ⚠️⚠️ **打印原 PDF**  （像 Chrome 一样）
   *
   * -> 我们是**用 DOM + canvas 打印**的
   * -> -> **Chrome 的打印【不等】canvas**  （实测）
   * -> -> 打印快照时只有前几页画完 -> **后面全是空白页** ❌
   * -> -> **Chrome 原生 PDF 阅读器**  不打印 DOM  -> **直接打印 PDF 文件**
   * -> -> **我们也这样**  -> **每一页都完整**
   *
   * ⚠️ **只用于 `printMode="original"`**  （高亮不在 PDF 里  -> 只能走 DOM）
   */
  const { print: printOriginalPdf } = usePrintOriginal({
    url: printMode === 'original' ? (documentUrl ?? null) : null,
  });

  const { print: printDocument } = usePrint({
    pageSizePt: pageSizesPt[0],
    /*
     * ⚠️ **纸张不再写死 A4**（审计发现的）。
     *
     * -> 之前是 \`paper: 'A4'\` ❌
     *   -> 美洲市场用 Letter -> 包按 A4 算缩放 -> **打印可能超出页面** ❌
     * -> 现在：**宿主可配**（\`printPaper\` prop 或 \`config.printPaper\`）
     */
    paper: merged.printPaper ?? printPaper,
    /** 方向（横向时按横向纸张算缩放） */
    orientation: printOrientation,
    /** 边距（部分覆盖；不传用默认 12mm） */
    margin: merged.printMargin ?? printMargin,
    /*
     * ⚠️ **传页数** → 打印用的 CSS 变量会**一直**保持正确
     * → 用户按 **Ctrl+P**（不经过我们的按钮）也能得到正确的缩放
     * → 修掉"打印预览效果不对"（用户反馈）。
     */
    pageCount: pageSizesPt.length,
  });

  /**
   * 初始缩放 = 适配宽度。
   *
   * 必须在**容器有宽度**之后才能算准；只做一次（之后由用户控制）→ ref 记住是否已执行。
   */
  const initialScaleAppliedRef = useRef(false);

  /*
   * ⚠️⚠️ **换文档 -> 初始缩放要重新算**（审计发现的 bug）。
   *
   * -> 之前 ref **永远不重置** ❌
   *   -> 换一份文档 -> 还是**上次的缩放**（可能大到看不见内容）❌
   * -> 现在：**按 \`documentId\` 记住** -> 换文档就重新适配
   */
  const initialScaleDocRef = useRef<string | null>(null);

  useEffect(() => {
    // 只在 initialScale === 'width' 时做适配宽度；数字初始值直接用
    if (initialScale !== 'width') {
      return;
    }
    const container = containerRef.current;
    if (!container || container.clientWidth <= 0 || numPages <= 0) {
      return;
    }

    /*
     * ⚠️ **换文档 -> 重新适配**（按 \`documentId\` 区分）
     *
     * -> 没有 \`documentId\` 时用 \`'default'\` -> 同一份文档只适配一次
     */
    const key = documentId ?? 'default';
    if (initialScaleDocRef.current === key) {
      return;
    }
    initialScaleDocRef.current = key;
    initialScaleAppliedRef.current = true;

    const pt = pageSizesPt[0] ?? { width: PAGE_WIDTH_PT, height: PAGE_HEIGHT_PT };
    /*
     * ⚠️ **也传高度** -> 初始就整页完整可见（下面不会有滚动条）
     *   （用户反馈："目前fitWidth的时候下面还会出现滚动条"）
     */
    zoom.fitWidth(container.clientWidth, pt.width, container.clientHeight, pt.height);
  }, [initialScale, numPages, pageSizesPt, zoom, documentId]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') {
      return;
    }

    let lastWidth = container.clientWidth;
    let lastHeight = container.clientHeight;

    /*
     * ⚠️ **容器宽度变化 → 页的居中偏移也变** → `pageLeft` 要重算。
     *
     * ⚠️⚠️ **容器变窄 → 自动重新适配**（WPS 式行为，用户要求）。
     *
     * 实测（修复前）：
     * ```
     * 初始:      scale=230%  containerW=1384  pageW=1408
     * 开缩略图:  scale=230%  containerW=1139  pageW=1408   ← ❌ 页比容器还宽！
     * ```
     * → 页**横向溢出了**（要横向滚动才能看全）→ 很难用。
     *
     * WPS / Chrome 的行为：**打开侧栏 → 重新适配宽度** → 页还是完整可见。
     *
     * ⚠️ **只在"适配模式"下才重适配**：
     * - 用户手动缩放过（`fitMode === null`）→ **不动**（尊重用户的偏好）
     * - 适配宽度（`fitMode === 'width'`）→ 按新宽度重算
     * - 适配整页（`fitMode === 'page'`）→ 宽高都变了就重算
     */
    const observer = new ResizeObserver(() => {
      const width = container.clientWidth;
      const height = container.clientHeight;
      const widthChanged = Math.abs(width - lastWidth) >= 2;
      const heightChanged = Math.abs(height - lastHeight) >= 2;
      // 宽度没变 → 不管（高度变化不影响适配宽度）
      if (!widthChanged && !heightChanged) {
        return;
      }
      lastWidth = width;
      lastHeight = height;

      if (numPages <= 0 || width <= 0) {
        return;
      }

      const pt = pageSizesPt[0] ?? { width: PAGE_WIDTH_PT, height: PAGE_HEIGHT_PT };

      /*
       * ⚠️ **只处理"宽度变了"**（适配宽度 / 适配整页）。
       *
       * 高度变化（滚动条出现/消失）不该触发重适配 → 否则会抖。
       */
      if (!widthChanged) {
        return;
      }

      if (fitMode === 'width') {
        /*
         * ⚠️ **也传高度** -> 整页完整可见（下面不会有滚动条）。
         *
         * ⚠️ **但高度变化不能触发重适配**（会抖）-> 这里用容器的**当前**高度
         */
        zoom.fitWidth(width, pt.width, height, pt.height);
        return;
      }
      if (fitMode === 'page') {
        zoom.fitPage(width, height, pt.width, pt.height);
      }
      // fitMode === null → 用户手动定的比例 → 不动
    });

    observer.observe(container);

    /*
     * ⚠️ **量页的居中偏移**（`pageLeft`）。
     *
     * 页是 `margin-inline: auto` 居中的 → left 取决于容器宽和页宽
     * → 容器变宽 / 缩放变化时都会变。
     *
     * → 用 ResizeObserver + 缩放变化后各量一次。
     */
    const measurePageLeft = () => {
      const pageEl = container.querySelector<HTMLElement>('.scpdf-page');
      if (!pageEl) {
        return;
      }

      /*
       * ⚠️⚠️ **必须用 `getBoundingClientRect()` 差值**（不能用 `offsetLeft`）。
       *
       * ## 为什么 `offsetLeft` 不行（实测踩过的坑）
       *
       * ```
       * pageOffsetParent: "scpdf-pages"      ← 页的 offsetParent 不是容器！
       * 面板打开后: pageOffsetLeft=0, containerOffsetLeft=245
       *   offsetLeft 公式 = 0 - 245 = -245     ← ❌ 整个选区偏 245px（面板宽度）
       *   正确公式       = 0                   ←
       * ```
       *
       * `offsetLeft` 是相对 **offsetParent** 的，而页的 offsetParent 是
       * `.scpdf-pages`（不是滚动容器）→ 减容器的 offsetLeft 是**错的**。
       *
       * ## 为什么之前换过公式
       *
       * 早先用的是 `getBoundingClientRect()` 差值，但**测量时机**不对：
       * 布局还没稳定时会算出错值（实测：先算出 395，后面变成 8、0……）。
       * → **根因是时机，不是公式** → 用 rAF 推迟到布局完成后测。
       */
      const containerRect = container.getBoundingClientRect();
      const pageRect = pageEl.getBoundingClientRect();

      // 页宽为 0 → 还没布局好 → 不更新（否则会算出垃圾值）
      if (pageRect.width <= 0) {
        return;
      }

      /*
       * ⚠️⚠️ **不要加 `container.scrollLeft`**（实测踩过的坑）。
       *
       * `pageLeft` 的**消费方**是 `buildSelectionShapes`：
       * ```ts
       * const toContentX = (x: number) => x - containerRect.left;   // ← 没有 scrollLeft
       * const toContentY = (y: number) => y - containerRect.top + scrollTop;  // ← 有 scrollTop
       * ```
       * → `toContentX` 给的是**视口相对**的 X（没做滚动补偿）
       * → `pageLeft` 必须和它**同一个坐标空间** → **不能加 scrollLeft**
       *
       * 加了会怎样（实测）：
       * → 缩放后 `scrollLeft` 变了 → `pageLeft` 和选区对不上
       * → 选区**整体横向偏移**（实测：Δtop 从 0.01px 变成 16.48px，
       *   而且选区宽度从 191.8px 变成 403.4px —— 归页都错了）。
       */
      const left = Math.round(pageRect.left - containerRect.left);
      setPageLeft((prev) => (Math.abs(prev - left) >= 1 ? left : prev));
    };

    /*
     * ⚠️ **rAF 里测** → 等布局稳定。
     *
     * ResizeObserver 的回调触发时，布局可能还没完成
     * → 直接测会拿到过期值（实测：395 → 8 → 0）。
     */
    const scheduleMeasure = () => {
      requestAnimationFrame(measurePageLeft);
    };

    scheduleMeasure();
    const pageObserver = new ResizeObserver(() => scheduleMeasure());
    pageObserver.observe(container);
    // 页宽变化（缩放）也会改 left → 观察页自身
    const firstPage = container.querySelector<HTMLElement>('.scpdf-page');
    if (firstPage) {
      pageObserver.observe(firstPage);
    }

    return () => {
      observer.disconnect();
      pageObserver.disconnect();
    };
  }, [numPages, pageSizesPt, zoom, fitMode]);

  /**
   * 收到选区的原始 client rects → 转成"每页的形状"（自绘选区用）。
   *
   * ⚠️ 坐标系：
   * - client rects 是**视口坐标**
   * - `pageFrames` 的 top/left 是**滚动内容坐标**
   * - `buildSelectionShapes` 内部统一换算到页内坐标
   */
  /**
   * **按坐标找链接元素**。
   *
   * ⚠️ 为什么不能用 `document.elementFromPoint()`：
   * 它会**跳过 `pointer-events: none` 的元素** → 链接层是透明的 → 命中不到。
   *
   * → 手动遍历 `.scpdf-link`，用 `getBoundingClientRect()` 判断坐标是否落在里面。
   *   （链接数量不多，一页几十个 → O(n) 完全够用。）
   */
  const findLinkAtPoint = useCallback((clientX: number, clientY: number) => {
    const links = document.querySelectorAll<HTMLElement>('.scpdf-link');
    for (const link of links) {
      const rect = link.getBoundingClientRect();
      if (
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      ) {
        return link;
      }
    }
    return null;
  }, []);

  /*
   * ⚠️⚠️ **鼠标移到链接上 -> 光标变成"小手"**（用户反馈：
   * "光标也还是文字光标 没有变成小手 也不能点击"）。
   *
   * ### 为什么不能靠 CSS
   *
   * -> 链接层是 \`pointer-events: none\`（**故意的**！见 \`findLinkAtPoint\` 的说明）❌
   *   -> \`pointer-events: none\` 的元素**永远不会成为 hover 的目标** ❌
   *   -> 所以 \`.scpdf-link { cursor: pointer }\` **永远不生效** ❌
   *   （实测：鼠标移到 GitHub 链接上，光标还是 \`text\` ❌）
   *
   * ### ⚠️⚠️ **也不能用 React state**（实测踩过的坑）
   *
   * -> 用 `setState` 切光标 -> 每次 mousemove 都可能**重渲染** ❌
   *   -> 重渲染 -> **文本层被重建** -> **正在拖的选区直接没了** ❌
   *   （实测：`mouse.down` -> `mouse.move` -> 选区为空、浮层不出现 ❌）
   *   -> **12 个选区相关的 E2E 全部挂掉** ❌
   *
   * ### 现在的做法
   *
   * -> **直接改 DOM 的 style**（不触发 React 重渲染）
   * -> 只有光标样式变了，DOM 结构没变 -> 文本层不会被重建
   * -> 拖选完全不受影响
   */
  const handleContainerMouseMove = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      const container = event.currentTarget;
      /*
       * ⚠️ **直接改 style** -> 不 setState -> 不会重渲染 -> 不会打断拖选
       *
       * ⚠️⚠️ **离开链接时要恢复成 `text`，不能设成空字符串**（审计修复）。
       *
       * -> 之前是 \`cursor = ''\` ❌
       *   -> **空字符串 = 清掉内联样式** -> **CSS 里的默认值失效** ❌
       *   -> 而文本层是 \`cursor: inherit\` -> 继承到"浏览器默认"（箭头）❌
       *   -> 用户看到：**光标在文字上变成了箭头** ❌
       *
       * -> 现在：离开链接时显式设 \`'text'\`
       *   -> 和 CSS 里 \`.scpdf-container { cursor: text }\` 一致
       */
      const cursor = findLinkAtPoint(event.clientX, event.clientY) ? 'pointer' : 'text';
      if (container.style.cursor !== cursor) {
        container.style.cursor = cursor;
      }
    },
    [findLinkAtPoint],
  );

  /*
   * ⚠️⚠️ **内部链接的幂等锁**（用户要求："宿主为什么跳两次？这个逻辑我不认可 需要加鲁棒性"）。
   *
   * -> 同一目标页 **200ms 内**不重复跳
   * -> 防"包跳了 + 宿主也跳了" -> **滚两下** ❌
   */
  const lastInternalJumpRef = useRef<{ page: number; time: number } | null>(null);

  /*
   * ⚠️ **"页引用 / 命名目标 -> 页码"的解析器**（内部链接 + 目录用）。
   *
   * ## ⚠️⚠️ **必须是【异步】的**（审计发现的**真 bug**）
   *
   * -> 之前只用了**同步**的 `pageRefToNumber` ❌
   *   -> 但 PDF 里的链接**大量是"命名目标"**（`"section.1"`）
   *   -> 命名目标要 `getDestination()`（**异步**）才能展开 ❌
   *   -> 宿主的 `resolvePageRef` 正是干这个的
   *   -> 不用它 -> **内部链接永远解析不出来** ❌
   *   ->   -> 用户点链接**没反应** ❌（用户反馈："点击目录或者是可以跳转的链接还是没办法进行跳转"）
   *
   * ### 现在的解析顺序
   *
   * 1. 宿主的 **`resolvePageRef`**（异步，能处理命名目标）
   * 2. 宿主的 **`pageRefToNumber`**（同步）
   * 3. 包自己解析出来的 **`outlinePageMapper`**（目录解析的结果）
   * 4. 都没有 -> `null` -> **提示"链接无法跳转"**（不静默）
   */
  const resolveRefAsync = useCallback(
    async (ref: unknown): Promise<number | null> => {
      if (resolvePageRef) {
        try {
          const resolved = await resolvePageRef(ref);
          if (resolved !== null && resolved !== undefined && resolved >= 1) {
            return resolved;
          }
        } catch {
          // 解析失败 -> 试下一个
        }
      }
      if (pageRefToNumber) {
        const page = pageRefToNumber(ref);
        if (page !== null && page >= 1) {
          return page;
        }
      }
      if (outlinePageMapper) {
        const page = outlinePageMapper(ref);
        if (page !== null && page >= 1) {
          return page;
        }
      }
      /*
       * ⚠️⚠️ **最后用【包自带的桥接】解析**
       *
       * -> 命名目标（`"section.1"` ）只有 pdf.js 的 `getDestination()` 能展开
       * -> 宿主不传 `resolvePageRef` -> **包自己也能解析**
       *    -> 否则内部链接**完全失效** （用户反馈 ）
       *
       * ⚠️ **传的是原始的 dest** （不是 `ref` ）
       * -> 命名目标是**字符串** -> 桥接要靠它去 `getDestination()`
       */
      const bridge = defaultBridge ?? (await defaultBridgePromise.current?.catch(() => null));
      if (bridge?.resolvePageRef) {
        try {
          /*
           * ⚠️ **传 `ref` 就行 ** -> 桥接**两种形态都认**
           *    - 字符串 -> 命名目标 -> `getDestination()`
           *    - 数组 -> 取第一个当页引用
           */
          const page = await bridge.resolvePageRef(ref);
          if (page !== null && page >= 1) {
            return page;
          }
        } catch {
          // 解析失败 -> 当作解析不出来
        }
      }
      return null;
    },
    [resolvePageRef, pageRefToNumber, outlinePageMapper, defaultBridge],
  );

  /**
   * **解析 dest -> 目标页**（异步）。
   *
   * -> 数组形态：第一个元素是页引用 -> 查映射
   * -> 字符串形态：**命名目标** -> 先展开（异步）-> 再查映射
   */
  const resolveDestPageAsync = useCallback(
    async (dest: string | unknown[]): Promise<number | null> => {
      if (!dest) {
        return null;
      }
      if (Array.isArray(dest)) {
        if (dest.length === 0) {
          return null;
        }
        const page = await resolveRefAsync(dest[0]);
        return page !== null && page >= 1 ? page : null;
      }
      if (typeof dest === 'string') {
        const page = await resolveRefAsync(dest);
        return page !== null && page >= 1 ? page : null;
      }
      return null;
    },
    [resolveRefAsync],
  );

  /**
   * **同步的**解析器（目录面板用 —— 它要立刻显示"能不能跳"）。
   *
   * ⚠️ 目录用的是**页引用**（不是命名目标）-> 同步映射够用
   * -> 命名目标（内部链接）走 `resolveRefAsync`
   */
  const resolveRefSync = useCallback(
    (ref: unknown): number | null => {
      if (pageRefToNumber) {
        return pageRefToNumber(ref);
      }
      if (outlinePageMapper) {
        return outlinePageMapper(ref);
      }
      return null;
    },
    [pageRefToNumber, outlinePageMapper],
  );

  /*
   * ⚠️ **PDF 点坐标 -> 容器内的 px 偏移**（页内跳转用）。
   *
   * -> dest[3] 是 PDF 的 y 坐标（**从页面底部往上**）
   * -> 要换成"容器里往下多少 px"
   * -> 需要页的 pt 高度 -> 缩放比例 = 渲染高度 / pt 高度
   *
   * ⚠️ **为什么需要它**：
   * -> 用户要求："目标页=当前页 如果定位行数不一样也是要跳转的"
   * -> 只跳页顶 -> **看不到目标那一行** ❌
   */
  const ptToContainerOffset = useCallback(
    (targetY: number, pageNumber: number): number | undefined => {
      const pt = pageSizesPt[pageNumber - 1];
      if (!pt?.height) {
        return undefined;
      }
      // PDF 的 y 从底部往上 -> 距离页顶 = ptHeight - y
      const fromTopPt = pt.height - targetY;
      if (fromTopPt < 0) {
        return undefined;
      }
      // pt -> 视口 px（乘当前缩放）
      return fromTopPt * scale;
    },
    [pageSizesPt, scale],
  );

  /**
   * **容器上的链接点击委托**。
   *
   * ⚠️ 为什么需要事件委托（而不是在 `<a>` 上绑 onClick）：
   *
   * 链接层整体是 `pointer-events: none`（pdf.js v6 的做法），
   * 否则链接矩形会"盖住"文本层 → 从链接上拖选 → **选区完全出不来**。
   *
   * → 在容器上监听 `click`，按**点击坐标**去命中链接矩形。
   * → 拖动时根本不触发 `click` → 文本层正常选区
   */
  const handleContainerClick = useCallback(
    async (event: React.MouseEvent<HTMLElement>) => {
      /*
       * ⚠️⚠️ **不能因为宿主没传回调就早退**
       *
       * -> 内部链接的**跳转是包的能力** （用户要求："包都自动跳" ）
       * -> `onInternalLink` 只是**通知** -> 宿主不传 -> **包照样跳**
       * -> 之前这里有 `if (!onExternalLink && !onInternalLink) return`
       *    -> 宿主**什么都没传** -> 整个处理器不跑
       *    -> **内部链接彻底失效** （用户反馈："宿主现在无法跳转" ）
       * -> 外部链接没传 -> 点了**什么都不做** （合理 ）
       */
      const target = event.target as HTMLElement | null;

      /*
       * ⚠️ **必须按坐标命中**，不能只看 `event.target`。
       *
       * 链接层是 `pointer-events: none` → 点击的 target 是**文本层**，
       * 不是链接元素 → 只看 target 永远命中不了链接。
       *
       * ⚠️ `document.elementFromPoint()` 也不行 ——
       *    它同样会**跳过 `pointer-events: none` 的元素** → 还是命中不到。
       *
       * → 手动遍历链接矩形，按**坐标**判断命中。
       */
      const linkEl =
        findLinkAtPoint(event.clientX, event.clientY) ?? target?.closest?.('[data-link-id]');

      if (!linkEl) {
        return;
      }

      /*
       * ⚠️ **但如果这次点击是"拖选的结果"，就不当链接处理**。
       *
       * 拖选结束时浏览器也会触发 `click`（target 是文本层），
       * 如果那时正好点在链接上 → 会误开链接。
       *
       * ⚠️ **判据是"鼠标有没有移动"**（和高亮那边一致，实测踩到的坑）：
       * -> Chrome 里单击文本层也会建一个小选区 -> 用"选区非空"当判据会误判。
       */
      if (wasDragRef.current) {
        return;
      }

      const pageEl = linkEl.closest('.scpdf-page');
      const pageNumber = Number(pageEl?.getAttribute('data-page-number'));
      const url = linkEl.getAttribute('data-link-url');
      const destRaw = linkEl.getAttribute('data-link-dest');

      event.preventDefault();
      event.stopPropagation();

      if (url) {
        onExternalLink?.(url);
        return;
      }
      if (!destRaw) {
        return;
      }

      /*
       * ⚠️⚠️ **内部链接：包自己跳 + 宿主可拦截**（用户要求：
       * "包都自动跳 但是提供取消回调给宿主 宿主可以自己控制不让他跳"）。
       *
       * ### 跳转只有一个执行者（**不会跳两次**）
       *
       * -> 包解析 dest -> targetPage
       * -> 调 `onInternalLink(ctx)`（带 `cancel()`）
       *    -> 宿主**不调** `cancel()` -> **包跳**
       *    -> 宿主**调** `cancel()`     -> **包不跳**
       * -> 宿主的回调**只被通知**，**不要求宿主再跳一次**
       *    -> 之前的设计是"包跳 + 宿主也跳" -> **跳两次** ❌
       */
      let dest: string | unknown[];
      try {
        dest = JSON.parse(destRaw) as unknown[];
      } catch {
        // 解析失败 -> 忽略（不抛给宿主）
        return;
      }

      // ⚠️ **幂等锁**：同一目标页短时间内不重复跳（防"跳两次"）
      const now = Date.now();

      /*
       * ⚠️⚠️ **解析目标页是【异步】的**（审计修复）。
       *
       * -> PDF 里的链接**大量是"命名目标"**（`"section.1"`）
       * -> 命名目标要 `getDestination()`（**异步**）才能展开成页引用 ❌
       * -> 之前只用**同步**的 `pageRefToNumber` -> **永远解析不出来** ❌
       *   -> 用户点链接**没反应** ❌
       * -> 现在：用 `resolveRefAsync`（优先宿主的 `resolvePageRef`）
       */
      const targetPage = await resolveDestPageAsync(dest);

      /*
       * ⚠️ **dest 里的 y 坐标**（PDF 点坐标）。
       *
       * -> 目标页 == 当前页时 -> 要滚到**那一行**
       *   -> 用户要求："目标页=当前页 如果定位行数不一样也是要跳转的"
       */
      const targetY = Array.isArray(dest) && typeof dest[3] === 'number' ? dest[3] : null;

      let cancelled = false;
      const cancel = () => {
        cancelled = true;
      };

      onInternalLink?.({
        dest,
        targetPage,
        currentPage: Number.isFinite(pageNumber) ? pageNumber : 1,
        targetY,
        cancel,
      });

      // 宿主取消了 -> 不跳
      if (cancelled) {
        return;
      }

      /*
       * ⚠️ **解析不出目标页 -> 不能静默**（鲁棒性）。
       *
       * -> 宿主没给 `resolvePageRef` / `pageRefToNumber` -> 解析不出来
       * -> 之前：**什么都不做** -> 用户点了链接"没反应" ❌
       * -> 现在：**提示**
       */
      if (targetPage === null) {
        toast.info(t('link.unresolved'));
        return;
      }

      /*
       * ⚠️ **幂等锁**：同一目标页 200ms 内不重复跳。
       *
       * -> 防"宿主和包都跳"导致**滚两下**
       * -> 用户明确要求："宿主为什么跳两次？这个逻辑我不认可 需要加鲁棒性"
       */
      if (
        lastInternalJumpRef.current &&
        lastInternalJumpRef.current.page === targetPage &&
        now - lastInternalJumpRef.current.time < 200
      ) {
        return;
      }
      lastInternalJumpRef.current = { page: targetPage, time: now };

      /*
       * ⚠️ **目标页 == 当前页 -> 滚到"那一行"**（不是页顶）。
       *
       * -> dest[3] 是 PDF 点坐标 -> 要换算成容器内的 px
       * -> `getPageSizes` 给出页的 pt 尺寸 -> 用它换算缩放
       */
      const offsetY =
        targetPage === (Number.isFinite(pageNumber) ? pageNumber : 1) && targetY !== null
          ? ptToContainerOffset(targetY, targetPage)
          : undefined;

      scrollToPage(targetPage, offsetY !== undefined ? { offsetY } : undefined);
    },
    [
      onExternalLink,
      onInternalLink,
      findLinkAtPoint,
      t,
      toast,
      scrollToPage,
      ptToContainerOffset,
      resolveDestPageAsync,
    ],
  );

  /**
   * **按坐标找高亮元素**。
   *
   * ⚠️ 高亮块是 `pointer-events: none`（不能挡文字选择）
   * → 点击的 `event.target` 是**文本层**，不是高亮元素
   * → 必须像链接一样**按坐标命中**。
   *
   * @param clientX 视口 X
   * @param clientY 视口 Y
   * @returns 命中的高亮元素；没命中返回 null
   */
  /**
   * **收集所有高亮的矩形**（用于重叠命中判定）。
   *
   * ⚠️ 用户需求："如果两个高亮叠加在一起 删除的话两个都一起删掉了 逻辑不对"
   * → 需要知道**所有**高亮的位置，才能判断"点在重叠区还是独有区"
   */
  const collectHighlightRects = useCallback((): HitRect[] => {
    const container = containerRef.current;
    if (!container) {
      return [];
    }
    const elements = [...container.querySelectorAll<HTMLElement>('[data-highlight-id]')];
    const rects: HitRect[] = [];

    for (const el of elements) {
      const id = el.getAttribute('data-highlight-id');
      if (!id) {
        continue;
      }
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) {
        continue;
      }
      /*
       * ⚠️ **层级必须按【DOM 顺序】**（不能按 id）
       *
       * -> 之前按 id 去重：`seen.set(id, seen.size)` ❌
       * -> **重复 id** 时两个元素拿到**同一个 zIndex** ❌
       *    -> `pickHighlightAtPoint` 排序后取第一个 ❌
       *    -> **永远只能点到第一个** ❌
       * -> 直接用**数组下标**（DOM 顺序 = 渲染顺序 = 层级）
       *    -> 每个元素**层级唯一**
       *    -> 重叠时选**最上面**的那个
       */
      rects.push({
        id,
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
        zIndex: rects.length,
      });
    }

    return rects;
  }, []);

  /**
   * **按坐标找高亮元素**（重叠时选**最上面**的那个）。
   *
   * ⚠️ 高亮块是 `pointer-events: none`（不能挡文字选择）
   * → 点击的 `event.target` 是**文本层**，不是高亮元素
   * → 必须像链接一样**按坐标命中**。
   *
   * ⚠️⚠️ **重叠时要选"最上面"的**（用户需求）。
   *
   * ```
   *    aaaaaaa
   *  bbbbbbbbbbb     ← 部分重叠（重叠部分 = c）
   * ```
   *
   * → 点 a 的独有部分 → 选 **a**
   * → 点 b 的独有部分 → 选 **b**
   * → 点重叠部分 c → 选**在上面那个**
   * → 完全重叠 → 下面的永远选不到
   *
   * @param clientX 视口 X
   * @param clientY 视口 Y
   * @returns 命中的高亮元素；没命中返回 null
   */
  const findHighlightAtPoint = useCallback(
    (clientX: number, clientY: number) => {
      const container = containerRef.current;
      if (!container) {
        return null;
      }

      // ⚠️ **用统一的命中判定**（处理重叠）
      const hit = pickHighlightAtPoint(clientX, clientY, collectHighlightRects());
      if (!hit) {
        return null;
      }

      /*
       * ⚠️⚠️ **必须按【几何】找元素，不能按 id**（实测踩到的坑）。
       *
       * ### 问题：宿主传了**重复的 id**
       *
       * -> 用户反馈："有时候会出现有时候点击一个高亮 两个高亮都会被选中的情况"
       * -> 复现：刷新页面（旧高亮从持久化恢复，id 还是 `h-1`）-> 新建一个高亮
       *    -> demo 的计数器归零 -> 新高亮**又拿到 `h-1`** ❌
       *    -> **两个高亮同 id** ❌
       * -> 按 id 找 -> `querySelectorAll` 返回**两个** -> 返回**第一个** ❌
       *    -> 点的是**第二个**，激活的却是**第一个** ❌
       * -> 而且 `activeHighlightId === highlight.id` -> **两个都激活** ❌
       *
       * ### 修法
       *
       * -> `pickHighlightAtPoint` 已经返回了**命中的矩形**
       * -> 按**矩形的位置**找元素 -> **精确到那一个**
       */
      const hitRect = hit.rect;
      const elements = container.querySelectorAll<HTMLElement>('[data-highlight-id]');
      for (const el of elements) {
        const r = el.getBoundingClientRect();
        // ⚠️ **位置对得上**（允许 1px 的误差）-> 就是它
        if (
          Math.abs(r.left - hitRect.left) < 1 &&
          Math.abs(r.top - hitRect.top) < 1 &&
          Math.abs(r.width - hitRect.width) < 1 &&
          Math.abs(r.height - hitRect.height) < 1
        ) {
          return el;
        }
      }
      // ⚠️ **兜底**：几何对不上 -> 退回按 id（老行为）
      for (const el of elements) {
        if (el.getAttribute('data-highlight-id') === hit.id) {
          return el;
        }
      }
      return null;
    },
    [collectHighlightRects],
  );

  /**
   * 每页的**字形框表**（用来把选区裁剪成贴合文字）。
   *
   * ⚠️ 为什么需要：
   * 浏览器的选区矩形 = **字体的自然行盒**（比文字高 11px、偏上 6px）
   * → 选区框跟文字对不齐（"定位不准 / 偏了"）。
   *
   * ⚠️⚠️ **字形框 = span 的盒子**，不是字体的自然行盒！
   *
   * 实测（真实 PDF）：
   * ```
   * fontSize               = 20.62px   ← span 的 font-size
   * fontBoundingBoxAscent  = 22px      ← 字体的自然上伸（比 fontSize 大！）
   * fontBoundingBoxDescent = 5px       ← 字体的自然下伸
   * 自然行盒                = 27px      ← 浏览器用它画选区矩形（偏高）
   * span 的实际盒子          = 20.62px  ← font-size × line-height(1)
   * ```
   *
   * → 用**基线 + ascent/descent** 推算会偏（基线位置取决于字体的自然 ascent）
   * → 直接用 **`item.top`（= span 的 top）和 `item.fontSize`（= span 的盒高）**
   *   → 实测 `item.top` 与渲染后的 `span.getBoundingClientRect().top` **完全相等**
   */
  const baselinesByPage = useMemo<BaselinesByPage>(() => {
    const result: BaselinesByPage = new Map();

    for (const [pageNumber, items] of textItemsByPage) {
      const list: PageBaselines[] = [];

      /*
       * ⚠️⚠️ **必须换算到"页内坐标"**（实测踩过的坑）。
       *
       * `item.top` / `item.left` 是**视口坐标**（= span 的 `getBoundingClientRect()`）
       * 而 `clipToBaseline` 拿到的是**页内坐标**（相对页元素）
       * → 两个空间差了一整个容器的偏移 → **裁剪到错误的行**！
       *
       * 实测（真实 PDF，跨多行拖选）：
       * ```
       * 原生选区: top=372, 521, 555
       * 画出来的:  y=238（← 页面标题那一行！）, 381, 385, 419
       * ```
       * → 用户看到的现象就是"**中间有的行没有底色**"（多画了标题行，
       *    真正选中的行反而没画上 / 画错位置）。
       *
       * → 换算：`item.top - 页的视口 top` = 页内 y。
       */
      /*
       * ⚠️⚠️ **基线表保持"视口坐标"**（不要在这里换算）。
       *
       * 换算要等到 `buildSelectionShapes` 里做 —— 因为那里才知道
       * **页的视口位置**（页在滚动内容里的位置 + 容器的视口位置 - 滚动量）。
       *
       * → 在这里换算的话，滚动一变就得重算整张表（滚动很频繁）→ 性能差。
       */
      for (const item of items) {
        if (item.text.length === 0 || item.fontSize <= 0) {
          continue;
        }

        list.push({
          // 字形框的上边缘 = span 的 top（**视口坐标**）
          top: item.top,
          // 字形框的高度 = span 的盒高 = fontSize（line-height: 1）
          height: item.fontSize,
          // 基线（匹配用）：top + ascent
          baseline: item.top + item.fontSize * measureAscentRatio(item.fontFamily),
          // 水平范围（匹配用）：用来挑"矩形真正盖住的那几个 item"
          left: item.left,
          width: item.width,
        });
      }
      result.set(pageNumber, list);
    }

    return result;
  }, [textItemsByPage]);

  const handleSelectionClientRects = useCallback(
    (rects: { top: number; left: number; width: number; height: number }[]) => {
      const container = containerRef.current;
      if (!container) {
        return;
      }

      const containerRect = container.getBoundingClientRect();

      const shapes = buildSelectionShapes(
        rects,
        pageSizes.map((size, index) => ({
          pageNumber: index + 1,
          top: pageTops[index] ?? 0,
          // ⚠️ **不能用 0**（页是居中的，见 `pageLeft` 的注释）
          left: pageLeft,
          width: size.width,
          height: size.height,
        })),
        { top: containerRect.top, left: containerRect.left },
        container.scrollTop,
        // 把选区裁剪成贴合字形（对齐文本层）
        baselinesByPage,
      );

      setSelectionShapes(() => {
        const next = new Map<number, PageSelectionShape>();
        for (const shape of shapes) {
          next.set(shape.pageNumber, shape);
        }
        return next;
      });
    },
    [pageSizes, pageTops, baselinesByPage, pageLeft],
  );

  /*
   * ⚠️⚠️ **基线表变化 → 重算选区形状**（实测踩过的坑）。
   *
   * 缩放后文本层是**异步**重建的 → 基线表会在选区形状算完之后才更新
   * → 形状是用**旧缩放**的基线裁出来的 → 位置不对（实测 Δtop = 16.48px）。
   *
   * → 基线表一变，就**重新采集**当前的 client rects + 用**新的基线**重算。
   *
   * ⚠️ **必须重新采集 rects，不能用缓存的**：
   *   缩放后浏览器选区的 rect **也变了**（文字位置变了）
   *   → 用旧的 rects + 新的基线 = 两个坐标系混用 → 还是不对。
   */
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    // 重新采集当前选区的 client rects
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
      return;
    }
    const range = selection.getRangeAt(0);
    const rects: { top: number; left: number; width: number; height: number }[] = [];
    for (const clientRect of range.getClientRects()) {
      if (clientRect.width > 0 && clientRect.height > 0) {
        rects.push({
          top: clientRect.top,
          left: clientRect.left,
          width: clientRect.width,
          height: clientRect.height,
        });
      }
    }
    if (rects.length === 0) {
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const shapes = buildSelectionShapes(
      rects,
      pageSizes.map((size, index) => ({
        pageNumber: index + 1,
        top: pageTops[index] ?? 0,
        left: pageLeft,
        width: size.width,
        height: size.height,
      })),
      { top: containerRect.top, left: containerRect.left },
      container.scrollTop,
      baselinesByPage,
    );
    setSelectionShapes(() => {
      const next = new Map<number, PageSelectionShape>();
      for (const shape of shapes) {
        next.set(shape.pageNumber, shape);
      }
      return next;
    });
  }, [baselinesByPage, pageSizes, pageTops, pageLeft]);

  /**
   * 选区变化 → 更新浮层状态 + 通知宿主。
   *
   * 浮层的锚点用**浏览器给的选区矩形**（视口坐标）→ 直接配 `position: fixed`。
   */
  const handleSelectionChange = useCallback(
    (selection: SelectionData | null) => {
      setCurrentSelection(selection);

      if (!selection || selection.text.trim().length === 0) {
        setPopoverOpen(false);
        setPopoverAnchor(null);
        /*
         * ⚠️ **选区清空时必须清掉自绘层**。
         *
         * 旧实现只设不清 → 旧选区的蓝色块**一直留在页面上**，
         * 和用户的高亮叠在一起（实测：取消选区后 `.scpdf-selection-layer` 仍=1）。
         */
        /*
         * ⚠️⚠️ **但"正在批注"时不能清**（审计发现的**真 bug**）。
         *
         * -> 打开批注弹窗 -> 编辑器 `focus()` -> **浏览器塌缩原生选区**
         * -> `selectionchange` -> 这里收到 `null`
         * -> 如果照常 `setSelectionShapes(new Map())` -> **自绘的蓝色块被擦掉** ❌
         * -> 而原生 `::selection` 是 transparent（我们自己关的）❌
         *   -> 用户看到的**只有自绘层** -> 一擦就消失 ❌
         *   -> 用户反馈：**"选中文字的选中效果会消失"**
         *
         * -> 所以：**批注期间保留冻结的形状**
         * -> 用户点 X 取消 -> 主动清掉（用户要的"取消就把高亮取消掉"）
         */
        if (!isPendingNoteRef.current) {
          setSelectionShapes(new Map());
        }
        onSelectionChange?.(selection);
        return;
      }

      // 用当前选区的 DOM 矩形做锚点
      const domSelection = window.getSelection();
      if (domSelection && domSelection.rangeCount > 0) {
        const rect = domSelection.getRangeAt(0).getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) {
          setPopoverAnchor({
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
          });
          setPopoverOpen(true);
        }
      }

      onSelectionChange?.(selection);
    },
    [onSelectionChange],
  );

  // 6) 选区
  const textSelection = useTextSelection({
    containerRef,
    pageFrames: pageSizes.map((size, index) => ({
      pageNumber: index + 1,
      top: pageTops[index] ?? 0,
      // ⚠️ **不能用 0**（页是居中的，见 `pageLeft` 的注释）
      left: pageLeft,
      width: size.width,
      height: size.height,
    })),
    scale,
    /*
     * 参考尺寸 = **采集时的真实视口尺寸**。
     *
     * ⚠️ 之前这里硬编码 `595 * scale`（A4 宽度）→ 真实 PDF 可能是
     * Letter(612) / 其他尺寸 → NormRect 里的参考尺寸与实际不符
     * → 读回时 `viewport / norm.width` 的换算比例是错的 → 高亮位置飘。
     *
     * 用真实的页面尺寸（pageSizes 存的就是视口 px）。
     */
    reference: {
      width: pageSizes[0]?.width ?? 595 * scale,
      height: pageSizes[0]?.height ?? 842 * scale,
    },
    // 基线表（把选区裁剪成贴合字形）
    baselines: baselinesByPage,
    onSelectionChange: handleSelectionChange,
    onClientRects: handleSelectionClientRects,
  });

  /*
   * ⚠️⚠️ **文档切换 → 清掉所有"属于上一份文档"的内部状态**。
   *
   * 用户反馈："如果已经高亮或者选中了文字 切换文档的时候还是会展示在文档上"
   *
   * 实测（复现）：
   * ```
   * 高亮后:     annotations=1  selectionLayer=1  nativeSel=11  pages=18
   * 切换文档后: annotations=1  selectionLayer=1  nativeSel=11  pages=3   ← ❌ 全都还在
   * ```
   *
   * ### 为什么高亮也残留
   *
   * 高亮是**受控**的（`highlights` 是宿主的 prop）
   * → 宿主不换 `highlights`，包就一直渲染旧高亮 → **这是设计如此，不是 bug**。
   * → 但**选区**（自绘块 / 浮层 / 原生选区）是**包内部状态** → **必须清**。
   *
   * ⚠️ **依赖用 `documentId` + `file`**，不要用 `data`：
   *    `data` 是 `Uint8Array`，每次都是新引用 → 会误触发（每次重渲染都清一遍）。
   *
   * ⚠️⚠️ **依赖里不能用 `textSelection` 对象**！
   *    `useTextSelection` 每次渲染都返回**新对象** → 依赖永远变
   *    → effect 每次渲染都跑 → setState → 重渲染 → **无限循环**
   *    （实测报 "Maximum update depth exceeded"）。
   *    → 依赖**具体的函数**（它们是稳定的 useCallback）。
   */
  const { clearNativeSelection, clearState } = textSelection;

  useEffect(() => {
    // 浏览器原生选区
    clearNativeSelection();
    // 包内的选区状态（不通知宿主）
    clearState();
    // 自绘的蓝色选区块
    setSelectionShapes(new Map());
    // 浮层
    setPopoverOpen(false);
    setPopoverAnchor(null);
    setCurrentSelection(null);
    setHighlightPopover(null);
    // 激活的高亮（蓝框）
    // ⚠️ id 和矩形**一起清**（矩形的单位是视口 px，滚动后会失效）
    setActiveHighlightId(null);
    setActiveHighlightRect(null);
    // 搜索
    setSearchHits([]);
    /*
     * ⚠️ **必须用 `-1`**（"没有激活命中"），不能用 `0`。
     *
     * `activeSearchIndex` 是 **0-based** 的数组下标
     * → `0` 意味着"第 0 个命中是激活的" → 语义上不对（明明一个命中都没有）
     * → `-1` → `searchHits[-1]` 是 `undefined` → `activeSearchIndexOnPage` 返回 `null`
     * → **渲染上无差异**，但语义正确（宿主若在切换文档后立刻搜索，不会从 0 开始）。
     */
    setActiveSearchIndex(-1);
    setSearchOpen(false);
    // 滚动位置回到顶部
    // ⚠️ jsdom 里 `scrollTo` 不存在 → 要防御（否则 SSR / 单测直接崩）
    const container = containerRef.current;
    if (container && typeof container.scrollTo === 'function') {
      container.scrollTo({ top: 0 });
    }
    // ⚠️ `documentId` / `file` 只作为**触发器**（ biome 要求在体内引用）
    void documentId;
    void file;
  }, [documentId, file, clearNativeSelection, clearState]);

  /*
   * ⚠️⚠️ **删掉了"1.5s 安全网"effect**（用户反馈："选中态 1.5 秒就没"）。
   *
   * ### 以前为什么有
   *
   * -> 旧行为：点一下 -> 蓝框**永久**挂着 -> 看着像"选不掉"。
   * -> 于是用"1.5s 后无条件清掉"当安全网，兜住所有可能漏清的路径。
   *
   * ### 为什么现在不需要了
   *
   * -> 激活态的**生命周期现在和浮层绑定**：浮层开着 -> 边框在；
   *    浮层关了 -> 边框消失。
   * -> 漏清的路径**都已经在自己的地方清了** `activeHighlightId`：
   *    - 切文档 / `clearSelection` / Delete 键删除 / 点空白
   *    - 浮层自身的关闭回调（`handleHighlightPopoverClose`）
   * -> 所以这个安全网**只剩副作用**：把浮层还开着时的边框提前掐断。
   *
   * ⚠️ 顺带解决："点开浮层慢慢挑颜色时，蓝框先没了"的割裂感。
   */

  /**
   * 量一条高亮的**视口矩形**（浮层锚点用）。
   *
   * ⚠️ 高亮可能**跨多行**（每行一个 DOM 元素）→ 要取所有行的**并集**。
   *
   * @param highlight 高亮记录
   * @returns 视口矩形；找不到元素时返回 null
   */
  const measureHighlightRect = useCallback((highlight: HighlightRecord) => {
    const container = containerRef.current;
    if (!container) {
      return null;
    }
    const elements = container.querySelectorAll<HTMLElement>(
      `[data-highlight-id="${CSS.escape(highlight.id)}"]`,
    );
    if (elements.length === 0) {
      return null;
    }

    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;

    for (const el of elements) {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) {
        continue;
      }
      left = Math.min(left, rect.left);
      top = Math.min(top, rect.top);
      right = Math.max(right, rect.right);
      bottom = Math.max(bottom, rect.bottom);
    }

    if (left === Infinity) {
      return null;
    }
    return { left, top, right, bottom };
  }, []);

  /**
   * **滚到某条高亮**（精确到高亮所在的**那一段**，不是那一页）。
   *
   * ## 为什么不用 `goToPage`
   *
   * -> `goToPage` 只把**页顶**滚到视口顶部 -> 用户看到的是"跳到了第 12 页"，
   *    但那条高亮可能在第 12 页的**最底下** -> 还得自己再找。
   * -> 用户需求："跳到'那一段'，不是'那一页'"。
   *
   * ## 为什么复用 `measureHighlightRect`（而不是重算归一化坐标）
   *
   * ⚠️ **归一化 -> 像素的换算必须和渲染完全一致**，否则就是
   *    "高亮画在一处、滚动跳到另一处"。
   *
   * -> 渲染在 `AnnotationLayer.tsx` 里做（`norm × (viewport / 参考尺寸)`）。
   * -> 而 `measureHighlightRect` 量的是**已经渲染出来的 DOM 元素的真实矩形**
   *    -> 它**就是**渲染结果 -> 不可能不一致。
   * -> 自己重算一遍归一化 -> 就要复刻 `AnnotationLayer` 的换算口径
   *    -> 口径一漂移就错位（这个坑包内已经踩过 3 次：
   *    `findHighlightByElement` / `scrollToSearchHit` / `AnnotationLayer` 各用一套）。
   *
   * ## 换算
   *
   * -> `measureHighlightRect` 给的是**视口坐标**（`getBoundingClientRect`）。
   * -> 容器当前的视口顶边是 `container.getBoundingClientRect().top`。
   * -> 高亮在**内容坐标**里的位置 = `rect.top - containerRect.top + container.scrollTop`。
   * -> 让它落在视口上部（留 100px 余量，和搜索命中跳转一致）：
   *    `target = container.scrollTop + (rect.top - containerRect.top) - 100`。
   *
   * @param id 高亮 id
   * @returns 是否找到并跳转了（找不到返回 false）
   */
  const scrollToHighlight = useCallback(
    (id: string): boolean => {
      const container = containerRef.current;
      if (!container) {
        return false;
      }

      /*
       * ⚠️ **可能有重复 id**（实测踩过的坑：刷新后旧高亮恢复 -> 新建的高亮又拿到同一个 id）
       * -> 按 id 找**所有**候选。
       */
      const candidates = effectiveHighlights.filter((h) => h.id === id);
      const first = candidates[0];
      if (!first) {
        return false;
      }

      const containerRect = container.getBoundingClientRect();

      /*
       * ⚠️ **优先用 DOM 元素量**（最准，就是渲染结果）。
       *
       * -> 量不到（比如高亮在**还没渲染的虚拟页**上）-> 退回到归一化换算。
       */
      const domRect = measureHighlightRect(first);
      let target: number;

      if (domRect) {
        // 视口坐标 -> 内容坐标 -> 目标 scrollTop
        target = container.scrollTop + (domRect.top - containerRect.top) - HIGHLIGHT_SCROLL_MARGIN;
      } else {
        /*
         * ⚠️ **兜底：按归一化坐标算**（高亮所在页还没渲染出来时）。
         *
         * -> 换算口径必须和 `AnnotationLayer.tsx` 一致：
         *    `ratio = viewport / norm.width|height`（用**每个矩形自己的**参考尺寸）。
         */
        const position = first.position;
        const norm = position?.rects[0];
        if (!norm) {
          return false;
        }
        const pageTop = pageTops[norm.pageNumber - 1] ?? 0;
        const pageHeight = pageSizes[norm.pageNumber - 1]?.height ?? 0;
        const ratioY = norm.height > 0 ? pageHeight / norm.height : 1;
        const yInPage = norm.y1 * ratioY;
        target = pageTop + yInPage - HIGHLIGHT_SCROLL_MARGIN;
      }

      /*
       * ⚠️ **用动画滚过去**（用户反馈："页面在跳转滚动的时候 现在过于死板了
       * 想要一个动画滚动过去"）。
       *
       * -> 和 `scrollToPage` **共用同一个**动画器（`scrollAnimator`）
       *    -> 新动画会接管旧动画 -> 不会"两条动画打架"
       * -> 用户中途滚轮 -> 动画**立刻让位** -> 不和用户抢滚动。
       */
      scrollAnimator?.animateTo(Math.max(0, target), { duration: scrollDuration });
      return true;
    },
    [
      effectiveHighlights,
      measureHighlightRect,
      pageTops,
      pageSizes,
      scrollAnimator,
      scrollDuration,
    ],
  );

  /**
   * 高亮完成后**清掉选区**。
   *
   * ⚠️ 为什么要清：
   * - 自绘选区层（蓝色块）会**叠在高亮上**（用户看到的"高亮区域叠加"）
   * - 浮层还开着，挡住文字
   *
   * ⚠️⚠️ **`removeAllRanges()` 的时机很重要**（实测踩过两次坑）。
   *
   * ### 坑 1：调了 → 下一次拖动完全选不中字
   *
   * 实测（真实 PDF，点了浮层里的"高亮"按钮后）：
   * - 调了 `removeAllRanges()` → 下一次拖动**完全选不中字**
   *   （mousedown + mouseup 都正常触发，但 **一个 selectionchange 都没有**）
   *   → 浏览器把"选区被程序改过"当成"用户正在操作选区"
   *   → 后续的拖动被浏览器吞掉。
   *
   * → 结论：**绝不能在 mousedown / click 处理器里调**。
   * → 但在**动作完成之后**（比如"高亮已保存"）调是安全的。
   *
   * ### 坑 2：不调 → 选区不清除（用户反馈"点了高亮之后无法取消选中状态"）
   *
   * 实测：
   * ```
   * 选中后:   nativeSelLen=11  selectionLayer=1  popover=true
   * 点高亮后: nativeSelLen=11  selectionLayer=1  popover=true   ← ❌ 全都没清
   * ```
   *
   * → 根因：`clearState()` 只清包内引用 → **浏览器原生选区还在**
   * → `selectionchange` 还会触发 → 浮层又被打开。
   *
   * ### 顺序也很重要
   *
   * **先清原生选区**（会触发 `selectionchange`）→ **再关浮层**。
   * 反过来的话，`selectionchange` 会在浮层关闭后又把它打开。
   */
  const clearSelectionAfterHighlight = useCallback(() => {
    // 1) 先清浏览器原生选区（会触发 selectionchange）
    textSelection.clearNativeSelection();
    // 2) 再清包内部状态（**不通知宿主** → 宿主刚显示的反馈不会被冲掉）
    textSelection.clearState();
    setSelectionShapes(new Map());
    setPopoverOpen(false);
    setPopoverAnchor(null);
    setCurrentSelection(null);
    // 3) 去掉高亮的"激活"蓝框（用户反馈的"一直都有外边框"）
    // ⚠️ id 和矩形**一起清**（矩形的单位是视口 px，滚动后会失效）
    setActiveHighlightId(null);
    setActiveHighlightRect(null);
  }, [textSelection]);

  /*
   * **命令式句柄**（宿主用 `ref` 拿）。
   *
   * ⚠️ 为什么需要：
   * 宿主自己实现 UI（比如工具栏插槽里的"高亮"按钮）时**绕过**了包的浮层动作
   * → 包不知道"高亮做完了" → **选区不会被清掉**
   * → 选区的蓝色块一直浮在高亮上（用户反馈"无法取消选中状态"）。
   *
   * → 宿主做完"消费选区"的操作后调 `ref.current.clearSelection()` 即可。
   */
  /*
   * **命令式句柄**（`viewerRef` / `ref` / `onReady` 都用它 ）。
   *
   * -> 抽成 `useMemo`  -> 三处**共用一份**  -> 不会改一处漏一处
   */
  const handle = useMemo<PdfViewerHandle>(
    () => ({
      clearSelection: () => {
        textSelection.clearNativeSelection();
        textSelection.clearState();
        setSelectionShapes(new Map());
        setPopoverOpen(false);
        setPopoverAnchor(null);
        setCurrentSelection(null);
        setHighlightPopover(null);
        setActiveHighlightId(null);
        setActiveHighlightRect(null);
      },
      /**
       * **宿主自己创建了高亮**（比如自己的工具栏按钮）→ 通知包。
       *
       * → 包会：① 调 `onHighlightCreate`（宿主存）② 清掉选区。
       *
       * ⚠️ **包内置的"高亮"按钮不要用这个**（它自己会走 `onHighlight`）
       *    → 两个都走 → 宿主保存两次。
       */
      createHighlight: (highlight: NewHighlight) => {
        onHighlightCreate?.(highlight);
        clearSelectionAfterHighlight();
        onHighlightCreated?.();
      },
      getCurrentPage: () => page,
      getNumPages: () => numPages,
      getPageSizesPt: () => pageSizesPt.map((size) => ({ ...size })),
      goToPage: (target: number) => scrollToPage(target),
      /*
       * ⚠️ **滚到高亮**（"跳到那一段"，不是"那一页"）。
       *
       * -> 宿主侧最常见的场景：聊天里引用了某条高亮 -> 点引用 -> 跳过去。
       * -> 用 `goToPage` 只能跳到页顶 -> 目标可能在页面最底下 -> 等于没跳。
       */
      scrollToHighlight,
      /*
       * ⚠️⚠️ **缩放 / 打印**（审计发现的 bug：文档写了但**根本不存在**）。
       *
       * ### 问题
       *
       * -> \`PdfViewer.tsx\` 的 JSDoc 示例写着：
       *    \`toolbar: <MyToolbar onZoomIn={() => viewerRef.current?.zoomIn()} />\`
       * -> README 也写着"宿主自己接 \`viewerRef\`（\`zoomIn\` / \`zoomOut\` / \`print\` …）"
       * -> **但 handle 里根本没有这些方法** ❌
       *   -> 宿主照着文档写 -> \`viewerRef.current?.zoomIn()\` -> **undefined** ❌
       *   -> 点自己的"放大"按钮 -> **什么都不会发生** ❌
       *
       * ### 修法
       *
       * -> 把这些方法**真的加到 handle 上**
       * -> 宿主替换了内置工具栏（\`slots.toolbar\`）-> **靠这个驱动缩放/打印**
       */
      zoomIn: () => zoom.zoomIn(),
      zoomOut: () => zoom.zoomOut(),
      /**
       * **适配宽度**（和工具栏的"适应宽度"一样）。
       *
       * -> 宿主替换了工具栏 -> 靠它实现"适应宽度"按钮
       */
      fitWidth: () => {
        const container = containerRef.current;
        const pt = pageSizesPt[0] ?? { width: PAGE_WIDTH_PT, height: PAGE_HEIGHT_PT };
        zoom.fitWidth(
          container?.clientWidth ?? 0,
          pt.width,
          container?.clientHeight ?? 0,
          pt.height,
        );
      },
      /** **适配整页**（整页完整可见） */
      fitPage: () => {
        const container = containerRef.current;
        const pt = pageSizesPt[0] ?? { width: PAGE_WIDTH_PT, height: PAGE_HEIGHT_PT };
        zoom.fitPage(
          container?.clientWidth ?? 0,
          container?.clientHeight ?? 0,
          pt.width,
          pt.height,
        );
      },
      /** **打印**（和工具栏的"打印"按钮一样） */
      print: () => printDocument(),
    }),
    [
      textSelection,
      page,
      numPages,
      pageSizesPt,
      scrollToPage,
      scrollToHighlight,
      onHighlightCreated,
      onHighlightCreate,
      clearSelectionAfterHighlight,
      zoom,
      printDocument,
    ],
  );

  useImperativeHandle(ref ?? viewerRef, () => handle, [handle]);

  /*
   * **把句柄交给宿主**（`onReady` 回调形式 ）。
   *
   * -> 宿主不想管 ref  -> 传个回调  -> 包把句柄给它
   * -> 和 `viewerRef` **二选一**  -> 两个都提供也行
   *
   * ⚠️ **回调要能拿到最新的**
   * -> 宿主的 `onReady` 可能是 inline 函数  -> 每次渲染都是新的
   * -> 用 ref 存  -> effect 里读到的**永远是最新的**
   */
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  useEffect(() => {
    onReadyRef.current?.(handle);
  }, [handle]);

  // 7) 键盘快捷键
  useEffect(() => {
    if (merged.features?.keyboard === false) {
      return;
    }

    /** 键盘处理 */
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      // 输入框里不拦截
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) {
        return;
      }
      switch (event.key) {
        case 'ArrowLeft':
        case 'PageUp':
          scrollToPage(page - 1);
          break;
        case 'ArrowRight':
        case 'PageDown':
          scrollToPage(page + 1);
          break;
        case 'Home':
          scrollToPage(1);
          break;
        case 'End':
          scrollToPage(numPages);
          break;
        case '+':
        case '=':
          zoom.zoomIn();
          break;
        case '-':
          zoom.zoomOut();
          break;
        default:
          break;
      }
    };

    const container = containerRef.current;
    container?.addEventListener('keydown', onKeyDown);

    /*
     * ⚠️ **"退格删高亮"要在 `document` 上监听**（用户需求：
     * "选中高亮的时候如果点击退格键可以删除高亮"）。
     *
     * → 容器上的监听**要求容器有焦点** → 用户点完高亮，焦点可能还在 body
     *   → 按退格**没反应** ❌
     * → `document` 上的监听 → **任何时候按退格都生效**
     *
     * → 但要排除：
     *   - 输入框 / 可编辑元素（不能打断打字）❌
     *   - 有文字选区（用户想删文字）❌
     *   - 没选中高亮 / 宿主没给删除回调 → 不响应
     */
    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Backspace' && event.key !== 'Delete') {
        return;
      }
      if (event.key === 'Delete' && event.shiftKey) {
        return;
      }
      if (!activeHighlightId || !onHighlightRemove) {
        return;
      }
      const el = event.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) {
        return;
      }
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
        return;
      }
      event.preventDefault();
      onHighlightRemove(activeHighlightId);
      setHighlightPopover(null);
      setActiveHighlightId(null);
      setActiveHighlightRect(null);
    };
    document.addEventListener('keydown', onDocumentKeyDown);

    return () => {
      container?.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keydown', onDocumentKeyDown);
    };
  }, [
    page,
    numPages,
    scrollToPage,
    zoom,
    merged.features?.keyboard,
    activeHighlightId,
    onHighlightRemove,
  ]);

  /**
   * 点击高亮。
   *
   * ⚠️ **要清掉当前的浏览器选区**（用户反馈"点了高亮之后无法取消选中状态"）。
   *
   * 点了高亮块 → 用户的意思是"我要操作这个高亮"，不是"我还在选文字"
   * → 旧的原生选区还在 → 浮层还锚在旧选区上 → 看起来"选不掉"。
   *
   * ⚠️ **清原生选区用的是 `clearNativeSelection()`**（不是 `removeAllRanges()`）：
   * `removeAllRanges()` 会让浏览器进入"选区被程序改过"状态 → **后续再也选不中字**。
   * → `clearNativeSelection` 用 `collapseToStart()` + rAF + 归还焦点 → 安全。
   */
  const handleHighlightClick = useCallback(
    (highlight: HighlightRecord) => {
      /*
       * ⚠️⚠️ **"正在批注"时不能清选区**（审计发现的**真 bug**）。
       *
       * ### 问题
       *
       * -> 场景：**已经高亮了一块** -> 再对**另一块**写批注 ❌
       *   -> 批注弹窗**刚好盖在那个高亮上** ❌
       *   -> 用户在弹窗里操作（比如点工具栏）❌
       *   -> **点到了下面的高亮块** -> `handleHighlightClick` 被触发 ❌
       *   -> 它无条件 `setSelectionShapes(new Map())` -> **原来的蓝色选区框消失** ❌
       *   -> 用户反馈："原来的准备进行批注的已经选择的区域会消失选区的蓝色框选的底"
       *
       * -> 而且：高亮块被点 -> **浏览器把它"选中"** ❌
       *   -> 用户反馈："下面的高亮会选中"
       *
       * ### 现在的做法
       *
       * -> **正在批注** -> **不清**选区
       *   -> 蓝色框保留
       *   -> 也不弹高亮的操作条（免得和批注弹窗打架）
       * -> 不正在批注 -> 行为**完全不变**
       */
      if (isPendingNoteRef.current) {
        /*
         * ⚠️⚠️ **正在批注时 → 什么都不做**（实测踩过的坑）。
         *
         * ### 之前为什么写了 `setActiveHighlightId(highlight.id)`
         *
         * -> 上一次修"点高亮会清掉选区"时，我在这个 early-return 里
         *    **顺手保留了** `setActiveHighlightId` ❌
         * -> 结果：**批注弹窗盖在高亮上**时，用户在弹窗里点工具栏按钮 ❌
         *    -> 点击冒泡到 container -> 高亮的点击委托按坐标命中 ❌
         *    -> 高亮加上 `.scpdf-annotation--active` -> **蓝色选中边框** ❌
         *    -> 用户反馈："我在上面的批注上输入 但是下面的高亮也变成选中态了"
         *
         * ### 现在的做法
         *
         * -> **不设置激活态**（高亮不该有"被选中"的样子）
         * -> 也**不弹**高亮的操作条（免得和批注弹窗打架）
         * -> 也**不清**选区（蓝色框要留着）
         */
        return;
      }

      // 清掉旧选区（原生 + 包内），避免"选不掉"
      textSelection.clearNativeSelection();
      textSelection.clearState();
      setSelectionShapes(new Map());
      setPopoverOpen(false);
      setPopoverAnchor(null);
      setCurrentSelection(null);

      setActiveHighlightId(highlight.id);
      onHighlightClick?.(highlight);

      /*
       * ⚠️ **在高亮的位置弹出操作条**（用户要求）。
       *
       * 锚点 = 高亮块的**视口矩形** → 复用 `SelectionPopover`（同一套样式）。
       *
       * ⚠️ 高亮块可能是**多行**（每行一个 DOM 元素）
       * → 要取所有行的**并集**，不能只取第一行。
       */
      const rect = measureHighlightRect(highlight);
      setHighlightPopover(
        rect
          ? { id: highlight.id, text: highlight.selectedText, rect, color: highlight.color ?? null }
          : null,
      );

      /*
       * ⚠️ **不再设 1.5s 定时器**（用户反馈："选中态 1.5 秒就没"）。
       *
       * ### 以前为什么有
       *
       * -> 旧行为：点一下 -> 蓝框**永久**挂着 -> 看着像"选不掉"。
       * -> 于是加了 1.5s 定时器当"安全网" -> 但它把激活态**提前 1.5s 掐断了**：
       *    用户点开浮层想慢慢挑颜色 -> 蓝框先消失了 -> 浮层和边框对不上。
       *
       * ### 现在的语义
       *
       * -> **激活态 = "浮层开着"** -> 边框和浮层**是一对**。
       * -> 浮层关掉时才清（`handleHighlightPopoverClose`）-> 不会提前消失。
       * -> 也不会回到"边框永远挂着"的老问题：老问题里**浮层没有**，
       *    只有一个孤零零的边框；现在边框**跟着浮层一起出现、一起消失**，
       *    读者看得见它对应的是哪条高亮。
       */
    },
    [onHighlightClick, textSelection, measureHighlightRect],
  );

  /**
   * **按 DOM 元素找到"真正点到的那一条高亮"**。
   *
   * ⚠️⚠️ **不能只按 id 找**（实测踩到的坑）：
   *
   * -> 宿主可能传了**重复的 id** ❌
   *    （实测：刷新后旧高亮恢复 -> 新建的高亮**又拿到同一个 id** -> 两个同 id）
   * -> `highlights.find(h => h.id === id)` -> 永远找到**第一个** ❌
   *    -> 点第二个 -> 操作条弹在第一个上 ❌
   *    -> 改色 / 删除也**改错那条** ❌
   *
   * ### 修法
   *
   * -> 用元素的**视口矩形**和高亮的 `position.rects`（归一化）比对
   * -> 归一化 -> 视口 px 的换算：`norm × (viewport / reference)`
   * -> 对上了 -> 就是它
   */
  const findHighlightByElement = useCallback(
    (element: HTMLElement, id: string): HighlightRecord | undefined => {
      const r = element.getBoundingClientRect();
      const candidates = effectiveHighlights.filter((h) => h.id === id);

      // ⚠️ **多个同 id** -> 按**几何**挑
      return pickHighlightByRect(candidates, r, (candidate) => {
        const position = candidate.position;
        if (!position) {
          return null;
        }
        const ratioX = position.boundingRect.width > 0 ? r.width / position.boundingRect.width : 1;
        const ratioY =
          position.boundingRect.height > 0 ? r.height / position.boundingRect.height : 1;
        for (const norm of position.rects) {
          const left = norm.x1 * ratioX;
          const top = norm.y1 * ratioY;
          const width = Math.abs(norm.x2 - norm.x1) * ratioX;
          const height = Math.abs(norm.y2 - norm.y1) * ratioY;
          if (
            Math.abs(left - r.left) < 2 &&
            Math.abs(top - r.top) < 2 &&
            Math.abs(width - r.width) < 2 &&
            Math.abs(height - r.height) < 2
          ) {
            return { left, top, width, height };
          }
        }
        return null;
      });
    },
    [effectiveHighlights],
  );

  /**
   * **容器上的高亮点击委托**。
   *
   * ⚠️ 为什么需要事件委托（而不是在 `<button>` 上绑 onClick）：
   *
   * 高亮块必须 `pointer-events: none`
   * → 否则高亮块**盖住文字** → 用户在那一块**框选不了字**
   *   （实测：拖动起点落在 `BUTTON.scpdf-annotation` 上 → 选不中）。
   *
   * → 在容器上监听 `click`，按**坐标**命中高亮 → 和链接层一个套路。
   * → 拖动时不触发 `click` → 文本层正常选区
   */
  const handleHighlightContainerClick = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      /*
       * ⚠️ **如果这次点击是"拖选的结果"，就不当点击高亮处理**。
       *
       * 拖选结束时浏览器也会触发 `click`（target 是文本层）
       * → 如果那时正好点在高亮上 → 会误触发高亮操作条。
       *
       * ⚠️⚠️ **判据是"鼠标有没有移动"，不是"选区是不是非空"**（实测踩到的坑）。
       *
       * -> Chrome 里**单击**文本层也会建一个小选区（选中那个词）。
       * -> 用"选区非空"当判据 -> **点第二条高亮**时：
       *    mousedown 建了选区 -> 浮层的"点外面"关掉浮层 ->
       *    click 看到"选区非空" -> 当成拖选 -> 直接 return ❌
       *    -> **什么都没激活**（用户以为点了没反应）❌
       * -> 用"鼠标有没有移动"当判据 -> 单击**不会**被误判 -> 第二条高亮能正常激活。
       *
       * -> 拖选（鼠标移动过）才跳过 -> 拖选结束在高亮上**不会**误触发。
       */
      if (wasDragRef.current) {
        return;
      }

      const target = event.target as HTMLElement | null;

      /*
       * ⚠️⚠️ **点击来自弹窗内部 → 直接忽略**（实测踩过的坑）。
       *
       * ### 问题
       *
       * -> 批注弹窗 / 便利贴面板在 **React 树里是 container 的后代**
       *    （DOM 上靠 `position: fixed` 浮着，但 React 的合成事件照样冒泡）
       * -> 容器上挂了**高亮的点击委托**，按**鼠标坐标**命中高亮
       * -> 用户在弹窗里打字 / 点工具栏按钮 -> 坐标正好落在**下面的高亮**上 ❌
       *    -> 高亮被误判成"被点击" -> 变成**蓝色选中态** ❌
       *    -> 用户反馈："我在上面的批注上输入 但是下面的高亮也变成选中态了"
       *
       * ### 三层防御
       *
       * 1. 弹窗内部 `stopPropagation`（`AnnotationDialog` / `AnnotationPanel`）
       * 2. **这里再挡一次**（防止将来新增的浮窗忘了加）
       * 3. 正在批注时**根本不设置**激活态（见 `handleHighlightClick`）
       */
      if (target?.closest?.('[data-scpdf-floating]')) {
        return;
      }

      const highlightEl =
        findHighlightAtPoint(event.clientX, event.clientY) ??
        target?.closest?.('[data-highlight-id]');

      /*
       * ⚠️⚠️ **点到空白处 → 取消选中**（用户反馈：
       * "选中高亮部分再点击高亮外的地方 不能一次就取消选中状态
       *  点击好多次才会取消选中状态"）。
       *
       * ### 之前为什么要点好几次
       *
       * → 点空白 → `highlightEl` 是 null → **直接 return**（什么都不做）❌
       * → 浮层还开着 → 用户再点 → 还是 null → 再点 …
       * → 要点很多次才"碰巧"关掉 ❌
       *
       * ### 现在的行为
       *
       * → 点空白 → **立刻**关掉高亮浮层 + 取消激活
       * → 一次就取消
       */
      if (!highlightEl) {
        if (highlightPopover || activeHighlightId) {
          event.preventDefault();
          event.stopPropagation();
          setHighlightPopover(null);
          setActiveHighlightId(null);
          setActiveHighlightRect(null);
        }
        return;
      }

      /*
       * ⚠️⚠️ **不能因为宿主没传 `onHighlightClick` 就早退**
       *
       * -> 之前这里直接 `return` -> **高亮浮层根本不弹**
       * -> 宿主不传回调 -> 点高亮**一点反应都没有**
       * -> 用户反馈："点高亮 宿主如果什么也没传 现在是什么效果 需要兜底"
       *
       * -> 现在：**浮层照弹** -> 里面每个动作**自己判断**能不能做
       */
      const id = highlightEl.getAttribute('data-highlight-id');
      if (!id) {
        return;
      }

      /*
       * ⚠️⚠️ **要找到"真正点到的那一条"**（不能只按 id 找）
       *
       * -> 宿主可能传了**重复的 id** ❌
       *    （实测：刷新页面 -> 旧高亮从持久化恢复 -> 新建的高亮**又拿到同一个 id**）
       * -> `highlights.find(h => h.id === id)` -> 找到的是**第一个** ❌
       *    -> 点的是第二个 -> 操作条弹在**错的那条**上 ❌
       *    -> 改色 / 删除也会**改错那条** ❌
       * -> 用**几何位置**（`position.rects`）匹配 -> **精确**
       */
      const highlight = findHighlightByElement(highlightEl, id);
      if (!highlight) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      /*
       * ⚠️ **记录"点到的是哪个矩形"** -> 激活态**只给那一个**
       */
      const elRect = highlightEl.getBoundingClientRect();
      setActiveHighlightRect({
        left: elRect.left,
        top: elRect.top,
        width: elRect.width,
        height: elRect.height,
      });

      handleHighlightClick(highlight);
    },
    [
      findHighlightAtPoint,
      handleHighlightClick,
      highlightPopover,
      activeHighlightId,
      findHighlightByElement,
    ],
  );

  /**
   * **选区是否被已有高亮"完全覆盖"**。
   *
   * ⚠️ 用户需求："如果是全部重叠 则不能进行再次高亮，
   *   各种操作还是在原有高亮进行"
   *
   * ### 判据
   *
   * → 选区的**文字**和某条高亮的**文字完全一样**
   * → 且选区的**归一化位置**和那条高亮**完全重合**
   *
   * → 只是文字一样但位置不同（比如同一句话在别处）→ **不算**
   *
   * @param text 选中的文字
   * @returns 被完全覆盖则 true
   */
  const isFullyCoveredByExistingHighlight = useCallback(
    (text: string): boolean => {
      const trimmed = text.trim();
      if (!trimmed || !currentSelection) {
        return false;
      }
      const norm = currentSelection.norm;
      return effectiveHighlights.some((h) => {
        if (h.selectedText.trim() !== trimmed) {
          return false;
        }
        // 位置也要一样（归一化坐标）
        const p = h.position;
        if (!p) {
          return false;
        }
        return (
          p.pageNumber === norm.pageNumber &&
          Math.abs(p.boundingRect.x1 - norm.boundingRect.x1) < 0.001 &&
          Math.abs(p.boundingRect.y1 - norm.boundingRect.y1) < 0.001 &&
          Math.abs(p.boundingRect.x2 - norm.boundingRect.x2) < 0.001 &&
          Math.abs(p.boundingRect.y2 - norm.boundingRect.y2) < 0.001
        );
      });
    },
    [currentSelection, effectiveHighlights],
  );

  /**
   * 选区浮层的**内置动作**。
   *
   * ⚠️ **"翻译/提问/笔记/解释"默认是隐藏的**：
   * 只有宿主传了对应的回调才显示（`when` 返回 false → 不渲染）。
   * 这就是"宿主没配就不展示"的实现。
   */
  const builtinActions = useMemo<SelectionAction[]>(() => {
    const actions: SelectionAction[] = [
      {
        key: BUILTIN_ACTION_KEYS.highlight,
        icon: 'highlight',
        label: t('selection.actionHighlight'),
        group: 'primary',
        order: 10,
        onSelect: (ctx) => {
          /*
           * ⚠️ **只调 `onHighlight`**（不要同时调 `onHighlightCreate`）。
           *
           * ### 为什么
           *
           * `onHighlight` = 选区浮层里的"高亮"动作 → 宿主决定要不要存。
           * `onHighlightCreate` = **宿主自己**的按钮创建了高亮后通知包。
           *
           * 两个都调 → 宿主**保存两次**（实测：点一次高亮 → 生成了 3 条）。
           *
           * → 包自己清选区（不用宿主再通知一次）。
           */
          /*
           * ⚠️⚠️ **完全重叠 → 不允许再次高亮**（用户需求）。
           *
           * > "如果是全部重叠 则不能进行再次高亮，各种操作还是在原有高亮进行"
           *
           * → 新选区和某条已有高亮**完全重合** → 跳过（不新建）
           * → 操作仍然在**原有高亮**上进行
           *
           * → **部分重叠**是允许的（用户要的就是这个场景）
           */
          if (isFullyCoveredByExistingHighlight(ctx.text)) {
            toast.info(t('highlight.fullyCovered'));
            clearSelectionAfterHighlight();
            return;
          }

          /*
           * ⚠️⚠️ **颜色：当前色 -> 默认色**（用户需求：
           * "如果没有选择颜色 也按照默认颜色来展示高亮
           *  不必每次都选择颜色"）。
           *
           * → \`pickedColor\` = 上次在**下拉里选**的颜色
           * → 没有 -> **默认色**（宿主可配 \`defaultHighlightColor\`）
           * → 之前是 \`undefined\` -> 宿主那边自己决定 -> **不统一** ❌
           */
          /*
           * ⚠️⚠️ **宿主没接 `onHighlight` -> 包内自己存**
           *
           * -> 宿主什么都不传 -> 高亮**点了没反应**
           *    -> 用户反馈："点高亮 宿主如果什么也没传 现在是什么效果 需要兜底"
           * -> 宿主接了 -> **完全交给宿主** （包的兜底不生效 ）
           */
          const color = pickedColor ?? merged.defaultHighlightColor;
          if (onHighlight) {
            onHighlight({ ...ctx, color });
          } else {
            /*
             * ⚠️ **兜底：包自己建一条高亮**
             *
             * -> 位置用当前选区的归一化坐标
             * -> id 自己生成
             */
            internalHighlightsRef.current.create({
              id: `scpdf-h-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              text: ctx.text,
              selectedText: ctx.text,
              color,
              position: ctx.position,
            } as NewHighlight);
          }
          // 包自己清选区（"清选区"是 UI 行为，属于包）
          clearSelectionAfterHighlight();
        },
      },
      {
        key: BUILTIN_ACTION_KEYS.copy,
        icon: 'copy',
        label: t('selection.actionCopy'),
        group: 'primary',
        order: 20,
        onSelect: (ctx) => {
          if (onCopy) {
            onCopy(ctx);
            return;
          }
          /*
           * 内置实现：写剪贴板 + **toast 提示**。
           *
           * ⚠️ 用户需求："复制之后需要toast提示用户复制成功"
           *
           * ⚠️ **和高亮复制走的是同一个 `copyTextToClipboard`**
           *    -> 两处行为保证一致（一个提示了、另一个没提示是最难查的 bug）。
           */
          copyTextToClipboard(ctx.text, ({ ok }) => {
            if (ok) {
              toast.success(t('toast.copied'));
            } else {
              toast.error(t('toast.copyFailed'));
            }
          });
        },
      },
    ];

    /*
     * ⚠️⚠️ **动作的可见性由宿主显式控制**（用户反馈）
     *
     * > "选区工具栏的提问/翻译/加批注/高亮/复制 都需要宿主可以配置是否展示"
     *
     * ## 规则
     *
     * -> `features.selectionXxx === false`  -> **强制隐藏**
     *    -> 哪怕宿主**传了回调**  -> 也不显示
     *    -> -> 场景：回调要留着  （业务）但**按钮先藏着**
     * -> `undefined`  -> **保持原行为**  （回调在就显示）
     */
    if (onTranslate && merged.features?.selectionTranslate !== false) {
      actions.push({
        key: BUILTIN_ACTION_KEYS.translate,
        icon: 'translate',
        label: t('selection.actionTranslate'),
        group: 'ai',
        order: 30,
        onSelect: onTranslate,
      });
    }

    if (onAsk && merged.features?.selectionAsk !== false) {
      actions.push({
        key: BUILTIN_ACTION_KEYS.ask,
        icon: 'ask',
        label: t('selection.actionAsk'),
        group: 'ai',
        order: 40,
        onSelect: onAsk,
      });
    }

    if (onExplain && merged.features?.selectionExplain !== false) {
      actions.push({
        key: BUILTIN_ACTION_KEYS.explain,
        icon: 'explain',
        label: t('selection.actionExplain'),
        group: 'ai',
        order: 50,
        onSelect: onExplain,
      });
    }

    /*
     * ⚠️ **"加批注"是内置动作**（用户需求）。
     *
     * → 以前只有宿主传 `onNote` 才显示 → 很多宿主没传 → 用户看不到 ❌
     * → 现在：**始终显示** → 点击打开**包自带的富文本弹窗**
     * → 宿主仍然可以用 `onNote` 覆盖（自己实现弹窗）
     */
    actions.push({
      key: BUILTIN_ACTION_KEYS.note,
      icon: 'stickyNote',
      label: t('selection.addNote'),
      group: 'ai',
      order: 60,
      onSelect: (ctx) => {
        if (onNote) {
          onNote(ctx);
          return;
        }
        /*
         * ⚠️ **记下选区的视口矩形**（弹窗的锚点）。
         *
         * → 用户反馈："这个富文本编辑框没有定位到批注旁边啊" ❌
         * → 记下锚点 → 弹窗**贴着选区**显示
         *
         * ⚠️⚠️ **不能用 `getBoundingClientRect()`**（跨页时是并集）
         *
         * → 跨页选区的并集包围盒横跨两页（实测 top=808, bottom=1830，视口只有 900 高）
         * → 弹窗贴着一个屏幕外的巨型矩形 -> **位置跑偏** ❌
         * → 改成取"最后一个【与视口相交】的 client rect"
         *   -> 锚点就在用户手指松开的地方 ✅
         */
        const rect = lastVisibleSelectionRect();
        setNoteAnchor(
          rect && rect.right > rect.left
            ? {
                left: rect.left,
                top: rect.top,
                right: rect.right,
                bottom: rect.bottom,
              }
            : null,
        );
        /*
         * ⚠️⚠️ **冻结当前的选区形状**（审计发现的**真 bug**）。
         *
         * ### 问题
         *
         * -> 打开批注弹窗 -> 编辑器 \`focus()\` ❌
         *   -> **浏览器会塌缩原生选区**
         *   -> 触发 \`selectionchange\`
         *   -> \`computeGeometry()\` 返回 false
         *   -> \`clearSelection()\`
         *   -> \`onSelectionChange(null)\`
         *   -> **\`setSelectionShapes(new Map())\` -> 自绘的蓝色选区块被擦掉** ❌
         *
         * -> 而原生 \`::selection\` 本来就是 transparent（我们自己关的）❌
         *   -> 用户看到的**只有自绘层** ❌
         *   -> 一擦就没了 ❌
         *   -> 用户反馈：**"在选中文字进行批注的时候 选中文字的选中效果会消失"**
         *
         * ### 现在的做法
         *
         * -> **冻结**一份形状（\`pendingNoteShapesRef\`）
         * -> \`handleSelectionChange\` 在"正在批注"时**不清**形状
         * -> 用户点 X 取消 -> 清掉冻结形状  （用户要的"取消就把高亮取消掉"）
         * -> 保存成功 -> 走已有的 \`clearSelectionAfterHighlight()\`
         */
        pendingNoteShapesRef.current = new Map(selectionShapes);
        // ⚠️ **标记"正在批注"** -> handleSelectionChange 不清自绘层
        isPendingNoteRef.current = true;
        // 打开包自带的富文本弹窗
        setPendingNote(ctx);
      },
    });

    return actions;
  }, [
    onCopy,
    onTranslate,
    onAsk,
    onExplain,
    onNote,
    pickedColor,
    /*
     * ⚠️ **内置的"高亮"按钮只调 `onHighlight`**（不要同时调 `onHighlightCreate`）。
     *
     * → 宿主在 `onHighlight` 里存一次 → 不会重复保存。
     */
    onHighlight,
    clearSelectionAfterHighlight,
    toast.success,
    toast.error,
    t,
    toast.info,
    isFullyCoveredByExistingHighlight,
    selectionShapes,
    merged.defaultHighlightColor,
    merged.features?.selectionTranslate,
    merged.features?.selectionExplain,
    merged.features?.selectionAsk,
  ]);

  /*
   * ⚠️⚠️ **动作的可见性开关**（用户反馈）
   *
   * > "选区工具栏的提问/翻译/加批注/高亮/复制 都需要宿主可以配置是否展示"
   *
   * ## 为什么在这里过滤
   *
   * -> **一处**管全部  -> 不用在每个动作的构造处都写判断
   * -> -> 合并完再过滤  -> **宿主自定义的动作也受控**
   *
   * ## 规则
   *
   * -> `features.selectionXxx === false`  -> **强制隐藏**
   *    -> 哪怕宿主传了回调  -> 也不显示
   * -> `undefined`  -> **保持原行为**
   */
  const popoverActions = useMemo(() => {
    const mergedActions = mergeSelectionActions(builtinActions, merged.selectionActions);
    const toggles: Record<string, boolean | undefined> = {
      [BUILTIN_ACTION_KEYS.highlight]: merged.features?.selectionHighlight,
      [BUILTIN_ACTION_KEYS.copy]: merged.features?.selectionCopy,
      [BUILTIN_ACTION_KEYS.translate]: merged.features?.selectionTranslate,
      [BUILTIN_ACTION_KEYS.ask]: merged.features?.selectionAsk,
      [BUILTIN_ACTION_KEYS.explain]: merged.features?.selectionExplain,
      [BUILTIN_ACTION_KEYS.note]: merged.features?.selectionNote,
    };
    return mergedActions.filter((action) => toggles[action.key] !== false);
  }, [builtinActions, merged.selectionActions, merged.features]);

  /**
   * 内置动作的"高亮"要带颜色 → 用一个 state 记录当前选的颜色。
   * 颜色下拉选完 → 直接触发高亮。
   */

  /** 关闭浮层 */
  const handlePopoverClose = useCallback(() => {
    setPopoverOpen(false);
    setPopoverAnchor(null);
  }, []);

  /**
   * **彻底取消选区**（Esc 用）。
   *
   * ⚠️ 为什么不能只关浮层（实测踩过的坑）：
   *
   * ```
   * 首次 mouseup: ["SPAN.scpdf-text-layer__item"]
   * Esc 后 mouseup: []          ← ❌ 浏览器**一个 mouseup 都不发**
   * ```
   *
   * → Esc 只关浮层 → 浏览器仍认为"用户在操作选区"
   * → 之后的拖动**收不到 mouseup** → 选区不再更新 → **浮层再也不出现**。
   *
   * → Esc = "取消这次选择" → 连选区一起清掉。
   */
  const handlePopoverDismiss = useCallback(() => {
    textSelection.clearNativeSelection();
    textSelection.clearState();
    setSelectionShapes(new Map());
    setPopoverOpen(false);
    setPopoverAnchor(null);
    setCurrentSelection(null);
  }, [textSelection]);

  /**
   * ⚠️ **工具栏的"高亮"按钮**（用户需求：
   * "点击包工具栏的高亮按钮时 如果没有选择文字 则toast提示用户先选择文字"）。
   *
   * ## 为什么放在包里
   *
   * -> 选区是**包内部**的状态 -> 包才知道"有没有选中"
   * -> 放宿主那边 ❌ -> 每个宿主都要自己判断一遍 ❌
   * -> 提示也用**包自己的 toast** -> 宿主传了 `onToast` 就会用宿主的
   *
   * ## 行为
   *
   * -> **没有选区** -> `toast.info` + **不调** `onToolbarHighlight`
   *    -> 免得宿主收到一个没有内容的回调 ❌ -> 宿主自己弹错提示 ❌
   * -> **有选区** -> 照常调 `onToolbarHighlight(color)`
   */
  const handleToolbarHighlight = useCallback(
    (color: string) => {
      /*
       * ⚠️⚠️ **两边都要看**
       *
       * -> `currentSelection` 是 React state -> 选区**可能已经过期**
       *    -> 用户选完又点空白 -> 浏览器选区没了
       *    -> 但包的 `selectionchange` 处理器在"选区塌缩"时**直接 return**
       *       （`useTextSelection.ts` 的 `rangeCount === 0` 分支 ）
       *    -> -> `currentSelection` 还留着**旧内容** ❌
       *    -> 只看 state ❌ -> 以为还有选区 -> 不提示 ❌
       *
       * -> 浏览器的 `window.getSelection()` 是**实时真值**
       *    -> 但它可能选到**包外面**的东西 ❌ -> 所以还要看是不是在包里
       *
       * -> 结论：**浏览器的实时选区说了算**
       *    -> 它为空 -> 说明用户已经取消选择了 -> 提示
       *    -> state 只是**兜底** （浏览器选区可能被宿主拿走 ）
       */
      const domSelection = typeof window === 'undefined' ? null : window.getSelection();
      const hasDomSelection = Boolean(
        domSelection && domSelection.rangeCount > 0 && !domSelection.isCollapsed,
      );
      /*
       * ⚠️ **实时选区优先于 state**
       *
       * -> state 可能是**过期的** （用户取消选择后 state's `selectionchange` 处理器
       *    在"选区塌缩"时**直接 return** -> 不通知 null -> state 留着旧内容 ）
       * -> 浏览器选区是**实时真值** -> 空了就说明真的没选了
       * -> 但要**确认这个选区在包里** （宿主可能选中了别处的文字 ）
       */
      const container = containerRef.current;
      const domRange = domSelection?.rangeCount ? domSelection.getRangeAt(0) : null;
      const inContainer = Boolean(
        domRange && container?.contains(domRange.commonAncestorContainer),
      );

      /*
       * ⚠️ **浏览器里没有选区 -> 就是没选**
       *
       * -> state 可能是**过期的** （用户取消选择后
       *    `selectionchange` 处理器在"选区塌缩"时**直接 return**
       *    -> 不通知 null -> state 留着旧内容 ）
       * -> 所以**以浏览器选区为准**
       *
       * ⚠️ **例外** ：**宿主刚拿走选区**
       * -> 比如刚点完"高亮" -> 包的 `clearSelectionAfterHighlight`
       *    -> 已经把 state 清成 null 了 -> 下面 `stateHasText` 为 false
       * -> -> 这种情况下也会提示 （合理 -> 用户确实该重新选 ）
       */
      if (!hasDomSelection) {
        toast.info(t('selection.selectFirst'));
        return;
      }

      /*
       * ⚠️ **浏览器里有选区 -> 但要确认在包里**
       *
       * -> 宿主可能选中了**包外面**的文字 -> 那不能拿来高亮
       */
      if (!inContainer) {
        toast.info(t('selection.selectFirst'));
        return;
      }

      onToolbarHighlight?.(color);
    },
    [onToolbarHighlight, toast, t],
  );

  /**
   * **点"清除全部高亮"** -> 先弹确认框 。
   *
   * ⚠️ **清除全部高亮是不可撤销的** -> 必须先问一句
   * -> 这里**只开框** -> 宿主的高亮**不动**
   * -> 用户点"确定"才调 `onClearHighlights`
   */
  const handleRequestClearHighlights = useCallback(() => {
    setClearHighlightsOpen(true);
  }, []);

  /** 用户在确认框里点了"确定" -> 才真的清除 */
  const handleConfirmClearHighlights = useCallback(() => {
    setClearHighlightsOpen(false);
    onClearHighlights?.();
  }, [onClearHighlights]);

  /** 选颜色 → 立刻用该颜色高亮 */
  const handlePickHighlightColor = useCallback(
    (key: string) => {
      setPickedColor(key);

      if (!currentSelection) {
        return;
      }

      /*
       * ⚠️ **走 `onHighlight`**（和"高亮"主按钮**同一个**回调）。
       *
       * → 宿主只在一个地方存高亮 → 不会重复保存。
       */
      onHighlight?.({
        text: currentSelection.text,
        normalizedText: currentSelection.normalizedText,
        position: currentSelection.norm,
        event: undefined as never,
        color: key,
      });

      // 高亮完成后清掉选区
      clearSelectionAfterHighlight();
      handlePopoverClose();
    },
    [currentSelection, onHighlight, handlePopoverClose, clearSelectionAfterHighlight],
  );

  /*
   * ⚠️ **容器矩形**（浮层 clamp 用）
   *
   * -> 原来这段有 62 行 -> 抽到 `useContainerRect`
   * -> 逻辑**一个字都没改** -> 只是搬家
   */
  const popoverContainerRect = useContainerRect(containerRef, scale);

  /** 浮层动作被点击 */
  const handlePopoverAction = useCallback(
    (action: SelectionAction) => {
      if (!currentSelection) {
        return;
      }

      action.onSelect?.({
        text: currentSelection.text,
        normalizedText: currentSelection.normalizedText,
        position: currentSelection.norm,
        event: undefined as never,
        /*
         * ⚠️ **给宿主一个"我做完了"的回调**。
         *
         * 宿主自己实现高亮（不走包的内置动作）时，
         * 存完之后调它 → 包清选区（否则蓝色选区块一直浮着）。
         */
        done: clearSelectionAfterHighlight,
      });

      // 高亮后关闭；其他动作保留浮层（宿主可能要连续操作）
      if (action.key === BUILTIN_ACTION_KEYS.highlight) {
        handlePopoverClose();
      }
    },
    [currentSelection, handlePopoverClose, clearSelectionAfterHighlight],
  );

  /*
   * ---------------- 高亮块操作条 ----------------
   */

  /**
   * 找一条高亮的归一化位置（换色时回传用）。
   *
   * ⚠️⚠️ **同 id 时要用"激活的矩形"消歧**（实测踩到的坑）：
   *
   * -> 宿主可能传了**重复的 id** ❌
   * -> `highlights.find(h => h.id === id)` -> 永远找到**第一个** ❌
   * -> 换色 / 删除 -> **改错那条高亮** ❌
   * -> 有 `activeHighlightRect` -> 按**几何**挑到真正的那条
   */
  const findHighlightPosition = useCallback(
    (id: string): NormPosition | undefined => {
      const candidates = effectiveHighlights.filter((h) => h.id === id);
      if (candidates.length <= 1) {
        return candidates[0]?.position;
      }

      /*
       * ⚠️ **按"激活的矩形"消歧**
       *
       * -> `activeHighlightRect` 是**视口 px**
       * -> 高亮的 `position.boundingRect` 是**归一化**
       * -> 换算：`norm.width * (视口宽 / 归一化宽)`
       */
      const active = activeHighlightRect;
      if (active) {
        for (const candidate of candidates) {
          const position = candidate.position;
          if (!position) {
            continue;
          }
          const ratioX =
            position.boundingRect.width > 0 ? active.width / position.boundingRect.width : 1;
          const ratioY =
            position.boundingRect.height > 0 ? active.height / position.boundingRect.height : 1;
          const left = position.boundingRect.x1 * ratioX;
          const top = position.boundingRect.y1 * ratioY;
          if (Math.abs(left - active.left) < 2 && Math.abs(top - active.top) < 2) {
            return position;
          }
        }
      }

      // ⚠️ **消歧不了** -> 退回第一个（老行为）
      return candidates[0]?.position;
    },
    [activeHighlightRect, effectiveHighlights.filter],
  );

  /** 高亮浮层：关闭 */
  const handleHighlightPopoverClose = useCallback(() => {
    setHighlightPopover(null);
    /*
     * ⚠️⚠️ **浮层关掉 -> 激活态（蓝框）也一起消失**。
     *
     * ### 为什么
     *
     * -> 激活态**不再用 1.5s 定时器**了（用户反馈："选中态 1.5 秒就没"）。
     * -> 现在的语义：**边框和浮层是一对** —— 浮层在，边框在；浮层走，边框走。
     * -> 所以这里要**同步**清掉 `activeHighlightId`，
     *    否则会出现"浮层没了、蓝框还挂着"的老问题。
     *
     * ⚠️ **`activeHighlightRect` 也要一起清**（实测踩到的坑）：
     *
     * -> 它是**视口 px**（`getBoundingClientRect`）-> **滚动一下就对不上了**。
     * -> `AnnotationLayer` 的 `isActive` 判断是"有矩形就按矩形比，没矩形才按 id 比"
     *    -> 矩形一旦留下旧的 -> 永远匹配不上任何渲染出来的矩形
     *    -> **蓝框再也不出现**（哪怕 `activeHighlightId` 还是对的）。
     * -> 所以：激活态的两半（id + 矩形）必须**同生共死**。
     */
    setActiveHighlightId(null);
    setActiveHighlightRect(null);
  }, []);

  /**
   * **高亮浮层的锚点要跟着滚动 / 缩放走**（实测踩过的坑）。
   *
   * ⚠️ 浮层的"实时校正"（`SelectionPopover` 的 100ms 轮询）在
   *    **"外部锚点"模式下是跳过的**（它只认 DOM 选区）
   * → 如果锚点只在点击时算一次 → **滚动一下浮层就飘了**。
   *
   * → 这里自己重算：滚动 / 缩放 / 换页 → 重新量高亮的 DOM 矩形。
   */
  useEffect(() => {
    if (!highlightPopover) {
      return;
    }

    const container = containerRef.current;
    if (!container) {
      return;
    }

    let raf = 0;
    const remeasure = () => {
      raf = 0;
      const highlight = effectiveHighlights.find((h) => h.id === highlightPopover.id);
      const rect = highlight ? measureHighlightRect(highlight) : null;
      // 只在真的变了才 setState（避免每次滚动都重渲染）
      const prev = highlightPopover.rect;
      const same =
        prev === rect ||
        (prev !== null &&
          rect !== null &&
          Math.abs(prev.left - rect.left) < 0.5 &&
          Math.abs(prev.top - rect.top) < 0.5 &&
          Math.abs(prev.right - rect.right) < 0.5 &&
          Math.abs(prev.bottom - rect.bottom) < 0.5);
      if (!same) {
        setHighlightPopover((current) => (current ? { ...current, rect } : current));
      }
    };

    const onScroll = () => {
      if (raf === 0) {
        raf = requestAnimationFrame(remeasure);
      }
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    // 缩放 / 换页 → 位置也变
    window.addEventListener('resize', onScroll);

    return () => {
      container.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf !== 0) {
        cancelAnimationFrame(raf);
      }
    };
  }, [highlightPopover, measureHighlightRect, effectiveHighlights.find]);

  /**
   * 高亮浮层的**动作列表**。
   *
   * ⚠️ **规则和选区浮层一致**：宿主没传回调 ⇒ 对应按钮不渲染。
   * - 换色 → 需要 `onHighlightColorChange`（或 `onHighlightUpdate`）
   * - 删除 → 需要 `onHighlightRemove`
   * - 更多 → 需要 `onHighlightMore`
   */
  const highlightPopoverActions = useMemo<SelectionAction[]>(() => {
    if (!highlightPopover) {
      return [];
    }
    /*
     * ⚠️⚠️ **宿主可以逐个开关这些按钮**
     *
     * -> 用户需求："这几个选项宿主都得能配置 可以配置哪个按钮加还是不加
     *   如果没有配置就是默认都加"
     * -> `features.highlightXxx === false` -> **强制隐藏**
     * -> 不传 -> **默认全开**
     */
    const toggles: Record<string, boolean | undefined> = {
      [HIGHLIGHT_ACTION_KEYS.comment]: merged.features?.highlightComment,
      [HIGHLIGHT_ACTION_KEYS.color]: merged.features?.highlightColor,
      [HIGHLIGHT_ACTION_KEYS.copy]: merged.features?.highlightCopy,
      [HIGHLIGHT_ACTION_KEYS.remove]: merged.features?.highlightRemove,
    };
    const actions = buildHighlightActions(highlightPopover.id, highlightPopover.text, {
      /*
       * 添加批注 → 直接抛给宿主（宿主负责弹编辑框 + 存）。
       *
       * ⚠️ 宿主没传 `onHighlightComment` ⇒ 这个按钮**不渲染**。
       */
      /*
       * ⚠️⚠️ **宿主没接 -> 包内兜底**
       *
       * -> 加批注
       * -> 宿主接了 -> 宿主负责弹编辑框 + 存
       * -> 宿主没接 -> **包自己弹编辑框** （默认全有 ）
       */
      onHighlightComment: (id) => {
        if (onHighlightComment) {
          onHighlightComment(id);
          return;
        }
        setPendingNote({
          id,
          text: highlightPopover.text,
          position: findHighlightPosition(id) ?? EMPTY_NORM_POSITION,
        } as never);
      },
      onHighlightUpdate: (id, patch) => {
        if (patch.color) {
          if (onHighlightColorChange) {
            onHighlightColorChange(id, patch.color);
          } else {
            /* 宿主没接 -> 包内改色 */
            const current = effectiveHighlights.find((h) => h.id === id);
            internalHighlightsRef.current.update(id, {
              ...(current ?? {}),
              selectedText: current?.selectedText ?? highlightPopover.text,
              position: current?.position ?? EMPTY_NORM_POSITION,
              color: patch.color,
            } as NewHighlight);
          }
          return;
        }
        const position = findHighlightPosition(id);
        if (!position) {
          return;
        }
        const current = effectiveHighlights.find((h) => h.id === id);
        const patchData = {
          selectedText: highlightPopover.text,
          position,
          color: current?.color ?? 'label-6',
        };
        if (onHighlightUpdate) {
          onHighlightUpdate(id, patchData);
        } else {
          internalHighlightsRef.current.update(id, patchData as NewHighlight);
        }
      },
      /*
       * ⚠️ **删除** -> 宿主接了宿主删 -> 没接**包内删** （兜底 ）
       */
      onHighlightRemove: (id) => {
        if (onHighlightRemove) {
          onHighlightRemove(id);
          return;
        }
        internalHighlightsRef.current.remove(id);
      },
      /*
       * ⚠️ **复制**（用户需求：
       * "选择高亮后的弹窗 复制的时候也要弹窗提示复制成功 效果和选区复制一样"）。
       *
       * -> 宿主传了 `onHighlightCopy` -> 宿主自己接管（提示也归宿主）。
       * -> 宿主没传 -> 走**包内置实现** -> 这里把结果接住 -> 弹 toast。
       */
      onHighlightCopy,
      onCopyResult: ({ ok }) => {
        if (ok) {
          toast.success(t('toast.copied'));
        } else {
          toast.error(t('toast.copyFailed'));
        }
      },
      onHighlightMore,
      /*
       * ⚠️ **传 `t`**（审计发现的：之前标签是**硬编码中文**）。
       *
       * -> 不传 -> 高亮浮层的 5 个按钮**永远是中文** ❌
       *   -> 选区浮层（选中文字）走 i18n -> 英文
       *   -> **两个浮层并排 -> "中英文混杂"**
       */
      t,
    });
    return actions.filter((action) => toggles[action.key] !== false);
  }, [
    highlightPopover,
    onHighlightComment,
    onHighlightColorChange,
    onHighlightUpdate,
    onHighlightRemove,
    onHighlightCopy,
    onHighlightMore,
    effectiveHighlights.find,
    findHighlightPosition,
    t,
    toast,
    merged.features?.highlightCopy,
    merged.features?.highlightRemove,
    merged.features?.highlightComment,
    merged.features?.highlightColor,
  ]);

  /** 高亮浮层：点动作 */
  const handleHighlightPopoverAction = useCallback(
    (action: SelectionAction) => {
      if (!highlightPopover) {
        return;
      }
      action.onSelect?.({
        text: highlightPopover.text,
        /*
         * ⚠️ **归一化文本**（去掉所有空白）。
         *
         * -> 高亮是**持久化**的 -> 存的是**某一版**的文本
         * -> 老版本存的可能是**换行粘连**的 -> 和新版本对不上
         * -> 去掉空白 -> 新旧都能匹配上
         */
        normalizedText: normalizeText(highlightPopover.text),
        /*
         * ⚠️ **这里没有 DOM 事件**（点的是高亮块，不是浮层里的按钮）。
         *
         * -> 之前写的是 \`event: undefined as never\` ❌
         *   -> 类型上骗过编译器 -> 宿主写 \`ctx.event.preventDefault()\` **运行时崩** ❌
         * -> 现在：**\`event\` 是可选的** -> 不传就是"没有"
         * -> \`position\` 找不到时用**空对象**而不是 \`null\`（类型是 \`NormPosition\`）
         */
        position: findHighlightPosition(highlightPopover.id) ?? EMPTY_NORM_POSITION,
        /*
         * ⚠️ **换色动作带上颜色**（用户需求：
         * "如果没有选择颜色 也按照默认颜色来展示高亮 不必每次都选择颜色"）。
         *
         * -> 点高亮的 🖍（不选色）-> 用**当前色**换
         * -> 没选过 -> 用**默认色**
         */
        color:
          action.key === HIGHLIGHT_ACTION_KEYS.color
            ? (highlightPopover.color ?? merged.defaultHighlightColor)
            : undefined,
      });
      // 换色 / 删除后关闭；复制保留（可能还要连续操作）
      if (
        action.key === HIGHLIGHT_ACTION_KEYS.remove ||
        action.key === HIGHLIGHT_ACTION_KEYS.color
      ) {
        handleHighlightPopoverClose();
      }
    },
    [
      highlightPopover,
      findHighlightPosition,
      handleHighlightPopoverClose,
      merged.defaultHighlightColor,
    ],
  );

  /** 高亮浮层：选颜色 → 换色 */
  const handleHighlightColorPick = useCallback(
    (key: string) => {
      if (!highlightPopover) {
        return;
      }
      onHighlightColorChange?.(highlightPopover.id, key);
      // 也可以用通用的 `onHighlightUpdate`（宿主自己决定怎么改）
      handleHighlightPopoverClose();
    },
    [
      highlightPopover,
      onHighlightColorChange, // 也可以用通用的 `onHighlightUpdate`（宿主自己决定怎么改）
      handleHighlightPopoverClose,
    ],
  );

  /**
   * 搜索命中变化（回调给 SearchPanel）。
   *
   * ⚠️ **必须是稳定的引用**（useCallback）：
   * SearchPanel 的搜索 effect 依赖它 → 每次渲染都换引用会导致
   * **反复重搜**并把 activeIndex 重置为 0 → 点"下一个"没反应。
   */
  const handleSearchHitsChange = useCallback((hits: SearchHit[]) => {
    setSearchHits(hits);
  }, []);

  /** 搜索面板关闭 */
  const handleSearchClose = useCallback(() => {
    setSearchOpen(false);
    // 关闭时清掉高亮
    setSearchHits([]);
  }, []);

  /**
   * 搜索命中 → 高亮矩形。
   *
   * 流程：
   * 1. `SearchPanel` 搜出 `SearchHit[]`（字符偏移）
   * 2. 需要把偏移转成矩形 → 需要该页的**文本项**（与索引同一份）
   * 3. 文本项 → 归一化矩形 → `AnnotationLayer` 渲染
   *
   * ⚠️ **索引与渲染必须用同一份 items**：
   * 索引文本 = `items.map(i => i.str).join('')`，
   * 所以渲染用的 items 顺序必须与索引时完全一致。
   * 包从 `Page` 的文本层拿 items（`Page` 渲染时用的是宿主的 getTextContent）。
   */
  /**
   * **搜索索引的版本号**（索引建好/变大时 +1）。
   *
   * ⚠️ **搜索高亮定位的关键**（实测踩过的坑：高亮定位不准）。
   *
   * → 索引是**异步**建的 → 第一次渲染时索引可能还是空的
   * → 渲染侧要用"索引的项文本"算对齐偏移 → 索引好了要重算
   * → 订阅 `searchEngine` 的索引变化 → 变了就重渲染
   */
  const [_searchIndexVersion, setSearchIndexVersion] = useState(0);

  useEffect(() => {
    if (!searchEngine || typeof searchEngine.subscribeIndexChange !== 'function') {
      return;
    }
    return searchEngine.subscribeIndexChange(() => {
      setSearchIndexVersion((v) => v + 1);
    });
  }, [searchEngine]);

  /**
   * **索引用的项文本**（页码 → 项文本数组）。
   *
   * ⚠️ **搜索命中定位的关键**（实测踩过的坑：高亮定位不准）。
   *
   * → 索引那次 `getTextContent()` 和渲染那次 **item 边界可能不同**
   *   （pdf.js 按 `fontName`/`height` 合并 item）
   * → 实测：索引 161 项 / 渲染 112 项 → 直接累加字符数会错 49 项
   * → 渲染时用这份数据**按内容对齐**
   */
  const searchIndexItemTexts = useMemo(() => {
    const map = new Map<number, string[]>();
    if (!searchEngine || typeof searchEngine.getPageItemTexts !== 'function') {
      return map;
    }
    for (const pageNumber of pageSizesByPage.keys()) {
      const texts = searchEngine.getPageItemTexts(pageNumber);
      if (texts.length > 0) {
        map.set(pageNumber, texts);
      }
    }
    return map;
  }, [searchEngine, pageSizesByPage]);

  /**
   * **搜索用的对齐表**（页码 → 渲染项下标 → 索引项下标）。
   *
   * ⚠️⚠️ **高亮定位不准的第二个根因**（实测：搜索 "A2E" 只框住 "A"）。
   *
   * → 命中偏移是**索引坐标系**的
   * → 索引里 "A2E" 是**一个**项；渲染侧是 "A"、"2"、"E" **三个**项
   * → 直接拿索引偏移去切渲染项 → **只切到 "A"** ❌
   *
   * → 所以要把偏移**换算**成渲染坐标 → 需要这张对齐表
   */
  const searchAlignmentByPage = useMemo(() => {
    const map = new Map<number, number[]>();

    for (const [pageNumber, renderedItems] of textItemsByPage) {
      const indexTexts = searchIndexItemTexts.get(pageNumber);
      if (!indexTexts || indexTexts.length === 0) {
        continue;
      }
      map.set(
        pageNumber,
        alignRenderedToIndex(
          indexTexts,
          renderedItems.map((i) => i.text),
        ),
      );
    }

    return map;
  }, [textItemsByPage, searchIndexItemTexts]);

  /**
   * **搜索用的索引偏移**（页码 → 每个渲染项在索引里的字符偏移）。
   *
   * ⚠️⚠️ **必须先按"内容"对齐索引和渲染的项**（实测踩过的坑：搜索高亮定位不准）。
   *
   * → 索引那次 `getTextContent()` 和渲染那次 **item 边界可能不同**
   *   （pdf.js 按 `fontName`/`height` 合并 item）
   * → 实测：索引 161 项（更细）/ 渲染 112 项（更粗）→ 差 49 项
   * → 直接累加字符数 → 偏移错位 → **高亮跑到别的字上** ❌
   *
   * → 所以：**在搜索的时候**（索引已经建好了）按内容对齐 → 再算偏移
   */
  const searchOffsetsByPage = useMemo(() => {
    const offsetsByPage = new Map<number, IndexOffset[]>();

    for (const [pageNumber, renderedItems] of textItemsByPage) {
      const indexTexts = searchIndexItemTexts.get(pageNumber);
      if (!indexTexts || indexTexts.length === 0) {
        continue;
      }
      const aligned = alignRenderedToIndex(
        indexTexts,
        renderedItems.map((i) => i.text),
      );
      // 换算成字符偏移
      const starts: number[] = [];
      let cursor = 0;
      for (const t of indexTexts) {
        starts.push(cursor);
        cursor += t.length;
      }
      offsetsByPage.set(
        pageNumber,
        aligned.map((index) => ({
          start: index >= 0 ? (starts[index] ?? -1) : -1,
          length: index >= 0 ? (indexTexts[index]?.length ?? 0) : 0,
        })),
      );
    }

    return offsetsByPage;
  }, [textItemsByPage, searchIndexItemTexts]);

  const searchRectsByPage = useMemo(() => {
    if (searchHits.length === 0) {
      return new Map<number, SearchHitRect[]>();
    }

    /*
     * ⚠️ **必须传"对齐表"** → 把命中的索引坐标换算成渲染坐标
     * → 否则 "A2E" 这种跨多个渲染项的命中**只框住第一个字符** ❌
     */
    const indexContextByPage = new Map<
      number,
      { itemTexts: readonly string[]; alignment: readonly number[] }
    >();
    for (const [pageNumber, alignment] of searchAlignmentByPage) {
      const itemTexts = searchIndexItemTexts.get(pageNumber);
      if (itemTexts) {
        indexContextByPage.set(pageNumber, { itemTexts, alignment });
      }
    }

    return hitsToRects(
      searchHits,
      textItemsByPage,
      pageSizesByPage,
      searchOffsetsByPage,
      indexContextByPage,
    );
  }, [
    searchHits,
    textItemsByPage,
    pageSizesByPage,
    searchOffsetsByPage,
    searchAlignmentByPage,
    searchIndexItemTexts,
  ]);

  /**
   * 滚到搜索命中（精确到命中所在的行）。
   *
   * 只跳到页首是不够的 —— 命中可能在页面的第 3 行中间。
   * 所以用命中矩形的 y 坐标算精确滚动位置。
   */
  const scrollToSearchHit = useCallback(
    (hit: SearchHit) => {
      const rects = searchRectsByPage.get(hit.pageNumber);
      const container = containerRef.current;

      if (!rects || !container || rects.length === 0) {
        scrollToPage(hit.pageNumber);
        return;
      }

      // 第一个命中的矩形
      const rect = rects[0];
      if (!rect) {
        scrollToPage(hit.pageNumber);
        return;
      }

      // 页面在文档中的顶边
      const pageTop = pageTops[hit.pageNumber - 1] ?? 0;
      // 命中在页内的 y（px）
      const hitY = rect.y * (pageSizes[hit.pageNumber - 1]?.height ?? 0);
      // 留 100px 余量，让命中在视口上部可见
      const target = pageTop + hitY - 100;

      /*
       * ⚠️ **用动画滚过去**（和 `scrollToPage` / `scrollToHighlight` 同一套）。
       */
      scrollAnimator?.animateTo(Math.max(0, target), { duration: scrollDuration });
    },
    [searchRectsByPage, pageTops, pageSizes, scrollToPage, scrollAnimator, scrollDuration],
  );

  /**
   * 跳到搜索命中。
   *
   * ⚠️ **必须是稳定的引用**（见 handleSearchHitsChange 的说明）。
   */
  const handleSearchNavigate = useCallback(
    (hit: SearchHit, index: number) => {
      setActiveSearchIndex(index);
      scrollToSearchHit(hit);
    },
    [scrollToSearchHit],
  );

  /**
   * 每页的**视口偏移**（页元素相对视口的位置）。
   *
   * ⚠️ **必须单独存成 state** → 缩放 / 滚动 / 面板开合都会变
   * → 基线表要跟着重算（换算到页内坐标）。
   */
  const [_pageOffsets, _setPageOffsets] = useState<Map<number, { top: number; left: number }>>(
    new Map(),
  );

  /** 收到某页的文本项（搜索高亮 + 选区基线表用） */
  /**
   * 页面渲染失败 → 抛给宿主。
   *
   * ⚠️⚠️ **必须是稳定的引用**（实测的性能坑）。
   *
   * 之前是 inline 箭头函数：
   * ```tsx
   * onRenderError={(err, page) => { onError?.(...); }}   // ❌ 每次渲染都是新函数
   * ```
   * → `PageCanvas` 的 `useEffect` 依赖它 → **每次渲染都重跑**
   * → **canvas 被重新渲染**（`drawImage` 占 CPU 的 18%！）
   * → 拖动选区时每一步都在重画 PDF → **明显卡顿**。
   *
   * → 提成 `useCallback` → 引用稳定 → 只在 `page` / `scale` 变化时才重画。
   */
  const handlePageRenderError = useCallback(
    (renderError: unknown, failedPage: number) => {
      onError?.(
        pdfViewerError('E_RENDER_PAGE', {
          cause: renderError,
          pageNumber: failedPage,
        }),
      );
    },
    [onError],
  );

  const handleTextItems = useCallback((pageNumber: number, items: PositionedTextItem[]) => {
    setTextItemsByPage((prev) => {
      const existing = prev.get(pageNumber);

      /*
       * ⚠️ **不能用"数量相同"当"没变"的判据**（曾经踩过）。
       *
       * 缩放时 item 的**数量不变**，但**几何全变了**（left/top/fontSize 随缩放变）
       * → 只比数量 → 缩放后不更新 → **基线表停留在旧缩放级别**
       * → 选区裁剪用错基线 → **选区消失 / 位置跑偏**（用户实测反馈）。
       *
       * → 必须比**几何**：取第一个 item 的 left/top/fontSize 做指纹。
       *   （够用：缩放一定会改这些值；而文字内容变化会改数量。）
       */
      if (existing && existing.length === items.length) {
        /*
         * 指纹：**取几个分布开的 item** 比几何。
         *
         * ⚠️ 不能只比 `existing[0]`：
         *    第一个 item 常常是**空白**（" "）或页眉，
         *    它的 left/top 在缩放时**可能不变**（比如刚好在 0 处）
         *    → 指纹相同 → 跳过更新 → **基线表停留在旧缩放** ❌
         *
         * → 比 3 个位置（第 1 / 中间 / 最后）的 item。
         */
        const indices = [0, Math.floor(items.length / 2), items.length - 1];
        const same = indices.every((index) => {
          const a = existing[index];
          const b = items[index];
          return (
            a !== undefined &&
            b !== undefined &&
            a.left === b.left &&
            a.top === b.top &&
            a.fontSize === b.fontSize &&
            a.text === b.text
          );
        });
        if (same) {
          return prev;
        }
      }

      const next = new Map(prev);
      next.set(pageNumber, items);
      return next;
    });
  }, []);

  /**
   * 当前激活的搜索命中在某页的矩形下标（页内）。
   *
   * ⚠️ 一个命中可能产生**多个矩形**（跨 item / 跨行），
   * 所以不能简单地"数前面有几个命中"——必须按**矩形**数。
   *
   * @param pageNumber 页码
   * @returns 页内下标；该页没有激活命中时返回 null
   */
  const activeSearchIndexOnPage = useCallback(
    (pageNumber: number): number | null => {
      const hit = searchHits[activeSearchIndex];
      if (!hit || hit.pageNumber !== pageNumber) {
        return null;
      }

      // 累加"该页在 activeSearchIndex 之前的所有命中"产生的矩形数
      let pageOffset = 0;
      for (let i = 0; i < activeSearchIndex; i += 1) {
        const earlier = searchHits[i];
        if (!earlier || earlier.pageNumber !== pageNumber) {
          continue;
        }
        const earlierRects = hitsToRects(
          [earlier],
          textItemsByPage,
          pageSizesByPage,
          searchOffsetsByPage,
        ).get(pageNumber);
        pageOffset += earlierRects?.length ?? 0;
      }

      return pageOffset;
    },
    [searchHits, activeSearchIndex, textItemsByPage, pageSizesByPage, searchOffsetsByPage],
  );

  /**
   * **容器的可视尺寸**（便利贴面板用来算"中间偏右"的位置）。
   *
   * ⚠️ **用 state 而不是每次 render 去读 DOM**：
   * → 读 DOM 会触发重排 → 性能差
   * → 用 ResizeObserver → 尺寸变了才更新
   */
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') {
      return;
    }
    const update = () => {
      setContainerSize({ width: container.clientWidth, height: container.clientHeight });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    return () => {
      observer.disconnect();
    };
  }, []);

  /*
   * ⚠️ **批注面板**（便利贴详情面板 + 锚点弹窗）
   *
   * -> 原来这段有 252 行 -> 抽到 `useAnnotationPanel`
   * -> 逻辑**一个字都没改** -> 只是搬家
   * -> `PdfViewer.tsx` 少了 252 行
   */
  const {
    activeAnnotation,
    activeAnnotationAnchor,
    handleAnnotationDelete,
    handleAnnotationClose,
    handlePageAnnotationClick,
    handlePageAnnotationEdit,
    handlePageAnnotationExpand,
    editAnnotation,
    setEditAnnotation,
    editAnchorTick,
  } = useAnnotationPanel({
    stickyNotes,
    containerRef,
    onAnnotationClick,
    onAnnotationEdit,
    onAnnotationExpand,
    onAnnotationDelete,
  });

  /*
   * ⚠️ **文字方向**（审计发现的：之前**完全没有 RTL 支持**）。
   *
   * -> 阿拉伯语 / 希伯来语的宿主**没法用** ❌
   * -> 现在：**自动判断**（显式 prop > locale > 宿主的 `document.dir` > ltr）
   */
  const direction: Direction = resolveDirection(
    dir,
    merged.locale,
    typeof document === 'undefined' ? undefined : document.dir,
  );

  const className = [
    'scpdf-root',
    // ⚠️ RTL -> 加一个 class -> CSS 镜像整个界面
    direction === 'rtl' ? 'scpdf-root--rtl' : '',
    // ⚠️ 主题 + 外观 → class 名（见 `core/theme` 的 `themeClasses`）
    ...themeClasses(merged.theme ?? 'auto', merged.appearance),
    // ⚠️ "只打印原 PDF"模式（不带高亮）
    printMode === 'original' ? 'scpdf-root--print-original' : '',
  ]
    .filter(Boolean)
    .join(' ');

  /*
   * ⚠️ **任意值的外观配置走内联 CSS 变量**（见 `core/theme` 的 `appearanceStyles`）。
   *
   * - `pageRadius`（任意数值）→ class 表达不了（只能特判 0）
   * - `accentColor` / `fontFamily` / `fontSize`（任意值）→ 同理
   *
   * → 走 CSS 变量 → 覆盖主题，不影响其他层。
   */
  const appearanceStyle = appearanceStyles(merged.appearance);

  /*
   * ⚠️ **KaTeX 字体地址 -> CSS 变量**（内联在根节点上）。
   *
   * -> `dist/katex.css` 里的字体路径是 `url(var(--scpdf-katex-fonts, <CDN>)/xxx.woff2)`
   * -> 宿主传 `katexAssetsBase` -> **内联覆盖**那个变量
   * -> 不传 -> 用 CSS 里的默认值（CDN）
   */
  const katexFontsStyle = katexAssetsBase ? { [KATEX_FONTS_VAR]: katexAssetsBase } : undefined;

  return (
    <div
      className={className}
      style={katexFontsStyle ? { ...appearanceStyle, ...katexFontsStyle } : appearanceStyle}
      /*
       * ⚠️ **\`dir\` 属性**（RTL 支持）。
       *
       * -> 不只是加 class -> **浏览器会自己镜像文字和内边距**
       * -> 阿拉伯语 / 希伯来语的正文**方向本来就该由浏览器决定**
       */
      dir={direction}
      data-testid="pdf-viewer"
      /*
       * ⚠️ **弹窗打开时** -> 标记一下（用户反馈：
       * "目前在编辑框内部输入文字 光标移动上去的时候
       *  如果底部有pdf上的高亮文字 则高亮文字会被选中"）。
       *
       * → 浏览器里所有 contenteditable **共用一份选区** ⚠️
       * → 在编辑器里移动光标 -> 原生选区可能**延伸到 PDF 的文本层** ❌
       * -> 标记一下 -> CSS 让文本层**不可选**
       */
      data-dialog-open={pendingNote !== null || editAnnotation !== null ? 'true' : 'false'}
    >
      {/*
        插槽 `toolbar`（方案 D）：宿主给了就**整个替换**内置工具栏。

        ⚠️ 替换后包**不再渲染**缩放 / 搜索 / 打印等按钮
        → 宿主自己接 `viewerRef`（`zoomIn` / `zoomOut` / `print` …）。
      */}
      {slots?.toolbar !== undefined ? (
        (slots.toolbar as React.ReactNode)
      ) : (
        <Toolbar
          icons={merged.icons}
          toolbar={{
            ...merged.toolbar,
            /*
             * ⚠️ **`appearance` 的结构开关覆盖 `toolbar` 的配置**。
             *
             * 优先级：`appearance` > `toolbar`（appearance 更"上层"）。
             * → 宿主用 `appearance` 统一控制，用 `toolbar` 做细调。
             */
            showSearch: merged.appearance?.showSearch ?? merged.toolbar?.showSearch,
            showThumbnails: merged.appearance?.showThumbnails ?? merged.toolbar?.showThumbnails,
            showOutline: merged.appearance?.showOutline ?? merged.toolbar?.showOutline,
          }}
          page={page}
          totalPages={numPages}
          scale={scale}
          locale={merged.locale ?? 'zh'}
          locales={merged.locales}
          messages={merged.messages}
          onPageChange={(next) => scrollToPage(next)}
          onZoomIn={zoom.zoomIn}
          onZoomOut={zoom.zoomOut}
          onFitWidth={() =>
            zoom.fitWidth(
              containerRef.current?.clientWidth ?? 0,
              PAGE_WIDTH_PT,
              /*
               * ⚠️ **也传高度** -> 整页完整可见（下面不会有滚动条）
               *   （用户反馈："目前fitWidth的时候下面还会出现滚动条"）
               */
              containerRef.current?.clientHeight ?? 0,
              PAGE_HEIGHT_PT,
            )
          }
          onFitPage={() =>
            zoom.fitPage(
              containerRef.current?.clientWidth ?? 0,
              containerRef.current?.clientHeight ?? 0,
              PAGE_WIDTH_PT,
              PAGE_HEIGHT_PT,
            )
          }
          onToggleSearch={
            merged.features?.search === false ? undefined : () => setSearchOpen((v) => !v)
          }
          onToggleThumbnails={
            merged.features?.thumbnails === false || !renderThumbnail
              ? undefined
              : () => setSidebar((v) => (v === 'thumbnails' ? 'none' : 'thumbnails'))
          }
          onToggleOutline={
            merged.features?.outline === false || !getOutline
              ? undefined
              : () => setSidebar((v) => (v === 'outline' ? 'none' : 'outline'))
          }
          onPrint={
            merged.features?.print === false
              ? undefined
              : /*
                 * ⚠️ **"打印原 PDF" 模式**
                 *
                 * -> 传了 `documentUrl`  -> **用隐藏 iframe**  打印 PDF 文件
                 * -> -> **和 Chrome 原生一样**  -> **每页都完整**
                 * -> 没传  -> 退回 DOM 打印
                 */
                printMode === 'original' && documentUrl
                ? printOriginalPdf
                : printDocument
          }
          /*
           * ⚠️ **导出 / 下载**（用户需求）
           *
           * -> 包提供**按钮**  -> 宿主给**实现**
           * -> 不传  -> **按钮不渲染**
           */
          onDownloadPdf={onDownloadPdf}
          onExportAnnotatedPdf={onExportAnnotatedPdf}
          onExportHighlights={onExportHighlights}
          onExportAnnotations={onExportAnnotations}
          onExportAnnotationsMarkdown={onExportAnnotationsMarkdown}
          onExportAnnotatedPdfWithNotes={onExportAnnotatedPdfWithNotes}
          onExportNotesPdf={onExportNotesPdf}
          onClearHighlights={handleRequestClearHighlights}
          onImportHighlights={onImportHighlights}
          /*
           * ⚠️ **缩放比例可填写 + 上下限可配**（用户需求）。
           *
           * -> "是可以用户进行填写比例的"
           * -> "这个上限下限宿主也可以配置"
           * -> "包括是否用户可以填写 这个宿主也要可以进行配置"
           */
          scaleBounds={zoom.bounds}
          allowScaleInput={merged.allowScaleInput}
          onScaleChange={handleZoomChange}
          /*
           * ⚠️ **主题选择按钮**（用户需求：
           * "包在工具栏那里也可以加上一个按钮让用户进行选择"）。
           *
           * -> 宿主传了 `onThemeChange` -> 显示
           * -> 宿主关掉了 \`features.themePicker\` -> 不显示
           */
          theme={merged.theme}
          onThemeChange={merged.features?.themePicker === false ? undefined : onThemeChange}
          themeOptions={themeOptions}
          onToolbarHighlight={handleToolbarHighlight}
          highlightPalette={merged.highlightPalette}
          defaultHighlightColor={merged.defaultHighlightColor}
        />
      )}

      {children}

      {searchOpen ? (
        /* ⚠️ **懒加载**（`Suspense`）→ 不点搜索就不加载 */
        <Suspense fallback={null}>
          <SearchPanel
            search={searchEngine ?? null}
            onClose={handleSearchClose}
            onHitsChange={handleSearchHitsChange}
            onNavigate={handleSearchNavigate}
            locale={merged.locale ?? 'zh'}
            locales={merged.locales}
            messages={merged.messages}
          />
        </Suspense>
      ) : null}

      {/*
        主体区：侧栏（缩略图 / 目录）与滚动容器**并列**（flex）。
        并列而非绝对定位 → 侧栏不覆盖工具栏（工具栏按钮始终可点），
        也不影响页面流的居中计算。
      */}
      <div className="scpdf-body">
        {/*
          插槽 `panel`（方案 D）：宿主给了就**整个替换**内置侧栏。

          ⚠️ 替换后包**不再渲染**缩略图 / 目录面板
          → 宿主自己实现（可以用 `viewerRef` 拿页数、当前页）。
        */}
        {slots?.panel !== undefined ? (
          (slots.panel as React.ReactNode)
        ) : (
          <>
            {sidebar === 'thumbnails' && renderThumbnail ? (
              /* ⚠️ **懒加载**（`Suspense`）→ 不点缩略图就不加载 */
              <Suspense fallback={null}>
                <ThumbnailPanel
                  totalPages={numPages}
                  currentPage={page}
                  visiblePages={visiblePages}
                  pageSizes={pageSizesPt}
                  renderThumbnail={renderThumbnail}
                  onPageSelect={(target) => scrollToPage(target)}
                  locale={merged.locale ?? 'zh'}
                  locales={merged.locales}
                  messages={merged.messages}
                />
              </Suspense>
            ) : null}

            {sidebar === 'outline' && getOutline ? (
              /* ⚠️ **懒加载**（`Suspense`）→ 不点目录就不加载 */
              <Suspense fallback={null}>
                <OutlinePanel
                  outline={outline}
                  /*
                   * ⚠️ **宿主的同步映射优先** → 宿主的**异步映射**（包解析的）兜底
                   * → 都不给 → 目录项显示"解析中"，点了会记下意图（等映射好了自动跳）
                   */
                  /*
                   * ⚠️⚠️ **不能再用内联箭头函数**（审计发现的真 bug）。
                   *
                   * -> 之前是 `() => null` ❌
                   *   -> **每次渲染都是新函数** ❌
                   *   -> `OutlinePanel` 的 `useMemo(flattenOutline, [..., pageRefToNumber])` 依赖**永远变** ❌
                   *   -> 目录**每次渲染都重算** ❌
                   *   -> 而且**永远返回 null** -> **目录点了没反应** ❌
                   *
                   * -> 现在：用**稳定的** `resolveRefSync`
                   *   -> 宿主的 `pageRefToNumber` 优先
                   *   -> 否则用包自己解析出来的 `outlinePageMapper`
                   *   -> 都没有 -> 返回 null -> **给出可见提示**（不静默）
                   */
                  pageRefToNumber={resolveRefSync}
                  resolveToken={internalResolveToken + (outlineResolveToken ?? 0)}
                  currentPage={page}
                  onPageSelect={(target) => scrollToPage(target)}
                  locale={merged.locale ?? 'zh'}
                  locales={merged.locales}
                  messages={merged.messages}
                />
              </Suspense>
            ) : null}
          </>
        )}

        {/*
          滚动容器：section（自带 region 语义）+ tabIndex。
          键盘用户要能聚焦进来用方向键/PageUp/PageDown 翻页（无障碍要求）。
          biome 的 a11y 规则无法区分"可聚焦的滚动区域"与"普通 section"，
          这里是有意的语义选择（可聚焦的滚动 landmark），故豁免该规则。
        */}
        <section
          className="scpdf-container"
          ref={containerRef}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: 可聚焦的滚动区域（键盘翻页需要）
          tabIndex={0}
          aria-label={t('a11y.canvas')}
          /*
           * ⚠️ 链接 / 高亮的点击都走**事件委托**
           *（这两层都是 `pointer-events: none`，否则会挡住文字选择）。
           * 见 `handleContainerClick` / `handleHighlightContainerClick` 的说明。
           *
           * `onKeyDown` 满足 a11y 规则（有 click 就要有键盘等价操作）：
           * 链接元素自己已经处理了 Enter/Space，这里只需要不阻断冒泡。
           */
          onMouseLeave={(event) => {
            // ⚠️ **直接改 style** -> 不 setState -> 不会重渲染 -> 不会打断拖选
            event.currentTarget.style.cursor = '';
          }}
          onMouseMove={handleContainerMouseMove}
          /*
           * ⚠️ **记下 mousedown 的坐标** -> mouseup 时判断是不是拖选。
           *
           * -> 用来区分"拖选的结果"和"单击"（见 `wasDragRef` 的说明）。
           * -> 不用 `setState`（不重渲染 -> 不打断拖选）。
           */
          onMouseDownCapture={(event) => {
            /*
             * ⚠️ **这次 mousedown 有没有落在高亮上？**（见 `mousedownHitHighlightRef`）。
             *
             * -> 捕获阶段 -> 早于浮层的 `document` 级 `mousedown` 监听。
             * -> 用**坐标**判断（高亮层是 `pointer-events: none`，`event.target` 不会是它）。
             */
            mousedownHitHighlightRef.current = !!findHighlightAtPoint(event.clientX, event.clientY);
          }}
          onMouseDown={(event) => {
            dragStartPointRef.current = { x: event.clientX, y: event.clientY };
            wasDragRef.current = false;
          }}
          onMouseUp={(event) => {
            const start = dragStartPointRef.current;
            if (!start) {
              return;
            }
            const dx = event.clientX - start.x;
            const dy = event.clientY - start.y;
            wasDragRef.current = Math.hypot(dx, dy) > DRAG_THRESHOLD;
          }}
          /*
           * ⚠️⚠️ **捕获阶段就拦掉"来自浮层内部"的点击**（实测踩过的坑）。
           *
           * ### 问题
           *
           * -> 批注弹窗 / 便利贴面板在 **React 树里是 container 的后代**
           *    （DOM 上靠 `position: fixed` 浮着，但 React 的合成事件照样冒泡）
           * -> 容器上有**高亮的点击委托**（按鼠标坐标命中）
           * -> 用户在弹窗里打字 / 点工具栏按钮 -> 坐标正好落在**下面的高亮**上 ❌
           *    -> 高亮被误判成"被点击" -> **蓝色选中态** ❌
           *    -> 用户反馈："我在上面的批注上输入 但是下面的高亮也变成选中态了"
           *
           * ### 为什么用**捕获阶段**
           *
           * -> 冒泡阶段拦截的话，浮层内部的 `stopPropagation` 就够了
           *    但**万一将来新增的浮层忘了加** -> 又会漏 ❌
           * -> **捕获阶段**在浮层之前跑 -> **一网打尽**
           *    -> 浮层自己处理点击，不往上走
           */
          onClickCapture={(event) => {
            /*
             * ⚠️⚠️ **捕获阶段只"标记"，不能 `stopPropagation()`**（实测踩过的坑）。
             *
             * ### 为什么不能 stopPropagation
             *
             * -> 捕获阶段 `stopPropagation()` -> 事件**到不了它自己的 target** ❌
             *    -> 弹窗里的"新建批注 / 关闭 / 取消 / 保存"**全部点不动** ❌
             *    -> 用户反馈："新建批注这个按钮现在无法点击了"
             *
             * ### 正确做法
             *
             * -> 捕获阶段**只打一个标记**（不改事件流）
             * -> **冒泡阶段**的 `onClick` 看到标记 -> **自己跳过**高亮委托
             * -> 事件**照常到达按钮** -> 按钮正常响应
             */
            const target = event.target as HTMLElement | null;
            if (target?.closest?.('[data-scpdf-floating]')) {
              clickFromFloatingRef.current = true;
            }
          }}
          onClick={(event) => {
            /*
             * ⚠️⚠️ **点击来自浮层内部 → 跳过链接 / 高亮的委托**（实测踩过的坑）。
             *
             * -> 批注弹窗 / 便利贴面板在 React 树里是 container 的后代
             * -> 容器上有**高亮的点击委托**（按鼠标坐标命中）
             * -> 在浮层里点按钮 -> 坐标可能正好落在**下面的高亮**上 ❌
             *    -> 高亮被误激活 -> **蓝色选中态** ❌
             * -> 捕获阶段打的标记在这里用上 -> **只跳过委托**，**不拦事件**
             *    -> 按钮**照常响应**
             */
            if (clickFromFloatingRef.current) {
              clickFromFloatingRef.current = false;
              return;
            }

            /*
             * ⚠️⚠️ **链接要"先"处理**（实测踩过的坑）。
             *
             * ### 问题
             *
             * → 之前是高亮先处理 -> 点空白处时它调了 `event.stopPropagation()` ❌
             *   -> **链接的处理被挡住了** -> 点 PDF 里的链接**什么都不会发生** ❌
             *   （实测：点 `https://github.com/datamllab/AE2.git` -> 页码不变、URL 不变 ❌）
             *
             * ### 现在
             *
             * -> **先**处理链接：命中链接就 `stopPropagation()` -> 高亮不会被处理
             * -> **再**处理高亮
             */
            handleContainerClick(event);
            if (event.defaultPrevented) {
              return;
            }
            handleHighlightContainerClick(event);
          }}
          onKeyDown={(event) => {
            /*
             * ⚠️⚠️ **只在焦点真的在容器自身时**才阻止空格滚动页面。
             *
             * ### 之前（实测踩过的坑）
             *
             * ```js
             * if (event.key === ' ') event.preventDefault();
             * ```
             *
             * → 这个 `onKeyDown` 挂在 `<section class="scpdf-container">` 上
             * → **批注弹窗在 React 树里是 container 的后代**（DOM 上靠 `position: fixed` 弹出，
             *   但 **React 的合成事件照样冒泡**）
             * → 用户在富文本编辑器里按空格 → 冒泡到 container → `preventDefault()`
             * → 浏览器因此**不再派发 `beforeinput`**（实测：字母 "a" 会触发，空格**完全不触发**）
             * → **空格永远进不了文档** ❌
             *
             *   （实测：`keyboard.type("hello world")` -> 文档里只有 `helloworld`）
             *
             * ### 现在
             *
             * → 焦点在**输入类元素**里（编辑器 / 输入框 / contenteditable）
             *   -> **放行**，让空格正常输入
             * → 焦点在容器自身（用户只是用键盘翻页）-> 照旧阻止滚动
             */
            const target = event.target as HTMLElement | null;
            const inEditable =
              target?.isContentEditable ||
              (target ? /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) : false);
            if (inEditable) {
              return;
            }
            // 链接元素自己处理 Enter/Space；这里只阻止空格滚动页面
            if (event.key === ' ') {
              event.preventDefault();
            }
          }}
        >
          {!file ? (
            <div className="scpdf-state">
              <p className="scpdf-state__title">{t('empty.title')}</p>
              <p className="scpdf-state__hint">{t('empty.hint')}</p>
            </div>
          ) : null}

          {loading ? (
            <output className="scpdf-state">
              <p className="scpdf-state__title">{t('load.loading')}</p>
              {progress > 0 ? (
                <p className="scpdf-state__hint">
                  {t('load.progress', { percent: Math.round(progress * 100) })}
                </p>
              ) : null}
            </output>
          ) : null}

          {error ? (
            <div className="scpdf-state scpdf-state--error" role="alert">
              <p className="scpdf-state__title">{t('load.failed')}</p>
              {/*
               * ⚠️⚠️ **按错误码取文案**（用户需求：
               * "整体 title的语言不统一 需要内部设置两套语言"）。
               *
               * → 之前直接显示 `error.message` -> 那是**开发者用的中文** ❌
               *   （比如 "文档加载失败（HTTP 404）"）-> **不跟语言切换** ❌
               * -> 现在：**按 `error.code` 查内置文案**
               * -> 没有对应文案 -> 兜底到 `error.generic`
               * -> 原始 `message` 仍然保留在错误对象里 -> **宿主自己要用时还能拿到**
               */}
              <p className="scpdf-state__hint">
                {t((error.code ? `error.${error.code}` : 'error.generic') as keyof Messages)}
              </p>
              {/*
               * ⚠️ **只有"可重试"的错误才给重试按钮**（审计发现的 bug）。
               *
               * -> 之前**无条件**显示 -> "文件不是 PDF"也给"重试" ❌
               *   -> 用户点了还是同一个错 -> **白点一次** ❌
               * -> 现在：用 \`error.retryable\`
               *   -> 网络 / 超时 / HTTP 错误 -> **给重试**
               *   -> 文件坏了 / 密码错 -> **不给**（给别的出路）
               */}
              {error.retryable !== false ? (
                <button type="button" className="scpdf-btn" onClick={reload}>
                  {t('load.retry')}
                </button>
              ) : null}
            </div>
          ) : null}

          {/*
            **便利贴面板**（批注的编辑 / 查看 UI）。

            ⚠️ **位置在"页面中间偏右"**（用户明确要求）
            → 用户反馈："目前都没展示完整 在最右边被挡住了"
            → 之前贴在便签图标旁边（页面最右）→ 被裁掉 ❌

            ⚠️ **懒加载**（`Suspense`）→ 不打开批注就不加载这 1.5 kB
          */}
          {/*
            **toast**（antd 风格）。

            ⚠️ 宿主传了 `onToast` → **完全接管** → 包不渲染自己的
          */}
          {onToast ? null : (
            <Suspense fallback={null}>
              <Toast
                items={toastItems}
                onClose={(key) => {
                  toast.close(key);
                }}
                icons={merged.icons}
                locale={merged.locale ?? 'zh'}
                locales={merged.locales}
                messages={merged.messages}
              />
            </Suspense>
          )}

          {/*
            **写批注的富文本弹窗**（替代 `window.prompt`）。
            → 用户需求："写批注的时候不要用系统默认的alert，
              设计一个富文本弹窗来写批注"
          */}
          <Suspense fallback={null}>
            <AnnotationDialog
              open={pendingNote !== null}
              /*
               * ⚠️ **锚点**（选区的视口矩形）→ 弹窗贴着批注显示。
               * → 用户需求："这个富文本编辑框没有定位到批注旁边啊"
               */
              anchorRect={noteAnchor}
              onClose={() => {
                /*
                 * ⚠️⚠️ **用户点了 X 取消** -> **取消这次高亮**（用户要的）。
                 *
                 * -> 清掉"正在批注"的标志
                 * -> 清掉冻结的选区形状 -> **蓝色块消失**
                 *   （用户反馈："如果批注用户选择取消（点击x）就把这个高亮取消调"）
                 * -> 顺便把原生选区也收掉
                 */
                isPendingNoteRef.current = false;
                pendingNoteShapesRef.current = null;
                setSelectionShapes(new Map());
                clearNativeSelection();
                setPendingNote(null);
                setNoteAnchor(null);
              }}
              onSubmit={(html, plain) => {
                const note = pendingNote;
                // ⚠️ **批注结束** -> 恢复"选区变化会清自绘层"的行为
                isPendingNoteRef.current = false;
                pendingNoteShapesRef.current = null;
                setPendingNote(null);
                setNoteAnchor(null);
                if (!note) {
                  return;
                }
                /*
                 * ⚠️ **"写了批注之后用默认高亮"**（用户需求）。
                 *
                 * → 先建一条**高亮**（用当前选的颜色）→ 批注的锚点就是它
                 * → 便签图标落在高亮上
                 *
                 * ⚠️ **只调 `onHighlight`**（不要同时调 `onHighlightCreate`）
                 * → 两个都调 → 宿主保存两次（实测：点一次生成 3 条）
                 *
                 * ⚠️ **宿主可以返回"新建的高亮 id"** → 批注要挂在高亮上 → 必须用**同一个** id
                 */
                const returnedId = onHighlight?.({
                  ...note,
                  color: pickedColor ?? merged.defaultHighlightColor,
                });
                const highlightId =
                  typeof returnedId === 'string' && returnedId.length > 0
                    ? returnedId
                    : `note-hl-${Date.now()}`;

                // 批注内容（宿主存）
                const annotationId = `note-${highlightId}`;
                onAnnotationSave?.(annotationId, html, plain);
                // 新建 → 告诉宿主挂在哪个高亮上
                onAnnotationCreate?.(annotationId, html, plain, highlightId, note.text);
              }}
              toolbar={merged.annotationToolbar}
              palette={merged.annotationPalette}
              textPalette={merged.annotationTextPalette}
              icons={merged.icons}
              locale={merged.locale ?? 'zh'}
              locales={merged.locales}
              messages={merged.messages}
              editor={annotationEditor}
            />
          </Suspense>

          {/*
            **编辑批注的锚点弹窗**（用户需求：
            "富文本编辑完之后没有保存按钮啊 保存都保存不了
             而且 富文本点了编辑 怎么富文本编辑框还在文档最上面啊
             要出现在视野里啊 就点的旁边"）。

            -> 和"新建批注"**同一个组件** -> 行为一致
            -> 弹窗**贴在批注图标下面**（飞书评论气泡的感觉）
            -> 弹窗里**有「保存」「取消」**
          */}
          <Suspense fallback={null}>
            <AnnotationDialog
              open={editAnnotation !== null}
              /*
               * ⚠️ **锚点**（批注按钮的视口矩形）-> 弹窗贴着它显示
               */
              anchorRect={editAnnotation?.anchor ?? null}
              anchorVersion={editAnchorTick}
              initialContent={editAnnotation?.content ?? ''}
              title={t('annotation.edit')}
              onClose={() => {
                setEditAnnotation(null);
              }}
              onSubmit={(html, plain) => {
                const editing = editAnnotation;
                setEditAnnotation(null);
                if (!editing) {
                  return;
                }
                /*
                 * ⚠️ **保存**（用户需求："富文本编辑完之后没有保存按钮啊 保存都保存不了"）。
                 *
                 * -> `onAnnotationSave(id, html, plain)` -> 宿主更新这条批注
                 * -> 和"新建"走的是**同一个回调** -> 宿主的处理逻辑一致
                 */
                onAnnotationSave?.(editing.id, html, plain);
              }}
              toolbar={merged.annotationToolbar}
              palette={merged.annotationPalette}
              textPalette={merged.annotationTextPalette}
              icons={merged.icons}
              locale={merged.locale ?? 'zh'}
              locales={merged.locales}
              messages={merged.messages}
              editor={annotationEditor}
            />
          </Suspense>

          {activeAnnotation ? (
            <Suspense fallback={null}>
              <AnnotationPanel
                annotation={activeAnnotation}
                container={{ width: containerSize.width, height: containerSize.height }}
                anchorRect={activeAnnotationAnchor}
                /*
                 * ⚠️ **滚动容器的 ref**（视口坐标 -> 容器坐标）。
                 *
                 * -> 面板是 `position: absolute` -> 相对 `.scpdf-container`
                 * -> 不传 -> 面板**整体偏移** -> "出现在 PDF 的最上方" ❌
                 */
                containerRef={containerRef}
                onChange={onAnnotationChange}
                onSubmit={onAnnotationSave}
                onDelete={onAnnotationDelete ? handleAnnotationDelete : undefined}
                onClose={handleAnnotationClose}
                toolbar={merged.annotationToolbar}
                palette={merged.annotationPalette}
                textPalette={merged.annotationTextPalette}
                icons={merged.icons}
                locale={merged.locale ?? 'zh'}
                locales={merged.locales}
                messages={merged.messages}
                editor={annotationEditor}
              />
            </Suspense>
          ) : null}

          {/*
          页面区高度 = 最后一项页顶边（即文档总高）。
          末项已含顶部留白 + 每页高度 + 间距 → 直接用作总高即可。
        */}
          <div className="scpdf-pages" style={{ height: pageTops.at(-1) ?? 0 }}>
            {pageSizes.map((size, index) => {
              const pageNumber = index + 1;
              const isVisible = pagesToRender.has(pageNumber);

              return (
                <div
                  key={pageNumber}
                  data-page-number={pageNumber}
                  className="scpdf-page"
                  ref={(element) => {
                    if (element) {
                      pageElementsRef.current.set(pageNumber, element);
                    } else {
                      pageElementsRef.current.delete(pageNumber);
                    }
                  }}
                  style={{
                    width: size.width,
                    height: size.height,
                    // 绝对定位 + top：页面按页顶边数组摆放（滚动定位靠它）
                    top: pageTops[index] ?? 0,
                  }}
                >
                  {printing || isVisible || textLayerPages.has(pageNumber) ? (
                    <Page
                      pageNumber={pageNumber}
                      page={pageProxies.get(pageNumber) ?? null}
                      scale={scale}
                      size={size}
                      pageSizePt={pageSizesPt[index]}
                      renderCanvas={printing || isVisible}
                      annotations={annotations.get(pageNumber) ?? null}
                      searchRects={searchRectsByPage.get(pageNumber)}
                      activeSearchRectIndex={activeSearchIndexOnPage(pageNumber)}
                      highlights={effectiveHighlights}
                      activeHighlightId={activeHighlightId}
                      palette={merged.highlightPalette}
                      stickyNotes={stickyNotes}
                      onAnnotationClick={handlePageAnnotationClick}
                      onAnnotationEdit={handlePageAnnotationEdit}
                      onAnnotationExpand={handlePageAnnotationExpand}
                      locale={merged.locale ?? 'zh'}
                      locales={merged.locales}
                      messages={merged.messages}
                      selectionShape={selectionShapes.get(pageNumber)}
                      onHighlightClick={handleHighlightClick}
                      onExternalLink={onExternalLink}
                      onInternalLink={onInternalLink}
                      onTextItems={handleTextItems}
                      indexItemTexts={searchIndexItemTexts.get(pageNumber)}
                      ariaLabel={t('a11y.page', { page: pageNumber })}
                      onRenderError={handlePageRenderError}
                    />
                  ) : null}

                  {/*
                    插槽 `pageOverlay`（方案 D）：盖在页上的任意内容。

                    ⚠️ **每页都渲染一次** → 宿主可以在里面做"页内批注 / 印章"之类。
                    → 传函数则按页号调用（能拿到当前页）。
                  */}
                  {slots?.pageOverlay !== undefined
                    ? typeof slots.pageOverlay === 'function'
                      ? (slots.pageOverlay as (pageNumber: number) => React.ReactNode)(pageNumber)
                      : (slots.pageOverlay as React.ReactNode)
                    : null}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/*
        选区浮层（选中文字后出现的小工具条）。

        ⚠️ 用 `createPortal` 挂到 `document.body`：
        浮层是 `position: fixed` → 不受任何祖先的 transform/overflow 影响。
      */}
      <SelectionPopover
        locale={merged.locale ?? 'zh'}
        locales={merged.locales}
        messages={merged.messages}
        icons={merged.icons}
        open={popoverOpen}
        selectionRect={popoverAnchor}
        containerRect={popoverContainerRect}
        anchorVersion={anchorVersion}
        actions={popoverActions}
        onAction={handlePopoverAction}
        onClose={handlePopoverClose}
        onDismiss={handlePopoverDismiss}
        highlightPalette={merged.highlightPalette}
        onPickColor={handlePickHighlightColor}
        currentHighlightColor={pickedColor}
      />

      {/*
        **高亮块操作条**（点了高亮之后出现）。

        ⚠️ **复用选区浮层的样式**（用户要求"复用选区浮层样式，只换锚点"）
        → 同一个 `SelectionPopover` 组件，只是：
        - 锚点用 `anchorRect`（高亮块的视口矩形）→ 不读浏览器选区
        - 动作是"高亮动作"（换色 / 复制 / 删除 / 更多）
      */}
      <SelectionPopover
        locale={merged.locale ?? 'zh'}
        locales={merged.locales}
        messages={merged.messages}
        icons={merged.icons}
        open={highlightPopover !== null}
        selectionRect={null}
        anchorRect={highlightPopover?.rect ?? null}
        containerRect={popoverContainerRect}
        actions={highlightPopoverActions}
        onAction={handleHighlightPopoverAction}
        onClose={handleHighlightPopoverClose}
        /*
         * ⚠️ **这次"点外面"是我处理的 → 别关**（见 `mousedownHitHighlightRef`）。
         *
         * -> 点**另一条高亮**时 -> 旧浮层的"点外面"定时器会把刚打开的新浮层关掉 ❌
         * -> 这里告诉浮层"这次点击我接管了" -> 不关。
         */
        shouldIgnoreOutsideClose={() => mousedownHitHighlightRef.current}
        highlightPalette={merged.highlightPalette}
        onPickColor={handleHighlightColorPick}
        currentHighlightColor={highlightPopover?.color ?? null}
      />

      {/* 加密文档密码框（宿主没接管时） */}
      {showPasswordDialog && !onRequestPassword ? (
        <PasswordDialog
          open={passwordOpen}
          wrongPassword={passwordWrong}
          onSubmit={(value) => {
            setPasswordOpen(false);
            // 用新密码重新加载
            setCurrentPassword(value);
            reload();
          }}
          onCancel={() => {
            setPasswordOpen(false);
          }}
          locale={merged.locale ?? 'zh'}
          locales={merged.locales}
          messages={merged.messages}
        />
      ) : null}

      {/*
       * **"清除全部高亮"的确认框**。
       *
       * ⚠️ **只有宿主传了 `onClearHighlights` 才弹**
       * -> 没传的话工具栏**不渲染**那个按钮 -> 也就无从点起
       */}
      {onClearHighlights ? (
        <ConfirmDialog
          open={clearHighlightsOpen}
          title={t('clearHighlights.title')}
          message={t('clearHighlights.message')}
          confirmText={t('clearHighlights.confirm')}
          danger
          onConfirm={handleConfirmClearHighlights}
          onCancel={() => {
            setClearHighlightsOpen(false);
          }}
          locale={merged.locale ?? 'zh'}
          locales={merged.locales}
          messages={merged.messages}
        />
      ) : null}
    </div>
  );
}

/** 页间距（px） */
const PAGE_GAP = 16;

/** 页面区上下留白（px）—— 必须与 CSS 的 .scpdf-pages margin 一致 */
const PAGES_MARGIN = 16;

/** 默认页宽（pt，A4） */
const PAGE_WIDTH_PT = 595;

/** 默认页高（pt，A4） */
const PAGE_HEIGHT_PT = 842;

/**
 * **滚到高亮时，目标距离视口顶部的余量**（px）。
 *
 * ⚠️ **和搜索命中跳转保持一致**（`scrollToSearchHit` 用的也是 100）
 * -> 跳过去的目标**落在视口上部**，而不是紧贴顶边
 * -> 上方留出上下文，读者一眼能看到"这是哪一段的前文"。
 */
const HIGHLIGHT_SCROLL_MARGIN = 100;

/**
 * **取当前选区里最后一个【与视口相交】的矩形**（视口坐标）。
 *
 * ⚠️ **跨页选区必须用它，不能用 `getBoundingClientRect()`**：
 * -> 跨页时并集包围盒横跨两页（实测 top=808, bottom=1830，视口只有 900 高）
 * -> 弹窗/浮层贴着一个屏幕外的巨型矩形 -> **位置跑偏** ❌
 * -> 取"最后一个可见的" -> 锚点在用户手指松开的地方 ✅
 *
 * ⚠️ **一个都不可见时返回 `null`** -> 交给调用方决定（浮层走吸附模式）。
 *
 * @returns 矩形；没有可见选区时返回 null
 */
function lastVisibleSelectionRect(): {
  left: number;
  top: number;
  right: number;
  bottom: number;
} | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
    return null;
  }
  const range = selection.getRangeAt(0);
  /*
   * ⚠️ **防一手**（审核补测发现的健壮性问题）
   * -> `Range.getClientRects` 在某些环境里**不存在** ❌
   */
  if (typeof range.getClientRects !== 'function') {
    return null;
  }
  const rects = Array.from(range.getClientRects());
  const viewportBottom = window.innerHeight;
  for (let i = rects.length - 1; i >= 0; i -= 1) {
    const r = rects[i];
    if (r && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < viewportBottom) {
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
  }
  return null;
}
