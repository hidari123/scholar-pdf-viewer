/**
 * ToolbarExportMenu —— 工具栏的**导出菜单**（下拉框）。
 *
 * ## 为什么做成下拉框
 *
 * -> 导出功能**越来越多** ✅（下载 PDF ✅ / 导出高亮 ✅ / 导入高亮 ✅ /
 *    导出带标注的 PDF ✅ / 导出标注 ✅ / 导出带标注和高亮的 PDF ✅ / 导出 Markdown ✅）
 * -> 全排成按钮 ✅ -> 工具栏**挤爆** ✅
 * -> 收进一个下拉 ✅ -> 工具栏只多**一个**按钮 ✅
 *
 * ## ⚠️ **位置用 `position: fixed` + JS 算**
 *
 * -> 祖先 `.scpdf-toolbar__right` 有 `overflow-x: auto` ✅
 *    -> 浏览器会把它**强制变成** `overflow-y: auto` ✅
 *    -> 菜单在工具栏**下面** ✅ -> **被裁掉** ✅（实测踩过的坑 ✅）
 * -> 和高亮色板 / 主题菜单**同一套做法** ✅
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { IconName } from '../core/icons/icons';
import { Icon } from './Icon';

/** 菜单里的一项 */
export interface ToolbarExportMenuItem {
  /** 唯一标识 */
  key: string;
  /** 图标 */
  icon: IconName;
  /** 文字 */
  label: string;
  /** 点击 */
  onClick: () => void;
  /** 禁用 */
  disabled?: boolean;
}

/** ToolbarExportMenu 参数 */
export interface ToolbarExportMenuProps {
  /** 菜单项 */
  items: readonly ToolbarExportMenuItem[];
  /** 主按钮的文字（默认动作 ✅） */
  mainLabel: string;
  /** 主按钮的图标 */
  mainIcon: IconName;
  /** 主按钮的动作 */
  onMainClick: () => void;
  /** 下拉箭头的文字 */
  menuLabel: string;
  /** 图标覆盖 */
  icons?: Record<string, unknown>;
  /** 语言（用来算菜单项的显示名 ✅） */
  locale?: string;
  /** 文案覆盖 */
  messages?: Record<string, unknown>;
  /** 宿主注册的语言表 */
  locales?: Record<string, unknown>;
}

/**
 * 导出菜单（分割按钮 + 下拉）。
 *
 * @param props 参数
 */
export function ToolbarExportMenu(props: ToolbarExportMenuProps) {
  const { items, mainLabel, mainIcon, onMainClick, menuLabel, icons } = props;

  /** 下拉是否展开 */
  const [open, setOpen] = useState(false);

  /** 容器 ref（点外面关闭 ✅） */
  const rootRef = useRef<HTMLDivElement | null>(null);

  /**
   * ⚠️ **菜单的位置**（视口坐标 ✅）。
   *
   * -> 和 `ToolbarHighlightButton` / `ThemePicker` **同一套做法** ✅
   * -> 右边缘对齐箭头的右边缘 ✅
   * -> 下方放不下 ✅ -> **翻到上方** ✅
   */
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!open) {
      setMenuPos(null);
      return;
    }
    const button = rootRef.current?.querySelector('button[aria-haspopup="menu"]');
    if (!button) {
      return;
    }
    const rect = button.getBoundingClientRect();

    /*
     * ⚠️ **菜单的尺寸**（要和 CSS 对上 ✅）。
     *
     * -> 宽度固定 ✅ -> 高度按**项数**算 ✅
     * -> 算不准 ✅ -> 会放不下 ✅ -> 被屏幕边缘裁掉 ✅
     */
    const menuWidth = 240;
    const menuHeight = 8 + items.length * 32 + 8;

    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow < menuHeight && rect.top > menuHeight
        ? rect.top - menuHeight - 4
        : rect.bottom + 4;

    setMenuPos({
      top,
      left: Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8)),
    });
  }, [open, items.length]);

  /*
   * ⚠️ **点外面关闭** ✅（和高亮色板的行为一致 ✅）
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
  }, [open]);

  const handleItemClick = useCallback((item: ToolbarExportMenuItem) => {
    setOpen(false);
    item.onClick();
  }, []);

  /*
   * ⚠️ **一个可选项都没有** → **整个不渲染** ✅
   *
   * -> 宿主没接任何导出回调 ✅ -> 不该出现一个**点不动**的按钮 ✅
   * -> 和 `onDownloadPdf` 不传就不渲染 ✅ 一个思路 ✅
   */
  if (items.length === 0) {
    return null;
  }

  return (
    <div className="scpdf-toolbar__split" ref={rootRef}>
      <button
        type="button"
        className="scpdf-toolbar__btn scpdf-toolbar__btn--split-main"
        title={mainLabel}
        aria-label={mainLabel}
        onClick={onMainClick}
      >
        <Icon name={mainIcon} title={mainLabel} overrides={icons as never} />
      </button>

      <button
        type="button"
        className="scpdf-toolbar__btn scpdf-toolbar__btn--split-arrow"
        title={menuLabel}
        aria-label={menuLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
      >
        <svg
          width="8"
          height="8"
          viewBox="0 0 8 8"
          fill="none"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M1.5 2.5 L4 5 L6.5 2.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open ? (
        <div
          className="scpdf-toolbar__export-menu"
          role="menu"
          style={menuPos ? { top: menuPos.top, left: menuPos.left } : { visibility: 'hidden' }}
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              className="scpdf-toolbar__export-item"
              disabled={item.disabled}
              onClick={() => handleItemClick(item)}
            >
              <Icon
                name={item.icon}
                title={item.label}
                overrides={icons as never}
                className="scpdf-toolbar__export-item-icon"
              />
              <span className="scpdf-toolbar__export-item-label">{item.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
