// @vitest-environment jsdom

/**
 * TipTap 编辑器的回归测试。
 *
 * 覆盖两个之前出过问题的点：
 *
 * - 宿主传**自定义工具栏**时，"文字颜色"的面板不能是空的
 * - 外部改内容时**不能重建编辑器**（重建会把光标位置和输入打断）
 */

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TipTapEditor } from './TipTapEditor';

/** 最小 props */
function setup(overrides: Partial<React.ComponentProps<typeof TipTapEditor>> = {}) {
  const props = {
    value: '',
    onChange: vi.fn(),
    ...overrides,
  };
  const utils = render(<TipTapEditor {...props} />);
  return { props, ...utils };
}

describe('TipTapEditor', () => {
  it('渲染工具栏按钮', async () => {
    setup({ palette: { yellow: '#fff3a3' } });

    await waitFor(() => {
      expect(screen.getByLabelText('加粗')).toBeTruthy();
    });
  });

  /*
   * 宿主传**自定义工具栏**时，"文字颜色"的面板不能是空的。
   *
   * -> 自定义的那一项没有自带 `palette`
   * -> 面板的色板要从 `textPalette` 取
   * -> 之前工具栏没收到 `textPalette` -> 面板只剩"无背景色"那一个
   */
  it('**自定义工具栏 -> "文字颜色"面板有色块**', async () => {
    const user = userEvent.setup();
    setup({
      palette: { yellow: '#fff3a3' },
      textPalette: { red: '#c62828', blue: '#1565c0' },
      toolbar: [{ command: 'foreColor', label: '{richtext.textColor}', icon: 'textColor' }],
    });

    await waitFor(() => {
      expect(screen.getByLabelText('文字颜色')).toBeTruthy();
    });

    await user.click(screen.getByLabelText('文字颜色'));

    const swatches = document.querySelectorAll('.scpdf-rich-text__swatch');
    // ⚠️ "无背景色" + 2 个颜色 = 3 个
    expect(swatches).toHaveLength(3);
  });

  /*
   * 外部改内容时**不能重建编辑器**。
   *
   * -> 重建 = 重新 `createTipTapEditor` = 重新 `setContent` = **光标跳回开头**
   *   = 用户正在打的字**被打断**
   * -> 判据：`createTipTapEditor` **只该被调一次**
   */
  it('**外部改内容 -> 编辑器不重建**', async () => {
    const runtime = await import('./tiptap/runtime');
    const spy = vi.spyOn(runtime, 'createTipTapEditor');

    const { rerender, props } = setup({ value: '<p>第一段</p>' });

    await waitFor(() => {
      expect(document.querySelector('.ProseMirror')).toBeTruthy();
    });
    const callsAfterMount = spy.mock.calls.length;
    expect(callsAfterMount).toBeGreaterThan(0);

    rerender(<TipTapEditor {...props} value="<p>第二段</p>" />);

    await waitFor(() => {
      expect(document.querySelector('.ProseMirror')?.innerHTML).toContain('第二段');
    });
    // ⚠️ **没有新的创建调用** -> 没重建
    expect(spy.mock.calls.length).toBe(callsAfterMount);

    spy.mockRestore();
  });
});
