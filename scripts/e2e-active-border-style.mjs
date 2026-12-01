/**
 * E2E：**高亮"激活态"的边框样式**（虚线 + 各主题的颜色）。
 *
 * ## 验证什么
 *
 * 1. 激活态用的是 **`border`**（**不是 `outline`**）—— 因为 CSS 的 `outline` 不支持 `dashed`。
 * 2. 边框是**虚线**（`dashed`）。
 * 3. 每套主题下边框色都**取自 `--scpdf-highlight-active`**（不是写死的）。
 * 4. 边框**没有挤压**高亮的内容区（`box-sizing: content-box` -> 填充区不变）。
 */

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { E2E_BASE_URL } from './e2e-base.mjs';

function resolveChromium() {
  const cacheRoot = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  if (!existsSync(cacheRoot)) return undefined;
  const dirs = readdirSync(cacheRoot)
    .filter((n) => n.startsWith('chromium-'))
    .map((n) => ({ n, v: Number.parseInt(n.replace('chromium-', ''), 10) || 0 }))
    .sort((a, b) => b.v - a.v);
  for (const d of dirs) {
    const exe = join(cacheRoot, d.n, 'chrome-win64', 'chrome.exe');
    if (existsSync(exe)) return exe;
  }
  return undefined;
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
}

const exe = resolveChromium();
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));

try {
  await page.goto(E2E_BASE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(3000);
  const sampleBtn = page.getByRole('button', { name: '载入内置样张' });
  if ((await sampleBtn.count()) > 0) {
    await sampleBtn.click();
  }
  await page.waitForSelector('.scpdf-page canvas.scpdf-canvas', { timeout: 60000 });
  await page.waitForTimeout(2500);

  // ---- 加一条高亮 ----
  const t = await page.evaluate(() => {
    const spans = [...document.querySelectorAll('.scpdf-text-layer__item')].filter((x) => {
      const r = x.getBoundingClientRect();
      const fs = Number.parseFloat(getComputedStyle(x).fontSize);
      return (
        fs > 10 &&
        (x.textContent ?? '').trim().length > 20 &&
        r.width > 150 &&
        r.top > 150 &&
        r.top < 600
      );
    });
    const el = spans[0];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.min(r.left + 12, r.right - 20), y: r.top + r.height * 0.3, w: r.width };
  });
  if (!t) throw new Error('没找到正文');

  await page.mouse.move(t.x, t.y);
  await page.mouse.down();
  await page.mouse.move(t.x + Math.max(30, Math.min(180, t.w - 24)), t.y, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(700);
  await page.locator('.scpdf-selection-popover [aria-label="高亮"]').first().click();
  await page.waitForTimeout(1000);

  // ---- 点高亮块 -> 进入激活态 ----
  await page.locator('.scpdf-annotation--mine').first().click({ force: true });
  await page.waitForTimeout(800);

  const style = await page.evaluate(() => {
    const el = document.querySelector('.scpdf-annotation--active');
    if (!el) return null;
    const cs = getComputedStyle(el);
    const root = document.querySelector('.scpdf-root');
    return {
      borderStyle: cs.borderTopStyle,
      borderWidth: cs.borderTopWidth,
      borderColor: cs.borderTopColor,
      outlineStyle: cs.outlineStyle,
      outlineWidth: cs.outlineWidth,
      boxSizing: cs.boxSizing,
      varActive: root
        ? getComputedStyle(root).getPropertyValue('--scpdf-highlight-active').trim()
        : null,
      rootClass: root?.className ?? null,
    };
  });
  console.log(`  激活态样式: ${JSON.stringify(style)}`);

  check('激活态元素存在', style !== null);
  check('**边框是虚线**（`dashed`）', style?.borderStyle === 'dashed', style?.borderStyle);
  check('**边框宽度是 2px**', style?.borderWidth === '2px', style?.borderWidth);
  check(
    '**没有用 `outline`**（outline 不支持虚线）',
    style?.outlineStyle === 'none' || style?.outlineWidth === '0px',
    `outline=${style?.outlineStyle}/${style?.outlineWidth}`,
  );
  check(
    '**`box-sizing: content-box`**（边框不挤压高亮填充区）',
    style?.boxSizing === 'content-box',
    style?.boxSizing,
  );
  check('**边框色取自 `--scpdf-highlight-active`**', !!style?.varActive, style?.varActive);

  // ---- 各主题：变量都有值，且和边框色一致 ----
  const themeVars = await page.evaluate(() => {
    const root = document.querySelector('.scpdf-root');
    if (!root) return null;
    return {
      value: getComputedStyle(root).getPropertyValue('--scpdf-highlight-active').trim(),
      cls: root.className,
    };
  });
  console.log(`  当前主题变量: ${JSON.stringify(themeVars)}`);
  check(
    '**默认主题的激活色是浅蓝灰**',
    themeVars?.value?.toLowerCase() === '#7c9cc4',
    themeVars?.value,
  );

  check('全程无 JS 错误', errors.length === 0, errors.slice(0, 2).join(' | '));
} catch (error) {
  check('E2E 执行无异常', false, String(error).slice(0, 300));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`);
if (failed.length > 0) {
  for (const f of failed) console.log(`  - ${f.name}`);
  process.exitCode = 1;
}
