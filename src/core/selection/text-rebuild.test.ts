import { describe, expect, it } from 'vitest';
import { normalizeText, rebuildSelectionText } from './text-rebuild';

/**
 * 造一个文本项。
 *
 * @param text 文本
 * @param top 顶边（视口坐标）
 * @param height 行高
 * @param pageNumber 页码
 */
function item(text: string, top: number, height = 12, pageNumber = 1) {
  return { pageNumber, itemIndex: 0, text, top, height };
}

describe('rebuildSelectionText', () => {
  it('空项 -> 空文本', () => {
    expect(rebuildSelectionText([])).toEqual({ text: '', normalized: '' });
  });

  it('单项 -> 原样', () => {
    expect(rebuildSelectionText([item('Hello', 100)]).text).toBe('Hello');
  });

  it('**同一行**的项 -> 直接拼接（不加空格）', () => {
    const result = rebuildSelectionText([item('Hello', 100), item(' World', 100)]);
    expect(result.text).toBe('Hello World');
  });

  it('**跨行**的项 -> 中间加一个空格', () => {
    const result = rebuildSelectionText([
      item('polyfunctional', 184),
      item('T cells and demonstrates', 219),
    ]);
    // ⚠️ 用户反馈："换行那里的文字加上一个空格吧"
    expect(result.text).toBe('polyfunctional T cells and demonstrates');
  });

  it('多行 -> 每个换行处都加空格', () => {
    const result = rebuildSelectionText([
      item('line one', 100),
      item('line two', 130),
      item('line three', 160),
    ]);
    expect(result.text).toBe('line one line two line three');
  });

  it('同一行不同字号（top 差几个 px）-> **不算换行**', () => {
    // ⚠️ 正文 + 上标 -> top 差 3px，但行高 12px -> 阈值 6px -> 同一行
    const result = rebuildSelectionText([item('normal', 100, 12), item('2', 103, 12)]);
    expect(result.text).toBe('normal2');
  });

  it('跨页 -> 一定加空格（不同页的 top 数值可能碰巧接近）', () => {
    const result = rebuildSelectionText([
      item('page one', 100, 12, 1),
      item('page two', 100, 12, 2),
    ]);
    expect(result.text).toBe('page one page two');
  });

  it('行高为 0 -> 按同一行处理（不崩）', () => {
    const result = rebuildSelectionText([item('a', 100, 0), item('b', 500, 0)]);
    expect(result.text).toBe('ab');
  });

  it('**归一化文本**去掉所有空白', () => {
    const result = rebuildSelectionText([item('polyfunctional', 184), item('T cells', 219)]);
    expect(result.normalized).toBe('polyfunctionalTcells');
    expect(result.normalized).not.toContain(' ');
  });
});

describe('normalizeText', () => {
  it('去掉所有空白', () => {
    expect(normalizeText('  a b\tc\nd ')).toBe('abcd');
  });

  it('连续空白压成一个再去掉', () => {
    expect(normalizeText('a   b')).toBe('ab');
  });

  it('空串 -> 空串', () => {
    expect(normalizeText('')).toBe('');
  });
});
