/**
 * animateScroll —— **自写的滚动动画**（rAF 驱动）。
 *
 * ## 为什么不直接用 `behavior: 'smooth'`
 *
 * 1) **浏览器对超长距离是【匀速】的**（不按距离自适应）
 *    -> 跳 30000px 要好几秒 -> 用户干等着
 * 2) **不可打断** -> 用户中途滚轮 -> 浏览器**继续**滚 -> 和用户"抢"滚动
 * 3) **不能中途改道** -> 点了另一条高亮 -> 只能硬跳
 *
 * ## 自写的好处
 *
 * -> **按【时间】而不是按距离**：跳 1 页和跳 50 页都用 350ms
 * -> **可打断**：用户一动就停
 * -> **可改道**：新目标接管当前动画，从当前位置继续
 * -> **尊重 `prefers-reduced-motion`**（无障碍）
 */

/** 缓动函数：easeInOutCubic */
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/** 动画选项 */
export interface AnimateScrollOptions {
  /**
   * **动画时长**（ms）。
   *
   * ⚠️ **按时间**，不按距离 -> 跳 1 页和跳 50 页的"手感"一样。
   */
  duration?: number;
}

/** 动画控制器 */
export interface ScrollAnimator {
  /** 开始动画（会取消上一个） */
  animateTo: (top: number, options?: AnimateScrollOptions) => void;
  /** 取消当前动画 */
  cancel: () => void;
  /** 当前是否在动画中 */
  isAnimating: () => boolean;
}

/**
 * **判断用户是否要"减少动效"**（无障碍）。
 *
 * ⚠️ 前庭功能障碍的人对大幅滚动动画会不适 -> 系统设置里能关。
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * 创建一个滚动动画控制器。
 *
 * @param container 滚动容器
 * @returns 控制器
 */
export function createScrollAnimator(container: HTMLElement): ScrollAnimator {
  let rafId = 0;
  /** 动画的"代号" —— 让旧动画的回调知道自己过期了 */
  let generation = 0;

  const cancel = () => {
    if (rafId !== 0) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    generation += 1;
  };

  /**
   * 用户介入了 -> 取消动画。
   *
   * ⚠️ **监听在容器上**（不是 window）-> 只在用户操作这个容器时才取消。
   */
  const onUserInput = () => {
    if (rafId !== 0) {
      cancel();
    }
  };

  let listening = false;
  const startListening = () => {
    if (listening) {
      return;
    }
    listening = true;
    container.addEventListener('wheel', onUserInput, { passive: true });
    container.addEventListener('touchstart', onUserInput, { passive: true });
    container.addEventListener('pointerdown', onUserInput, { passive: true });
  };
  const stopListening = () => {
    if (!listening) {
      return;
    }
    listening = false;
    container.removeEventListener('wheel', onUserInput);
    container.removeEventListener('touchstart', onUserInput);
    container.removeEventListener('pointerdown', onUserInput);
  };

  const animateTo = (top: number, options: AnimateScrollOptions = {}) => {
    const { duration = 350 } = options;

    cancel();
    const myGeneration = generation;

    const start = container.scrollTop;
    const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
    const target = Math.max(0, Math.min(top, maxTop));

    /*
     * ⚠️ **三种情况直接瞬移**（不要动画）：
     *
     * 1) 用户要"减少动效"（无障碍）
     * 2) 已经在目标位置（不需要动）
     * 3) 距离太近（动一下看不出来 -> 反而晃）
     */
    if (prefersReducedMotion() || duration <= 0 || Math.abs(target - start) < 2) {
      container.scrollTop = target;
      return;
    }

    startListening();

    const begin = performance.now();

    const step = (now: number) => {
      // 过期了（被新的动画接管 / 被取消）-> 什么都不做
      if (myGeneration !== generation) {
        return;
      }

      const elapsed = now - begin;
      const progress = Math.min(1, elapsed / duration);
      const eased = easeInOutCubic(progress);

      container.scrollTop = start + (target - start) * eased;

      if (progress < 1) {
        rafId = requestAnimationFrame(step);
        return;
      }

      // 到位了
      rafId = 0;
      container.scrollTop = target;
      stopListening();
    };

    rafId = requestAnimationFrame(step);
  };

  return {
    animateTo,
    cancel,
    isAnimating: () => rafId !== 0,
  };
}
