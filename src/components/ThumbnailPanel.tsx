/**
 * ThumbnailPanel —— 缩略图面板（左侧）。
 *
 * 设计：
 * - **宿主注入渲染**：`renderThumbnail(pageNumber, width)` 返回图片 URL
 *   → 包不依赖 pdf.js，宿主想用 canvas / 图片 / worker 都行
 * - **懒生成**：只生成可视附近的页（策略在 core/thumbnail）
 * - **LRU 缓存**：数量上限，避免大文档吃内存
 * - **当前页高亮 + 点击跳转**
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { planThumbnails, ThumbnailCache, thumbnailSpec } from '../core/thumbnail/plan';
import { useThumbnailPanelPages } from '../hooks/useThumbnailPanelPages';
import type { Locale, LocaleMessagesMap, LocaleTable, Messages } from '../i18n/messages';
import { resolveMessage } from '../i18n/messages';

/** 渲染缩略图的函数（宿主注入） */
export type RenderThumbnail = (pageNumber: number, width: number) => Promise<string | null>;

/** ThumbnailPanel 参数 */
export interface ThumbnailPanelProps {
  /** 总页数 */
  totalPages: number;
  /** 当前页 */
  currentPage: number;
  /**
   * **文档的可见页**（宿主注入，来自 PDF 容器的滚动）。
   *
   * ⚠️ **和"面板自己的可见页"是两回事**（实测踩到的坑）：
   *
   * -> 缩略图面板是**独立的滚动区**（`.scpdf-panel { overflow: auto }`）
   * -> 用户在面板里滚 -> **文档不动** -> 文档的可见页没变
   *    -> 缩略图计划没变 -> **面板滚下去全是空白占位符** ❌
   * -> 所以：面板自己盯自己的滚动（`useThumbnailPanelPages`）
   *    -> 这个 prop 只用来保证**当前页**的缩略图**一定有**（读者靠它知道自己在哪）。
   */
  visiblePages?: number[];
  /** 页面尺寸（pt） */
  pageSizes: { width: number; height: number }[];
  /** 渲染缩略图（宿主注入） */
  renderThumbnail: RenderThumbnail;
  /** 缩略图宽度（px，默认 120） */
  thumbnailWidth?: number;
  /** 缓存上限（默认 100） */
  maxCacheEntries?: number;
  /** 点击缩略图 */
  onPageSelect: (pageNumber: number) => void;
  /** 语言 */
  locale?: Locale;
  /** 文案覆盖 */
  messages?: LocaleMessagesMap;
  /**
   * **宿主注册的语言表**（可添加任意语言）。
   *
   * → 内置 zh / en；宿主用这个加别的语言
   */
  locales?: LocaleTable;
}

/**
 * 缩略图面板。
 *
 * @param props 参数
 */
export function ThumbnailPanel(props: ThumbnailPanelProps) {
  const {
    totalPages,
    currentPage,
    visiblePages,
    pageSizes,
    renderThumbnail,
    thumbnailWidth = 120,
    maxCacheEntries = 100,
    onPageSelect,
    locale = 'zh',
    messages,
    locales,
  } = props;

  /**
   * 缩略图缓存（页码 → 图片 URL）。
   *
   * 用 **state** 而不是 ref：缓存内容变了要触发重渲染，
   * 而 React 只认 state/依赖的变化 → 放 ref 里就得手动"点名"依赖（脆弱）。
   */
  const [cache, setCache] = useState(() => new ThumbnailCache(maxCacheEntries));

  /** 正在生成的页（避免重复请求） */
  const generatingRef = useRef(new Set<number>());

  /** 面板（`.scpdf-panel` —— **滚的是它**） */
  const panelRef = useRef<HTMLElement | null>(null);
  /** 缩略图列表（`.scpdf-thumbnails`） */
  const listRef = useRef<HTMLDivElement | null>(null);

  /**
   * **单个缩略图的高度**（含编号和间距）。
   *
   * ⚠️ **从 DOM 实测**，不写死。
   *
   * -> 缩略图高度 = 页面高度 × (thumbnailWidth / 页面宽度 pt) -> **随页面尺寸变**
   *    （A4 和 A5 的缩略图高度不同）-> 写死一个数会算错 ❌
   * -> 实测：有图和没图**高度一致**（178px）-> 量一个就行。
   */
  const [itemHeight, setItemHeight] = useState(0);

  const t = useCallback(
    (key: keyof Messages) => resolveMessage(locale, key, messages, undefined, locales),
    [locale, messages, locales],
  );

  /** 面板自己的可见页（面板滚动 -> 这些页要生成缩略图） */
  const panelPages = useThumbnailPanelPages({
    panelRef,
    listRef,
    totalPages,
    itemHeight,
  });

  /**
   * **要生成哪些页** = 面板可见页 + 文档可见页。
   *
   * ⚠️ **文档可见页也要并进来**（用户要求）：
   *
   * -> 面板会**高亮当前页**（`.scpdf-thumbnail--active`）
   * -> 读者靠它知道自己在哪 -> 当前页的缩略图**必须一定有**
   * -> 用户滚面板时文档不动 -> 文档可见页不变 -> 并进来是"稳"的
   */
  const wantedPages = useMemo(() => {
    const set = new Set<number>(panelPages);
    for (const page of visiblePages ?? []) {
      set.add(page);
    }
    // 当前页**永远**要有（哪怕两个来源都没覆盖到）
    if (currentPage > 0 && currentPage <= totalPages) {
      set.add(currentPage);
    }
    return [...set].sort((a, b) => a - b);
  }, [panelPages, visiblePages, currentPage, totalPages]);

  /**
   * 制定并执行生成计划。
   *
   * 依赖 `wantedPages`：面板可见页 / 文档可见页变了就重新规划。
   */
  useEffect(() => {
    if (totalPages <= 0 || wantedPages.length === 0) {
      return;
    }

    const plan = planThumbnails({
      totalPages,
      visiblePages: wantedPages,
      cachedPages: cache.pages(),
      /*
       * ⚠️ **批量大一点 + 缓冲多一点**（用户反馈：滚面板追不上）。
       *
       * -> 每张缩略图 = 一次 `page.render()` + 一次 `toDataURL()`
       * -> 原来 `batchSize = 4` -> 滚快了**追不上** -> 中间的页永远不生成 ❌
       * -> `bufferPages` 提到 4 -> 滚一点就**提前**生成好 -> 追得上 ✅
       */
      batchSize: 8,
      bufferPages: 4,
    });

    if (plan.toRender.length === 0) {
      return;
    }

    let cancelled = false;

    const run = async () => {
      for (const pageNumber of plan.toRender) {
        if (generatingRef.current.has(pageNumber)) {
          continue;
        }
        generatingRef.current.add(pageNumber);

        try {
          const size = pageSizes[pageNumber - 1];
          const spec = size
            ? thumbnailSpec(size.width, size.height, thumbnailWidth)
            : { width: thumbnailWidth, height: thumbnailWidth, scale: 1 };

          const url = await renderThumbnail(pageNumber, spec.width);
          if (cancelled) {
            return;
          }

          if (url) {
            // 写缓存（不可变更新 → 触发重渲染）
            setCache((prev) => {
              const next = new ThumbnailCache(prev.maxEntries);
              for (const page of prev.pages()) {
                const data = prev.get(page);
                if (data !== undefined) {
                  next.set(page, data);
                }
              }
              next.set(pageNumber, url);
              return next;
            });
          }
        } catch {
          // 单页缩略图失败不影响其它页
        } finally {
          generatingRef.current.delete(pageNumber);
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [totalPages, wantedPages, pageSizes, renderThumbnail, thumbnailWidth, cache]);

  /**
   * **实测单个缩略图的高度**（含编号和间距）。
   *
   * ⚠️ **必须实测**，不能写死：
   * -> 缩略图高度 = 页面高度 × (缩略图宽度 / 页面宽度 pt)
   * -> **随页面尺寸变**（A4 / A5 /  Letter 各不同）-> 写死一个数会算错 ❌
   */
  useEffect(() => {
    const list = listRef.current;
    if (!list) {
      return;
    }

    const measure = () => {
      const first = list.firstElementChild as HTMLElement | null;
      const second = list.children[1] as HTMLElement | undefined;
      if (!first || !second) {
        return;
      }
      // 两个按钮的**起点差** = 单项高度（含 gap）
      const step = second.offsetTop - first.offsetTop;
      if (step > 0) {
        setItemHeight((prev) => (prev === step ? prev : step));
      }
    };

    measure();

    // 缩略图陆续生成 -> 尺寸可能变 -> 重新量
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
    /*
     * ⚠️ **依赖数组是空的**。
     *
     * -> `listRef` 是**稳定的 ref 对象** -> 加进依赖没有意义
     * -> 缩略图尺寸变化由 **ResizeObserver** 负责 -> 不需要靠依赖触发
     */
  }, []);

  /** 缩略图列表（页码 + 缓存的图片） */
  const items = useMemo(() => {
    const list: {
      pageNumber: number;
      url: string | undefined;
      width: number;
      height: number;
    }[] = [];

    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      const size = pageSizes[pageNumber - 1];
      const spec = size
        ? thumbnailSpec(size.width, size.height, thumbnailWidth)
        : { width: thumbnailWidth, height: thumbnailWidth, scale: 1 };

      list.push({
        pageNumber,
        url: cache.get(pageNumber),
        width: spec.width,
        height: spec.height,
      });
    }

    return list;
  }, [totalPages, pageSizes, thumbnailWidth, cache]);
  return (
    <aside
      className="scpdf-panel scpdf-panel--thumbnails"
      aria-label={t('thumbnails.title')}
      /*
       * ⚠️ **面板的 ref**（`.scpdf-panel`）—— **滚的是它**。
       *
       * -> `.scpdf-thumbnails` 是**列表**，它和面板**一样高** -> **不滚**
       * -> 真正滚的是 `.scpdf-panel`（`overflow: auto`）
       * -> 监听错元素 -> 面板滚下去全是空白 ❌（实测踩到的坑）
       */
      ref={panelRef}
    >
      <h2 className="scpdf-panel__title">{t('thumbnails.title')}</h2>

      <div className="scpdf-thumbnails" ref={listRef}>
        {items.map((item) => (
          <button
            key={item.pageNumber}
            type="button"
            className={[
              'scpdf-thumbnail',
              item.pageNumber === currentPage ? 'scpdf-thumbnail--active' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            onClick={() => onPageSelect(item.pageNumber)}
            aria-current={item.pageNumber === currentPage ? 'true' : undefined}
            aria-label={`${t('a11y.page')} ${item.pageNumber}`}
          >
            {item.url ? (
              <img
                className="scpdf-thumbnail__img"
                src={item.url}
                alt=""
                /*
                 * 尺寸 = thumbnailSpec 给的（宿主渲染用的画布尺寸）
                 * → CSS 尺寸与图片原始尺寸**完全一致** → 无白边、无变形
                 */
                style={{ width: `${item.width}px`, height: `${item.height}px` }}
                loading="lazy"
              />
            ) : (
              <span
                className="scpdf-thumbnail__placeholder"
                style={{ width: `${item.width}px`, height: `${item.height}px` }}
              />
            )}
            <span className="scpdf-thumbnail__number">{item.pageNumber}</span>
          </button>
        ))}
      </div>
    </aside>
  );
}
