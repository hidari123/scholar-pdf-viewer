// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Toolbar } from './Toolbar';

describe('Toolbar', () => {
  /** 最小 props */
  function setup(overrides: Partial<React.ComponentProps<typeof Toolbar>> = {}) {
    const props = {
      page: 3,
      totalPages: 10,
      scale: 1.5,
      locale: 'zh' as const,
      onPageChange: vi.fn(),
      onZoomIn: vi.fn(),
      onZoomOut: vi.fn(),
      onFitWidth: vi.fn(),
      onFitPage: vi.fn(),
      ...overrides,
    };

    render(<Toolbar {...props} />);
    return props;
  }

  /*
   * ⚠️ **导出 / 下载按钮**（用户需求）
   *
   * > "包需要内置导出带高亮的 PDF、导出高亮、PDF 下载"
   *
   * -> 宿主给回调  -> 按钮出现
   * -> 不给  -> 按钮**不出现**
   */
  it('**不传回调 -> 不渲染导出按钮**  ', () => {
    setup();
    expect(screen.queryByLabelText('下载 PDF')).toBeNull();
    // ⚠️ **导出按钮收进下拉了** ✅ -> 没回调 ✅ -> **整个下拉都不渲染** ✅
    expect(screen.queryByLabelText('导出')).toBeNull();
  });

  it('**传回调 -> 下载按钮可点**', async () => {
    const onDownloadPdf = vi.fn();
    setup({ onDownloadPdf });

    await userEvent.click(screen.getByLabelText('下载 PDF'));
    expect(onDownloadPdf).toHaveBeenCalled();
  });

  /*
   * ⚠️ **导出按钮收进下拉了**（用户需求 ✅）
   *
   * -> 导出功能越来越多 ✅ -> 全排成按钮 ✅ -> 工具栏挤爆 ✅
   * -> 现在：**一个「导出」分割按钮** ✅
   *    -> 主按钮 ✅ = 第一个可选项 ✅
   *    -> 箭头 ✅ -> 展开菜单 ✅
   */
  it('**传回调 -> 渲染「导出」下拉并可点每一项**', async () => {
    const onExportAnnotatedPdf = vi.fn();
    const onExportHighlights = vi.fn();
    const onExportAnnotations = vi.fn();
    setup({
      onExportAnnotatedPdf,
      onExportHighlights,
      onExportAnnotations,
    });

    // ⚠️ **主按钮 = 第一个可选项 ✅**
    await userEvent.click(screen.getByLabelText('导出带高亮的 PDF'));
    expect(onExportAnnotatedPdf).toHaveBeenCalled();

    // ⚠️ **箭头 -> 展开菜单 ✅**
    await userEvent.click(screen.getByLabelText('导出'));
    expect(screen.getByRole('menu')).toBeTruthy();

    await userEvent.click(screen.getByRole('menuitem', { name: '导出高亮' }));
    expect(onExportHighlights).toHaveBeenCalled();

    // ⚠️ **点完菜单关闭 ✅**
    expect(screen.queryByRole('menu')).toBeNull();

    await userEvent.click(screen.getByLabelText('导出'));
    await userEvent.click(screen.getByRole('menuitem', { name: '导出标注' }));
    expect(onExportAnnotations).toHaveBeenCalled();
  });

  it('**导出菜单里有 6 项**', async () => {
    setup({
      onExportAnnotatedPdf: vi.fn(),
      onExportHighlights: vi.fn(),
      onExportAnnotations: vi.fn(),
      onExportAnnotationsMarkdown: vi.fn(),
      onExportAnnotatedPdfWithNotes: vi.fn(),
      onExportNotesPdf: vi.fn(),
    });

    await userEvent.click(screen.getByLabelText('导出'));
    const items = screen.getAllByRole('menuitem');
    expect(items).toHaveLength(6);
  });

  /*
   * ⚠️ **显式的显示开关**（`toolbar.showXxx` ✅）
   *
   * -> 之前只有"传了回调才显示" ✅
   * -> 宿主传了回调又不想显示按钮 -> **做不到** ✅ ❌
   * -> 现在：`false` -> 强制隐藏 ✅（哪怕回调在 ✅）
   */
  it('**showDownloadPdf: false -> 隐藏下载按钮**（哪怕回调在 ✅）', () => {
    setup({ onDownloadPdf: vi.fn(), toolbar: { showDownloadPdf: false } });
    expect(screen.queryByLabelText('下载 PDF')).toBeNull();
  });

  it('**showExportAnnotatedPdf: false -> 隐藏导出 PDF 按钮**', async () => {
    setup({
      onExportAnnotatedPdf: vi.fn(),
      onExportHighlights: vi.fn(),
      toolbar: { showExportAnnotatedPdf: false },
    });
    // ⚠️ **在菜单里 ✅** -> 要展开才能看到 ✅
    await userEvent.click(screen.getByLabelText('导出'));
    expect(screen.queryByRole('menuitem', { name: '导出带高亮的 PDF' })).toBeNull();
    // ⚠️ **别的还在 ✅**
    expect(screen.queryByRole('menuitem', { name: '导出高亮' })).toBeTruthy();
  });

  it('**showExportHighlights: false -> 隐藏导出高亮按钮**', async () => {
    setup({
      onExportHighlights: vi.fn(),
      onExportAnnotatedPdf: vi.fn(),
      toolbar: { showExportHighlights: false },
    });
    await userEvent.click(screen.getByLabelText('导出'));
    expect(screen.queryByRole('menuitem', { name: '导出高亮' })).toBeNull();
    // ⚠️ **别的还在 ✅**
    expect(screen.queryByRole('menuitem', { name: '导出带高亮的 PDF' })).toBeTruthy();
  });

  it('**showPrint: false -> 隐藏打印按钮**（哪怕回调在 ✅）', () => {
    setup({ onPrint: vi.fn(), toolbar: { showPrint: false } });
    expect(screen.queryByLabelText('打印')).toBeNull();
  });

  it('**showHighlight: false -> 隐藏高亮按钮**', () => {
    setup({ onToolbarHighlight: vi.fn(), toolbar: { showHighlight: false } });
    expect(screen.queryByLabelText('高亮')).toBeNull();
  });

  it('**showTheme: false -> 隐藏主题按钮**', () => {
    setup({ onThemeChange: vi.fn(), toolbar: { showTheme: false } });
    expect(screen.queryByLabelText('主题')).toBeNull();
  });

  it('**showHighlight: true -> 强制显示**（哪怕没传回调 ✅）', () => {
    setup({ toolbar: { showHighlight: true } });
    expect(screen.queryByLabelText('高亮')).not.toBeNull();
  });

  it('**showXxx 不传 -> 保持原行为**（传了回调就显示 ✅）', () => {
    setup({ onDownloadPdf: vi.fn(), onPrint: vi.fn() });
    expect(screen.queryByLabelText('下载 PDF')).not.toBeNull();
    expect(screen.queryByLabelText('打印')).not.toBeNull();
  });

  it('显示当前页与总页数', () => {
    setup();

    const input = screen.getByRole('spinbutton') as HTMLInputElement;
    expect(input.value).toBe('3');
    expect(screen.getByText('/ 10')).toBeTruthy();
  });

  it('点上一页 → onPageChange(page-1)', async () => {
    const props = setup();

    await userEvent.click(screen.getByLabelText('上一页'));

    expect(props.onPageChange).toHaveBeenCalledWith(2);
  });

  it('点下一页 → onPageChange(page+1)', async () => {
    const props = setup();

    await userEvent.click(screen.getByLabelText('下一页'));

    expect(props.onPageChange).toHaveBeenCalledWith(4);
  });

  it('首页时上一页按钮禁用', () => {
    setup({ page: 1 });

    expect(screen.getByLabelText('上一页').hasAttribute('disabled')).toBe(true);
  });

  it('末页时下一页按钮禁用', () => {
    setup({ page: 10, totalPages: 10 });

    expect(screen.getByLabelText('下一页').hasAttribute('disabled')).toBe(true);
  });

  it('输入页码 → onPageChange', async () => {
    const props = setup();
    const input = screen.getByRole('spinbutton');

    await userEvent.clear(input);
    await userEvent.type(input, '7');

    expect(props.onPageChange).toHaveBeenCalledWith(7);
  });

  it('输入越界页码不触发回调', async () => {
    const props = setup({ page: 1, totalPages: 5 });
    const input = screen.getByRole('spinbutton');

    // 逐字符输入 "9"：每一步都超出总页数 → 不触发
    await userEvent.clear(input);
    await userEvent.type(input, '9');

    expect(props.onPageChange).not.toHaveBeenCalled();
  });

  it('输入中途合法则立即跳页（如输入 7 跳到第 7 页）', async () => {
    const props = setup({ page: 1, totalPages: 10 });
    const input = screen.getByRole('spinbutton');

    await userEvent.clear(input);
    await userEvent.type(input, '7');

    expect(props.onPageChange).toHaveBeenCalledWith(7);
  });

  it('显示当前缩放百分比', () => {
    setup({ scale: 1.25 });

    expect(screen.getByText('125%')).toBeTruthy();
  });

  it('点放大/缩小 → 回调', async () => {
    const props = setup();

    await userEvent.click(screen.getByLabelText('放大'));
    await userEvent.click(screen.getByLabelText('缩小'));

    expect(props.onZoomIn).toHaveBeenCalled();
    expect(props.onZoomOut).toHaveBeenCalled();
  });

  it('缩放到上限后放大按钮禁用', () => {
    setup({ scale: 2.5 });

    expect(screen.getByLabelText('放大').hasAttribute('disabled')).toBe(true);
  });

  it('showPageNav=false → 不显示翻页控件', () => {
    setup({ toolbar: { showPageNav: false } });

    expect(screen.queryByRole('spinbutton')).toBeNull();
  });

  it('showZoom=false → 不显示缩放控件', () => {
    setup({ toolbar: { showZoom: false } });

    expect(screen.queryByText('150%')).toBeNull();
  });

  it('slots 渲染宿主内容', () => {
    setup({
      toolbar: {
        leftSlot: <button type="button">历史</button>,
        rightSlot: <button type="button">分享</button>,
      },
    });

    expect(screen.getByText('历史')).toBeTruthy();
    expect(screen.getByText('分享')).toBeTruthy();
  });

  /*
   * ⚠️⚠️ **审计发现的两个 bug 的回归守卫**。
   */

  it('**打印按钮和缩放按钮互相独立**（showZoom: false 也要有打印）', () => {
    setup({ toolbar: { showZoom: false }, onPrint: vi.fn() });

    // 打印按钮**在**（之前它被 showZoom 连带隐藏了）
    expect(screen.queryByLabelText('打印')).toBeTruthy();
    // 缩放按钮**不在**
    expect(screen.queryByLabelText('放大')).toBeNull();
    expect(screen.queryByText('150%')).toBeNull();
  });

  it('**showZoom: false 时宿主的 rightSlot 照样渲染**', () => {
    setup({
      toolbar: {
        showZoom: false,
        rightSlot: <button type="button">分享</button>,
      },
    });

    expect(screen.getByText('分享')).toBeTruthy();
  });

  it('**rightSlot 只渲染一次**（不能出现两个"分享"）', () => {
    setup({
      toolbar: { rightSlot: <button type="button">分享</button> },
      onPrint: vi.fn(),
    });

    // ⚠️ 有打印按钮 + 有缩放 -> 也不能重复
    expect(screen.getAllByText('分享')).toHaveLength(1);
  });

  it('**leftSlot 也和 showZoom 独立**', () => {
    setup({
      toolbar: {
        showZoom: false,
        leftSlot: <button type="button">历史</button>,
      },
    });

    expect(screen.getByText('历史')).toBeTruthy();
  });

  it('搜索按钮回调（未提供时不显示）', async () => {
    const onToggleSearch = vi.fn();
    setup({ onToggleSearch });

    await userEvent.click(screen.getByLabelText('搜索文档'));

    expect(onToggleSearch).toHaveBeenCalled();
  });

  it('未提供回调时不显示对应按钮', () => {
    setup();

    expect(screen.queryByLabelText('搜索文档')).toBeNull();
  });
});
