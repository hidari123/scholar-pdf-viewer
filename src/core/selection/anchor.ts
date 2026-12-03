/**
 * selection —— **从浏览器的 client rects 里挑出"浮层该贴哪个矩形"**。
 *
 * ## 为什么单独一个文件（纯函数，不碰 DOM）
 *
 * -> 这个判断有**三种情况**（可见 / 全在视口外 / 全在屏外），很容易写错
 * -> 写成纯函数 -> **能单测**（不用起浏览器）
 * -> 而且**两个地方都要用**：
 *   1. `SelectionPopover` —— 实时读 DOM 选区
 *   2. `PdfViewer` —— 选区变化 / 选区恢复那一刻的**快照**
 *
 * ## ⚠️⚠️ **跨页选区必须取"最后一个【与视口相交】的 rect"**
 *
 * ### 问题（实测复现）
 *
 * -> 跨页拖选会触发**自动滚动** -> 用户松手时，选区里**绝大多数矩形留在视口外**
 * -> 实测（视口 1442×900，跨页拖选）：
 * ```
 * 总 rect 数:        659
 * 在视口下方:        646     ← 98% 在屏幕外
 * 在视口内:          13
 * 最后一个 rect:     top=1809  ← 比视口底（900）还低 909px
 * 最后一个可见 rect: top=868   ← 用户手指松开的地方
 * ```
 * -> 取"最后一个 rect" -> 锚点在屏幕外 909px
 * -> 定位时判定"上下都放不下" -> 被 clamp 到**视口边角** ❌
 *    （实测浮层跑到 `top=854`，贴在屏幕右下角，和选区完全脱节）
 *
 * ### 修法
 *
 * -> 取**最后一个与视口相交的** rect -> 锚点就在用户手指松开的地方 ✅
 * -> 一个都不可见时 -> 返回 `null` -> 交给 `computePopoverPosition` 的
 *    **吸附（sticky）模式**处理（吸到容器上/下边缘，不消失）
 */

/** 矩形（视口坐标） */
export interface AnchorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 矩形的最小形状（`DOMRect` / `ClientRect` 都能传） */
export interface ClientRectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/** 视口范围（视口坐标） */
export interface ViewportRange {
  top: number;
  bottom: number;
}

/**
 * **挑出浮层该贴的矩形**。
 *
 * @param rects 浏览器给的 client rects（**DOM 顺序**）
 * @param viewport 视口范围
 * @returns 锚点矩形；一个都不可见时返回 `null`
 */
export function pickAnchorRect(
  rects: readonly ClientRectLike[],
  viewport: ViewportRange,
): AnchorRect | null {
  /*
   * ⚠️ **从后往前找**（DOM 顺序 = 文档阅读顺序）。
   *
   * -> 用户从上往下拖 -> 最后一个 = 拖拽终点（手指松开的地方）
   * -> 用户从下往上拖 -> 最后一个 = 起点
   *
   * ⚠️ **不按"上下方向"挑**，只按"DOM 顺序的最后一个可见的"：
   * -> 反向拖选时，"最后一个可见的"仍然是最靠近用户当前视口的锚点
   * -> 用户看到的浮层永远在**当前视野里**，不会跑到屏幕外
   */
  for (let i = rects.length - 1; i >= 0; i -= 1) {
    const rect = rects[i];
    if (!rect) {
      continue;
    }
    // 尺寸为 0 的 rect 没有意义（空行 / 换行符）
    if (rect.width <= 0 || rect.height <= 0) {
      continue;
    }
    /*
     * ⚠️ **和视口相交**才算可见。
     *
     * -> `bottom > viewport.top` -> 它的下沿在视口顶下方（没完全滚出去）
     * -> `top < viewport.bottom`  -> 它的上沿在视口底下方（没完全滚出去）
     * -> 正好贴边（`bottom === viewport.top`）算**不可见** -> 交给 sticky 模式
     */
    if (rect.bottom <= viewport.top || rect.top >= viewport.bottom) {
      continue;
    }
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
    };
  }

  return null;
}

/**
 * **从当前的 DOM 选区读出锚点**（视口坐标）。
 *
 * ⚠️ **要碰 DOM** -> 所以放在这里而不是纯函数旁边：
 * -> 纯函数（`pickAnchorRect`）在同文件 -> 单测不用起浏览器
 * -> 这个包装只是"读 DOM + 调纯函数"
 *
 * ⚠️ **为什么三个地方都要用同一个**：
 * -> `SelectionPopover` —— 实时读（滚动/缩放都跟得上）
 * -> `PdfViewer` —— 选区变化那一刻的**快照**
 * -> `PdfViewer` —— 选区恢复之后的**快照**
 * -> 用同一套逻辑 -> 实时锚点和快照锚点**不会打架** ✅
 *
 * @param selection 浏览器选区（不传 -> 自己取）
 * @returns 锚点；没有可见选区时返回 `null`
 */
export function readSelectionAnchor(selection?: Selection | null): AnchorRect | null {
  const sel = selection ?? (typeof window === 'undefined' ? null : window.getSelection());
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
    return null;
  }
  const range = sel.getRangeAt(0);
  /*
   * ⚠️ **防一手**（审核补测发现的健壮性问题）
   * -> `Range.getClientRects` 在某些环境里**不存在** ❌
   * -> 抛出去 -> 没人接 -> unhandled error ❌
   */
  if (typeof range.getClientRects !== 'function') {
    return null;
  }
  const rects = Array.from(range.getClientRects());
  const viewportBottom = typeof window === 'undefined' ? 0 : window.innerHeight;
  return pickAnchorRect(rects, { top: 0, bottom: viewportBottom });
}
