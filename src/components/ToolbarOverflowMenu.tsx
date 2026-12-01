/**
 * ToolbarOverflowMenu —— 窄屏时工具栏的**「更多」下拉**。
 *
 * ## 为什么需要
 *
 * -> 窄屏（比如宿主把阅读器放在侧栏里）时，工具栏右组最多有 **9 个按钮**
 *    （缩小 / 缩放值 / 放大 / 适配宽 / 适配页 / 打印 / 导出 / 导入 / 清除）。
 * -> 放不下 -> 现在是**横向滚动**（`overflow-x: auto`）-> 用户反馈"很丑"。
 *    - 滚动条占空间
 *    - 按钮藏在右边，**看不见就不知道存在**
 *    - 触控板以外很难滚动
 *
 * -> 窄屏时把右组**折叠**进一个「⋯」按钮 -> 工具栏不再需要横向滚动。
 *
 * ## ⚠️ **位置用 `position: fixed` + JS 算**
 *
 * -> 祖先 `.scpdf-toolbar__right` 有 `overflow-x: auto`
 *    -> 浏览器会把它**强制变成** `overflow-y: auto`
 *    -> 菜单在工具栏**下面** -> **被裁掉**（实测踩过的坑）
 * -> 逻辑在 `useToolbarDropdown` 里（和导出菜单 / 色板 / 主题菜单共用一份）。
 */

import { useCallback, useRef, useState } from 'react';
import type { IconName } from '../core/icons/icons';
import { useToolbarDropdown } from '../hooks/useToolbarDropdown';
import { Icon } from './Icon';

/** 菜单里的一项 */
export interface ToolbarOverflowMenuItem {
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

/** ToolbarOverflowMenu 参数 */
export interface ToolbarOverflowMenuProps {
  /** 菜单项 */
  items: readonly ToolbarOverflowMenuItem[];
  /** 按钮的文字 */
  label: string;
  /** 图标覆盖 */
  icons?: Record<string, unknown>;
}

/** 菜单宽度（px，和 CSS 对上 —— 和导出菜单共用一组规则） */
const MENU_WIDTH = 240;

/**
 * 「更多」下拉（窄屏时收纳工具栏按钮）。
 *
 * @param props 参数
 */
export function ToolbarOverflowMenu(props: ToolbarOverflowMenuProps) {
  const { items, label, icons } = props;

  /** 下拉是否展开 */
  const [open, setOpen] = useState(false);

  /** 容器 ref（点外面关闭 / 量按钮位置） */
  const rootRef = useRef<HTMLDivElement | null>(null);

  /** 菜单的位置（视口坐标） */
  const menuPos = useToolbarDropdown({
    rootRef,
    open,
    setOpen,
    itemCount: items.length,
    width: MENU_WIDTH,
  });

  const handleItemClick = useCallback((item: ToolbarOverflowMenuItem) => {
    setOpen(false);
    item.onClick();
  }, []);

  /*
   * ⚠️ **一个可选项都没有** → **整个不渲染**
   *
   * -> 不该出现一个**点不动**的按钮
   * -> 和 `onDownloadPdf` 不传就不渲染 一个思路
   */
  if (items.length === 0) {
    return null;
  }

  return (
    <div className="scpdf-toolbar__overflow" ref={rootRef}>
      <button
        type="button"
        className="scpdf-toolbar__btn scpdf-toolbar__btn--overflow"
        title={label}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
      >
        {/*
         * ⚠️ **横排的三个点**（不是竖排）。
         *
         * -> 竖排的 `more` 图标在横向工具栏里看着像"竖着的省略号" -> 怪
         * -> 这里直接画横排的 -> 和工具栏的横排节奏一致
         */}
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          focusable="false"
        >
          <circle cx="5" cy="12" r="1.6" />
          <circle cx="12" cy="12" r="1.6" />
          <circle cx="19" cy="12" r="1.6" />
        </svg>
      </button>

      {open ? (
        <div
          className="scpdf-toolbar__overflow-menu"
          role="menu"
          /*
           * ⚠️ **`data-scpdf-floating`**（实测踩过的坑）。
           *
           * -> 批注弹窗 / 便利贴面板在 React 树里是容器的**后代**
           * -> 容器上有**高亮的点击委托**（按鼠标坐标命中）
           * -> 在菜单里点按钮 -> 坐标可能正好落在**下面的高亮**上 ❌
           *    -> 高亮被误激活 -> **蓝色选中态** ❌
           * -> 标了这个 -> 容器的捕获阶段会**跳过**高亮委托
           */
          data-scpdf-floating="true"
          style={menuPos ? { top: menuPos.top, left: menuPos.left } : { visibility: 'hidden' }}
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              className="scpdf-toolbar__overflow-item"
              disabled={item.disabled}
              /*
               * ⚠️ **`aria-label` 要写**（无障碍 + 自动化测试）。
               *
               * -> 菜单项的**文字**在 `<span>` 里 -> 读屏能读
               * -> 但 `aria-label` 让"这个按钮叫什么"更明确
               */
              aria-label={item.label}
              title={item.label}
              onClick={() => handleItemClick(item)}
            >
              <Icon
                name={item.icon}
                title={item.label}
                overrides={icons as never}
                className="scpdf-toolbar__overflow-item-icon"
              />
              <span className="scpdf-toolbar__overflow-item-label">{item.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
