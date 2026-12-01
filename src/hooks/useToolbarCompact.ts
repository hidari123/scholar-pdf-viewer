/**
 * useToolbarCompact —— 工具栏**窄屏检测**。
 *
 * ## 为什么不用 media query
 *
 * -> `@media (max-width: …)` 看的是**视口**宽度。
 * -> 但工具栏可能**不在视口最宽的地方**：
 *    - 宿主把它放进**侧栏**（比如左边 360px 的阅读器面板）
 *    - 宿主左右**分栏**（左边聊天、右边 PDF）
 *    - 宿主自己加了**外层 padding**
 * -> 这些情况下视口很宽，但工具栏**很窄** -> media query 判不出来 ❌
 * -> 所以要量**工具栏自己**的宽度。
 *
 * ## 为什么不直接量"放不下"
 *
 * -> 可以，但"放不下"要靠对比**内容宽度**和**容器宽度** ->
 *    得先把所有按钮都渲染出来、量完才知道 -> 会有一次**闪烁**（先溢出再折叠）。
 * -> 折中：**按容器宽度 + 一个阈值**判断 -> 简单、稳定、无闪烁。
 */

import { type RefObject, useEffect, useState } from 'react';

/** useToolbarCompact 参数 */
export interface UseToolbarCompactOptions {
  /** 工具栏的 ref */
  ref: RefObject<HTMLElement | null>;
  /**
   * **窄屏阈值**（px）。
   *
   * -> 小于这个宽度 -> 折叠成「更多」
   * -> 默认 560：右组最多 9 个按钮（每个 28px + 4px 间距 ≈ 280px）
   *    加上左组 3 个 + 中间翻页器 ≈ 200px -> 差不多 560 就该折叠了。
   */
  threshold?: number;
}

/**
 * 工具栏是不是"窄"的。
 *
 * @param options 参数
 * @returns 窄屏时为 true
 */
export function useToolbarCompact(options: UseToolbarCompactOptions): boolean {
  const { ref, threshold = 560 } = options;
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }

    const update = () => {
      setCompact(element.clientWidth > 0 && element.clientWidth < threshold);
    };

    update();

    /*
     * ⚠️ **`ResizeObserver`** 而不是 `window.resize`。
     *
     * -> 工具栏宽度会因**很多**原因变：
     *    - 视口变化
     *    - 宿主改了布局（侧栏展开/收起）
     *    - 宿主改了工具栏自己的 padding
     * -> `window.resize` 只管第一种 ❌
     * -> `ResizeObserver` 直接观察**工具栏元素** -> 全都管到 ✅
     *
     * ⚠️ **没有 `ResizeObserver` 的老浏览器**：直接**不折叠**（保持平铺）
     * -> 老浏览器本来就窄屏少 -> 宁可滚动也不要按钮消失。
     */
    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [ref, threshold]);

  return compact;
}
