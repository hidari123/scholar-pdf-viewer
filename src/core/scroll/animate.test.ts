// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { createScrollAnimator, easeInOutCubic } from './animate';

/**
 * 造一个假的滚动容器。
 *
 * 只实现动画器用到的那几个成员：`scrollTop` / `scrollHeight` / `clientHeight`。
 */
function makeContainer(): HTMLElement {
  const listeners = new Map<string, Set<(e: Event) => void>>();
  const container = {
    scrollTop: 0,
    scrollHeight: 10000,
    clientHeight: 800,
    addEventListener: (type: string, fn: (e: Event) => void) => {
      if (!listeners.has(type)) {
        listeners.set(type, new Set());
      }
      listeners.get(type)?.add(fn);
    },
    removeEventListener: (type: string, fn: (e: Event) => void) => {
      listeners.get(type)?.delete(fn);
    },
    dispatch: (type: string) => {
      for (const fn of listeners.get(type) ?? []) {
        fn(new Event(type));
      }
    },
    listenerCount: (type: string) => listeners.get(type)?.size ?? 0,
  };
  return container as unknown as HTMLElement;
}

/** 跑完所有 rAF 回调 */
async function flushFrames(times = 30, stepMs = 16): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    vi.advanceTimersByTime(stepMs);
    await Promise.resolve();
  }
}

describe('easeInOutCubic', () => {
  it('起点是 0，终点是 1', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
  });

  it('中点是对称的 0.5', () => {
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 5);
  });

  it('前半段比后半段慢（缓入缓出）', () => {
    expect(easeInOutCubic(0.25)).toBeLessThan(0.25);
    expect(easeInOutCubic(0.75)).toBeGreaterThan(0.75);
  });
});

describe('createScrollAnimator', () => {
  it('已经在目标位置 -> 直接设置，不启动动画', () => {
    vi.useFakeTimers();
    const container = makeContainer();
    const animator = createScrollAnimator(container);

    animator.animateTo(0, { duration: 300 });

    expect(container.scrollTop).toBe(0);
    expect(animator.isAnimating()).toBe(false);
    vi.useRealTimers();
  });

  it('距离太近 -> 直接设置，不启动动画', () => {
    vi.useFakeTimers();
    const container = makeContainer();
    container.scrollTop = 100;
    const animator = createScrollAnimator(container);

    animator.animateTo(101, { duration: 300 });

    expect(container.scrollTop).toBe(101);
    expect(animator.isAnimating()).toBe(false);
    vi.useRealTimers();
  });

  it('动画结束后**精确**落在目标位置', async () => {
    vi.useFakeTimers();
    const container = makeContainer();
    const animator = createScrollAnimator(container);

    animator.animateTo(5000, { duration: 300 });
    expect(animator.isAnimating()).toBe(true);

    await flushFrames(40);

    expect(container.scrollTop).toBe(5000);
    expect(animator.isAnimating()).toBe(false);
    vi.useRealTimers();
  });

  it('动画过程中是**渐进的**（不是瞬间跳）', async () => {
    vi.useFakeTimers();
    const container = makeContainer();
    const animator = createScrollAnimator(container);

    animator.animateTo(5000, { duration: 300 });
    await flushFrames(5);

    // 已经动了一点，但**还没到**
    expect(container.scrollTop).toBeGreaterThan(0);
    expect(container.scrollTop).toBeLessThan(5000);
    vi.useRealTimers();
  });

  it('目标超出可滚动范围 -> **夹到边界**', async () => {
    vi.useFakeTimers();
    const container = makeContainer();
    const animator = createScrollAnimator(container);

    animator.animateTo(999999, { duration: 300 });
    await flushFrames(40);

    // scrollHeight(10000) - clientHeight(800) = 9200
    expect(container.scrollTop).toBe(9200);
    vi.useRealTimers();
  });

  it('用户滚轮介入 -> **立刻取消**动画', async () => {
    vi.useFakeTimers();
    const container = makeContainer();
    const animator = createScrollAnimator(container);

    animator.animateTo(5000, { duration: 300 });
    await flushFrames(5);
    const mid = container.scrollTop;

    // 用户动了 -> 动画让位
    (container as unknown as { dispatch: (t: string) => void }).dispatch('wheel');
    await flushFrames(40);

    // 停在用户介入的那一刻附近，不再继续滚
    expect(container.scrollTop).toBe(mid);
    expect(animator.isAnimating()).toBe(false);
    vi.useRealTimers();
  });

  it('新的动画会**接管**旧的（从当前位置继续）', async () => {
    vi.useFakeTimers();
    const container = makeContainer();
    const animator = createScrollAnimator(container);

    animator.animateTo(5000, { duration: 300 });
    await flushFrames(5);
    const mid = container.scrollTop;

    // 改道 -> 从当前位置继续去新目标
    animator.animateTo(2000, { duration: 300 });
    await flushFrames(40);

    expect(container.scrollTop).toBe(2000);
    expect(mid).toBeGreaterThan(0);
    vi.useRealTimers();
  });

  it('cancel() -> 动画立刻停', async () => {
    vi.useFakeTimers();
    const container = makeContainer();
    const animator = createScrollAnimator(container);

    animator.animateTo(5000, { duration: 300 });
    await flushFrames(5);
    const mid = container.scrollTop;

    animator.cancel();
    await flushFrames(40);

    expect(container.scrollTop).toBe(mid);
    expect(animator.isAnimating()).toBe(false);
    vi.useRealTimers();
  });
});
