// @vitest-environment jsdom
/**
 * 公式工具的 **DOM 相关**测试（读 `data-latex`）。
 *
 * ⚠️ core 层默认是 **node 环境**（无 DOM）-> DOM 相关的放这个文件
 */
import { describe, expect, it } from 'vitest';
import { readFormulaLatex } from './formula';

describe('从 DOM 读公式源码', () => {
  it('读 data-latex', () => {
    const el = document.createElement('span');
    el.setAttribute('data-latex', 'x^2');
    expect(readFormulaLatex(el)).toBe('x^2');
  });

  it('没有 data-latex -> 空串', () => {
    expect(readFormulaLatex(document.createElement('span'))).toBe('');
  });

  it('从真实 HTML 里读', () => {
    const host = document.createElement('div');
    host.innerHTML = '<span data-type="inline-math" data-latex="E = mc^2"></span>';
    const el = host.querySelector('[data-type="inline-math"]');
    expect(readFormulaLatex(el)).toBe('E = mc^2');
  });
});
