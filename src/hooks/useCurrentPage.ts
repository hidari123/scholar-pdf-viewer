/**
 * useCurrentPage —— 滚动时跟踪当前页 + 跳页。
 *
 * 性能要点（方案 §7.3，修主项目 B4）：
 * - 滚动监听 **rAF 节流**（滚动事件触发频率远高于帧率）
 * - 当前页用**二分查找**（页顶边数组单调）而不是全量遍历
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { createScrollAnimator, type ScrollAnimator } from '../core/scroll/animate';
import { findCurrentPage } from '../core/store/instance';

/** useCurrentPage 参数 */
export interface UseCurrentPageOptions {
  /** 滚动容器 */
  containerRef: React.RefObject<HTMLElement | null>;
  /** 各页顶边（升序，末项为文档总高哨兵） */
  pageTops: number[];
  /** 当前页变化回调 */
  onPageChange?: (page: number) => void;
  /**
   * **滚动动画时长**（ms）。
   *
   * ⚠️ `0` = 关闭动画（瞬移）；`undefined` = 用默认 350ms。
   *
   * -> 宿主可以按自己的偏好关掉（比如低性能设备 / 无障碍场景）。
   */
  scrollDuration?: number;
  /**
   * **外部的滚动动画控制器**（可选）。
   *
   * ⚠️ **为什么要传进来**：
   *
   * -> 跳页 / 跳高亮 / 跳搜索命中**共用一个**动画器
   *    -> 新的动画会**接管**旧的（从当前位置继续）-> 不会"两条动画打架"
   * -> 不共用的话 -> 跳页动画和跳高亮动画会**互相覆盖** scrollTop ❌
   */
  animator?: ScrollAnimator | null;
}

/** useCurrentPage 返回值 */
export interface UseCurrentPageResult {
  /** 跳到指定页 */
  scrollToPage: (page: number, options?: { smooth?: boolean; offsetY?: number }) => void;
}

/**
 * 当前页跟踪。
 *
 * @param options 参数
 */
export function useCurrentPage(options: UseCurrentPageOptions): UseCurrentPageResult {
  const { containerRef, pageTops, onPageChange, scrollDuration = 350, animator } = options;

  /** rAF 节流的滚动句柄 */
  const rafRef = useRef<number | null>(null);

  /** 上一次上报的页（避免重复回调） */
  const lastPageRef = useRef(0);

  /** 当前页（用 ref 避免闭包过期） */
  const currentPageRef = useRef(1);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    /** 检查当前页 */
    const check = () => {
      rafRef.current = null;
      const page = findCurrentPage(pageTops, container.scrollTop);
      if (page !== lastPageRef.current) {
        lastPageRef.current = page;
        currentPageRef.current = page;
        onPageChange?.(page);
      }
    };

    /** 滚动回调（rAF 节流） */
    const onScroll = () => {
      if (rafRef.current !== null) {
        return;
      }
      rafRef.current = requestAnimationFrame(check);
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    check();

    return () => {
      container.removeEventListener('scroll', onScroll);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [containerRef, pageTops, onPageChange]);

  /**
   * **滚动动画控制器**（懒创建）。
   *
   * ⚠️ **按容器缓存** -> 换文档时（容器不变）也能复用。
   */
  const localAnimatorRef = useRef<ScrollAnimator | null>(null);

  const getAnimator = useCallback(() => {
    // ⚠️ **优先用外部传入的** -> 和 `scrollToHighlight` / `scrollToSearchHit`
    // 共用**同一个**动画器 -> 两条动画不会打架（新的接管旧的）。
    if (animator) {
      return animator;
    }
    const container = containerRef.current;
    if (!container) {
      return null;
    }
    if (!localAnimatorRef.current) {
      localAnimatorRef.current = createScrollAnimator(container);
    }
    return localAnimatorRef.current;
  }, [containerRef, animator]);

  /** 跳页 */
  const scrollToPage = useCallback(
    (page: number, options: { smooth?: boolean; offsetY?: number } = {}) => {
      const container = containerRef.current;
      if (!container) {
        return;
      }

      const top = pageTops[page - 1];
      if (top === undefined) {
        return;
      }

      /*
       * ⚠️ **页内偏移**（内部链接跳到"那一行"用）。
       *
       * -> 目标页 == 当前页时 -> dest 里有 **y 坐标**
       *   -> 只跳页顶的话 -> **看不到目标** ❌
       *   -> 用户要求："目标页=当前页 如果定位行数不一样也是要跳转的"
       *
       * -> \`offsetY\` 是**容器内的 px**（正数 = 往下）
       */
      const target = options.offsetY ? top + options.offsetY : top;

      /*
       * ⚠️ **动画 vs 瞬移**（用户反馈："页面在跳转滚动的时候 现在过于死板了
       * 想要一个动画滚动过去"）。
       *
       * -> `smooth === false` -> 宿主明确要瞬移 -> 不动画
       * -> `scrollDuration === 0` -> 全局关掉动画 -> 不动画
       * -> 其余 -> **自写的 rAF 动画**（按时间、可打断、可改道）
       *
       * ⚠️ **不再按距离分档**（以前是"远距离瞬移、近距离 smooth"）：
       * -> 以前远距离用浏览器的 `smooth` -> 浏览器是**匀速**的 ->
       *    跳 30000px 要好几秒 -> 用户干等 ❌
       * -> 现在自写的动画**按时间** -> 跳 1 页和跳 50 页都是 350ms -> 手感一致 ✅
       */
      if (options.smooth === false || scrollDuration === 0) {
        container.scrollTop = target;
        return;
      }

      getAnimator()?.animateTo(target, { duration: scrollDuration });
    },
    [containerRef, pageTops, getAnimator, scrollDuration],
  );

  /*
   * ⚠️ **返回值必须稳定**（用 `useMemo` 包）。
   *
   * 否则每次渲染都返回**新对象** → 依赖它的 `useCallback` / `useEffect` 每次都变
   * → **effect 每次渲染都重跑** → 观察器被反复重建 → 状态丢失。
   */
  return useMemo(() => ({ scrollToPage }), [scrollToPage]);
}
