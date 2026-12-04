/**
 * E2E：**跨页批注的便利贴图标位置**（真 bug 回归）。
 *
 * ## 用户反馈
 *
 * > "跨页面的高亮还是在跨页的第一页的页面右上角出现了"
 *
 * ## 根因（实测复现）
 *
 * -> `StickyNoteLayer` 是**每页渲染一次**的
 * -> 它按 `highlight.position.pageNumber` 判断"这条高亮是不是我的页"
 *    -> 那是**并集包围盒**的页码 -> 跨页高亮时 = **第 1 页**
 *    -> -> 便利贴图标**只可能出现在第 1 页** ❌
 * -> 而且锚点是**跨页矩形的并集** -> 两页坐标系混在一起
 *    -> 求出来的 `right` / `top` = **第 1 页的右上角** ❌
 * -> 实测（修复前）：便利贴在 `页=1, left=1329, top=-1093`
 *    -> 第 1 页的范围是 x 36..1406, y -1161..658 -> 正好是**右上角** ❌
 *
 * ## 修法（用户确认的语义）
 *
 * -> 便利贴图标贴在**最后一页**（用户手指松开的地方）
 * -> 一条跨页批注**只画一个**图标
 * -> 锚点只用**那一页**的矩形求并集
 *
 * ## 验证什么
 *
 * 1. 跨页高亮 -> 高亮块横跨两页
 * 2. 便利贴图标在**最后一页**
 * 3. 便利贴图标**只有一个**
 * 4. 便利贴图标**在页面范围内**（不是页外的角上）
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
const page = await browser.newPage({ viewport: { width: 1442, height: 732 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));

try {
  await page.goto(E2E_BASE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(4500);
  await page.waitForFunction(
    () => document.querySelectorAll('.scpdf-text-layer__item').length > 50,
    { timeout: 30000 },
  );
  await page.waitForTimeout(2000);

  // ---- 滚到第 1 页底部（让第 1 页最后一行在视口里）----
  await page.evaluate(() => {
    document.querySelector('.scpdf-container').scrollTop = 1300;
  });
  await page.waitForTimeout(1500);

  const start = await page.evaluate(() => {
    const p1 = document.querySelector('.scpdf-page');
    const spans = [...p1.querySelectorAll('.scpdf-text-layer__item')];
    const last = spans[spans.length - 1];
    const r = last.getBoundingClientRect();
    const pr = p1.getBoundingClientRect();
    return {
      x: Math.round(r.x + 4),
      y: Math.round(r.y + r.height / 2),
      page1Bottom: Math.round(pr.bottom),
    };
  });
  check('找到第 1 页的最后一行', !!start);

  // ---- 往下拖到第 2 页（跨页选区）----
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 60, start.y, { steps: 5 });
  await page.mouse.move(start.x + 60, start.page1Bottom + 30, { steps: 8 });
  await page.waitForTimeout(300);
  await page.mouse.up();
  await page.waitForTimeout(1500);

  // ---- 加批注（浮层里的按钮）----
  const noteBtn = page.locator('.scpdf-selection-popover button[aria-label="加批注"]').first();
  check('选区浮层里有"加批注"按钮', (await noteBtn.count()) > 0);
  await noteBtn.click();
  await page.waitForTimeout(3000);

  // ---- 保存 ----
  const save = page.locator('.scpdf-annotation-dialog__btn--primary');
  check('批注弹窗有"保存"按钮', (await save.count()) > 0);
  if ((await save.count()) > 0) {
    await save.first().click();
    await page.waitForTimeout(2000);
  }

  // ---- 量 ----
  const info = await page.evaluate(() => {
    const pageOf = (el) => {
      let n = el;
      while (n && !n.getAttribute?.('data-page-number')) n = n.parentElement;
      return n?.getAttribute('data-page-number') ?? '?';
    };

    const pages = [...document.querySelectorAll('.scpdf-page')].slice(0, 3).map((el) => {
      const r = el.getBoundingClientRect();
      return {
        页: el.getAttribute('data-page-number'),
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        left: Math.round(r.left),
        right: Math.round(r.right),
      };
    });

    const notes = [...document.querySelectorAll('.scpdf-sticky-note')].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        页: pageOf(el),
        left: Math.round(r.left),
        top: Math.round(r.top),
      };
    });

    const annsByPage = {};
    for (const el of document.querySelectorAll('.scpdf-annotation')) {
      const p = pageOf(el);
      annsByPage[p] = (annsByPage[p] ?? 0) + 1;
    }

    return { pages, notes, annsByPage };
  });

  console.log(
    `  高亮块分布: ${JSON.stringify(info.annsByPage)}  便利贴: ${JSON.stringify(info.notes)}`,
  );

  // ① 高亮确实横跨两页
  const pageKeys = Object.keys(info.annsByPage);
  check(
    '**高亮块横跨两页**（复现了 bug 的前提）',
    pageKeys.length >= 2,
    `分布 ${JSON.stringify(info.annsByPage)}`,
  );

  // ② 只有一个便利贴
  check('**便利贴只有一个**（不是每页一个）', info.notes.length === 1, `${info.notes.length} 个`);

  const note = info.notes[0];
  if (note) {
    const lastPage = String(Math.max(...pageKeys.map(Number)));
    check(
      '**便利贴在【最后一页】**（用户手指松开的地方）',
      note.页 === lastPage,
      `便利贴在第 ${note.页} 页，最后一页是第 ${lastPage} 页`,
    );

    const pg = info.pages.find((p) => p.页 === note.页);
    check(
      '**便利贴在页面范围内**（不是跑到页外的角上）',
      !!pg &&
        note.left >= pg.left &&
        note.left <= pg.right &&
        note.top >= pg.top &&
        note.top <= pg.bottom,
      `图标 (${note.left}, ${note.top}) / 页 x ${pg?.left}..${pg?.right}, y ${pg?.top}..${pg?.bottom}`,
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
