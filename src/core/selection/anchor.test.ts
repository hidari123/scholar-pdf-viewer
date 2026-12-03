/**
 * 单测：**浮层锚点的挑选**（`pickAnchorRect`）。
 *
 * ⚠️ **为什么这些用例重要**：
 * -> 跨页选区会触发**自动滚动** -> 选区里绝大多数矩形留在视口外
 * -> 取"最后一个 rect" -> 锚点在屏幕外 -> 浮层被 clamp 到视口边角 ❌
 * -> 取"最后一个**与视口相交**的 rect" -> 锚点贴着用户手指松开的地方 ✅
 */
import { describe, expect, it } from 'vitest';
import type { ClientRectLike } from './anchor';
import { pickAnchorRect } from './anchor';

/** 造一个矩形 */
function rect(top: number, bottom: number, left = 100, right = 400): ClientRectLike {
  return { top, bottom, left, right, width: right - left, height: bottom - top };
}

/** 视口（1442×900，和实测一致） */
const viewport = { top: 0, bottom: 900 };

describe('pickAnchorRect', () => {
  it('单页选区：取最后一个 rect', () => {
    const rects = [rect(100, 130), rect(140, 170), rect(180, 210)];
    const anchor = pickAnchorRect(rects, viewport);

    expect(anchor).toEqual({ left: 100, top: 180, right: 400, bottom: 210 });
  });

  /*
   * ⚠️ **跨页选区的核心用例**（实测复现的数字）。
   */
  it('跨页选区：取【最后一个与视口相交】的 rect，而不是最后一个', () => {
    /*
     * 实测（视口 900 高）：
     * - 659 个 rect
     * - 646 个在视口下方
     * - 最后一个 rect: top=1809（屏外 909px）
     * - 最后一个可见 rect: top=868
     */
    const rects: ClientRectLike[] = [];
    // 前面的都在视口内
    for (let i = 0; i < 13; i += 1) {
      rects.push(rect(600 + i * 20, 627 + i * 20));
    }
    // 后面的一律在视口下方（自动滚动留下的）
    for (let i = 0; i < 646; i += 1) {
      rects.push(rect(900 + i * 1.4, 927 + i * 1.4));
    }

    const anchor = pickAnchorRect(rects, viewport);

    // ⚠️ **不能是最后一个**（top=1809 那个）
    expect(anchor).not.toBeNull();
    expect(anchor?.top).toBe(840);
    expect(anchor?.bottom).toBe(867);
    // ⚠️ **必须在视口内**
    expect(anchor?.bottom).toBeLessThanOrEqual(viewport.bottom);
    expect(anchor?.top).toBeGreaterThanOrEqual(viewport.top);
  });

  it('所有 rect 都在视口下方：返回 null（交给 sticky 模式）', () => {
    const rects = [rect(1000, 1030), rect(1040, 1070), rect(1800, 1830)];
    expect(pickAnchorRect(rects, viewport)).toBeNull();
  });

  it('所有 rect 都在视口上方：返回 null（交给 sticky 模式）', () => {
    const rects = [rect(-300, -270), rect(-240, -210)];
    expect(pickAnchorRect(rects, viewport)).toBeNull();
  });

  it('空数组：返回 null', () => {
    expect(pickAnchorRect([], viewport)).toBeNull();
  });

  /*
   * ⚠️ **尺寸为 0 的 rect 要跳过**。
   *
   * -> 换行符 / 空行会产生这种 rect
   * -> 贴着它当锚点 -> 浮层位置会偏
   */
  it('跳过宽高为 0 的 rect', () => {
    const rects = [rect(100, 130), { ...rect(140, 170), width: 0, height: 0 }, rect(180, 210)];
    const anchor = pickAnchorRect(rects, viewport);

    expect(anchor?.top).toBe(180);
  });

  /*
   * ⚠️ **正好贴边算"不可见"**。
   *
   * -> `bottom === viewport.top` -> 选区正好滚出视口顶部
   * -> 这种情况交给 sticky 模式（吸到容器顶部）
   */
  it('正好贴着视口边缘的 rect 算不可见', () => {
    expect(pickAnchorRect([rect(-30, 0)], viewport)).toBeNull();
    expect(pickAnchorRect([rect(900, 930)], viewport)).toBeNull();
  });

  it('部分在视口内的 rect 算可见', () => {
    const anchor = pickAnchorRect([rect(880, 920)], viewport);
    expect(anchor?.top).toBe(880);
  });

  it('保留矩形的水平位置', () => {
    const anchor = pickAnchorRect([rect(100, 130, 250, 620)], viewport);
    expect(anchor).toEqual({ left: 250, top: 100, right: 620, bottom: 130 });
  });
});
