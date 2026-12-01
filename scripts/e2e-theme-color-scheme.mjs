/**
 * E2E：**每套主题的 `color-scheme`**（浏览器原生 UI 的配色）。
 *
 * 用户反馈：
 * > "暗色模式或者高对比度或者护眼模式或者纸张模式的时候
 * >   输入页码旁边的上下小三角形 展示不对 还是背景是白色的 内部是灰色的
 * >   需要按照模式进行适配"
 *
 * ## 根因
 *
 * -> 浏览器画的原生控件（**数字输入框的上下小三角** / **滚动条** /
 *    焦点环）**不听**页面的 `background` / `color`
 * -> 它们只听 **`color-scheme`** 这个属性
 * -> 全仓库一个 `color-scheme` 都没写 -> 浏览器以为自己在**亮色**环境
 *    -> 深色主题下就是"白底灰三角"
 *
 * ## 验证什么
 *
 * 1. 每套主题的 `color-scheme` **和它的底色明度一致**
 * 2. `auto` 主题**跟随系统**（系统的暗色 -> `dark`）
 * 3. 页码输入框**继承**了根节点的 `color-scheme`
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

/**
 * 每套主题的**预期** `color-scheme`。
 *
 * ⚠️ **按【底色明度】定**，不是按主题名字：
 * -> `sepia` 名字叫"深色护眼"，但底色 `#f2ece0` 是**浅**的 -> `light`
 * -> `paper` 是米黄浅底 -> `light`
 */
const EXPECTED = {
  亮色: 'light',
  暗色: 'dark',
  高对比度: 'dark',
  纸张: 'light',
  护眼: 'light',
  极简: 'light',
};

const exe = resolveChromium();
const browser = await chromium.launch(exe ? { executablePath: exe } : {});

/** 读当前主题的 color-scheme */
const readScheme = (page) =>
  page.evaluate(() => {
    const root = document.querySelector('.scpdf-root');
    const input = document.querySelector('.scpdf-toolbar__page-input');
    const rc = root ? getComputedStyle(root) : null;
    const ic = input ? getComputedStyle(input) : null;
    return {
      cls: root?.className ?? '',
      root: rc?.colorScheme ?? '',
      input: ic?.colorScheme ?? '',
      surface: (rc?.getPropertyValue('--scpdf-color-surface') ?? '').trim(),
    };
  });

/** 切主题（通过主题菜单） */
async function switchTheme(page, name) {
  const trigger = page.locator('.scpdf-theme-picker__trigger, .scpdf-theme-picker button').first();
  await trigger.click();
  await page.waitForTimeout(400);
  const opt = page.locator('.scpdf-theme-picker__menu button', { hasText: name }).first();
  if ((await opt.count()) === 0) {
    return false;
  }
  await opt.click();
  await page.waitForTimeout(700);
  return true;
}

try {
  // ---- ① 每套主题的 color-scheme ----
  {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await page.goto(E2E_BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForTimeout(2500);
    const realBtn = page.getByRole('button', { name: '载入本地真实文档' });
    if ((await realBtn.count()) > 0) await realBtn.click();
    await page.waitForSelector('.scpdf-page canvas.scpdf-canvas', { timeout: 60000 });
    await page.waitForTimeout(2000);

    for (const [name, expected] of Object.entries(EXPECTED)) {
      const ok = await switchTheme(page, name);
      if (!ok) {
        check(`${name}：能切换主题`, false, '主题菜单里没找到');
        continue;
      }
      const s = await readScheme(page);
      check(
        `${name}：\`color-scheme\` 是 **${expected}**`,
        s.root === expected,
        `实际 ${s.root}（底色 ${s.surface}）`,
      );
      check(
        `${name}：页码输入框**继承了** \`color-scheme\``,
        s.input === expected,
        `实际 ${s.input}`,
      );
    }

    await page.close();
  }

  // ---- ② auto 跟随系统 ----
  for (const scheme of ['light', 'dark']) {
    const page = await browser.newPage({
      viewport: { width: 1400, height: 900 },
      colorScheme: scheme,
    });
    await page.goto(E2E_BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForTimeout(2500);

    const switched = await switchTheme(page, '跟随系统');
    if (!switched) {
      check(`auto（系统 ${scheme}）：能切换主题`, false);
      await page.close();
      continue;
    }

    const s = await readScheme(page);
    check(
      `auto（系统 ${scheme}）：\`color-scheme\` 是 **${scheme}**`,
      s.root === scheme,
      `实际 ${s.root}（底色 ${s.surface}）`,
    );
    await page.close();
  }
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
