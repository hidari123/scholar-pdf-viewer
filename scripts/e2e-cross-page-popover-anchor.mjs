/**
 * E2E：**跨页选区时浮层的锚点**（真 bug 回归）。
 *
 * ## 用户反馈
 *
 * > "如果是跨页选择的话 批注按钮会出现在这一页右上角"
 *
 * ## 根因
 *
 * -> 跨页拖选会触发**自动滚动** -> 选区里**绝大多数矩形留在视口外**
 * -> 实测（视口 1442×900）：659 个 rect，646 个在视口下方
 *    -> 最后一个 rect：top=1809（比视口底低 909px）
 *    -> 最后一个**可见** rect：top=868（用户手指松开的地方）
 * -> 之前锚点取"**最后一个** rect" -> 锚点在屏幕外 909px
 * -> 定位时判定"上下都放不下" -> 被 clamp 到**视口边角** ❌
 *    （实测浮层跑到 `top=854`，贴在屏幕右下角）
 *
 * ## 修法
 *
 * -> 锚点取"**最后一个与视口相交**的 rect" -> 贴着用户手指松开的地方 ✅
 *
 * ## 验证什么
 *
 * 1. 跨页拖选后，浮层**贴着最后一个可见的选区行**（间距 8px）
 * 2. 浮层**不在视口边角**（离最后可见行的距离要小）
 * 3. 浮层的**水平位置**跟着选区（不是贴在屏幕某处）
 * 4. 全程无 JS 错误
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
const page = await browser.newPage({ viewport: { width: 1442, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));

try {
  await page.goto(E2E_BASE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(4000);
  await page.waitForFunction(
    () => document.querySelectorAll('.scpdf-text-layer__item').length > 50,
    { timeout: 30000 },
  );
  await page.waitForTimeout(2000);

  // ---- 选一段正文 ----
  const start = await page.evaluate(() => {
    const items = [...document.querySelectorAll('.scpdf-text-layer__item')];
    const sp = items.find((s) => {
      const r = s.getBoundingClientRect();
      const t = (s.textContent ?? '').trim();
      return t.length > 25 && r.top > 200 && r.bottom < 380 && r.width > r.height;
    });
    if (!sp) return null;
    const r = sp.getBoundingClientRect();
    return { x: Math.round(r.left + 5), y: Math.round(r.top + r.height / 2) };
  });

  if (!start) {
    check('找到可拖选的正文', false);
    throw new Error('没找到正文');
  }
  check('找到可拖选的正文', true);

  // ---- 往下拖，触发自动滚动（跨页选区）----
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 80, start.y + 40, { steps: 5 });
  for (let i = 0; i < 30; i += 1) {
    await page.mouse.move(start.x + 80, 850, { steps: 2 });
    await page.waitForTimeout(120);
  }
  await page.mouse.up();
  await page.waitForTimeout(1500);

  // ---- 量：浮层 vs 最后一个【可见】的 rect ----
  const info = await page.evaluate(() => {
    const sel = window.getSelection();
    const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
    const rects = range ? Array.from(range.getClientRects()) : [];
    const vh = window.innerHeight;

    // ⚠️ **和浮层用同一个锚点规则**（最后一个与视口相交的 rect）
    let visible = null;
    for (let i = rects.length - 1; i >= 0; i -= 1) {
      const r = rects[i];
      if (r && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh) {
        visible = r;
        break;
      }
    }

    // ⚠️ **对比：旧的规则**（最后一个 rect，不管在不在视口内）
    const last = rects.length ? rects[rects.length - 1] : null;

    const pop = document.querySelector('.scpdf-selection-popover');
    const pr = pop?.getBoundingClientRect();

    return {
      rectCount: rects.length,
      viewportHeight: vh,
      visible: visible
        ? {
            top: Math.round(visible.top),
            bottom: Math.round(visible.bottom),
            left: Math.round(visible.left),
            right: Math.round(visible.right),
          }
        : null,
      lastRectTop: last ? Math.round(last.top) : null,
      popover: pr
        ? {
            top: Math.round(pr.top),
            bottom: Math.round(pr.bottom),
            left: Math.round(pr.left),
            right: Math.round(pr.right),
          }
        : null,
    };
  });

  console.log(`  选区矩形数=${info.rectCount} 视口高=${info.viewportHeight}`);
  console.log(
    `  最后一个 rect top=${info.lastRectTop} / 最后一个可见 rect top=${info.visible?.top}`,
  );

  check('跨页拖选产生了大量矩形（>100）', info.rectCount > 100, `${info.rectCount} 个`);
  check(
    '**确实有矩形留在视口外**（复现了 bug 的前提）',
    info.lastRectTop !== null && info.lastRectTop > info.viewportHeight,
    `最后一个 rect top=${info.lastRectTop} > 视口 ${info.viewportHeight}`,
  );
  check('浮层出现了', info.popover !== null);

  if (info.popover && info.visible) {
    // ⚠️ **间距**：浮层贴在可见行上方或下方（gap=8）
    const gapBelow = info.popover.top - info.visible.bottom;
    const gapAbove = info.visible.top - info.popover.bottom;
    const distance = Math.min(Math.abs(gapBelow), Math.abs(gapAbove));

    check(
      '**浮层贴着最后一个可见的选区行**（间距 8px）',
      distance <= 30,
      `上方间距=${gapAbove} 下方间距=${gapBelow}`,
    );

    check(
      '**浮层不在视口边角**（之前会被 clamp 到右下角）',
      info.popover.top < info.viewportHeight - 60,
      `浮层 top=${info.popover.top}（视口高 ${info.viewportHeight}）`,
    );

    // ⚠️ **水平方向**：浮层应该水平居中在选区附近
    const selCenter = (info.visible.left + info.visible.right) / 2;
    const popCenter = (info.popover.left + info.popover.right) / 2;
    check(
      '**浮层水平位置跟着选区**（不是贴在屏幕某处）',
      Math.abs(selCenter - popCenter) < 200,
      `选区中心=${Math.round(selCenter)} 浮层中心=${Math.round(popCenter)}`,
    );
  }

  check('全程无 JS 错误', errors.length === 0, errors.slice(0, 2).join(' | '));
} catch (error) {
  check('E2E 执行无异常', false, String(error).slice(0, 200));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`);
if (failed.length > 0) {
  for (const f of failed) console.log(`  - ${f.name}`);
  process.exitCode = 1;
}
