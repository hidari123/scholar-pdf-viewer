/**
 * E2E：**选区文本在换行处补空格**。
 *
 * 用户反馈：
 * > "复制\问答\翻译的时候 原文如果遇到边界换行
 * >   就跟第一行的粘在一起了
 * >   Here, we sought to enhance the antitumor T-cell responses ofOCDC by
 * >   incorporating acetylsalicylic acid (ASA) and low-doseinterleukin (IL)-2"
 *
 * ## 根因
 *
 * -> 文本层是**一个 pdf.js item 一个 `<span>`**，且 `position: absolute; display: block`
 * -> 浏览器**不知道**哪里换行 -> `selection.toString()` 直接拼接 -> 单词粘连
 *
 * ## 验证什么
 *
 * 1. 跨行选区 -> 文本里**换行处有空格**（不是粘连）
 * 2. 同一行的多个 item -> **不加**多余空格
 * 3. 选区文本里**没有粘连的单词**（大写字母开头的前一个字符是小写 -> 可疑）
 * 4. `normalizedText` 去掉所有空白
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

try {
  await page.goto(E2E_BASE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  const realBtn = page.getByRole('button', { name: '载入本地真实文档' });
  if (await realBtn.count()) await realBtn.click();
  await page.waitForSelector('.scpdf-page canvas.scpdf-canvas', { timeout: 60000 });
  await page.waitForTimeout(3000);

  /*
   * 看看文本层里前几个 item 分别在哪些行（用来定位"跨行"的那几行）。
   */
  const result = await page.evaluate(() => {
    const items = [...document.querySelectorAll('.scpdf-text-layer__item')];
    if (items.length < 6) return { error: `只有 ${items.length} 个 item` };

    const pick = [];
    for (const el of items) {
      const top = parseFloat(el.style.top);
      const text = el.textContent ?? '';
      if (!text.trim()) continue;
      pick.push({ el, top, text });
      if (pick.length >= 8) break;
    }

    return {
      rows: pick.map((t) => ({ top: t.top, text: t.text })),
    };
  });

  if (result.error) {
    check('能选到跨行的文字', false, result.error);
  } else {
    console.log('  文本层的前几个 item:');
    for (const r of result.rows ?? []) {
      console.log(`    top=${String(Math.round(r.top)).padStart(4)}  ${JSON.stringify(r.text)}`);
    }
    check('能选到跨行的文字', (result.rows?.length ?? 0) >= 4, `${result.rows?.length} 行`);
  }

  // ---- ② 真实拖选 -> 读【包给的】文本 ----
  /*
   * 最可靠的验证：**模拟一次真实的选区**，然后读 demo 记下的**包给的**文本。
   */
  // ---- ② 真实【鼠标拖选】 -> 读【包给的】文本 ----
  /*
   * ⚠️ **必须用真的鼠标拖选**，不能用 `Range` + `dispatchEvent`。
   *
   * -> 包的选区链要求 range 落在**文本层**里，并且 `data-item-index` 有效
   * -> 程序化造 range 时，浏览器**不会**触发真正的 `selectionchange`
   *    -> 包的 `onSelectionChange` 不触发 -> 读到的还是**上一次的**选区
   * -> 而且包自己会**重排文本层**（挪哨兵）-> 造出来的 range 立刻失效
   *
   * -> 真实拖选才是**用户做的事**，也是最可信的验证。
   */
  const dragInfo = await page.evaluate(() => {
    const items = [...document.querySelectorAll('.scpdf-text-layer__item')].filter((el) =>
      (el.textContent ?? '').trim(),
    );
    // 找标题那几行（top 219 / 272 附近）
    const target = items.slice(2, 6);
    const first = target[0].getBoundingClientRect();
    const last = target[target.length - 1].getBoundingClientRect();
    return {
      startX: Math.round(first.left + 2),
      startY: Math.round(first.top + first.height / 2),
      endX: Math.round(last.left + Math.min(last.width - 2, 60)),
      endY: Math.round(last.top + last.height / 2),
    };
  });

  await page.mouse.move(dragInfo.startX, dragInfo.startY);
  await page.mouse.down();
  // 分几步拖 -> 触发真实的 selectionchange
  for (let i = 1; i <= 8; i += 1) {
    await page.mouse.move(
      dragInfo.startX + ((dragInfo.endX - dragInfo.startX) * i) / 8,
      dragInfo.startY + ((dragInfo.endY - dragInfo.startY) * i) / 8,
    );
    await page.waitForTimeout(60);
  }
  await page.mouse.up();
  await page.waitForTimeout(1200);

  const live = await page.evaluate(() => ({
    browser: window.getSelection()?.toString() ?? '',
    // 包给的选区（demo 的 onSelectionChange 记下来的）
    selection: window.__scpdfDemo?.getLastSelection?.() ?? null,
  }));

  if (live.error) {
    check('真实拖选能拿到文本', false, live.error);
  } else {
    console.log(`  浏览器原文: ${JSON.stringify(live.browser)}`);
    console.log(`  包的文本:   ${JSON.stringify(live.selection?.text ?? null)}`);

    const browserSuspicious = (live.browser ?? '').match(/[a-z][A-Z]/g) ?? [];
    check(
      '**浏览器原文里有粘连**（复现 bug）',
      browserSuspicious.length > 0,
      `${browserSuspicious.length} 处：${browserSuspicious.slice(0, 3).join(', ')}`,
    );

    if (live.selection?.text) {
      const pkgText = live.selection.text;
      const browserText = live.browser ?? '';

      /*
       * ⚠️ **不能只靠 `[a-z][A-Z]` 通用正则**。
       *
       * -> 真实文本里本来就有 "low-dose IL-2" 这种（连字符 + 大写）
       * -> 通用正则会**误报** -> 断言没有意义
       * -> 改成**直接对比同一个位置**：浏览器 vs 包
       */
      check(
        '**浏览器原文在换行处是粘连的**（`polyfunctionalT`）',
        browserText.includes('polyfunctionalT'),
        browserText.slice(0, 80),
      );
      check(
        '**包的文本在换行处补了空格**（`polyfunctional T`）',
        pkgText.includes('polyfunctional T'),
        pkgText.slice(0, 80),
      );
      check('**包里已经没有 `polyfunctionalT` 这种粘连**', !pkgText.includes('polyfunctionalT'));

      /*
       * ⚠️ **长度对比**：包的文本 = 浏览器文本 + 换行处的空格。
       *
       * -> 所以包的应该**略长**（多出的是补的空格）
       * -> 多出来的数量 = **行数**（每行断点一个空格）
       * -> 不能差太多（说明**丢了内容**或者**重复了**）
       */
      const extra = pkgText.length - browserText.length;
      // 补的空格数不会超过**选区里的项数**（每项最多断一次）
      check(
        '包的文本长度 = 浏览器 + 补的空格（**没丢内容也没重复**）',
        extra >= 0 && extra <= 40,
        `浏览器 ${browserText.length} -> 包 ${pkgText.length}（多 ${extra} 个空格）`,
      );
    } else {
      check('能读到包的选区文本', false, 'demo 的 getLastSelection() 没拿到');
    }

    if (live.selection?.normalizedText) {
      check(
        '**normalizedText 去掉所有空白**',
        !/\s/.test(live.selection.normalizedText),
        `长度 ${live.selection.normalizedText.length}`,
      );
    } else {
      check('normalizedText 有值', false, '没拿到');
    }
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
