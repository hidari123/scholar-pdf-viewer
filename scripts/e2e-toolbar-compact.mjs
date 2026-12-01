/**
 * E2E：**窄屏时工具栏折叠成「更多」下拉**。
 *
 * 用户反馈：
 * > "页面很窄的时候 包内置工具栏现在有点丑 是滚动的
 * >   有没有别的方案呢 比如说窄的时候分组变成下拉框之类的"
 *
 * ## 验证什么
 *
 * 1. 宽屏时：按钮**平铺**，没有「更多」按钮
 * 2. 窄屏时：右组的"偶尔用"按钮**收进「更多」**，缩放三件套**保留在外面**
 * 3. 窄屏时：**没有横向滚动条**（不再滚动）
 * 4. 点「更多」-> 下拉展开 -> 里面有那些被折叠的按钮 -> 点一个能执行
 * 5. 下拉菜单**没被裁掉**（`position: fixed` + JS 算位置）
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

  /** 读工具栏右组的状态 */
  const state = () =>
    page.evaluate(() => {
      const toolbar = document.querySelector('.scpdf-toolbar');
      const right = document.querySelector('.scpdf-toolbar__right');
      const btn = (label) =>
        right?.querySelector(`[aria-label="${label}"]`) ??
        document.querySelector(`[aria-label="${label}"]`);
      return {
        toolbarWidth: Math.round(toolbar?.clientWidth ?? 0),
        rightScrollWidth: right?.scrollWidth ?? 0,
        rightClientWidth: right?.clientWidth ?? 0,
        hasOverflowBtn: !!document.querySelector('.scpdf-toolbar__btn--overflow'),
        overflowMenuOpen: !!document.querySelector('.scpdf-toolbar__overflow-menu'),
        // 保留在外面的（缩放三件套）
        hasZoomOut: !!btn('缩小'),
        hasScale: !!document.querySelector('.scpdf-toolbar__scale'),
        hasZoomIn: !!btn('放大'),
        // 被折叠的
        hasPrint: !!btn('打印'),
        hasFitWidth: !!btn('适应宽度'),
        hasImport: !!btn('导入高亮'),
        hasClear: !!btn('清除全部高亮'),
        // 右组里可见的按钮总数
        visibleRightButtons: right?.querySelectorAll('button').length ?? 0,
      };
    });

  // ---- ① 宽屏 ----
  const wide = await state();
  console.log(`  宽屏(${wide.toolbarWidth}px):`, JSON.stringify(wide));
  check('宽屏时：没有「更多」按钮', wide.hasOverflowBtn === false);
  check('宽屏时：按钮平铺（打印在）', wide.hasPrint === true);
  check(
    '宽屏时：右组**没有**横向溢出',
    wide.rightScrollWidth <= wide.rightClientWidth + 1,
    `scroll=${wide.rightScrollWidth} client=${wide.rightClientWidth}`,
  );

  // ---- ② 窄屏（缩窄视口）----
  await page.setViewportSize({ width: 420, height: 900 });
  await page.waitForTimeout(1200);

  const narrow = await state();
  console.log(`  窄屏(${narrow.toolbarWidth}px):`, JSON.stringify(narrow));
  check('窄屏时：出现「更多」按钮', narrow.hasOverflowBtn === true);
  check(
    '窄屏时：缩放三件套**保留在外面**',
    narrow.hasZoomOut && narrow.hasScale && narrow.hasZoomIn,
  );
  check('窄屏时：打印被折叠', narrow.hasPrint === false);
  check('窄屏时：适应宽度被折叠', narrow.hasFitWidth === false);
  check(
    '**窄屏时：右组不再横向滚动**',
    narrow.rightScrollWidth <= narrow.rightClientWidth + 1,
    `scroll=${narrow.rightScrollWidth} client=${narrow.rightClientWidth}`,
  );
  check(
    '**窄屏时：右组按钮明显变少**',
    narrow.visibleRightButtons < wide.visibleRightButtons,
    `${wide.visibleRightButtons} -> ${narrow.visibleRightButtons}`,
  );

  // ---- ③ 点「更多」→ 下拉展开 ----
  await page.locator('.scpdf-toolbar__btn--overflow').click();
  await page.waitForTimeout(600);

  const opened = await state();
  check('点「更多」：下拉展开', opened.overflowMenuOpen === true);

  const menuItems = await page.evaluate(() => {
    const menu = document.querySelector('.scpdf-toolbar__overflow-menu');
    if (!menu) return [];
    const r = menu.getBoundingClientRect();
    return {
      labels: [...menu.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? ''),
      rect: { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width) },
      viewportH: window.innerHeight,
      viewportW: window.innerWidth,
      // 菜单是不是完整在视口里（没被裁）
      fullyVisible: r.top >= 0 && r.left >= 0 && r.right <= window.innerWidth + 1,
      position: getComputedStyle(menu).position,
    };
  });
  console.log('  下拉内容:', JSON.stringify(menuItems));
  check(
    '下拉里有"打印"',
    menuItems.labels?.some((l) => l.includes('打印')),
    menuItems.labels?.join(' / '),
  );
  check(
    '下拉里有"适应宽度"',
    menuItems.labels?.some((l) => l.includes('适应宽度')),
  );
  check(
    '下拉里有导出项',
    menuItems.labels?.some((l) => l.includes('导出')),
  );
  check(
    '**下拉用 `position: fixed`**（不会被祖先的 overflow 裁掉）',
    menuItems.position === 'fixed',
    menuItems.position,
  );
  check(
    '**下拉完整在视口里**（没被裁）',
    menuItems.fullyVisible === true,
    `rect=${JSON.stringify(menuItems.rect)} viewport=${menuItems.viewportW}x${menuItems.viewportH}`,
  );

  // ---- ④ 点菜单里的一项 -> 能执行 ----
  /*
   * ⚠️ **点"清除全部高亮"，不要点"打印"**。
   *
   * -> 打印会调 `window.print()` -> headless Chromium **直接崩**（Page crashed）
   *    -> 测不出菜单项有没有被点到
   * -> "清除全部高亮"是纯 DOM 操作 -> 能真实验证"点了有反应"
   */
  const clearItem = page
    .locator('.scpdf-toolbar__overflow-menu button')
    .filter({ hasText: '清除全部高亮' })
    .first();
  const clearCount = await clearItem.count();
  check('下拉里有"清除全部高亮"按钮（可点）', clearCount > 0);
  if (clearCount > 0) {
    await clearItem.click();
    await page.waitForTimeout(700);
    const after = await state();
    check('点完菜单项后：下拉关闭', after.overflowMenuOpen === false);
  }

  // ---- ⑤ 变宽 -> 恢复平铺 ----
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.waitForTimeout(1200);
  const back = await state();
  check('变宽后：「更多」按钮消失', back.hasOverflowBtn === false);
  check('变宽后：按钮恢复平铺', back.hasPrint === true);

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
