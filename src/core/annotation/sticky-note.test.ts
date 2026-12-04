import { describe, expect, it } from 'vitest';
import { lastPageOfHighlight, STICKY_NOTE_OFFSET, stickyNotePosition } from './sticky-note';

describe('stickyNotePosition', () => {
  const pageSize = { width: 1408, height: 1824 };

  it('**默认放在高亮的右上角**（WPS 的做法）', () => {
    const pos = stickyNotePosition(
      { id: 'n1', highlightId: 'h1', content: '批注' },
      { left: 100, top: 200, width: 300, height: 24 },
      pageSize,
    );

    expect(pos).not.toBeNull();
    expect(pos?.left).toBe(100 + 300 + STICKY_NOTE_OFFSET.x);
    expect(pos?.top).toBe(200 + STICKY_NOTE_OFFSET.y);
  });

  it('宿主指定了位置 → 用它（归一化 → 页内 px）', () => {
    const pos = stickyNotePosition(
      { id: 'n1', highlightId: 'h1', content: '批注', position: { x: 0.5, y: 0.25 } },
      { left: 100, top: 200, width: 300, height: 24 },
      pageSize,
    );

    expect(pos?.left).toBe(0.5 * pageSize.width);
    expect(pos?.top).toBe(0.25 * pageSize.height);
  });

  it('**没有锚点 → null**（画不出来）', () => {
    const pos = stickyNotePosition(
      { id: 'n1', highlightId: 'h1', content: '批注' },
      null,
      pageSize,
    );

    expect(pos).toBeNull();
  });

  it('没有锚点**但指定了位置** → 也能画', () => {
    const pos = stickyNotePosition(
      { id: 'n1', highlightId: 'h1', content: '批注', position: { x: 0.1, y: 0.2 } },
      null,
      pageSize,
    );

    expect(pos).not.toBeNull();
    expect(pos?.left).toBeCloseTo(140.8);
  });
});

/*
 * ⚠️ **便签图标画在哪一页**（跨页高亮的关键）。
 *
 * -> 用户反馈："跨页面的高亮还是在跨页的第一页的页面右上角出现了"
 * -> 之前按 `position.pageNumber` 判断 -> 那是**并集包围盒**的页码 = 第 1 页
 * -> -> 改成按**最后一个有矩形的页** -> 用户手指松开的地方 ✅
 */
describe('lastPageOfHighlight', () => {
  it('单页高亮 → 就是那一页', () => {
    expect(lastPageOfHighlight([{ pageNumber: 3 }, { pageNumber: 3 }])).toBe(3);
  });

  it('跨页高亮 → 最后一页（不是第一页）', () => {
    const rects = [{ pageNumber: 1 }, { pageNumber: 1 }, { pageNumber: 2 }, { pageNumber: 2 }];
    expect(lastPageOfHighlight(rects)).toBe(2);
  });

  it('跨三页 → 最后一页', () => {
    const rects = [{ pageNumber: 1 }, { pageNumber: 2 }, { pageNumber: 3 }];
    expect(lastPageOfHighlight(rects)).toBe(3);
  });

  /*
   * ⚠️ **矩形的顺序不影响结果**。
   *
   * -> 归一化后的 `rects` 顺序不保证是页码递增
   * -> 所以不能取"最后一个"，要取"最大的页码"
   */
  it('矩形乱序 → 仍然取最大的页码', () => {
    const rects = [{ pageNumber: 2 }, { pageNumber: 1 }, { pageNumber: 3 }];
    expect(lastPageOfHighlight(rects)).toBe(3);
  });

  it('没有矩形 → 0（不画）', () => {
    expect(lastPageOfHighlight([])).toBe(0);
  });
});
