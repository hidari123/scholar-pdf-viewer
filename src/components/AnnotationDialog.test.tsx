// @vitest-environment jsdom

/**
 * `AnnotationDialog` 的回归测试。
 *
 * 覆盖之前漏掉的一个洞：
 *
 * 宿主直接用这个组件（`@scholar-space/pdf-viewer/dialog`）而不传色板时，
 * "高亮"按钮根本不渲染，"文字颜色"的面板也是空的。
 *
 * 包内部用的时候传的是 `merged.annotationPalette`（有兜底），所以包自己测不出来。
 */

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AnnotationDialog } from './AnnotationDialog';

describe('AnnotationDialog', () => {
  /** 最小 props */
  function setup(overrides: Partial<React.ComponentProps<typeof AnnotationDialog>> = {}) {
    const props = {
      open: true,
      onSubmit: vi.fn(),
      onClose: vi.fn(),
      ...overrides,
    };
    const utils = render(<AnnotationDialog {...props} />);
    return { props, ...utils };
  }

  /*
   * 不传色板 -> "高亮"按钮必须在。
   *
   * -> 之前 `palette` 是 `undefined`
   * -> `defaultRichTextToolbar` 里 `if (palette)` 不成立 -> 按钮不渲染
   */
  it('**不传色板 -> 也有"高亮"按钮**', () => {
    setup();

    expect(screen.getByLabelText('高亮')).toBeTruthy();
    expect(screen.getByLabelText('文字颜色')).toBeTruthy();
  });

  /*
   * 不传色板 -> 点"高亮" -> 面板要有色块。
   *
   * -> 之前面板里只有"无背景色"那一个斜杠
   */
  it('**不传色板 -> "高亮"面板有色块**', async () => {
    const user = userEvent.setup();
    setup();

    await user.click(screen.getByLabelText('高亮'));

    const swatches = document.querySelectorAll('.scpdf-rich-text__swatch');
    // ⚠️ "无背景色" + 内置的 6 个浅色
    expect(swatches.length).toBeGreaterThan(1);
  });

  /*
   * 不传 `textPalette` -> 点"文字颜色" -> 面板要有色块。
   *
   * -> 之前面板里只有"无背景色"那一个斜杠
   */
  it('**不传色板 -> "文字颜色"面板有色块**', async () => {
    const user = userEvent.setup();
    setup();

    await user.click(screen.getByLabelText('文字颜色'));

    const swatches = document.querySelectorAll('.scpdf-rich-text__swatch');
    expect(swatches.length).toBeGreaterThan(1);
  });

  /*
   * 宿主传了自己的色板 -> **覆盖**内置的。
   */
  it('**传了色板 -> 覆盖内置的**', async () => {
    const user = userEvent.setup();
    setup({ palette: { myColor: '#123456' } });

    await user.click(screen.getByLabelText('高亮'));

    const swatches = document.querySelectorAll('.scpdf-rich-text__swatch');
    // ⚠️ "无背景色" + 宿主那一个
    expect(swatches).toHaveLength(2);
  });

  /*
   * "文字高亮"命令整个移除了（和高亮重复）。
   */
  it('**没有"文字高亮"按钮**', () => {
    setup();

    expect(screen.queryByLabelText('文字高亮')).toBeNull();
  });
});
