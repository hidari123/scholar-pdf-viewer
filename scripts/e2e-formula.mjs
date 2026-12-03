/**
 * E2E：**富文本编辑器里的 LaTeX 公式**。
 *
 * ## 验证什么
 *
 * 1. 工具栏**有"公式"按钮**（∑ 图标）
 * 2. 点它 -> 打开**自研的公式弹窗**（不是 `window.prompt`、不是原生 textarea）
 * 3. **实时预览**：输入 LaTeX -> 立刻渲染出公式
 * 4. **常用符号面板**：点符号 -> 插进输入框
 * 5. 确定 -> 公式**插进编辑器**，并且**渲染出来**
 * 6. 存的是**源码**（`data-latex`），不是渲染后的 HTML
 * 7. 点已插入的公式 -> 能**再打开弹窗编辑**
 * 8. Esc **只关公式弹窗**，不关外层的批注弹窗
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

  /*
   * ⚠️ **给 `window.prompt` 打桩**（记录有没有被调过）。
   *
   * -> 用户需求："这个输入框你自己写一个出来 不要用系统默认的框 很丑"
   * -> `window.prompt` 是**系统弹窗**（样式改不了，还会**阻塞**整个页面）
   * -> 所以要验证**真的没用**它
   */
  await page.evaluate(() => {
    window.__scpdfPromptCalled = false;
    window.prompt = () => {
      window.__scpdfPromptCalled = true;
      return null;
    };
  });

  await page.waitForFunction(
    () => document.querySelectorAll('.scpdf-text-layer__item').length > 50,
    { timeout: 30000 },
  );
  await page.waitForTimeout(2000);

  // ---- ① 滚到有字的位置，选一段 ----
  await page.evaluate(() => {
    const c = document.querySelector('.scpdf-container');
    if (c) c.scrollTop = 800;
  });
  await page.waitForTimeout(2500);

  const target = await page.evaluate(() => {
    const spans = [...document.querySelectorAll('.scpdf-text-layer__item')].filter(
      (s) => (s.textContent ?? '').trim().length > 20,
    );
    const inView = spans.filter((s) => {
      const r = s.getBoundingClientRect();
      return r.top > 150 && r.bottom < 700 && r.width > r.height;
    });
    const sp = inView[0];
    if (!sp) return null;
    const r = sp.getBoundingClientRect();
    return { x: Math.round(r.left + 4), y: Math.round(r.top + r.height / 2) };
  });

  if (target) {
    await page.mouse.move(target.x, target.y);
    await page.mouse.down();
    await page.mouse.move(target.x + 60, target.y, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(1200);
  }

  // ---- ② 打开批注弹窗 ----
  const addBtn = page.locator('button[aria-label="加批注"]');
  check('能选中文本并弹出"加批注"按钮', (await addBtn.count()) > 0);
  if ((await addBtn.count()) > 0) {
    await addBtn.first().click();
    await page.waitForTimeout(2500);
  }
  check('批注弹窗打开了', (await page.locator('.scpdf-annotation-dialog').count()) > 0);

  // ---- ③ 工具栏有"公式"按钮 ----
  const formulaBtn = page.locator('.scpdf-annotation-dialog button[aria-label="公式"]');
  check('工具栏有"公式"按钮', (await formulaBtn.count()) > 0);
  if ((await formulaBtn.count()) === 0) {
    throw new Error('没有公式按钮，后面的步骤没法做');
  }

  // ---- ④ 点它 -> 打开自研的弹窗 ----
  await formulaBtn.first().click();
  await page.waitForTimeout(1200);

  const popover = page.locator('.scpdf-formula-popover');
  check('打开了自研的公式弹窗', (await popover.count()) > 0);
  check(
    '**输入框是包自己画的**（不是浏览器弹的系统框）',
    (await page.locator('.scpdf-formula-popover__input').count()) > 0,
  );
  check(
    '**没有用 `window.prompt`**（系统弹窗改不了样式，还会阻塞页面）',
    (await page.evaluate(() => window.__scpdfPromptCalled === true)) !== true,
  );
  check(
    '有"行内 / 块级"模式切换',
    (await page.locator('.scpdf-formula-popover__mode').count()) === 2,
  );

  // ---- ⑤ 实时预览 ----
  const input = page.locator('.scpdf-formula-popover__input');
  await input.click();
  await page.keyboard.type('E = mc^2', { delay: 40 });
  await page.waitForTimeout(1200);

  check('输入框有内容', (await input.textContent())?.trim() === 'E = mc^2');
  check(
    '**实时预览**：LaTeX 渲染成了公式',
    (await page.locator('.scpdf-formula-popover__preview-body .katex').count()) > 0,
  );

  // ---- ⑥ 常用符号面板 ----
  await page.locator('.scpdf-formula-popover__symbols-toggle').click();
  await page.waitForTimeout(1000);
  const symbolCount = await page.locator('.scpdf-formula-popover__symbol').count();
  check('常用符号面板有符号', symbolCount >= 30, `${symbolCount} 个`);
  check(
    '符号也是**渲染好的公式**（不是源码）',
    (await page.locator('.scpdf-formula-popover__symbol .katex').count()) === symbolCount,
  );

  // 点一个符号 -> 插进输入框
  const before = (await input.textContent()) ?? '';
  await page.locator('.scpdf-formula-popover__symbol').first().click();
  await page.waitForTimeout(600);
  const after = (await input.textContent()) ?? '';
  check('点符号会插进输入框', after.length > before.length, `"${before}" -> "${after}"`);

  // 清空 -> 输入一个确定的公式
  await input.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.keyboard.type('\\frac{a}{b}', { delay: 30 });
  await page.waitForTimeout(1000);

  // ---- ⑦ 确定 -> 插进编辑器 ----
  await page.locator('.scpdf-formula-popover__btn--primary').click();
  await page.waitForTimeout(1500);

  check('弹窗关了', (await popover.count()) === 0);

  const editorState = await page.evaluate(() => {
    const pm = document.querySelector('.scpdf-annotation-dialog .ProseMirror');
    if (!pm) return null;
    const node = pm.querySelector('[data-type="inline-math"]');
    return {
      latex: node?.getAttribute('data-latex') ?? null,
      katexCount: pm.querySelectorAll('.katex').length,
      /*
       * ⚠️ **存的内容**（demo 通过 `onAnnotationChange` 拿到的那份）。
       *
       * -> DOM 里看到的是**渲染结果**（TipTap 的 NodeView 把 KaTeX 画进 DOM）
       * -> 那个**不是存的** -> 存的是**源码**
       */
      stored: window.__scpdfDemo?.getAnnotations?.() ?? [],
    };
  });

  check('公式插进了编辑器', editorState?.latex !== null, `data-latex = ${editorState?.latex}`);
  check(
    '编辑器里**渲染出了公式**',
    (editorState?.katexCount ?? 0) > 0,
    `${editorState?.katexCount} 个 .katex`,
  );

  // ---- ⑧ 点已插入的公式 -> 能再打开弹窗 ----
  const inlineNode = page.locator(
    '.scpdf-annotation-dialog .ProseMirror [data-type="inline-math"]',
  );
  if ((await inlineNode.count()) > 0) {
    await inlineNode.first().click();
    await page.waitForTimeout(1200);
    const reopened = await page.locator('.scpdf-formula-popover').count();
    check('点已插入的公式能再打开弹窗（编辑）', reopened > 0);
    if (reopened > 0) {
      const reopenedLatex = await page.locator('.scpdf-formula-popover__input').textContent();
      check('弹窗里带上了原来的源码', (reopenedLatex ?? '').includes('frac'), reopenedLatex ?? '');
    }
  }

  // ---- ⑨ Esc 只关公式弹窗 ----
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  check('Esc 关掉了公式弹窗', (await page.locator('.scpdf-formula-popover').count()) === 0);
  check(
    '**Esc 没有关掉外层的批注弹窗**',
    (await page.locator('.scpdf-annotation-dialog').count()) > 0,
  );

  // ---- ⑩ 存的内容是【源码】 ----
  /*
   * ⚠️ **先点"保存"** -> 批注才会写进 demo 的 state
   * -> 不保存 -> `getAnnotations()` 拿不到内容
   *
   * ⚠️ **保存按钮没有 `aria-label`**（只有文字"保存"）
   * -> 工具栏的按钮有 aria-label，**底部的没有** -> 别用 aria-label 找
   */
  const saveBtn = page.locator('.scpdf-annotation-dialog__btn--primary');
  check('有"保存"按钮', (await saveBtn.count()) > 0);
  if ((await saveBtn.count()) > 0) {
    await saveBtn.first().click();
    await page.waitForTimeout(1800);
  }

  const stored = await page.evaluate(() => window.__scpdfDemo?.getAnnotations?.() ?? []);
  const storedHtml = stored.map((a) => a.content).join('\n');
  check(
    '**存的是源码**（`data-latex`），不是渲染后的 HTML',
    storedHtml.includes('data-latex') && !storedHtml.includes('katex-html'),
    storedHtml.slice(0, 140) || '（没拿到存的内容）',
  );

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
