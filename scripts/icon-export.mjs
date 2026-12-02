/**
 * 把 **SVG** 导出成各尺寸的 PNG 位图。
 *
 * ## 为什么从 SVG 导出，而不是从 H3 生成图导出
 *
 * -> H3 生成的位图**三条横杠不等长**（实测 light-1：上 807 / 中 1000 / 下 807）
 * -> 而且上下两条蓝杠会**和角标连在一起** -> 糊成一坨
 * -> 所以：**SVG 是唯一真相源**，位图全部从 SVG 渲染
 * -> 这样**位图和矢量永远一致**
 *
 * 用法：
 * ```sh
 * node scripts/icon-export.mjs                       # 导出 assets/icon-dark.svg（暗色）
 * node scripts/icon-export.mjs assets/icon.svg light  # 导出亮色版
 * ```
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const ASSETS = 'assets';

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

const svgPath = process.argv[2] ?? join(ASSETS, 'icon-dark.svg');
const variant = process.argv[3] ?? 'dark';
const SIZES = [1024, 512, 256, 128, 64];
const FAVICON_SIZES = [32, 16];

const exe = resolveChromium();
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });

const svg = await import('node:fs').then((fs) => fs.readFileSync(svgPath, 'utf8'));

console.log(`源: ${svgPath}（${variant} 版）`);

for (const size of [...SIZES, ...FAVICON_SIZES]) {
  const sized = svg.replace('width="64" height="64"', `width="${size}" height="${size}"`);
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<!doctype html><html><body style="margin:0;background:transparent">
     <div style="width:${size}px;height:${size}px">${sized}</div></body></html>`,
  );
  await page.waitForTimeout(120);
  const out = join(ASSETS, size <= 32 ? `favicon-${size}.png` : `icon-${size}.png`);
  await page.screenshot({ path: out, omitBackground: true });
  console.log(`  ${out}  (${size}x${size})`);
}

await browser.close();
console.log('\n完成（ICO 用 Python 那步生成）');
