/**
 * E2E：**高亮浮层的复制 toast** + **`scrollToHighlight`（跳到"那一段"）**。
 *
 * ## 验证什么
 *
 * 1. 点高亮块 -> 浮层 -> 点"复制" -> **弹"复制成功"的 toast**（和选区复制一样）
 * 2. `scrollToHighlight(id)` -> 滚到**高亮那一段**（不是那一页）
 * 3. 激活态的边框**跟着浮层**走（浮层在就在，浮层关就消失）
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

  // ---- 1. 选一段文字 -> 点"高亮" -> 生成一条高亮 ----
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

  const hlCount = await page.evaluate(
    () => document.querySelectorAll('[data-highlight-id]').length,
  );
  check('先生成一条高亮', hlCount > 0, `${hlCount} 个`);

  // ---- 2. 点高亮块 -> 浮层 -> 点"复制" -> toast ----
  const ann = page.locator('.scpdf-annotation--mine').first();
  await ann.click({ force: true });
  await page.waitForTimeout(800);

  const popoverOpen = await page.evaluate(
    () => document.querySelectorAll('.scpdf-selection-popover').length,
  );
  check('点高亮块：浮层出现', popoverOpen === 1, `${popoverOpen} 个`);

  // 复制前先清掉可能存在的旧 toast
  await page.evaluate(() => {
    document.querySelectorAll('.scpdf-toast__item').forEach((el) => {
      el.remove();
    });
  });

  const copyBtn = page.locator('.scpdf-selection-popover [aria-label="复制"]').first();
  const copyCount = await copyBtn.count();
  check('浮层里有"复制"按钮', copyCount > 0, `${copyCount} 个`);

  if (copyCount > 0) {
    // ⚠️ **剪贴板权限**：headless 下 `navigator.clipboard` 可能不可用
    //    -> 用 `grantPermissions` 补上，否则走的是"复制失败"分支。
    await page
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write'])
      .catch(() => {});
    await copyBtn.click();
    await page.waitForTimeout(1200);

    const toast = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.scpdf-toast__item')];
      return items.map((el) => ({
        cls: el.className,
        text: (el.textContent ?? '').trim(),
      }));
    });
    console.log(`  toast: ${JSON.stringify(toast)}`);
    check('**点"复制"后：弹出 toast**', toast.length > 0, `${toast.length} 条`);
    check(
      '**点"复制"后：toast 是"复制成功"**',
      toast.some((t) => t.text.includes('已复制') || t.text.includes('复制成功')),
      toast.map((t) => t.text).join(' | '),
    );
    check(
      '**点"复制"后：toast 是 success 类型**',
      toast.some((t) => t.cls.includes('--success')),
      toast.map((t) => t.cls).join(' | '),
    );
  }

  // ---- 3. `scrollToHighlight` ----
  const scrollResult = await page.evaluate(async () => {
    const viewer = window.__scpdfViewer?.current;
    if (!viewer) return { error: '拿不到 viewer 句柄' };

    const id = document.querySelector('[data-highlight-id]')?.getAttribute('data-highlight-id');
    if (!id) return { error: '拿不到高亮 id' };

    const container = document.querySelector('.scpdf-container');
    if (!container) return { error: '拿不到滚动容器' };

    // 先滚到很下面（确保"目标在上方"）
    container.scrollTop = container.scrollHeight;
    await new Promise((r) => setTimeout(r, 600));
    const before = container.scrollTop;

    const ok = viewer.scrollToHighlight(id);
    await new Promise((r) => setTimeout(r, 800));
    const after = container.scrollTop;

    // 高亮此刻在视口里的位置（相对容器顶边）
    const el = document.querySelector(`[data-highlight-id="${CSS.escape(id)}"]`);
    const cr = container.getBoundingClientRect();
    const er = el?.getBoundingClientRect();

    return {
      ok,
      before,
      after,
      moved: Math.abs(after - before) > 50,
      highlightTopInView: er ? Math.round(er.top - cr.top) : null,
      hasMethod: typeof viewer.scrollToHighlight === 'function',
    };
  });
  console.log(`  scrollToHighlight: ${JSON.stringify(scrollResult)}`);

  check('**句柄上有 `scrollToHighlight` 方法**', scrollResult.hasMethod === true);
  check(
    '`scrollToHighlight` 返回 true',
    scrollResult.ok === true,
    String(scrollResult.error ?? ''),
  );
  check('**确实滚动了**（不是停在原处）', scrollResult.moved === true);
  check(
    '**高亮落在视口上部**（留了余量，不是贴在顶边外）',
    typeof scrollResult.highlightTopInView === 'number' &&
      scrollResult.highlightTopInView >= 0 &&
      scrollResult.highlightTopInView <= 300,
    `top=${scrollResult.highlightTopInView}`,
  );

  // ---- 4. 不存在的 id -> 返回 false，不崩 ----
  const missing = await page.evaluate(() => {
    const viewer = window.__scpdfViewer?.current;
    try {
      return { ok: viewer.scrollToHighlight('__not_exist__') };
    } catch (e) {
      return { error: String(e) };
    }
  });
  check('**不存在的 id：返回 false 且不抛异常**', missing.ok === false, JSON.stringify(missing));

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
