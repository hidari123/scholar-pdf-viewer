import { E2E_BASE_URL } from './e2e-base.mjs';
/**
 * E2E: link layer + password dialog.
 *
 * Uses the real PDF (it contains many links: citations, URLs, TOC entries).
 */

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

function resolveChromium() {
  if (process.env.E2E_CHROMIUM_PATH && existsSync(process.env.E2E_CHROMIUM_PATH)) {
    return process.env.E2E_CHROMIUM_PATH;
  }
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

const BASE_URL = E2E_BASE_URL;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
}

const exe = resolveChromium();
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

/*
 * ⚠️⚠️ **拦掉 `window.open`**（测试**不该访问真实外网**）。
 *
 * -> demo 的 `onExternalLink` 会调 `globalThis.open(url, '_blank')`
 * -> 那是**真的开一个新标签页**去访问 crossmark.crossref.org ❌
 * -> CI 上这是**真实的外部网络请求**：
 *    - 慢 -> 脚本卡住
 *    - 被墙 / runner 出网受限 -> 行为不确定
 *    - 而且**测试不该依赖外网**
 *
 * -> 换成 no-op -> 只记录，不真的打开。
 */
await page.addInitScript(() => {
  window.__scpdfOpenedUrls = [];
  window.open = (url) => {
    window.__scpdfOpenedUrls.push(String(url));
    return null;
  };
});

const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text());
});

try {
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);

  // 没有本地真实文档 → 用内置样张
  if ((await page.locator('.scpdf-page canvas.scpdf-canvas').count()) === 0) {
    const sampleBtn = page.getByRole('button', { name: '载入内置样张' });
    if ((await sampleBtn.count()) > 0) {
      await sampleBtn.click();
      await page.waitForTimeout(2500);
    }
  }
  await page.waitForSelector('.scpdf-page canvas.scpdf-canvas', { timeout: 60000 });
  await page.waitForTimeout(2000);

  // ---------- link layer ----------
  const linkCount = await page.locator('.scpdf-link').count();

  if (linkCount === 0) {
    // 内置样张没有链接 → 链接层不该渲染任何东西（正确行为）
    check('无链接时链接层为空', (await page.locator('.scpdf-links').count()) === 0);
    check('运行期无 JS 错误', errors.length === 0, errors.slice(0, 2).join(' | '));
  } else {
    check('链接层已渲染链接区域', linkCount > 0, `${linkCount} 个`);
  }

  // links must be positioned inside the page
  const geometry = await page.evaluate(() => {
    const page1 = document.querySelector('.scpdf-page');
    const link = document.querySelector('.scpdf-link');
    if (!page1 || !link) return null;
    const p = page1.getBoundingClientRect();
    const l = link.getBoundingClientRect();
    return {
      offsetX: Math.round(l.left - p.left),
      offsetY: Math.round(l.top - p.top),
      width: Math.round(l.width),
      height: Math.round(l.height),
      pageWidth: Math.round(p.width),
    };
  });
  if (geometry) {
    check(
      '链接在页面范围内',
      geometry.offsetX >= -2 && geometry.offsetX < geometry.pageWidth && geometry.height > 0,
      `偏移 ${geometry.offsetX},${geometry.offsetY} 尺寸 ${geometry.width}×${geometry.height}`,
    );
  } else {
    console.log('SKIP 链接位置断言（当前文档没有链接）');
  }

  // unsafe URLs must be filtered out
  const unsafe = await page.evaluate(
    () =>
      [...document.querySelectorAll('.scpdf-link')].filter((a) =>
        (a.getAttribute('data-link-url') ?? a.getAttribute('href') ?? '')
          .toLowerCase()
          .startsWith('javascript:'),
      ).length,
  );
  check('没有 javascript: 链接（XSS 防护）', unsafe === 0, `${unsafe} 个`);

  /*
   * ⚠️ 链接层必须对鼠标**透明**（pdf.js v6 的做法）。
   *
   * 否则链接矩形会"盖住"文本层 → 从链接上拖选 → **选区完全出不来**。
   */
  const linkPointerEvents = await page.evaluate(() => {
    const link = document.querySelector('.scpdf-link');
    const layer = document.querySelector('.scpdf-links');
    return {
      link: link ? getComputedStyle(link).pointerEvents : null,
      layer: layer ? getComputedStyle(layer).pointerEvents : null,
    };
  });
  check(
    '链接层**不接管鼠标事件**（否则拖选失效）',
    linkPointerEvents.link === 'none' && linkPointerEvents.layer === 'none',
    `link=${linkPointerEvents.link} layer=${linkPointerEvents.layer}`,
  );

  /*
   * ⚠️⚠️ **必须挑一个"自己下面真的有文字"的链接**（CI 上一直挂的根因）。
   *
   * ### 之前的挑法为什么不行
   *
   * -> 挑"宽度 >= 60px 的第一个链接" -> 挑到的是**右上角那个 crossmark 徽章**
   *    （123×70，**是个图片**，不是文字）
   * -> 徽章那个位置**文本层里一个 item 都没有** -> 拖选选到 **0 个字符**
   * -> 本地之所以能过，是因为**碰巧**有别的文字的矩形横跨那条 y 带
   *    （比如标题 "…poly**fun**ctional" 的盒子右边缘刚好够到）
   * -> 那个"碰巧"**极脆**：换个视口选中的字符数都不一样
   *    （实测 1400px→3 个、1920px→2 个、800px→5 个）
   * -> CI 是 Linux，字体度量不同 -> 版式不同 -> 可能一个文字都碰不到 -> **红**
   *
   * ### 现在的挑法
   *
   * -> 挑**正文里的链接**（一行高，`<= 30px`）+ **它自己的文字就在它下面**
   *    （用文本层 item 的矩形和链接矩形**求交集**来判）
   * -> 这样的链接**自带文字** -> 拖选必然选得到 -> **确定性的**
   */
  const textLinkIndex = await page.evaluate(() => {
    const links = [...document.querySelectorAll('.scpdf-link[data-link-url]')];
    const items = [...document.querySelectorAll('.scpdf-text-layer__item')].map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    });

    return links.findIndex((l) => {
      const r = l.getBoundingClientRect();
      // ⚠️ **排除徽章**：徽章是 70px 高（图片），正文链接是一行高
      if (r.width < 40 || r.height > 30) {
        return false;
      }
      // 链接的**中线**上，有没有**完全落在它里面**的文字
      const midY = (r.top + r.bottom) / 2;
      return items.some(
        (t) => t.top <= midY && t.bottom >= midY && t.left >= r.left - 2 && t.right <= r.right + 2,
      );
    });
  });

  const linkWithHref =
    textLinkIndex >= 0
      ? page.locator('.scpdf-link[data-link-url]').nth(textLinkIndex)
      : page.locator('.scpdf-link[data-link-url]').first();
  const hasHref = (await linkWithHref.count()) > 0;

  check(
    '**能挑到一个"自己下面有文字"的链接**（徽章不算）',
    textLinkIndex >= 0,
    textLinkIndex >= 0 ? `第 ${textLinkIndex} 个` : '没找到',
  );

  if (hasHref) {
    const box = await linkWithHref.boundingBox();
    if (box) {
      // 真实点击（不是 force —— force 会跳过命中测试）
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(600);
      const hint = await page.locator('text=打开外链').count();
      check('点击外链触发宿主回调', hint > 0);

      /*
       * ⚠️ **确认外链被【拦截】了**，而不是真的打开了新标签页。
       *
       * -> `window.open` 被 `addInitScript` 换成 no-op
       * -> 宿主回调里调 `globalThis.open(url, '_blank')` -> **进了拦截器**
       * -> -> 记录到 `__scpdfOpenedUrls` 里 -> **没有真的开新标签页**
       * -> 断言"拦截器**确实被调用过**"-> 说明宿主的回调链路是通的
       */
      const opened = await page.evaluate(() => window.__scpdfOpenedUrls ?? []);
      check(
        '**外链走了拦截器**（没有真的开新标签页 / 不访问真实外网）',
        opened.length > 0,
        `拦截到 ${opened.length} 次${opened[0] ? `：${String(opened[0]).slice(0, 50)}` : ''}`,
      );

      // 确认**没有**真的多出标签页
      const pageCount = page.context().pages().length;
      check('**没有真的打开新标签页**', pageCount === 1, `${pageCount} 个页面`);
    }
  } else {
    console.log('SKIP 点击外链断言（当前文档没有外部链接）');
  }

  /*
   * ⚠️ 回归：**从链接上拖选**必须还能选出文字。
   *
   * 曾经的 bug：`<a>` 元素吞掉拖动 → 从链接上拖选 → **选区完全出不来**。
   * （真实 PDF 的摘要里有个 GitHub 链接，正好在正文中间。）
   *
   * ⚠️ **拖多宽要跟着链接宽度走**：
   * -> 之前固定拖 60px -> 链接本身可能只有 40px 宽 -> 拖到**链接外面**去了
   * -> 拖到外面 -> 选到的是**别的**文字（碰巧）或者**选不到**（CI 上就是这样挂的）
   * -> 现在：**最多拖到链接自己的右边缘**
   */
  if (hasHref) {
    const link = linkWithHref;
    const box = await link.boundingBox();
    if (box) {
      const dragTo = box.x + Math.min(60, Math.max(10, box.width - 4));
      await page.mouse.move(box.x + 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(dragTo, box.y + box.height / 2, { steps: 10 });
      await page.mouse.up();
      await page.waitForTimeout(600);

      const selectedText = await page.evaluate(() => window.getSelection()?.toString() ?? '');
      check(
        '**从链接上拖选仍能选出文字**',
        selectedText.length > 0,
        `选中 ${selectedText.length} 字符：${JSON.stringify(selectedText.slice(0, 30))}`,
      );

      /*
       * ⚠️ **选出来的必须是链接【自己的】文字**。
       *
       * -> 之前只断言"选中 > 0 个字符" -> 碰巧蹭到别的文字也算过 ❌
       * -> 现在比对：选中的内容要出现在**链接自己的文字**里
       */
      const linkOwnText = await page.evaluate((i) => {
        const el = document.querySelectorAll('.scpdf-link[data-link-url]')[i];
        // 链接自己下面的文本层 item
        const r = el.getBoundingClientRect();
        const midY = (r.top + r.bottom) / 2;
        return [...document.querySelectorAll('.scpdf-text-layer__item')]
          .map((t) => {
            const tr = t.getBoundingClientRect();
            return {
              text: t.textContent ?? '',
              top: tr.top,
              bottom: tr.bottom,
              left: tr.left,
              right: tr.right,
            };
          })
          .filter(
            (t) =>
              t.top <= midY && t.bottom >= midY && t.left >= r.left - 2 && t.right <= r.right + 2,
          )
          .map((t) => t.text)
          .join('');
      }, textLinkIndex);

      check(
        '**选出的是链接【自己的】文字**（不是碰巧蹭到别的）',
        linkOwnText.length > 0 && selectedText.length > 0 && linkOwnText.includes(selectedText),
        `链接文字 ${JSON.stringify(linkOwnText.slice(0, 30))} / 选中 ${JSON.stringify(selectedText.slice(0, 30))}`,
      );

      const layerRects = await page.evaluate(
        () => document.querySelectorAll('.scpdf-selection-layer clipPath rect').length,
      );
      check('从链接上拖选后自绘层有矩形', layerRects > 0, `${layerRects} 个`);
    }
  }

  await page.screenshot({ path: 'e2e-shots/links.png' });

  check('运行期无 JS 错误', errors.length === 0, errors.slice(0, 2).join(' | '));
} catch (error) {
  check('E2E 执行无异常', false, String(error));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`);
if (failed.length > 0) process.exitCode = 1;
