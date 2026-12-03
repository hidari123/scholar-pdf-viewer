/**
 * editor —— **LaTeX 公式**的工具层。
 *
 * ## 设计要点
 *
 * ### 存【源码】，不存【渲染结果】
 *
 * -> 渲染结果 = 几百个 KaTeX 的 class + 内联样式
 *    -> 消毒器白名单要膨胀几百条 ❌
 *    -> 换主题/字号时**渲染结果不会跟着变** ❌
 *    -> 存储体积大（一个公式几 KB）❌
 * -> 存源码（`data-latex="E = mc^2"`）-> 几十字节 ✅
 *    -> 展示时再渲染 -> **跟着主题走** ✅
 *
 * ### 存储格式
 *
 * ```html
 * <span data-type="inline-math" data-latex="E = mc^2"></span>
 * <div data-type="block-math" data-latex="\sum_{i=1}^{n} x_i"></div>
 * ```
 *
 * -> 标签名和 `data-type` 和 `@tiptap/extension-mathematics` **完全一致**
 * -> 这样 TipTap 的 `parseHTML` 能认出来 -> **存进去的能被读出来**
 */

/** 公式节点的 `data-type` 值 */
export const INLINE_MATH_TYPE = 'inline-math';
/** 公式节点的 `data-type` 值（块级） */
export const BLOCK_MATH_TYPE = 'block-math';

/** 公式的两种模式 */
export type FormulaMode = 'inline' | 'block';

/**
 * **公式节点的 `data-type` -> 模式**。
 *
 * ⚠️ **和 `@tiptap/extension-mathematics` 的 `data-type` 保持一致**
 * -> 不一致的话 TipTap 读不出已有内容 ❌
 */
export const FORMULA_TYPE_BY_MODE: Record<FormulaMode, string> = {
  inline: INLINE_MATH_TYPE,
  block: BLOCK_MATH_TYPE,
};

/** 从 `data-type` 反推模式（认不出来 -> `inline`） */
export function formulaModeFromType(type: string | null | undefined): FormulaMode {
  return type === BLOCK_MATH_TYPE ? 'block' : 'inline';
}

/**
 * **常用符号**（输入框里的"符号面板"用）。
 *
 * ⚠️ **只用 LaTeX 标准命令**，不要用需要额外宏包的写法
 * -> `\mathbb` / `\mathcal` / `\boldsymbol` 都是标准命令 ✅
 * -> `\ce{}`（化学）需要 `mhchem` 宏包 -> **不放进来**
 */
export interface FormulaSymbol {
  /** LaTeX 源码 */
  latex: string;
  /** 显示用的名字（tooltip） */
  name: string;
  /** 分类（分组显示） */
  group: 'fraction' | 'root' | 'sum' | 'operator' | 'greek' | 'relation' | 'accent' | 'matrix';
}

/**
 * **常用符号表**（30 个左右）。
 *
 * ⚠️ **顺序 = 显示顺序**，用户最常用的排前面。
 */
export const FORMULA_SYMBOLS: readonly FormulaSymbol[] = [
  // —— 分式 / 根号 ——
  { latex: '\\frac{a}{b}', name: '分式', group: 'fraction' },
  { latex: '\\sqrt{x}', name: '平方根', group: 'root' },
  { latex: '\\sqrt[n]{x}', name: 'n 次根', group: 'root' },

  // —— 求和 / 积分 ——
  { latex: '\\sum_{i=1}^{n}', name: '求和', group: 'sum' },
  { latex: '\\prod_{i=1}^{n}', name: '连乘', group: 'sum' },
  { latex: '\\int_{a}^{b}', name: '积分', group: 'sum' },
  { latex: '\\oint_{C}', name: '环路积分', group: 'sum' },
  { latex: '\\lim_{x \\to 0}', name: '极限', group: 'sum' },

  // —— 上下标 ——
  { latex: 'x^{2}', name: '上标', group: 'operator' },
  { latex: 'x_{i}', name: '下标', group: 'operator' },
  { latex: 'x_{i}^{2}', name: '上下标', group: 'operator' },

  // —— 运算符 ——
  { latex: '\\times', name: '乘号', group: 'operator' },
  { latex: '\\div', name: '除号', group: 'operator' },
  { latex: '\\pm', name: '正负', group: 'operator' },
  { latex: '\\neq', name: '不等于', group: 'operator' },
  { latex: '\\leq', name: '小于等于', group: 'operator' },
  { latex: '\\geq', name: '大于等于', group: 'operator' },
  { latex: '\\approx', name: '约等于', group: 'operator' },
  { latex: '\\infty', name: '无穷', group: 'operator' },
  { latex: '\\partial', name: '偏导', group: 'operator' },
  { latex: '\\nabla', name: '梯度', group: 'operator' },

  // —— 希腊字母 ——
  { latex: '\\alpha', name: 'alpha', group: 'greek' },
  { latex: '\\beta', name: 'beta', group: 'greek' },
  { latex: '\\gamma', name: 'gamma', group: 'greek' },
  { latex: '\\theta', name: 'theta', group: 'greek' },
  { latex: '\\lambda', name: 'lambda', group: 'greek' },
  { latex: '\\mu', name: 'mu', group: 'greek' },
  { latex: '\\sigma', name: 'sigma', group: 'greek' },
  { latex: '\\Delta', name: 'Delta', group: 'greek' },
  { latex: '\\Omega', name: 'Omega', group: 'greek' },

  // —— 关系 / 集合 ——
  { latex: '\\rightarrow', name: '右箭头', group: 'relation' },
  { latex: '\\Rightarrow', name: '双箭头', group: 'relation' },
  { latex: '\\in', name: '属于', group: 'relation' },
  { latex: '\\subset', name: '子集', group: 'relation' },

  // —— 重音 / 字体 ——
  { latex: '\\hat{x}', name: '帽子', group: 'accent' },
  { latex: '\\bar{x}', name: '横线', group: 'accent' },
  { latex: '\\vec{x}', name: '向量', group: 'accent' },
  { latex: '\\mathbb{R}', name: '实数集', group: 'accent' },
];

/** 符号分组的显示顺序和标题（i18n 的 key） */
export const FORMULA_SYMBOL_GROUPS: readonly {
  id: FormulaSymbol['group'];
  /** i18n key（`formula.symbols.<id>`） */
  labelKey: string;
}[] = [
  { id: 'fraction', labelKey: 'formula.symbols.fraction' },
  { id: 'root', labelKey: 'formula.symbols.root' },
  { id: 'sum', labelKey: 'formula.symbols.sum' },
  { id: 'operator', labelKey: 'formula.symbols.operator' },
  { id: 'greek', labelKey: 'formula.symbols.greek' },
  { id: 'relation', labelKey: 'formula.symbols.relation' },
  { id: 'accent', labelKey: 'formula.symbols.accent' },
  { id: 'matrix', labelKey: 'formula.symbols.matrix' },
];

/**
 * **把 KaTeX 的渲染结果包成公式节点的 HTML**（存进编辑器用）。
 *
 * ⚠️ **只存源码**，不存渲染结果 —— 见文件头的说明。
 *
 * @param latex LaTeX 源码
 * @param mode 模式
 * @returns HTML 字符串
 */
export function formulaHtml(latex: string, mode: FormulaMode): string {
  const type = FORMULA_TYPE_BY_MODE[mode];
  const tag = mode === 'block' ? 'div' : 'span';
  return `<${tag} data-type="${type}" data-latex="${escapeAttribute(latex)}"></${tag}>`;
}

/**
 * **从 HTML 里提取公式的 LaTeX 源码**。
 *
 * -> 用于"点公式 -> 打开编辑框"（`onClick` 回调给的是 DOM，读 `data-latex`）
 *
 * @param el 公式节点
 * @returns LaTeX 源码（取不到 -> 空串）
 */
export function readFormulaLatex(el: Element | null | undefined): string {
  if (!el) {
    return '';
  }
  return el.getAttribute('data-latex') ?? '';
}

/**
 * **HTML 属性转义**（`data-latex` 里可能有引号）。
 *
 * ⚠️ LaTeX 源码里常见 `"`（比如 `"\alpha"`）和 `&`
 * -> 不转义 -> **HTML 结构被破坏** ❌
 */
export function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * **KaTeX 的渲染选项**（包的默认）。
 *
 * ⚠️ `throwOnError: false` —— 公式写错时**显示红色错误提示**，而不是抛异常崩掉编辑器
 */
export const KATEX_DEFAULT_OPTIONS = {
  throwOnError: false,
  displayMode: false,
  strict: 'ignore',
} as const;

/**
 * **公式的默认 CDN 字体地址**。
 *
 * ⚠️ **为什么默认走 CDN 而不是打包**：
 * -> 字体有 **20 个 woff2（254 KB）** -> 打进 npm 包 -> 每个装的人都得多下 254 KB
 * -> CDN 有浏览器缓存，**跨站点还能共享** ❌
 * -> 而且**不部署字体也能正常显示**（KaTeX 会回退到系统字体，只是字形不同）
 *
 * -> 宿主可以用 `katexAssetsBase` 覆盖（内网 / 离线环境）
 */
export const KATEX_CDN_FONTS = 'https://cdn.jsdelivr.net/npm/katex@0.18.11/dist/fonts/';

/**
 * **KaTeX 字体地址的 CSS 变量名**。
 *
 * -> 包在 `styles.css` 里给这个变量一个**默认值**（CDN）
 * -> 宿主可以覆盖（指向自己的 CDN / 静态目录）
 */
export const KATEX_FONTS_VAR = '--scpdf-katex-fonts';
