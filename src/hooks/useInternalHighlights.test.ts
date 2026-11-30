// @vitest-environment jsdom

/**
 * **包内兜底的高亮管理** 的测试 ✅
 */

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { HighlightRecord, NewHighlight } from '../core/types';
import { useInternalHighlights } from './useInternalHighlights';

/** 一条高亮（测试用 ✅） */
function makeHighlight(id = 'h1'): HighlightRecord {
  return {
    id,
    text: '文字',
    selectedText: '文字',
    color: 'yellow',
    position: {
      pageNumber: 1,
      boundingRect: { x1: 0, y1: 0, x2: 1, y2: 1, width: 1, height: 1, pageNumber: 1 },
      rects: [],
    },
  } as unknown as HighlightRecord;
}

describe('useInternalHighlights', () => {
  it('宿主没传 -> 包内自己管 ✅', () => {
    const { result } = renderHook(() => useInternalHighlights({}));
    expect(result.current.isInternal).toBe(true);
    expect(result.current.highlights).toEqual([]);
  });

  it('宿主传了 -> 用宿主的 ✅', () => {
    const highlights = [makeHighlight()];
    const { result } = renderHook(() => useInternalHighlights({ highlights }));
    expect(result.current.isInternal).toBe(false);
    expect(result.current.highlights).toBe(highlights);
  });

  it('宿主没传 -> create 之后包内有数据 ✅', () => {
    const { result } = renderHook(() => useInternalHighlights({}));
    act(() => {
      result.current.create({ id: 'h1', selectedText: 'x' } as unknown as NewHighlight);
    });
    expect(result.current.highlights).toHaveLength(1);
    expect(result.current.highlights[0]?.id).toBe('h1');
  });

  it('宿主传了 -> create **不改包内** ✅（数据是宿主的 ✅）', () => {
    const onCreate = vi.fn();
    const { result } = renderHook(() =>
      useInternalHighlights({ highlights: [makeHighlight()], callbacks: { onCreate } }),
    );
    act(() => {
      result.current.create({ id: 'h2', selectedText: 'x' } as unknown as NewHighlight);
    });
    expect(onCreate).toHaveBeenCalled();
    expect(result.current.highlights).toHaveLength(1);
  });

  it('宿主没传 -> remove 删掉 ✅', () => {
    const { result } = renderHook(() => useInternalHighlights({}));
    act(() => {
      result.current.create({ id: 'h1' } as unknown as NewHighlight);
    });
    act(() => {
      result.current.remove('h1');
    });
    expect(result.current.highlights).toHaveLength(0);
  });

  it('宿主没传 -> update 改色 ✅', () => {
    const { result } = renderHook(() => useInternalHighlights({}));
    act(() => {
      result.current.create({
        id: 'h1',
        selectedText: 'x',
        color: 'yellow',
      } as unknown as NewHighlight);
    });
    act(() => {
      result.current.update('h1', {
        id: 'h1',
        selectedText: 'x',
        color: 'green',
      } as unknown as NewHighlight);
    });
    expect(result.current.highlights[0]?.color).toBe('green');
  });

  it('**按钮默认全开** ✅', () => {
    const { result } = renderHook(() => useInternalHighlights({}));
    expect(result.current.actions).toEqual({
      comment: true,
      color: true,
      copy: true,
      remove: true,
      ask: true,
      explain: true,
    });
  });
});
