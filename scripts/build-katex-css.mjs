/*
 * 构建 **KaTeX 的 CSS**（`dist/katex.css`）。
 *
 * ## 为什么包要自带 KaTeX 的 CSS
 *
 * → 公式渲染**必须有** KaTeX 的 CSS（`.katex {...}` 那一大堆）
 * → 宿主如果自己引 `katex/dist/katex.min.css`，那 CSS 里的字体路径是
 *   **相对 CSS 所在位置**的（`url(fonts/KaTeX_Main-Regular.woff2)`）
 * → 而我们的 CSS 在 `dist/katex.css`，字体在**别的地方** -> 路径对不上 ❌
 *
 * ## 怎么解决
 *
 * → **构建时把字体路径换成 CSS 变量**：
 *
 * ```css
 * src: url(var(--scpdf-katex-fonts, https://cdn.../fonts/)/KaTeX_Main-Regular.woff2) format("woff2")
 * ```
 *
 * → 这样字体地址**完全由 CSS 变量决定**：
 *   - 默认：CDN（`--scpdf-katex-fonts` 有默认值）
 *   - 宿主可覆盖：`.scpdf-root { --scpdf-katex-fonts: "/static/katex/fonts/" }`
 *
 * ⚠️ **只留 woff2**（去掉 woff / ttf）：
 * → 字体从 60 个（1051 KB）降到 20 个（254 KB）
 * → woff2 是**所有现代浏览器**都支持的
 * → 少 40 个 HTTP 请求
 *
 * ⚠️ **KaTeX 的 CSS 是全局的**（`.katex {...}` 会污染宿主页面）
 * → 所以**只导出，不自动注入** -> 宿主自己决定要不要引
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** KaTeX 的 CSS 源文件（宿主装了 katex 才有） */
const KATEX_CSS_CANDIDATES = [
  'node_modules/katex/dist/katex.min.css',
  'node_modules/katex/dist/katex.css',
];

/** CSS 变量的名字（要和 `src/core/editor/formula.ts` 里的 `KATEX_FONTS_VAR` 一致） */
const FONTS_VAR = '--scpdf-katex-fonts';

/** 默认字体地址（CDN） */
const DEFAULT_FONTS = 'https://cdn.jsdelivr.net/npm/katex@0.18.11/dist/fonts/';

/**
 * **把 KaTeX 的 CSS 处理成"字体走 CSS 变量"的版本**。
 *
 * ⚠️ **不能写成一个正则同时做两件事**（`var(...)` 里的括号和正则的分组会打架，
 *    会报 `Unterminated group`）。
 * → 所以拆成两步：先替换路径，再删掉多余的格式。
 *
 * @param css 原始 CSS
 * @returns 处理后的 CSS
 */
export function processKatexCss(css) {
  let out = css;

  /*
   * ⚠️ **顺序很重要**：
   * -> 先把"三段备选源"压成一段（此时路径还是 `fonts/xxx`，好匹配）
   * -> **再**把路径换成 CSS 变量
   * -> 反过来的话，变量默认值里的 `https://` 会把正则搞乱 ❌
   */

  // ② 只留 woff2（去掉 woff / ttf 的备选源）
  //
  // ⚠️ **不能直接匹配 `var(...)`** —— 变量默认值里有 `https://...`，里面的 `/` 和 `:` 会干扰匹配。
  // -> 办法：**先把三段备选源整体替换掉**，再单独修 woff2 那段。
  //
  // 原始形态：
  // ```
  // src:url(fonts/X.woff2) format("woff2"),url(fonts/X.woff) format("woff"),url(fonts/X.ttf) format("truetype")
  // ```
  //
  // ⚠️ **顺序很重要**：先做"三段 -> 一段"的替换（此时还是 `fonts/` 路径，好匹配），
  //    **再**做"路径 -> CSS 变量"的替换。
  out = out.replace(
    /src:url\(([^)]*\.woff2)\) format\("woff2"\),url\([^)]*\.woff\) format\("woff"\),url\([^)]*\.ttf\) format\("truetype"\)/g,
    'src:url($1) format("woff2")',
  );

  // ③ 字体路径 -> CSS 变量
  out = out.replaceAll(/url\(fonts\/([^)]+)\)/g, `url(var(${FONTS_VAR}, ${DEFAULT_FONTS})/$1)`);

  return out;
}

/**
 * **构建 KaTeX 的 CSS**（宿主没装 katex 就跳过）。
 *
 * @returns 处理后的 CSS（没有 -> null）
 */
export function buildKatexCss() {
  const src = KATEX_CSS_CANDIDATES.find((p) => existsSync(p));
  if (!src) {
    /*
     * ⚠️ **没装 katex 也要能构建** ❌ 不能让构建挂掉 ✅
     * -> `katex` 是 peerDependency -> 宿主可能没装
     * -> -> 产物里没有 `dist/katex.css` -> 宿主自己引 CDN 的
     */
    console.warn('[build] 警告: 找不到 katex 的 CSS，产物里没有 katex.css');
    return null;
  }

  const raw = readFileSync(src, 'utf8');
  const css = processKatexCss(raw);
  mkdirSync('dist', { recursive: true });
  writeFileSync(join('dist', 'katex.css'), css, 'utf8');

  const fontsLeft = (css.match(/url\(var\(/g) ?? []).length;
  console.log(
    `[build] katex.css: ${(raw.length / 1024).toFixed(1)} KB -> ${(css.length / 1024).toFixed(1)} KB` +
      `（${fontsLeft} 个字体引用，全部走 CSS 变量）`,
  );
  return css;
}
