/**
 * useToolbarDropdown —— 工具栏下拉菜单的**共用逻辑**。
 *
 * ## 为什么抽出来
 *
 * -> 工具栏有**好几个**下拉：导出菜单 / 高亮色板 / 主题菜单 / 窄屏的「更多」。
 * -> 每个都要：
 *    1. 算**视口坐标**的位置（`position: fixed` + JS 算）
 *    2. 点外面关闭
 *    3. Esc 关闭
 * -> 各写一遍 -> 代码重复 + **体积超预算**（size-limit 卡得很紧）。
 * -> 抽成一个 hook -> 一份实现，多处复用。
 *
 * ## ⚠️ **为什么必须用 `position: fixed` + JS 算**
 *
 * -> 祖先 `.scpdf-toolbar__right` 有 `overflow-x: auto`
 * -> 浏览器会把它**强制变成** `overflow-y: auto`（一个轴非 visible -> 另一个也变）
 * -> 用 `position: absolute` 的菜单在工具栏**下面** -> **被裁掉**（实测踩过的坑）
 * -> 和高亮色板 / 主题菜单**同一套做法**。
 */

import { type RefObject, useEffect, useState } from 'react';

/** useToolbarDropdown 参数 */
export interface UseToolbarDropdownOptions {
  /** 容器 ref（点外面关闭 / 量按钮位置） */
  rootRef: RefObject<HTMLElement | null>;
  /** 是否展开 */
  open: boolean;
  /** 设置展开状态 */
  setOpen: (open: boolean) => void;
  /** 菜单项数量（用来估算高度 -> 决定翻上还是翻下） */
  itemCount: number;
  /** 菜单宽度（px，和 CSS 对上） */
  width: number;
}

/**
 * 工具栏下拉菜单的位置 + 关闭行为。
 *
 * @param options 参数
 * @returns 菜单位置（视口坐标）；没展开时是 null
 */
export function useToolbarDropdown(options: UseToolbarDropdownOptions): {
  top: number;
  left: number;
} | null {
  const { rootRef, open, setOpen, itemCount, width } = options;
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!open) {
      setMenuPos(null);
      return;
    }
    const button = rootRef.current?.querySelector('button');
    if (!button) {
      return;
    }
    const rect = button.getBoundingClientRect();

    /*
     * ⚠️ **菜单的高度**（要和 CSS 对上）。
     *
     * -> 宽度固定 -> 高度按**项数**算
     * -> 算不准 -> 会放不下 -> 被屏幕边缘裁掉
     */
    const menuHeight = 8 + itemCount * 32 + 8;

    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow < menuHeight && rect.top > menuHeight
        ? rect.top - menuHeight - 4
        : rect.bottom + 4;

    setMenuPos({
      top,
      left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
    });
  }, [open, itemCount, width, rootRef]);

  /**
   * ⚠️ **点外面关闭** / **Esc 关闭**。
   */
  useEffect(() => {
    if (!open) {
      return;
    }

    const onMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, setOpen, rootRef]);

  return menuPos;
}
