/*
 * @Author: hidari
 * @Date: 2026-10-29 16:49:56
 * @LastEditors: hidari
 * @LastEditTime: 2026-10-30 14:38:03
 * Copyright (c) 2026 by hidari, All Rights Reserved.
 */
/**
 * @scholar-space/pdf-viewer —— 主入口
 *
 * 导出的东西分两类：
 * - 组件与 hooks（React 层）
 * - 公共类型（core 层，零 React）
 *
 * 零 React 的用法（Node / Worker / SSR）：
 *   import type { SelectionData } from '@scholar-space/pdf-viewer/core';
 */

export * from './components';
/* ---------- 批注（小便签 + 分组） ---------- */
export type {
  Annotation,
  AnnotationAnchor,
  AnnotationGroup,
} from './core/annotation/annotation-groups';
export {
  ANNOTATION_GROUP_TOLERANCE,
  groupAnnotations,
  horizontalGap,
  isSameRow,
  unionAnchor,
  verticalOverlap,
} from './core/annotation/annotation-groups';
export type { AnnotationRecord } from './core/annotation/sticky-note';
export {
  STICKY_NOTE_OFFSET,
  STICKY_NOTE_SIZE,
  stickyNotePosition,
} from './core/annotation/sticky-note';
/* ---------- 统一配置（"万物可配置"） ---------- */
export type { Features, PdfViewerConfig } from './core/config';
export { mergeConfig, resolveConfigValue } from './core/config';
export {
  /**
   * **包内置的批注色板**（高亮底色 + 文字颜色）。
   *
   * -> 宿主直接用 `AnnotationDialog` 而不传色板时 -> 用这一份
   * -> 传了就覆盖
   */
  BUILTIN_ANNOTATION_PALETTE,
  BUILTIN_ANNOTATION_TEXT_PALETTE,
  /**
   * **包内置的高亮色板**（宿主不传也能用）。
   *
   * -> 用户需求："高亮色…是包需要内置的 但是有接口宿主可以配置"
   */
  BUILTIN_HIGHLIGHT_PALETTE,
  /**
   * **包内置的扩展语言表**（ja / fr）。
   *
   * -> 宿主不用再写一整套文案表
   */
  BUILTIN_LOCALES,
  /**
   * **按浏览器语言推断默认语言**。
   */
  detectDefaultLocale,
  /**
   * **合并语言表**（宿主覆盖内置）。
   */
  mergeLocales,
} from './core/config/builtin-defaults';
/* ---------- 下载（纯 DOM，无网络依赖） ---------- */
export { downloadFile } from './core/document/download';
export type { PdfJsResourcePaths } from './core/document/pdfjs-resources';
export { resolvePdfJsResourcePaths } from './core/document/pdfjs-resources';
/* ---------- 富文本（零依赖，工具栏宿主可配） ---------- */
export type {
  RichTextCommand,
  RichTextPalette,
  RichTextToolbarItem,
} from './core/editor/rich-text';
export {
  defaultRichTextToolbar,
  execRichTextCommand,
  richTextToPlain,
  sanitizeRichText,
} from './core/editor/rich-text';
export type { PdfViewerError, PdfViewerErrorCode } from './core/errors';
export { isRetryable, pdfViewerError } from './core/errors';
/*
 * ---------- 导出批注（标注）----------
 *
 * ⚠️ **批注 → PDF 的 `/Subtype /Text` 便签**
 * → Acrobat / WPS / Chrome 打开 → 黄色便签图标 → 点开有内容
 */
export type { PdfTextAnnot } from './core/export/export-annotation';
export {
  annotationsToPdfTextAnnots,
  noteIconRect,
  PDF_NOTE_ICON_SIZE,
} from './core/export/export-annotation';
/*
 * ---------- 导出批注为 Markdown ----------
 *
 * → 纯文本 → 贴到笔记软件（Obsidian / Notion ）
 */
export type { ExportMarkdownOptions } from './core/export/export-markdown';
export { annotationToText, exportMarkdown, htmlToMarkdown } from './core/export/export-markdown';
export type {
  ExportAnnotationLike,
  ExportHighlightedPdfOptions,
  ExportHighlightLike,
  PageSizePt,
} from './core/export/export-pdf';
/*
 * ---------- 导出带高亮的 PDF ----------
 *
 * ⚠️ **pdf-lib 是"可选依赖"**（optional peerDependency）
 * → 不用导出的宿主：不用装（那段代码不会被打包进去）
 * → 用导出的宿主：`npm i pdf-lib`
 */
export { colorToRgb, exportHighlightedPdf } from './core/export/export-pdf';
export type { PdfAnnot, PdfBbox } from './core/highlight/annotations';
export {
  highlightsToPdfAnnots,
  highlightToPdfAnnots,
} from './core/highlight/annotations';
export type { HighlightDoc } from './core/highlight/serialize';
/*
 * ---------- 高亮的序列化 / PDF 批注（宿主侧的高层工具） ----------
 *
 * ⚠️ **包只给"格式 + 纯函数"，不碰存储** →
 *    宿主自己决定存哪（localStorage / IndexedDB / 接口）→ **换后端不用改包**。
 */
export {
  exportHighlights,
  HIGHLIGHT_DOC_VERSION,
  importHighlights,
  parseHighlightDoc,
  stringifyHighlightDoc,
} from './core/highlight/serialize';
/* ---------- 图标（内置图标集，宿主可覆盖） ---------- */
export type {
  IconCircle,
  IconLine,
  IconName,
  IconPolyline,
  IconRect,
  IconShape,
} from './core/icons/icons';
/*
 * ⚠️ **几何数据不在主入口导出**（实测踩过的坑：体积超预算）。
 *
 * → 45 个图标的几何数据约 5 kB（brotli 后）
 * → 静态导出 → 主入口 27 kB → 超了 25 kB 的预算 ❌
 * → 改成**独立入口**：import { getIconShape } from '@scholar-space/pdf-viewer/icons'
 * → 主入口只在**真正渲染内置图标时**动态加载
 */
export type { OutlineItemLike } from './core/outline/outline';
export type { PaperSize, PrintMargin } from './core/print';
/* ---------- 打印 ---------- */
export {
  computePrintPageSize,
  computePrintScale,
  computePrintScaleForRender,
  DEFAULT_PRINT_MARGIN,
  MM_TO_PX,
  PAPER_SIZES,
} from './core/print';
export type {
  SearchHit,
  SearchOptions,
  TextPageLike,
} from './core/search/search';
export { PdfSearch } from './core/search/search';
/* ---------- 选区动作（宿主可配置） ----------*/
export type {
  SelectionAction,
  SelectionActionContext,
  SelectionActionIcon,
} from './core/selection/actions';
export { BUILTIN_ACTION_KEYS, mergeSelectionActions } from './core/selection/actions';
export type {
  PdfViewerAppearance,
  PdfViewerChrome,
  PdfViewerDensity,
  PdfViewerSlots,
  PdfViewerTheme,
} from './core/theme';
/* ---------- 主题与外观 ---------- */
export {
  appearanceStyles,
  THEME_LABELS,
  THEME_LABELS_I18N,
  THEMES,
  themeClasses,
  themeLabel,
} from './core/theme';
export type * from './core/types';
export * from './hooks';
/* ---------- i18n（宿主可通过 JSON 添加语言） ---------- */
export type {
  BuiltinLocale,
  Locale,
  LocaleMessages,
  LocaleTable,
  MessageKey,
  Messages,
} from './i18n/messages';
export {
  buildLocaleTable,
  EN_MESSAGES,
  isLocaleSupported,
  MESSAGES,
  resolveMessage,
  ZH_MESSAGES,
} from './i18n/messages';

/**
 * **包的版本号**。
 *
 * ⚠️ **构建时注入**（见 `scripts/build.mjs`）：`__SCPDF_VERSION__` 被替换成
 * `'0.3.0'` 这样的**字符串字面量** -> 产物里没有额外的运行时开销。
 *
 * ⚠️ **为什么版本号不能写死**：
 * - 之前写死成 `'0.1.0'` -> 发了 0.2.0 / 0.3.0 都**忘了改** ❌
 * - 宿主拿它做版本判断 / 打点 -> 拿到的是**错的**版本
 *
 * ⚠️ **为什么不用 `import pkg from '../package.json'`**：
 * - 那会把整个 package.json **打进产物**（多几 kB）
 * - 而且 tsup 的 dts 构建会因为 JSON 导入出各种问题
 *
 * ⚠️ **`typeof` 判断是为了【源码直跑】的场合**：
 * - 单测直接 `import '../src/index'`（不走构建）-> `__SCPDF_VERSION__` 未定义
 * - -> `typeof` 不会**抛 ReferenceError** -> 退回 `'0.0.0-dev'`
 * - -> 构建后的产物里走的是第一个分支 -> 拿到真实版本号
 *
 * ⚠️ **为什么要拆成两个常量**：
 * - 压缩后 `typeof x === 'string' ? x : y` 会变成 `true ? "0.3.1" : "0.0.0-dev"`
 * - 产物里就**认不出**哪个是版本号了 -> 测试没法断言
 * - -> 拆开之后产物里是 `var VERSION = "0.3.1"` -> 一眼能认出来 ✅
 */
const __SCPDF_VERSION_FALLBACK__ = '0.0.0-dev';

export const VERSION =
  typeof __SCPDF_VERSION__ === 'string' ? __SCPDF_VERSION__ : __SCPDF_VERSION_FALLBACK__;
