/**
 * Toolbar —— 内置工具栏（零 UI 库依赖）。
 *
 * 设计要点：
 * - **slots**：宿主可以在左右塞任意内容（历史文档、分享按钮…），
 *   不需要包提供这些业务入口（v2 边界：业务 UI 在宿主）
 * - 每一块都能单独关闭（`features` / `toolbar` 配置）
 * - 无障碍：所有按钮有 aria-label，键盘可达
 */

import type { ReactNode } from 'react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HighlightPalette } from '../core/highlight/palette';
import type { PdfViewerTheme, ToolbarConfig } from '../core/theme';
import { useToolbarCompact } from '../hooks/useToolbarCompact';
import type { Locale, LocaleTable, Messages } from '../i18n/messages';
import { resolveMessage } from '../i18n/messages';
import type { IconName } from './Icon';
import { Icon } from './Icon';
import { ScaleInput } from './ScaleInput';
import { ThemePicker } from './ThemePicker';
import type { ToolbarExportMenuItem } from './ToolbarExportMenu';
import { ToolbarExportMenu } from './ToolbarExportMenu';
import { ToolbarHighlightButton } from './ToolbarHighlightButton';
import type { ToolbarOverflowMenuItem } from './ToolbarOverflowMenu';

/*
 * ⚠️ **「更多」下拉（懒加载）**。
 *
 * -> 它**只有窄屏时**才用得上（宽屏不渲染）
 * -> 静态 import -> 每个宿主都要背这几百字节 ❌
 * -> 懒加载 -> **宽屏时根本不加载**
 *
 * ⚠️ 类型用 `import type` 静态导入（不产生运行时代码）-> 只有组件本身是动态的。
 */
const ToolbarOverflowMenu = lazy(() =>
  import('./ToolbarOverflowMenu').then((mod) => ({ default: mod.ToolbarOverflowMenu })),
);

/**
 * **工具栏配置**。
 *
 * ⚠️ **定义在 `core/theme`**（审计修复）：
 * -> `core/config` 要引用它 -> core **不能反向依赖 components** ❌
 * -> 现在住在 core -> **两边共用同一份**
 *
 * -> 这里**重新导出**，保持对外 API 不变
 */
export type { ToolbarConfig } from '../core/theme';

/** Toolbar 参数 */
export interface ToolbarProps {
  /** 工具栏配置（对应 PdfViewer 的 toolbar prop） */
  toolbar?: ToolbarConfig;
  /** 当前页 */
  page: number;
  /** 总页数 */
  totalPages: number;
  /** 当前缩放 */
  scale: number;
  /** 语言 */
  locale: Locale;
  /** 文案覆盖 */
  messages?: Parameters<typeof resolveMessage>[2];
  /**
   * **宿主注册的语言表**（可添加任意语言）。
   *
   * → 内置 zh / en；宿主用这个加别的语言
   */
  locales?: LocaleTable;
  /** 翻页 */
  onPageChange: (page: number) => void;
  /** 缩放 */
  onZoomIn: () => void;
  onZoomOut: () => void;
  /** 直接设置缩放（用户填写比例） */
  onScaleChange?: (scale: number) => void;
  /**
   * **缩放上下限**（宿主可配）。
   *
   * -> 不传 -> 20% ~ 250%
   */
  scaleBounds?: { min: number; max: number };
  /**
   * **允许用户填写缩放比例**。
   *
   * -> `false` -> 只读（只有 +/- 按钮）
   */
  allowScaleInput?: boolean;
  onFitWidth: () => void;
  onFitPage: () => void;
  /** 打开搜索 */
  onToggleSearch?: () => void;
  /** 打开缩略图 */
  onToggleThumbnails?: () => void;
  /** 打开目录 */
  onToggleOutline?: () => void;
  /** 打印 */
  onPrint?: () => void;
  /**
   * **下载原 PDF**  （用户需求："包需要内置 PDF 下载"）
   *
   * -> 不传 -> 不渲染
   */
  onDownloadPdf?: () => void;
  /**
   * **导出带高亮的 PDF**  （用户需求："包需要内置导出带高亮的 PDF"）
   *
   * -> 不传 -> 不渲染
   */
  onExportAnnotatedPdf?: () => void;
  /**
   * **导出高亮 JSON**  （用户需求："包需要内置导出高亮"）
   *
   * -> 不传 -> 不渲染
   */
  onExportHighlights?: () => void;
  /**
   * **导出批注（便签）JSON**（用户需求："加三个按钮 导出带标注的pdf 导出标注
   * 导出带标注和高亮的pdf"）。
   *
   * -> 高亮和批注**一起**导出 -> 一个文件
   * -> 不传 -> 不渲染
   */
  onExportAnnotations?: () => void;
  /**
   * **导出批注（便签）为 Markdown**。
   *
   * -> 纯文本 -> 贴到笔记软件 / 邮件里
   * -> 不传 -> 不渲染
   */
  onExportAnnotationsMarkdown?: () => void;
  /**
   * **导出带批注和高亮的 PDF**（和 `onExportAnnotatedPdf` 的区别 ）：
   *
   * -> `onExportAnnotatedPdf` = **只有高亮**
   * -> `onExportAnnotatedPdfWithNotes` = **高亮 + 批注**
   * -> 不传 -> 不渲染
   */
  onExportAnnotatedPdfWithNotes?: () => void;
  /**
   * **导出带批注的 PDF**（只有批注 ）。
   *
   * -> 不传 -> 不渲染
   */
  onExportNotesPdf?: () => void;
  /**
   * **当前主题**（受控）。
   *
   * -> 配合 \`onThemeChange\` -> 工具栏显示主题选择按钮
   */
  theme?: PdfViewerTheme;
  /**
   * **切换主题**（宿主改 \`theme\` prop）。
   *
   * ⚠️ **不传就不渲染主题按钮**
   * -> 宿主自己已经有主题切换 UI -> 不要重复
   */
  onThemeChange?: (theme: PdfViewerTheme) => void;
  /**
   * **清除全部高亮**（用户需求："包也内置一个清除高亮按钮吧"）。
   *
   * -> 高亮数据在**宿主手里** -> 包只给按钮
   * -> 不传 -> **不渲染** （和 `onHighlightRemove` 一个思路 ）
   */
  onClearHighlights?: () => void;
  /**
   * **导入高亮**（用户反馈："导入高亮的icon重新设计一个能看得出是导入高亮的"）。
   *
   * -> 高亮数据在**宿主手里** -> 包只给按钮
   * -> 不传 -> **不渲染**
   */
  onImportHighlights?: () => void;
  /**
   * **点工具栏的"高亮"按钮**（用户需求：
   * "包工具栏的高亮也需要加个下拉箭头 可以选择颜色
   *  如果没有选就是默认的高亮色"）。
   *
   * -> ⚠️ **不传 -> 不渲染**  （用户确认："默认隐藏吧"）
   * -> 宿主自己已经有"加高亮"按钮 -> 不重复
   *
   * @param color 语义 key（宿主用 key 存"用户选的颜色"）
   */
  onToolbarHighlight?: (color: string) => void;
  /** 高亮色板（工具栏的按钮用） */
  highlightPalette?: HighlightPalette;
  /** **默认色**的 key（没选过颜色时用） */
  defaultHighlightColor?: string;
  /**
   * **可选的主题列表**（宿主可自定义）。
   *
   * -> 不传 -> 用**内置的全部 7 个**
   */
  themeOptions?: readonly PdfViewerTheme[];
  /**
   * **图标覆盖**（宿主 → 包）。
   *
   * ⚠️ 宿主可以用自己的图标体系（`lucide-react` 等）覆盖内置图标 → 风格统一
   */
  icons?: Partial<Record<IconName, ReactNode>>;
}

/**
 * 内置工具栏。
 *
 * @param props 参数
 */
export function Toolbar(props: ToolbarProps) {
  const {
    toolbar = {},
    page,
    totalPages,
    scale,
    locale,
    messages,
    locales,
    onPageChange,
    onZoomIn,
    onZoomOut,
    onScaleChange,
    scaleBounds,
    allowScaleInput,
    onFitWidth,
    onFitPage,
    onToggleSearch,
    onToggleThumbnails,
    onToggleOutline,
    onPrint,
    onDownloadPdf,
    onExportAnnotatedPdf,
    onExportHighlights,
    onExportAnnotations,
    onExportAnnotationsMarkdown,
    onExportAnnotatedPdfWithNotes,
    onExportNotesPdf,
    onClearHighlights,
    onImportHighlights,
    theme,
    onThemeChange,
    themeOptions,
    onToolbarHighlight,
    highlightPalette,
    defaultHighlightColor,
    icons,
  } = props;

  /**
   * 文案解析（key → 文案）。
   *
   * ⚠️ **必须用 `useCallback`**
   * -> 否则**每次渲染都是新函数**
   * -> 放进 `useMemo` 的依赖里 -> **每次都重算** -> 菜单项白白重建
   */
  const t = useCallback(
    (key: keyof Messages, vars?: Record<string, string | number>) =>
      resolveMessage(locale, key, messages, vars, locales),
    [locale, messages, locales],
  );

  /*
   * ⚠️ **显示开关的语义**（和选区浮层的动作开关一致 ）：
   *
   * | 值 | 行为 |
   * |---|---|
   * | `undefined` | 保持原行为（传了回调就显示） |
   * | `true` | 强制显示 |
   * | `false` | 强制隐藏（哪怕回调在） |
   *
   * -> 之前打印/下载/导出/高亮**只有"传回调才显示"** ❌
   *    -> 宿主传了回调又不想显示按钮 -> **做不到** ❌
   *    -> 有些场景回调要留着（业务逻辑）但按钮先藏着
   */
  const showPageNav = toolbar.showPageNav !== false;
  const showZoom = toolbar.showZoom !== false;
  const showSearch = toolbar.showSearch !== false;
  const showThumbnails = toolbar.showThumbnails !== false;
  const showOutline = toolbar.showOutline !== false;
  const showPrint = toolbar.showPrint !== false;
  const showDownloadPdf = toolbar.showDownloadPdf !== false;
  const showExportAnnotatedPdf = toolbar.showExportAnnotatedPdf !== false;
  const showExportHighlights = toolbar.showExportHighlights !== false;
  const showHighlight = toolbar.showHighlight !== false;
  const showClearHighlights = toolbar.showClearHighlights !== false;
  const showImportHighlights = toolbar.showImportHighlights !== false;
  const showTheme = toolbar.showTheme !== false;

  /**
   * ⚠️ **导出菜单的项**（用户需求 ）。
   *
   * -> 只放**宿主真的接了**的 -> 不接就不出现
   * -> **顺序 = 菜单里的顺序** -> 第一个也是**主按钮**的动作
   */
  const exportMenuItems = useMemo<ToolbarExportMenuItem[]>(() => {
    const list: ToolbarExportMenuItem[] = [];

    if (showExportAnnotatedPdf && onExportAnnotatedPdf) {
      list.push({
        key: 'annotated-pdf',
        icon: 'exportAnnotated',
        label: t('export.annotatedPdf'),
        onClick: onExportAnnotatedPdf,
      });
    }

    if (showExportHighlights && onExportHighlights) {
      list.push({
        key: 'highlights-json',
        icon: 'exportJson',
        label: t('export.highlightsJson'),
        onClick: onExportHighlights,
      });
    }

    /*
     * ⚠️ **带标注的三个**
     *
     * -> 导出带标注的 PDF
     * -> 导出标注（JSON ）
     * -> 导出带标注和高亮的 PDF
     * -> 导出标注为 Markdown
     */
    if (onExportNotesPdf) {
      list.push({
        key: 'notes-pdf',
        icon: 'stickyNote',
        label: t('export.notesPdf'),
        onClick: onExportNotesPdf,
      });
    }

    if (onExportAnnotations) {
      list.push({
        key: 'annotations-json',
        icon: 'comment',
        label: t('export.annotationsJson'),
        onClick: onExportAnnotations,
      });
    }

    if (onExportAnnotatedPdfWithNotes) {
      list.push({
        key: 'annotated-pdf-with-notes',
        icon: 'exportPdf',
        label: t('export.annotatedPdfWithNotes'),
        onClick: onExportAnnotatedPdfWithNotes,
      });
    }

    if (onExportAnnotationsMarkdown) {
      list.push({
        key: 'annotations-markdown',
        icon: 'fileText',
        label: t('export.annotationsMarkdown'),
        onClick: onExportAnnotationsMarkdown,
      });
    }

    return list;
  }, [
    showExportAnnotatedPdf,
    onExportAnnotatedPdf,
    showExportHighlights,
    onExportHighlights,
    onExportNotesPdf,
    onExportAnnotations,
    onExportAnnotatedPdfWithNotes,
    onExportAnnotationsMarkdown,
    t,
  ]);

  /** 页码输入框的草稿值（用户正在输入的内容） */
  const [draftPage, setDraftPage] = useState(String(page));

  /*
   * ⚠️ **窄屏时把右组的按钮折叠进「更多」**（用户反馈："页面很窄的时候
   * 包内置工具栏现在有点丑 是滚动的 有没有别的方案呢 比如说窄的时候
   * 分组变成下拉框之类的"）。
   *
   * -> 窄屏时右组最多 **9 个按钮** -> 放不下 -> 原来是**横向滚动**
   *    -> 滚动条占空间、按钮藏在右边看不见、很难滚 ❌
   * -> 折叠进一个「⋯」-> **不再需要横向滚动**。
   *
   * ⚠️ **用 `ResizeObserver` 量工具栏自己的宽度**（不是 media query）：
   * -> 宿主把阅读器放进**侧栏**时，视口很宽但工具栏很窄 -> media query 判不出来。
   */
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const compact = useToolbarCompact({ ref: toolbarRef });

  // 外部页码变化时同步草稿（翻页后输入框要跟着更新）
  useEffect(() => {
    setDraftPage(String(page));
  }, [page]);

  /**
   * ⚠️ **窄屏时被折叠进「更多」的按钮**。
   *
   * ### 保留在外面（不折叠）
   *
   * -> **缩小 / 缩放值 / 放大** —— 缩放是**天天用**的
   * -> 折叠掉的话，用户每调一次缩放都要点两下 -> 很难用。
   *
   * ### 折叠进去
   *
   * -> 适配宽度 / 适配整页 / 打印 / 导出 / 导入高亮 / 清除高亮 / 主题
   * -> 都是**偶尔用**的 -> 收进下拉不碍事。
   */
  const overflowItems = useMemo<ToolbarOverflowMenuItem[]>(() => {
    const list: ToolbarOverflowMenuItem[] = [];

    if (showZoom && onFitWidth) {
      list.push({
        key: 'fit-width',
        icon: 'fitWidth',
        label: t('zoom.fitWidth'),
        onClick: onFitWidth,
      });
    }

    if (showZoom && onFitPage) {
      list.push({
        key: 'fit-page',
        icon: 'fitPage',
        label: t('zoom.fitPage'),
        onClick: onFitPage,
      });
    }

    if (showPrint && onPrint) {
      list.push({
        key: 'print',
        icon: 'print',
        label: t('print.title'),
        onClick: onPrint,
      });
    }

    if (showDownloadPdf && onDownloadPdf) {
      list.push({
        key: 'download-pdf',
        icon: 'importJson',
        label: t('export.downloadPdf'),
        onClick: onDownloadPdf,
      });
    }

    if (showImportHighlights && onImportHighlights) {
      list.push({
        key: 'import-highlights',
        icon: 'importHighlight',
        label: t('export.importHighlights'),
        onClick: onImportHighlights,
      });
    }

    if (showClearHighlights && onClearHighlights) {
      list.push({
        key: 'clear-highlights',
        icon: 'eraser',
        label: t('export.clearHighlights'),
        onClick: onClearHighlights,
      });
    }

    /*
     * ⚠️ **导出项**（窄屏时整个导出菜单收进「更多」）。
     *
     * -> 宽屏时导出是**分裂按钮**（主按钮直接执行 + 箭头展开）
     * -> 窄屏时分裂按钮占 2 个位置 -> 整个收进下拉
     */
    for (const item of exportMenuItems) {
      list.push({
        key: `export-${item.key}`,
        icon: item.icon,
        label: item.label,
        onClick: item.onClick,
      });
    }

    return list;
  }, [
    showZoom,
    onFitWidth,
    onFitPage,
    showPrint,
    onPrint,
    showDownloadPdf,
    onDownloadPdf,
    showImportHighlights,
    onImportHighlights,
    showClearHighlights,
    onClearHighlights,
    exportMenuItems,
    t,
  ]);

  return (
    <div
      className={`scpdf-toolbar${compact ? ' scpdf-toolbar--compact' : ''}`}
      role="toolbar"
      aria-label="PDF toolbar"
      ref={toolbarRef}
    >
      <div className="scpdf-toolbar__left">
        {toolbar.leftSlot}

        {showThumbnails && onToggleThumbnails ? (
          <button
            type="button"
            className="scpdf-toolbar__btn"
            onClick={onToggleThumbnails}
            aria-label={t('thumbnails.title')}
            title={t('thumbnails.title')}
          >
            <Icon name={'thumbnails'} title={t('thumbnails.title')} overrides={icons} />
          </button>
        ) : null}

        {showOutline && onToggleOutline ? (
          <button
            type="button"
            className="scpdf-toolbar__btn"
            onClick={onToggleOutline}
            aria-label={t('outline.title')}
            title={t('outline.title')}
          >
            <Icon name={'outline'} title={t('outline.title')} overrides={icons} />
          </button>
        ) : null}

        {showSearch && onToggleSearch ? (
          <button
            type="button"
            className="scpdf-toolbar__btn"
            onClick={onToggleSearch}
            aria-label={t('search.placeholder')}
            title={t('search.placeholder')}
          >
            <Icon name={'search'} title={t('search.placeholder')} overrides={icons} />
          </button>
        ) : null}
      </div>

      {showPageNav ? (
        <div className="scpdf-toolbar__center">
          <button
            type="button"
            className="scpdf-toolbar__btn scpdf-toolbar__btn--prev"
            onClick={() => onPageChange(page - 1)}
            disabled={page <= 1}
            aria-label={t('page.prev')}
            title={t('page.prev')}
          >
            <Icon name={'chevronLeft'} title={t('page.prev')} overrides={icons} />
          </button>

          <label className="scpdf-toolbar__pager">
            {/*
              页码输入框用"草稿值"（本地 state）：
              直接受控（value={page}）的话，用户没法输入 —— 每次按键都会被
              外部值覆盖回去（清空后立刻变回当前页），这是真实体验缺陷。
              草稿值 + 合法时才提交，两全其美。
            */}
            <input
              type="number"
              className="scpdf-toolbar__page-input"
              value={draftPage}
              min={1}
              max={totalPages}
              onChange={(event) => {
                const raw = event.target.value;
                setDraftPage(raw);

                const next = Number(raw);
                if (raw !== '' && Number.isFinite(next) && next >= 1 && next <= totalPages) {
                  onPageChange(next);
                }
              }}
              onBlur={() => {
                // 失焦时非法值回落成当前页
                setDraftPage(String(page));
              }}
              aria-label={t('page.of', { page, total: totalPages })}
            />
            <span className="scpdf-toolbar__page-total">/ {totalPages}</span>
          </label>

          <button
            type="button"
            className="scpdf-toolbar__btn scpdf-toolbar__btn--next"
            onClick={() => onPageChange(page + 1)}
            disabled={page >= totalPages}
            aria-label={t('page.next')}
            title={t('page.next')}
          >
            <Icon name={'chevronRight'} title={t('page.next')} overrides={icons} />
          </button>
        </div>
      ) : null}

      {/*
       * ⚠️⚠️ **右侧区域合并成一个**（审计发现两个 bug）。
       *
       * ### ① 打印按钮在 `showZoom` 块里（bug）
       *
       * -> 之前打印按钮**在 `showZoom ? (...)` 里面** ❌
       *   -> 宿主写 `toolbar={{ showZoom: false }}`（不要缩放按钮）❌
       *     -> **打印按钮跟着一起消失** ❌
       *   -> 但"打印"和"缩放"是**两个独立的功能** ❌
       * -> 现在：**独立**
       *
       * ### ② `rightSlot` 也在 `showZoom` 块里（bug）
       *
       * -> 之前宿主插槽**也在 `showZoom` 块里** ❌
       *   -> 宿主写 `showZoom: false` -> **自己的插槽也没了** ❌
       *   -> 宿主只想去掉缩放按钮，结果**自己的按钮也没了** ❌
       *
       * ### ③ 但只能渲染一次
       *
       * -> 拆成两个 div 会让 `rightSlot` **渲染两次** ❌
       *   -> 出现两个"分享"按钮 ❌
       * -> 现在：**一个 div** -> 缩放 + 打印 + 插槽**各一次**
       */}
      <div className="scpdf-toolbar__right">
        {showZoom ? (
          <>
            <button
              type="button"
              className="scpdf-toolbar__btn"
              onClick={onZoomOut}
              disabled={scale <= (scaleBounds?.min ?? 0.2) + 0.001}
              aria-label={t('zoom.out')}
              title={t('zoom.out')}
            >
              <Icon name={'zoomOut'} title={t('zoom.out')} overrides={icons} />
            </button>

            <ScaleInput
              scale={scale}
              onScaleChange={onScaleChange ?? (() => undefined)}
              min={scaleBounds?.min}
              max={scaleBounds?.max}
              allowInput={allowScaleInput}
              label={t('zoom.scale')}
            />

            <button
              type="button"
              className="scpdf-toolbar__btn"
              onClick={onZoomIn}
              disabled={scale >= (scaleBounds?.max ?? 2.5) - 0.001}
              aria-label={t('zoom.in')}
              title={t('zoom.in')}
            >
              <Icon name={'zoomIn'} title={t('zoom.in')} overrides={icons} />
            </button>

            {/*
             * ⚠️ **适配宽度 / 适配整页**（窄屏时折叠进「更多」）。
             *
             * -> 缩放（缩小/值/放大）**保留在外面** -> 天天用
             * -> 这两个是"偶尔用" -> 收进下拉
             */}
            {!compact ? (
              <>
                <button
                  type="button"
                  className="scpdf-toolbar__btn"
                  onClick={onFitWidth}
                  aria-label={t('zoom.fitWidth')}
                  title={t('zoom.fitWidth')}
                >
                  <Icon name={'fitWidth'} title={t('zoom.fitWidth')} overrides={icons} />
                </button>

                <button
                  type="button"
                  className="scpdf-toolbar__btn"
                  onClick={onFitPage}
                  aria-label={t('zoom.fitPage')}
                  title={t('zoom.fitPage')}
                >
                  <Icon name={'fitPage'} title={t('zoom.fitPage')} overrides={icons} />
                </button>
              </>
            ) : null}
          </>
        ) : null}

        {/* 打印（窄屏时折叠进「更多」） */}
        {!compact && showPrint && onPrint ? (
          <button
            type="button"
            className="scpdf-toolbar__btn"
            onClick={onPrint}
            aria-label={t('print.title')}
            title={t('print.title')}
          >
            <Icon name={'print'} title={t('print.title')} overrides={icons} />
          </button>
        ) : null}

        {/*
         * ⚠️⚠️ **导出 / 下载**（用户需求）
         *
         * > "包需要内置导出带高亮的 PDF、导出高亮、PDF 下载、主题色"
         *
         * ## 为什么是"宿主传回调"而不是"包自己实现"
         *
         * -> **下载原 PDF**  -> 包**拿不到原始字节**
         *    -> 宿主是通过 URL / ArrayBuffer 加载的  -> 包不知道
         * -> **导出带高亮的 PDF**  -> 需要 `pdf-lib`
         *    -> **宿主决定用哪个版本 / 怎么打包**  -> 包不该硬塞
         * -> **导出高亮 JSON**  -> 高亮数据在**宿主手里**
         *
         * -> 所以：**包提供按钮和入口**  -> **宿主给实现**
         * -> 不传回调  -> **按钮不渲染**
         */}
        {/*
         * ⚠️ **下载 PDF 用 `importJson` 的图形**（文件 + 向下箭头）
         *
         * -> 用户反馈："导入高亮的那个icon 把它作为下载pdf的icon"
         * -> 旧的 `download`（云 + 箭头）看着像"下载云端文件" -> 不直观
         */}
        {!compact && showDownloadPdf && onDownloadPdf ? (
          <button
            type="button"
            className="scpdf-toolbar__btn"
            onClick={onDownloadPdf}
            aria-label={t('export.downloadPdf')}
            title={t('export.downloadPdf')}
          >
            <Icon name={'importJson'} title={t('export.downloadPdf')} overrides={icons} />
          </button>
        ) : null}

        {/*
         * ⚠️ **导出菜单**（用户需求："加三个按钮 导出带标注的pdf 导出标注
         * 导出带标注和高亮的pdf 可以变成下拉框展示出来 跟之前的导出高亮pdf
         * 和导出高亮一起"）。
         *
         * -> 导出功能**越来越多** -> 全排成按钮 -> 工具栏挤爆
         * -> 收进**一个**下拉 -> 工具栏只多一个按钮
         *
         * ### 菜单里有什么
         *
         * - 导出带高亮的 PDF （原有的 ）
         * - 导出带**标注**的 PDF （新 ）
         * - 导出带**标注和高亮**的 PDF （新 ）
         * - 导出高亮 JSON （原有的 ）
         * - 导出**标注** JSON （新 ）
         * - 导出标注为 Markdown （新 ）
         *
         * ⚠️ **主按钮 = 第一个可选项**
         * -> 点主按钮 -> 直接执行 -> 不用先展开
         * -> 点箭头 -> 展开菜单 -> 选别的
         *
         * ⚠️ **窄屏时**（`compact`）：
         * -> 整个**分裂按钮**（主按钮 + 箭头）都收进「更多」
         * -> 只留一个「⋯」按钮 -> 工具栏右边清爽很多
         */}
        {!compact ? (
          <ToolbarExportMenu
            mainLabel={exportMenuItems[0]?.label ?? t('export.menu')}
            mainIcon={exportMenuItems[0]?.icon ?? 'exportAnnotated'}
            onMainClick={() => exportMenuItems[0]?.onClick()}
            menuLabel={t('export.menu')}
            icons={icons as never}
            items={exportMenuItems}
          />
        ) : null}

        {/*
         * ⚠️ **导入高亮**（用户反馈："导入高亮的icon重新设计一个
         * 能看得出是导入高亮的"）。
         *
         * -> icon 是**文件 + 高亮块 + 向上箭头**
         *    -> 一眼看出"导入的是**高亮**" （不是普通 JSON ）
         */}
        {!compact && showImportHighlights && onImportHighlights ? (
          <button
            type="button"
            className="scpdf-toolbar__btn"
            onClick={onImportHighlights}
            aria-label={t('export.importHighlights')}
            title={t('export.importHighlights')}
          >
            <Icon name={'importHighlight'} title={t('export.importHighlights')} overrides={icons} />
          </button>
        ) : null}

        {/*
         * ⚠️ **清除全部高亮**（用户需求："包也内置一个清除高亮按钮吧"）。
         *
         * -> 高亮数据在宿主手里 -> 包只给按钮
         * -> 不传 `onClearHighlights` -> 不渲染
         */}
        {!compact && showClearHighlights && onClearHighlights ? (
          <button
            type="button"
            className="scpdf-toolbar__btn"
            onClick={onClearHighlights}
            aria-label={t('export.clearHighlights')}
            title={t('export.clearHighlights')}
          >
            <Icon name={'eraser'} title={t('export.clearHighlights')} overrides={icons} />
          </button>
        ) : null}

        {/*
         * ⚠️⚠️ **主题选择按钮**（用户需求：
         * "主题应该是包里面内置的 然后宿主可以进行选择配置
         *  包在工具栏那里也可以加上一个按钮让用户进行选择"）。
         *
         * -> **独立分组**（和缩放/打印隔开）-> 视觉更清楚
         * -> 宿主不传 \`onThemeChange\` -> **不渲染**
         *    -> 宿主自己已经有主题切换 UI -> 不重复
         */}
        {/*
         * ⚠️⚠️ **工具栏的"高亮"按钮**（用户需求：
         * "包工具栏的高亮也需要加个下拉箭头 可以选择颜色
         *  如果没有选就是默认的高亮色"）。
         *
         * -> **分裂按钮**：主按钮 = 用当前色高亮，▾ = 选颜色
         *
         * ⚠️ **显示条件**（和选区浮层的动作开关一致 ）：
         *
         * | `toolbar.showHighlight` | 行为 |
         * |---|---|
         * | `undefined` | **保持原行为** —— 传了 `onToolbarHighlight` 才显示 |
         * | `true` | **强制显示**（哪怕没传回调 ）|
         * | `false` | 强制隐藏 |
         *
         * -> `true` 但没传回调 -> 按钮**只显示 UI**
         *    -> 点了**不会高亮** （没回调可调 ）
         *    -> -> 宿主可以先开 UI -> 之后再接上回调
         */}
        {showHighlight && (onToolbarHighlight || toolbar.showHighlight === true) ? (
          <ToolbarHighlightButton
            onHighlight={onToolbarHighlight}
            palette={highlightPalette}
            defaultColor={defaultHighlightColor}
            locale={locale}
            locales={locales}
            messages={messages}
            icons={icons}
            /*
             * ⚠️ **窄屏时只留主按钮**（不要颜色下拉箭头）。
             *
             * -> 分裂按钮占 2 个位置 -> 窄屏放不下
             * -> 选颜色仍然可以在**选区浮层**里做 -> 功能没丢
             */
            compact={compact}
          />
        ) : null}

        {showTheme && onThemeChange ? (
          <>
            <span className="scpdf-toolbar__divider" aria-hidden="true" />
            <ThemePicker
              theme={theme}
              onThemeChange={onThemeChange}
              themes={themeOptions}
              locale={locale}
              locales={locales}
              messages={messages}
              icons={icons}
            />
          </>
        ) : null}

        {/*
         * ⚠️ **窄屏时的「更多」下拉**。
         *
         * -> 把"偶尔用"的按钮（适配 / 打印 / 下载 / 导入 / 清除 / 导出）收进来
         * -> 工具栏右边只留：缩放三件套 + 主题 + 「⋯」
         * -> **不再需要横向滚动** -> 不用看到滚动条
         */}
        {compact ? (
          /*
           * ⚠️ **`Suspense` 的 fallback 给 `null`**。
           *
           * -> 懒加载组件在**加载中**会渲染 fallback
           * -> 工具栏是**布局敏感**的 -> fallback 给个占位会**抖一下**
           * -> 给 `null` -> 加载完直接出现「⋯」-> 不抖。
           */
          <Suspense fallback={null}>
            <ToolbarOverflowMenu
              items={overflowItems}
              label={t('toolbar.more')}
              icons={icons as never}
            />
          </Suspense>
        ) : null}

        {toolbar.rightSlot}
      </div>
    </div>
  );
}
