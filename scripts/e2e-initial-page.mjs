/**
 * E2E：`initialPage` 改了要跳 + `viewerRef` 能拿到句柄。
 *
 * ## 用户反馈
 *
 * > "点卡片不跳转"
 *
 * ### 根因（在包里）
 *
 * `PdfViewer.tsx` 的 `initialPage` 只跳一次：
 *
 * ```ts
 * if (initialPageAppliedRef.current === key) return;   // 只跳一次
 * if (initialPage <= 1) { initialPageAppliedRef.current = key; return; }  // 第 1 页也"记一笔"
 * ```
 *
 * -> 打开论文时 `initialPage` 是 1 → 被标记成"这份文档跳过了"
 * -> 之后点引用卡片，`initialPage` 从 1 变 3 → 这个 effect 直接 return
 * -> **宿主传的页码被静默丢掉**
 *
 * ## 现在
 *
 * - key 带上页码（`文档:页码`）→ 宿主改了页码就能跳
 * - `initialPage <= 1` 不打标记 → 之后改成第 3 页还能跳
 * - 新增 `viewerRef`（普通 prop，React 18/19 都能用）+ `onReady` 回调
 *
 * 用法：`node scripts/e2e-initial-page.mjs`
 */

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { E2E_BASE_URL } from './e2e-base.mjs';

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` -> ${detail}` : ''}`);
}

/** 找 playwright 的 chromium */
function findChromium() {
  const cacheRoot = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  if (!existsSync(cacheRoot)) {
    return undefined;
  }
  const dirs = readdirSync(cacheRoot)
    .filter((n) => n.startsWith('chromium-'))
    .map((n) => ({ n, v: Number.parseInt(n.replace('chromium-', ''), 10) || 0 }))
    .sort((a, b) => b.v - a.v);
  return dirs
    .map((d) => join(cacheRoot, d.n, 'chrome-win64', 'chrome.exe'))
    .find((p) => existsSync(p));
}

const browser = await chromium.launch({ executablePath: findChromium() });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });

try {
  await page.goto(`${E2E_BASE_URL}/probe.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(10_000);

  /** 工具栏的页码输入框 */
  const currentPage = () =>
    page.evaluate(() => document.querySelector('.scpdf-toolbar__page-input')?.value ?? '');

  check('页面加载了', (await page.locator('.scpdf-root').count()) > 0);
  check('初始页码是 1', (await currentPage()) === '1', await currentPage());

  // ---- `viewerRef` 要能拿到句柄 ----
  const hasHandle = await page.evaluate(() => window.__probe?.hasHandle?.() ?? false);
  check('**viewerRef 拿到句柄了**', hasHandle === true, String(hasHandle));

  // ---- 宿主改 `initialPage` -> 要跳 ----
  await page.evaluate(() => window.__probe?.setPage?.(3));
  await page.waitForTimeout(2500);
  check(
    '**initialPage 改成 3 -> 跳到第 3 页**',
    (await currentPage()) === '3',
    await currentPage(),
  );

  await page.evaluate(() => window.__probe?.setPage?.(5));
  await page.waitForTimeout(2500);
  check(
    '**initialPage 改成 5 -> 跳到第 5 页**',
    (await currentPage()) === '5',
    await currentPage(),
  );

  // ---- `viewerRef.goToPage()` ----
  await page.evaluate(() => window.__probe?.goToPage?.(7));
  await page.waitForTimeout(2500);
  check(
    '**viewerRef.goToPage(7) -> 跳到第 7 页**',
    (await currentPage()) === '7',
    await currentPage(),
  );
} finally {
  await browser.close();
}

const passed = results.filter((r) => r.ok).length;
console.log(`\n结果：${passed}/${results.length} 通过`);
process.exit(passed === results.length ? 0 : 1);
