import { describe, expect, it } from 'vitest';
import {
  BLOCK_MATH_TYPE,
  escapeAttribute,
  FORMULA_SYMBOL_GROUPS,
  FORMULA_SYMBOLS,
  FORMULA_TYPE_BY_MODE,
  formulaHtml,
  formulaModeFromType,
  INLINE_MATH_TYPE,
  KATEX_CDN_FONTS,
  readFormulaLatex,
} from './formula';

describe('公式的模式', () => {
  it('行内 / 块级的 data-type 要和 TipTap 扩展一致', () => {
    expect(FORMULA_TYPE_BY_MODE.inline).toBe(INLINE_MATH_TYPE);
    expect(FORMULA_TYPE_BY_MODE.block).toBe(BLOCK_MATH_TYPE);
  });

  it('从 data-type 反推模式', () => {
    expect(formulaModeFromType('inline-math')).toBe('inline');
    expect(formulaModeFromType('block-math')).toBe('block');
    // 认不出来 -> 行内（最常见的）
    expect(formulaModeFromType(null)).toBe('inline');
    expect(formulaModeFromType('whatever')).toBe('inline');
  });
});

describe('公式的 HTML', () => {
  it('行内公式用 span', () => {
    const html = formulaHtml('E = mc^2', 'inline');
    expect(html).toContain('<span');
    expect(html).toContain('data-type="inline-math"');
    expect(html).toContain('data-latex="E = mc^2"');
  });

  it('块级公式用 div', () => {
    const html = formulaHtml('\\sum_{i=1}^{n}', 'block');
    expect(html).toContain('<div');
    expect(html).toContain('data-type="block-math"');
  });

  it('LaTeX 里的引号要转义（不然 HTML 结构会坏）', () => {
    const html = formulaHtml('a "b" & c', 'inline');
    expect(html).toContain('&quot;');
    expect(html).toContain('&amp;');
    // ⚠️ 不能有**裸的**引号（`&quot;` 是转义后的，安全）
    // -> 断言"引号后面不是引号"（那才是真的坏了）
    expect(html).not.toMatch(/data-latex="[^"]*"[^"]*"/);
  });
});

describe('属性转义', () => {
  it('转义 & " < >', () => {
    expect(escapeAttribute('a&b')).toBe('a&amp;b');
    expect(escapeAttribute('say "hi"')).toBe('say &quot;hi&quot;');
    expect(escapeAttribute('<x>')).toBe('&lt;x&gt;');
  });

  it('普通内容不变', () => {
    expect(escapeAttribute('E = mc^2')).toBe('E = mc^2');
    expect(escapeAttribute('\\frac{a}{b}')).toBe('\\frac{a}{b}');
  });
});

describe('读公式源码', () => {
  it('没有元素 / 没有属性 -> 空串', () => {
    expect(readFormulaLatex(null)).toBe('');
    expect(readFormulaLatex(undefined)).toBe('');
  });
});

describe('常用符号', () => {
  it('数量在 30 个左右', () => {
    expect(FORMULA_SYMBOLS.length).toBeGreaterThanOrEqual(30);
  });

  it('每个符号都有 latex 和名字', () => {
    for (const s of FORMULA_SYMBOLS) {
      expect(s.latex.length).toBeGreaterThan(0);
      expect(s.name.length).toBeGreaterThan(0);
    }
  });

  it('latex 不能重复（面板里会看错）', () => {
    const seen = new Set(FORMULA_SYMBOLS.map((s) => s.latex));
    expect(seen.size).toBe(FORMULA_SYMBOLS.length);
  });

  it('每个符号的分组都要在分组列表里', () => {
    const groups = new Set(FORMULA_SYMBOL_GROUPS.map((g) => g.id));
    for (const s of FORMULA_SYMBOLS) {
      expect(groups.has(s.group)).toBe(true);
    }
  });

  it('不依赖需要宏包的命令（mhchem 等）', () => {
    for (const s of FORMULA_SYMBOLS) {
      expect(s.latex).not.toContain('\\ce{');
      expect(s.latex).not.toContain('\\chemfig');
    }
  });
});

describe('KaTeX 字体地址', () => {
  it('默认是 CDN', () => {
    expect(KATEX_CDN_FONTS).toMatch(/^https:\/\//);
    expect(KATEX_CDN_FONTS.endsWith('/')).toBe(true);
  });
});
