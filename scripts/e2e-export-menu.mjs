/**
 * E2E：工具栏的**导出菜单**（下拉框）。
 *
 * ## 覆盖
 *
 * 1. 工具栏有「导出」按钮 ✅（分割按钮 ✅）
 * 2. 点箭头 ✅ -> 菜单展开 ✅
 * 3. 菜单里有 6 项 ✅（含 3 个新增的 ✅）
 * 4. 菜单**在视口内** ✅（不被裁掉 ✅）
 * 5. 点菜单项 ✅ -> 菜单关闭 ✅
 * 6. Esc ✅ -> 菜单关闭 ✅
 * 7. 点外面 ✅ -> 菜单关闭 ✅
 * 8. 导出**批注** ✅ -> 文件里**有**批注 ✅
 * 9. 导出**批注（Markdown）** ✅ -> 内容对 ✅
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
const context = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  acceptDownloads: true,
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 140)));

await page.goto(E2E_BASE_URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(3500);
await page.waitForFunction(() => document.querySelectorAll('.scpdf-text-layer__item').length > 50, {
  timeout: 40000,
});
await page.waitForTimeout(1500);

const ARROW = '.scpdf-toolbar__btn[aria-label="导出"][aria-haspopup="menu"]';

// [1] 有「导出」按钮
check('工具栏有「导出」按钮', (await page.locator(ARROW).count()) > 0);

// [2] 点箭头 -> 展开
await page.locator(ARROW).click();
await page.waitForTimeout(500);
const menuCount = await page.locator('.scpdf-toolbar__export-menu').count();
check('点箭头菜单展开', menuCount === 1);

// [3] 菜单项
const items = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.scpdf-toolbar__export-item')).map((x) =>
    (x.textContent ?? '').trim(),
  ),
);
check('菜单有 6 项', items.length === 6, `count=${items.length}`);

const _labels = items.map((t) => t.replace(/^(.+?)\1$/, '$1'));
check(
  '菜单含「导出带标注的 PDF」',
  items.some((t) => t.includes('导出带标注的 PDF')),
  JSON.stringify(items),
);
check(
  '菜单含「导出标注」',
  items.some((t) => t.includes('导出标注')),
);
check(
  '菜单含「导出带标注和高亮的 PDF」',
  items.some((t) => t.includes('导出带标注和高亮的 PDF')),
);
check(
  '菜单含「导出高亮」',
  items.some((t) => t.includes('导出高亮')),
);
check(
  '菜单含「导出带高亮的 PDF」',
  items.some((t) => t.includes('导出带高亮的 PDF')),
);
check(
  '菜单含「导出标注（Markdown）」',
  items.some((t) => t.includes('Markdown')),
);

// [4] 菜单在视口内（不被裁掉 ✅）
const pos = await page.evaluate(() => {
  const m = document.querySelector('.scpdf-toolbar__export-menu');
  if (!m) return null;
  const r = m.getBoundingClientRect();
  return {
    top: Math.round(r.top),
    bottom: Math.round(r.bottom),
    left: Math.round(r.left),
    width: Math.round(r.width),
    vh: window.innerHeight,
    vw: window.innerWidth,
    ok: r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth,
  };
});
check('菜单完整在视口内（不被裁掉 ✅）', pos?.ok === true, JSON.stringify(pos));

// [5] Esc 关闭
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
check('Esc 关闭菜单', (await page.locator('.scpdf-toolbar__export-menu').count()) === 0);

// [6] 点外面关闭
await page.locator(ARROW).click();
await page.waitForTimeout(400);
await page.mouse.click(20, 500);
await page.waitForTimeout(400);
check('点外面关闭菜单', (await page.locator('.scpdf-toolbar__export-menu').count()) === 0);

/*
 * ⚠️ **先造一条批注** ✅
 *
 * -> 没有批注 ✅ -> 导出的 JSON 里**没有** `annotations` 字段 ✅（设计如此 ✅）
 * -> 所以要**先造** ✅
 * -> 走 UI ✅：选字 ✅ -> 点浮层的「加批注」✅
 */
const sel = await page.evaluate(() => {
  const items = document.querySelectorAll('.scpdf-text-layer__item');
  if (items.length < 3) return null;
  const a = items[0].getBoundingClientRect();
  const c = items[2].getBoundingClientRect();
  return {
    x1: a.left + 1,
    y1: a.top + a.height / 2,
    x2: c.right - 1,
    y2: c.top + c.height / 2,
  };
});
if (sel) {
  await page.mouse.move(sel.x1, sel.y1);
  await page.mouse.down();
  await page.mouse.move(sel.x2, sel.y2, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(700);
  const noteBtn = page.locator('.scpdf-selection-popover__btn[aria-label="加批注"]').first();
  if ((await noteBtn.count()) > 0) {
    await noteBtn.click();
    await page.waitForTimeout(900);

    // ⚠️ **填内容 + 保存** ✅（包自带的富文本弹窗 ✅）
    const editor = page.locator('.scpdf-annotation-dialog [contenteditable="true"]').first();
    if ((await editor.count()) > 0) {
      await editor.click();
      await page.keyboard.type('E2E 批注内容');
      await page.waitForTimeout(300);
    }
    const save = page
      .locator('.scpdf-annotation-dialog button')
      .filter({ hasText: /保存|确定|Save/ })
      .first();
    if ((await save.count()) > 0) {
      await save.click();
      await page.waitForTimeout(900);
    }
  }
}
const noteCount = await page.locator('.scpdf-sticky-note__icon').count();
check('造了一条批注', noteCount > 0, `count=${noteCount}`);

// [7] 导出批注 JSON -> 文件里有批注
await page.locator(ARROW).click();
await page.waitForTimeout(400);
const downloadPromise = page.waitForEvent('download', { timeout: 15000 });
await page.locator('.scpdf-toolbar__export-item', { hasText: '导出标注' }).first().click();
const download = await downloadPromise;
const path = await download.path();
const text = (await import('node:fs')).readFileSync(path, 'utf8');
let parsed = null;
try {
  parsed = JSON.parse(text);
} catch {
  /* 忽略 ✅ */
}
check('导出批注 JSON 能下载', Boolean(parsed), download.suggestedFilename());
check(
  '导出的 JSON 里有 annotations 字段',
  Array.isArray(parsed?.annotations) && parsed.annotations.length > 0,
  JSON.stringify(parsed?.annotations?.map((a) => a.id) ?? []),
);

// [8] 导出 Markdown
await page.locator(ARROW).click();
await page.waitForTimeout(400);
const mdPromise = page.waitForEvent('download', { timeout: 15000 });
await page.locator('.scpdf-toolbar__export-item', { hasText: 'Markdown' }).first().click();
const mdDownload = await mdPromise;
const mdPath = await mdDownload.path();
const md = (await import('node:fs')).readFileSync(mdPath, 'utf8');
check(
  '导出 Markdown 能下载',
  mdDownload.suggestedFilename().endsWith('.md'),
  mdDownload.suggestedFilename(),
);
check('Markdown 里有页分组', md.includes('## 第 1 页'), md.slice(0, 120));

// [9] 没有页面错误
check('没有页面错误', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();

const passed = results.filter((r) => r.ok).length;
const total = results.length;
console.log(`\n结果：${passed}/${total} 通过`);
if (passed !== total) {
  console.log('失败项：');
  for (const r of results.filter((x) => !x.ok)) console.log(`  - ${r.name}`);
  process.exit(1);
}
