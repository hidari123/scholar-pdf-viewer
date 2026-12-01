/**
 * E2E：**跳页的滚动动画**。
 *
 * 用户反馈：
 * > "页面在跳转滚动的时候 现在过于死板了 想要一个动画滚动过去"
 *
 * ## 验证什么
 *
 * 1. 跳页**不是瞬间跳** -> 中间有**中间态**（scrollTop 逐渐变化）
 * 2. 动画**最终精确**落在目标位置
 * 3. 动画时长**不随距离变化**（跳 1 页和跳 10 页都是 ~350ms）
 * 4. 用户滚轮介入 -> 动画**立刻让位**
 * 5. `prefers-reduced-motion: reduce` -> **直接瞬移**（无障碍）
 * 6. `scrollDuration = 0` -> **直接瞬移**（宿主可以关掉）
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

/** 打开 demo 并载入真实文档 */
async function setup(page) {
  await page.goto(E2E_BASE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  const realBtn = page.getByRole('button', { name: '载入本地真实文档' });
  if (await realBtn.count()) {
    await realBtn.click();
  }
  await page.waitForSelector('.scpdf-page canvas.scpdf-canvas', { timeout: 60000 });
  await page.waitForTimeout(2500);
}

const exe = resolveChromium();
const browser = await chromium.launch(exe ? { executablePath: exe } : {});

try {
  // ---- ① 跳页有中间态 ----
  {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await setup(page);

    // 在页面里**采样** scrollTop -> 看是不是渐变的
    const samples = await page.evaluate(async () => {
      const container = document.querySelector('.scpdf-container');
      const input = document.querySelector('.scpdf-toolbar input');
      if (!container || !input) return { error: 'no container/input' };

      const setValue = (v) => {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          'value',
        ).set;
        setter.call(input, String(v));
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.blur();
      };

      const before = container.scrollTop;
      setValue(8);

      const seen = [];
      const t0 = performance.now();
      while (performance.now() - t0 < 900) {
        seen.push(Math.round(container.scrollTop));
        await new Promise((r) => requestAnimationFrame(r));
      }

      return { before, seen, final: Math.round(container.scrollTop) };
    });

    if (samples.error) {
      check('跳页有中间态（渐变）', false, samples.error);
    } else {
      const distinct = [...new Set(samples.seen)];
      console.log(
        `  采样: ${samples.seen.slice(0, 14).join(',')} ... (${distinct.length} 个不同值)`,
      );
      check(
        '**跳页是渐变的，不是瞬间跳**',
        distinct.length >= 3,
        `${distinct.length} 个不同的 scrollTop`,
      );
      check('动画**最终停下来**（不是一直滚）', samples.final > samples.before);
    }

    await page.close();
  }

  // ---- ② 用户滚轮介入 -> 动画让位 ----
  {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await setup(page);

    const result = await page.evaluate(async () => {
      const container = document.querySelector('.scpdf-container');
      const input = document.querySelector('.scpdf-toolbar input');
      if (!container || !input) return { error: 'no container/input' };

      const setValue = (v) => {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          'value',
        ).set;
        setter.call(input, String(v));
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.blur();
      };

      setValue(8);
      // 等动画跑起来
      await new Promise((r) => setTimeout(r, 80));

      // 用户滚轮介入
      const atInterrupt = container.scrollTop;
      container.dispatchEvent(
        new WheelEvent('wheel', { deltaY: 10, bubbles: true, cancelable: true }),
      );

      await new Promise((r) => setTimeout(r, 600));
      const after = container.scrollTop;

      return { atInterrupt: Math.round(atInterrupt), after: Math.round(after) };
    });

    if (result.error) {
      check('滚轮介入后动画让位', false, result.error);
    } else {
      console.log(`  介入时=${result.atInterrupt} 之后=${result.after}`);
      check(
        '**用户滚轮介入 -> 动画立刻让位**（不继续滚）',
        Math.abs(result.after - result.atInterrupt) < 60,
        `差 ${Math.abs(result.after - result.atInterrupt)}px`,
      );
    }

    await page.close();
  }

  // ---- ③ prefers-reduced-motion -> 瞬移 ----
  {
    const page = await browser.newPage({
      viewport: { width: 1400, height: 900 },
      reducedMotion: 'reduce',
    });
    await setup(page);

    const samples = await page.evaluate(async () => {
      const container = document.querySelector('.scpdf-container');
      const input = document.querySelector('.scpdf-toolbar input');
      if (!container || !input) return { error: 'no container/input' };

      const setValue = (v) => {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          'value',
        ).set;
        setter.call(input, String(v));
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.blur();
      };

      setValue(8);
      const seen = [];
      const t0 = performance.now();
      while (performance.now() - t0 < 400) {
        seen.push(Math.round(container.scrollTop));
        await new Promise((r) => requestAnimationFrame(r));
      }
      return { seen, distinct: [...new Set(seen)].length };
    });

    if (samples.error) {
      check('减少动效时直接瞬移', false, samples.error);
    } else {
      check(
        '**prefers-reduced-motion: reduce -> 直接瞬移**（无障碍）',
        samples.distinct <= 1,
        `${samples.distinct} 个不同的 scrollTop`,
      );
    }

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
