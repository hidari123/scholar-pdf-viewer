/**
 * useThumbnailPanelPages —— 缩略图**面板自己的**可见页。
 *
 * ## 为什么不能直接用文档的 `visiblePages`
 *
 * -> 缩略图面板是**独立的滚动区**（`.scpdf-panel { overflow: auto }`）。
 * -> 用户在面板里滚，**文档不动** -> 文档的可见页没变
 *    -> 缩略图计划没变 -> **面板滚下去全是空白占位符**（实测踩到的坑）。
 *
 * ## 为什么不能像 `useVisiblePages` 那样量页元素的矩形
 *
 * -> `useVisiblePages` 量的是**页元素**（`getBoundingClientRect`）。
 * -> 缩略图按钮的高度虽然**稳定**（有图没图都是 178px，实测），
 *    但**依赖 DOM 量**意味着：每次滚动都要遍历所有按钮 -> 500 页文档 = 500 次量矩形。
 * -> 而且列表高度会随缩略图**陆续生成**而变（虽然实测高度一致，但不该依赖这个）。
 *
 * -> 所以用**算术**：缩略图是**固定高度**的列表 ->
 *    第 i 项的位置 = `i * (itemHeight + gap)` -> 直接算，不用量 DOM。
 */

import { useEffect, useState } from 'react';

/** useThumbnailPanelPages 参数 */
export interface UseThumbnailPanelPagesOptions {
  /** 面板的 ref（`.scpdf-panel` —— **滚的是它**，不是 `.scpdf-thumbnails`） */
  panelRef: React.RefObject<HTMLElement | null>;
  /** 列表的 ref（`.scpdf-thumbnails`） */
  listRef: React.RefObject<HTMLElement | null>;
  /** 总页数 */
  totalPages: number;
  /** 单个缩略图的高度（含编号和间距，px） */
  itemHeight: number;
}

/**
 * 面板当前可见的页（1-based，升序）。
 *
 * @param options 参数
 * @returns 可见页列表
 */
export function useThumbnailPanelPages(options: UseThumbnailPanelPagesOptions): number[] {
  const { panelRef, listRef, totalPages, itemHeight } = options;

  /*
   * ⚠️ **用 state 而不是 ref**。
   *
   * -> 滚动位置变了要**重新规划**缩略图 -> 必须触发重渲染
   * -> 放 ref 里就得手动"点名"依赖（脆弱）
   */
  const [pages, setPages] = useState<number[]>([]);

  useEffect(() => {
    const panel = panelRef.current;
    const list = listRef.current;
    if (!panel || !list || totalPages <= 0 || itemHeight <= 0) {
      return;
    }

    const compute = () => {
      const scrollTop = panel.scrollTop;
      const viewportHeight = panel.clientHeight;
      if (viewportHeight <= 0) {
        return;
      }

      /*
       * ⚠️ **列表相对面板的偏移**。
       *
       * -> 面板上有标题（`.scpdf-panel__title`）-> 列表不是从 0 开始的
       * -> 要减掉列表相对面板的偏移 -> 才是"列表内的滚动位置"
       *
       * ⚠️ **不能用 `list.offsetTop`**：
       * -> `offsetTop` 是相对 **offsetParent** 的 -> 面板**没有** `position`
       *    -> offsetParent 是更外层的祖先 -> 算出来的是**相对祖先**的偏移 ❌
       * -> 用 `getBoundingClientRect` 算**视口坐标之差** -> 和滚动位置直接可比。
       */
      const panelRect = panel.getBoundingClientRect();
      const listRect = list.getBoundingClientRect();
      // 列表顶边相对面板**内容区**顶边的距离
      const listOffset = listRect.top - panelRect.top + panel.scrollTop;

      const first = Math.floor((scrollTop - listOffset) / itemHeight) + 1;
      const last = Math.ceil((scrollTop - listOffset + viewportHeight) / itemHeight);

      const from = Math.max(1, first);
      const to = Math.min(totalPages, last);
      if (to < from) {
        setPages([]);
        return;
      }

      const next: number[] = [];
      for (let page = from; page <= to; page += 1) {
        next.push(page);
      }
      setPages((prev) =>
        prev.length === next.length && prev.every((p, i) => p === next[i]) ? prev : next,
      );
    };

    compute();

    /*
     * ⚠️ **监听的是 `.scpdf-panel`**（实测踩到的坑）。
     *
     * -> `.scpdf-thumbnails` 是**列表**，它和面板**一样高** -> **不滚**
     * -> 真正滚的是 `.scpdf-panel`（`overflow: auto`）
     * -> 监听错元素 -> 永远不触发 -> 面板滚下去全是空白 ❌
     */
    let raf = 0;
    const onScroll = () => {
      if (raf !== 0) {
        return;
      }
      raf = requestAnimationFrame(() => {
        raf = 0;
        compute();
      });
    };

    panel.addEventListener('scroll', onScroll, { passive: true });

    // 面板尺寸变了（窗口缩放 / 侧栏开合）-> 可视范围变了
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(compute);
      observer.observe(panel);
    }

    return () => {
      panel.removeEventListener('scroll', onScroll);
      observer?.disconnect();
      if (raf !== 0) {
        cancelAnimationFrame(raf);
      }
    };
  }, [panelRef, listRef, totalPages, itemHeight]);

  return pages;
}
