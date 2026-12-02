/**
 * 生成项目图标（MiniMax **H3 Image**）。
 *
 * ## 方案 A：「选区角标」
 *
 * -> 四个 L 形**实心角标**（像取景框 / 裁剪标记）
 * -> 中间三条短横杠（正文），**中间那条是琥珀色**（高亮）
 * -> 整体**实心几何**（不是描边线条）-> 16px 下也清晰
 * -> **透明背景**
 *
 * ## ⚠️ 关于 API（踩过的坑）
 *
 * -> 端点是 **`POST /v1/images/generations`**，模型 **`MiniMax-H3-Image`**
 *    （`/v1/image_generation` 是老的 `image-01`，**不是 H3**）
 * -> 参数 **`output_format: 'png'`** 才会给 PNG（不给就是 JPEG）
 * -> H3 输出的 PNG **没有 alpha 通道** -> "透明底"是**画上去的棋盘格**
 *    -> 需要**事后抠掉**（见 `scripts/icon-transparency.py`）
 *
 * 用法：`node scripts/gen-icon.mjs`
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const raw = readFileSync(`${process.env.USERPROFILE}/.dsh/.credentials.yaml`, 'utf8');
const key = raw.match(/MINIMAX_CN_API_KEY:\s*(sk-[A-Za-z0-9_\-.]+)/)?.[1];
if (!key) {
  console.error('找不到 MINIMAX_CN_API_KEY');
  process.exit(1);
}

const OUT_DIR = join(process.cwd(), 'e2e-shots', 'icon');
mkdirSync(OUT_DIR, { recursive: true });

const API = 'https://api.minimaxi.com/v1/images/generations';
const MODEL = 'MiniMax-H3-Image';

/** 每个版本生成几张候选（H3 也不是 100% 听话） */
const CANDIDATES = 4;

/**
 * ⚠️ **H3 对几何描述的服从度比 image-01 好很多**（实测）：
 *
 * -> image-01：8 张候选里 **6 张**自己加"红折角纸"，还乱加光标箭头
 * -> H3：一张就出了**四个一模一样的角标 + 一条琥珀杠**，没有多余东西
 *
 * -> 所以提示词可以写得**具体**一点（指定形状、指定颜色分配）
 */
const GEOMETRY = [
  'A minimal flat vector app icon consisting of exactly seven solid geometric shapes.',
  'Four identical thick L-shaped corner brackets: one at the top-left, one at the top-right, one at the bottom-left, one at the bottom-right, forming the four corners of a square, each bracket shaped like a fat right angle pointing toward the center. The brackets are separate, they do not touch each other, and there are no lines connecting them.',
  'THREE BARS: three identical fat horizontal bars stacked in the middle with even spacing, forming a neat little stack. EACH BAR IS EXACTLY THE SAME WIDTH AS THE OTHER TWO - the three bars form a tidy aligned stack, like three equal-length lines of text.',
  'The bars are SHORT - much shorter than the distance between the corner brackets - and sit well inside the brackets with clear empty space around them.',
  'COLOR RULE: all four corner brackets are the PRIMARY color. Of the three horizontal bars, the top bar and the bottom bar are the PRIMARY color, and ONLY the single middle bar is the ACCENT color.',
  'The whole icon is small and centered with even empty margins on all four sides.',
].join(' ');

const STYLE = [
  'flat design, solid filled shapes, no outlines, no strokes',
  'no gradients, no drop shadow, no glow, no 3D, no bevel, no perspective, no texture',
  'crisp clean sharp edges, modern tech brand identity, high contrast',
  'icon on a plain white background, simple and iconic',
].join(', ');

const NEGATIVE = [
  'no paper, no sheet, no page, no document, no file, no folded corner, no red triangle',
  'no cursor arrow, no mouse pointer, no pen, no magnifying glass',
  'no text, no letters, no numbers',
  'no rectangle behind the shapes, no circle container, no rounded square container',
].join(', ');

/** 两版配色（对应包的两套主题主色） */
const VARIANTS = [
  {
    name: 'light',
    colors:
      'The PRIMARY color is a vivid royal blue (#2f54eb). The ACCENT color is a warm amber orange (#f5a524).',
  },
  {
    name: 'dark',
    colors:
      'The PRIMARY color is a muted dusty steel blue (#7e9cc0). The ACCENT color is a warm amber gold (#d9a441).',
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function generate(variant) {
  const prompt = `${GEOMETRY} ${variant.colors} ${STYLE} Avoid: ${NEGATIVE}`;

  console.log(`\n=== 生成 ${variant.name} 版（${CANDIDATES} 张候选） ===`);
  console.log(`提示词 ${prompt.length} 字符`);

  for (let i = 1; i <= CANDIDATES; i++) {
    const res = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: MODEL,
        prompt,
        response_format: 'url',
        output_format: 'png',
      }),
    });

    const body = await res.json();
    const url = body.data?.[0]?.url;
    if (!url) {
      console.error(`  #${i} 失败:`, JSON.stringify(body.error ?? body).slice(0, 200));
      continue;
    }

    const img = await fetch(url);
    const buf = Buffer.from(await img.arrayBuffer());
    const file = join(OUT_DIR, `icon-${variant.name}-${i}.png`);
    writeFileSync(file, buf);
    console.log(`  #${i} -> ${file} (${(buf.length / 1024 / 1024).toFixed(1)} MB)`);

    await sleep(1500);
  }

  writeFileSync(join(OUT_DIR, `prompt-${variant.name}.txt`), prompt, 'utf8');
}

for (const v of VARIANTS) {
  await generate(v);
}

console.log('\n完成。下一步：python scripts/icon-transparency.py 抠掉棋盘格背景');
