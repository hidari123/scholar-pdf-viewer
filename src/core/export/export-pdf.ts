/**
 * 导出**带高亮的 PDF**。
 *
 * ## 为什么 pdf-lib 是"可选依赖"
 *
 * 包的边界（v2 原则）：**只做 PDF 相关的、纯前端的事**。
 * 但"写 PDF 文件"需要 PDF 读写库（pdf-lib / pdfkit …）——
 * 大多数宿主**用不到**导出功能（只看不改）。
 *
 * → `pdf-lib` 做成 **optional peerDependency** + **动态 import**
 * → 不用导出的宿主：**不用装**（那段代码根本不会被加载 → 0 体积）
 * → 用导出的宿主：装一个 `pdf-lib` 即可（`npm i pdf-lib`）
 *
 * ## 写什么
 *
 * 写的是**真正的 PDF 高亮批注**（`/Subtype /Highlight`）：
 * - Acrobat / Preview / Chrome / Edge 打开 → **能看到彩色高亮**
 * - 批注里带原文（`/Contents`）→ 点开能看到文字
 * - 是**标准 PDF 特性**，不是私有格式 → 别的软件也认
 */

import type { HighlightLike, PdfAnnot } from '../highlight/annotations';
import { highlightsToPdfAnnots } from '../highlight/annotations';
import { annotationsToPdfTextAnnots } from './export-annotation';

/** PDF 点坐标 bbox：[x1, y1, x2, y2]（原点在左下、y 向上） */
export type { PdfBbox } from '../highlight/annotations';

/** 高亮的最小形状（导出用） */
export type ExportHighlightLike = HighlightLike;

/** 每页的**点尺寸**（72dpi，如 A4 = 595 × 842） */
export type PageSizePt = { width: number; height: number };

/**
 * 语义色 → RGB（0~1）。
 *
 * ⚠️ **必须和包内的调色板一致**（`core/highlight/palette.ts`），
 *    否则导出的高亮颜色和屏幕上不一样。
 */
const COLOR_RGB: Record<string, [number, number, number]> = {
  yellow: [1, 0.92, 0.23],
  green: [0.55, 0.87, 0.55],
  blue: [0.55, 0.75, 0.95],
  pink: [0.98, 0.65, 0.78],
  purple: [0.79, 0.7, 0.93],
  orange: [0.98, 0.75, 0.45],
};

/** 未知色 → 黄色 */
const FALLBACK_RGB: [number, number, number] = [1, 0.92, 0.23];

/**
 * 颜色 key → RGB。
 *
 * @param color 语义色 key（`yellow` / `green` / …）；也接受 `#rrggbb`
 */
export function colorToRgb(color: string): [number, number, number] {
  if (color.startsWith('#')) {
    const hex = color.slice(1);
    const full =
      hex.length === 3
        ? hex
            .split('')
            .map((c) => c + c)
            .join('')
        : hex;
    if (full.length >= 6) {
      return [
        Number.parseInt(full.slice(0, 2), 16) / 255,
        Number.parseInt(full.slice(2, 4), 16) / 255,
        Number.parseInt(full.slice(4, 6), 16) / 255,
      ];
    }
  }
  return COLOR_RGB[color] ?? FALLBACK_RGB;
}

/** `pdf-lib` 的最小形状（只要用到的部分） */
export interface PdfLibLike {
  PDFDocument: {
    load(data: ArrayBuffer): Promise<PdfDocLike>;
  };
  /**
   * `PDFContext`（pdf-lib 内部用来建对象的）。
   *
   * ⚠️ **必须有它** → 我们要**手写批注字典**（`/QuadPoints` 只能这么写）。
   */
  PDFName: { of(name: string): unknown };
  PDFNumber: { of(value: number): unknown };
  PDFArray: { withContext(context: unknown): PdfArrayLike };
  /**
   * ⚠️ **必须用 `fromText`，不能用 `of`**（实测踩过的坑：hover 出现乱码批注）。
   *
   * ```
   * PDFHexString.of('中文测试')      → <中文测试>        ← ❌ 乱码
   * PDFHexString.fromText('中文测试') → <FEFF4E2D65876D…>  ←  UTF-16BE + BOM
   * ```
   *
   * → `of` 把字符串**当原始字节**写进 PDF
   * → 阅读器按 **PDFDocEncoding** 解码 → 中文全变乱码
   * → `fromText` 会做 **UTF-16BE + BOM** 编码 → 阅读器能正确识别
   */
  PDFHexString: { of(value: string): unknown; fromText?(value: string): unknown };
  PDFString: { of(value: string): unknown };
  PDFDict: { withContext(context: unknown): PdfDictLike };
}

/** pdf-lib 的文档（最小形状） */
interface PdfDocLike {
  getPages(): PdfPageLike[];
  context: PdfContextLike;
  save(): Promise<Uint8Array>;
}

/** pdf-lib 的上下文（最小形状） */
interface PdfContextLike {
  obj(value: unknown): unknown;
  register(obj: unknown): unknown;
  withContext?: unknown;
}

/** pdf-lib 的数组（最小形状） */
interface PdfArrayLike {
  push(...values: unknown[]): void;
  asRectangle(): number[];
}

/** pdf-lib 的字典（最小形状） */
interface PdfDictLike {
  set(key: unknown, value: unknown): void;
  setRectangle(key: unknown, value: number[]): void;
}

/** pdf-lib 的页（最小形状） */
interface PdfPageLike {
  node: PdfPageNodeLike;
}

/** pdf-lib 的页节点（最小形状） */
interface PdfPageNodeLike {
  set(key: unknown, value: unknown): void;
  setRectangle?(key: unknown, value: number[]): void;
  getAnnots?(): unknown[];
  setAnnots?(annots: unknown[]): void;
  /**
   * ⚠️ **pdf-lib 读 `/Annots` 的正规入口**
   *
   * -> 走 `lookupMaybe` -> **能跟着引用找到真正的数组**
   * -> ⚠️ **没有 `getAnnots`** -> 之前用它兜底 -> 永远读到空数组
   */
  Annots?(): PdfArrayLike | undefined;
  get?(key: unknown): unknown;
}

/** 导出参数 */
export interface ExportHighlightedPdfOptions {
  /** 原始 PDF 的字节（`Uint8Array` / `ArrayBuffer`） */
  pdfBytes: Uint8Array | ArrayBuffer;
  /** 高亮列表 */
  highlights: readonly ExportHighlightLike[];
  /** 每页的点尺寸（72dpi） */
  pageSizesPt: readonly PageSizePt[];
  /**
   * `pdf-lib` 的模块（可选）。
   *
   * ⚠️ **不传就动态 import**（`import('pdf-lib')`）。
   * → 宿主可以自己控制版本 / 打包方式（比如 Vite 的 `optimizeDeps`）。
   */
  pdfLib?: PdfLibLike;
  /**
   * 高亮的不透明度（0~1，默认 0.4）。
   *
   * ⚠️ PDF 的高亮批注是**半透明叠加**在文字上的 → 不透明会挡住正文。
   */
  opacity?: number;
  /**
   * **要不要把高亮的文字写进批注**（默认 **false**）。
   *
   * ⚠️⚠️ **默认不写**（实测踩到的坑，用户反馈）：
   *
   * > "在导出的pdf上hover到高亮上还是会出现黄色便签"
   *
   * -> PDF 的 `/Contents` 是**批注的弹出文字**
   * -> Chrome 的 PDF 阅读器：**hover 到高亮上就显示一个黄色的便签框** ❌
   *    -> 里面显示的就是 `/Contents` 的内容 ❌
   *    -> 用户看到"一个大黄框" ❌
   *    -> 用户反馈："不要这个"
   *
   * -> **A/B 对照实验**（实测，在 Chrome 里 hover 同一个位置）：
   *    - 原始（有 `/Contents`）-> **出黄色便签** ❌
   *    - 变体 A（删 `/Contents`）-> **没有便签**
   *    - 变体 B（只加 `/F` 标志位）-> **还是出便签** ❌
   *    -> **真凶是 `/Contents`**，不是 `/F`
   *
   * -> 高亮本身**不需要**文字  -> 默认不写
   * -> 宿主如果**确实要**批注文字（比如给 Acrobat/WPS 看）-> 打开
   */
  includeAnnotationText?: boolean;
  /**
   * **批注（便签）列表**
   *
   * -> 会写成 PDF 的 `/Subtype /Text` 批注
   *    -> Acrobat / WPS / Chrome 打开 -> 看到**黄色便签图标**
   *    -> 点开 -> 看到批注内容
   *
   * ⚠️ **和 `includeAnnotationText` 是两回事**
   * -> `includeAnnotationText` = **高亮的** `/Contents` （默认**不写** -> 避免 Chrome hover 出黄框 ）
   * -> `annotations` = **批注本身** -> **内容一定要写** （那才是批注的意义 ）
   */
  annotations?: readonly ExportAnnotationLike[];
  /**
   * **用来给批注定位的高亮**（**不写进 PDF** ）。
   *
   * ⚠️ **为什么需要这个**
   *
   * -> 批注**自己不带完整位置** -> 位置靠 `highlightId` 关联高亮
   * -> 「导出带标注的 PDF」-> **不写高亮** -> 但**还要能定位**
   *    -> 所以传一份高亮**只用来查位置**
   * -> 不传 -> 批注只能靠**自己的** `position`
   */
  highlightPositions?: readonly ExportHighlightLike[];
  /**
   * **批注的作者名**（写进 PDF 的 `/T` ）。
   *
   * -> 不传 -> 不写 `/T` （阅读器会显示"作者"为空 ）
   */
  noteAuthor?: string;
}

/** 批注的最小形状（导出用 ） */
export type ExportAnnotationLike = {
  id: string;
  /** 关联的高亮 id */
  highlightId: string;
  /** 富文本 HTML */
  content: string;
  /** 锚定的原文（可选 ） */
  text?: string;
  /** 便签图标的位置（归一化 ） */
  position?: { x: number; y: number };
  createdAt?: number;
};

/**
 * 导出**带高亮的 PDF**。
 *
 * @param options 参数
 * @returns 新 PDF 的字节
 * @throws 当 `pdf-lib` 不可用时（提示宿主安装）
 *
 * @example
 * ```ts
 * // 宿主侧
 * const bytes = await exportHighlightedPdf({
 *   pdfBytes: originalBytes,
 *   highlights: myHighlights,
 *   pageSizesPt: viewer.getPageSizesPt(),
 * });
 * download(new Blob([bytes], { type: 'application/pdf' }), 'annotated.pdf');
 * ```
 */
export async function exportHighlightedPdf(
  options: ExportHighlightedPdfOptions,
): Promise<Uint8Array> {
  const {
    pdfBytes,
    highlights,
    annotations = [],
    highlightPositions,
    pageSizesPt,
    opacity = 0.4,
    includeAnnotationText = false,
    noteAuthor,
  } = options;

  /*
   * ⚠️ **动态 import**（可选依赖）。
   *
   * → 不用导出的宿主：**这段代码根本不会被加载**（0 体积）
   * → 用导出的宿主：装 `pdf-lib` 即可
   */
  let pdfLib = options.pdfLib;
  if (!pdfLib) {
    try {
      pdfLib = (await import(/* @vite-ignore */ 'pdf-lib')) as unknown as PdfLibLike;
    } catch (error) {
      throw new Error(
        '[pdf-viewer] 导出 PDF 需要 pdf-lib：npm i pdf-lib' +
          '（也可以通过 exportHighlightedPdf({ pdfLib }) 自己传进来）',
        { cause: error },
      );
    }
  }

  /*
   * ⚠️ **宿主传了但形状不对** → 给一句人话，别抛 `Cannot read properties of undefined`。
   */
  if (!pdfLib || typeof pdfLib.PDFDocument?.load !== 'function') {
    throw new Error('[pdf-viewer] exportHighlightedPdf：pdfLib 参数无效（需要 PDFDocument.load）');
  }

  const annots = highlightsToPdfAnnots(highlights, pageSizesPt);

  const bytes = pdfBytes instanceof Uint8Array ? pdfBytes : new Uint8Array(pdfBytes);

  /*
   * ⚠️ **没有高亮【也没有批注】→ 原样返回**
   * -> 不用白跑一趟 pdf-lib
   * -> ⚠️ **只看高亮不够** -> 宿主可能**只导批注** -> 那也得写进去
   */
  if (annots.length === 0 && annotations.length === 0) {
    return bytes;
  }

  // ⚠️ `Uint8Array` 可能是**更大的 buffer 的一段** → 必须切出来
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;

  const doc = await pdfLib.PDFDocument.load(buffer);
  const pages = doc.getPages();

  /**
   * ⚠️⚠️ **画便签图标的外观流（`/AP`）**
   *
   * ## 为什么要有
   *
   * -> 没有 `/AP` -> 阅读器**自己画** -> 长得不一样
   *    -> 有的**根本画不出来** -> 只剩透明方块
   *    -> **hover 光标是文字光标** （用户反馈 ）
   * -> 有 `/AP` -> **PDF 自己画** -> 到处一样 -> 光标是手型
   *
   * ## 画的是什么
   *
   * -> **黄色便签** （`/Name /Comment` 的标准长相 ）
   * -> 22×22 pt -> 里面三条**横线** （像便签上的字 ）
   *
   * @param rect 图标的 PDF 点坐标矩形
   * @param rgb 图标背景色（0~1 ）
   * @param context pdf-lib 上下文
   * @param lib pdf-lib 模块
   * @returns 外观流；pdf-lib 没有 `PDFRawStream` 时返回 null
   */
  const buildNoteAppearanceStream = (
    rect: readonly number[],
    rgb: readonly number[],
    context: PdfContextLike,
    lib: PdfLibLike,
  ): unknown | null => {
    const rawStream = (lib as { PDFRawStream?: { of: (d: unknown, c: Uint8Array) => unknown } })
      .PDFRawStream;
    if (!rawStream) {
      return null;
    }

    const width = (rect[2] ?? 0) - (rect[0] ?? 0);
    const height = (rect[3] ?? 0) - (rect[1] ?? 0);
    if (width <= 0 || height <= 0) {
      return null;
    }

    const r = rgb[0] ?? 1;
    const g = rgb[1] ?? 0.85;
    const b = rgb[2] ?? 0.3;
    /*
     * ⚠️ **外观流的坐标系**
     *
     * -> 批注的外观流 -> 原点在**批注矩形的左下角**
     * -> 不是页面坐标 -> 所以直接用 0~宽
     */
    const lines = [
      'q',
      `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`,
      `0 0 ${width.toFixed(2)} ${height.toFixed(2)} re f`,
      'Q',
      // ⚠️ **便签上的横线** （深色 ）
      'q',
      '0.45 0.35 0.05 rg',
      `${(width * 0.18).toFixed(2)} ${(height * 0.68).toFixed(2)} ${(width * 0.64).toFixed(2)} ${(height * 0.07).toFixed(2)} re f`,
      `${(width * 0.18).toFixed(2)} ${(height * 0.48).toFixed(2)} ${(width * 0.64).toFixed(2)} ${(height * 0.07).toFixed(2)} re f`,
      `${(width * 0.18).toFixed(2)} ${(height * 0.28).toFixed(2)} ${(width * 0.42).toFixed(2)} ${(height * 0.07).toFixed(2)} re f`,
      'Q',
    ].join('\n');

    const bytes = new TextEncoder().encode(lines);

    /*
     * ⚠️ **外观流的字典**
     *
     * -> `/Type /XObject`
     * -> `/Subtype /Form`
     * -> `/BBox [0 0 宽 高]` -> **在批注矩形内**
     * -> `/Resources` -> 空的也行 （我们只用纯色 ）
     */
    const dict = lib.PDFDict.withContext(context);
    dict.set(lib.PDFName.of('Type'), lib.PDFName.of('XObject'));
    dict.set(lib.PDFName.of('Subtype'), lib.PDFName.of('Form'));
    const bbox = lib.PDFArray.withContext(context);
    for (const value of [0, 0, width, height]) {
      bbox.push(lib.PDFNumber.of(value));
    }
    dict.set(lib.PDFName.of('BBox'), context.register(bbox));

    /*
     * ⚠️ **返回流对象本身**（不要 register）
     *
     * -> 调用方会把 `/N` 直接指向它
     * -> register 之后是间接引用 -> 再包一层就成空字典了
     */
    return rawStream.of(dict, bytes);
  };

  /**
   * ⚠️⚠️ **读页上已有的批注**（返回**可直接 push** 的数组 ）
   *
   * ## 为什么不能直接用 `page.node.getAnnots?.()`
   *
   * -> pdf-lib **没有** `getAnnots` 这个方法 （实测 ）
   * -> `?? []` 兜底 -> **永远是空的**
   * -> 于是每次写批注都**重建**一个 `/Annots` 数组
   *    -> 里面只有**刚写的这一个**
   *    -> **前面写的全被冲掉**
   * -> 用户反馈："导出高亮和批注的时候 只能看到有批注 没有高亮"
   *
   * ## 正确做法
   *
   * -> 用 pdf-lib 自己的 `page.node.Annots()`
   *    -> 它走 `lookupMaybe` -> **能跟着引用找到真正的数组**
   * -> 拿到后**复制一份** -> 在副本上 push
   *    -> 不能直接改原数组 -> 那样改的是**原 PDF 的数组对象**
   *
   * @param page 页
   * @param context pdf-lib 的上下文
   * @param pdfLib pdf-lib 模块
   * @returns 一个新的 `/Annots` 数组（**含原有的批注** ）
   */
  const readExistingAnnots = (
    page: PdfPageLike,
    context: PdfContextLike,
    lib: PdfLibLike,
  ): PdfArrayLike => {
    const annotsArray = lib.PDFArray.withContext(context);

    /*
     * ⚠️ **优先用 pdf-lib 的 `Annots()`**
     * -> 老版本可能没有 -> 退回 `get()`
     */
    const existing =
      typeof page.node.Annots === 'function'
        ? page.node.Annots()
        : page.node.get?.(lib.PDFName.of('Annots'));

    /*
     * ⚠️ **`lookupMaybe` 可能返回空数组** （页上没有批注时 ）
     * -> 那就是**没有原有批注** -> 直接返回空数组
     */
    if (!existing || typeof (existing as { size?: () => number }).size !== 'function') {
      return annotsArray;
    }

    const array = existing as { size: () => number; lookup: (i: number) => unknown };
    for (let i = 0; i < array.size(); i += 1) {
      /*
       * ⚠️ **`lookup` 跟着引用找到真正的对象**
       * -> 再 `context.obj()` 拿回引用
       */
      const annot = array.lookup(i);
      annotsArray.push(context.obj(annot));
    }

    return annotsArray;
  };

  /*
   * ⚠️⚠️ **按【页码 + 高亮 id】分组**（实测踩到的坑）。
   *
   * ### 之前：只按页分组
   *
   * -> 一页的高亮**全挤进一个** `/Highlight` 批注 ✅
   * -> 在 PDF 阅读器里点其中一个 -> 命中的是**那一个**批注
   * -> -> **整页所有高亮都被选中** ✅
   * -> -> 删除也是**一起删** ✅
   * -> 用户反馈："高亮导出成 pdf 之后 选中其中一个 所有高亮都被选中了"
   *
   * ### 现在：一条高亮 = 一个批注
   *
   * -> key = `页码:高亮 id`
   * -> 同一条高亮的**多行**还是在一起（一个 `/QuadPoints` 里多个矩形 ✅ ✅）
   * -> **不同**高亮 -> **不同**批注 -> 点一个只选一个 ✅
   *
   * ### 为什么 key 里要带页码
   *
   * -> PDF 的批注**不能跨页** ✅ -> 一条高亮跨页时**每页各一个** ✅ ✅
   */
  const byHighlight = new Map<string, PdfAnnot[]>();
  for (const annot of annots) {
    const key = `${annot.pageNumber}:${annot.id}`;
    const list = byHighlight.get(key) ?? [];
    list.push(annot);
    byHighlight.set(key, list);
  }

  /*
   * ⚠️⚠️ **pdf-lib 的 `PDFArray.push()` 只接受一个参数**（实测踩到的坑）。
   *
   * ```js
   * PDFArray.prototype.push = function (object) { ... }   // ← 只有 1 个形参
   * ```
   *
   * → `push(a, b, c, d)` **只 push 了第一个** → 数组里只有 1 个元素
   * → 读回来是 `[ 10 ]` → `asRectangle()` 直接报错。
   *
   * → 必须**一个一个 push**。
   */
  const pushNumbers = (array: PdfArrayLike, values: number[]) => {
    for (const value of values) {
      array.push(pdfLib.PDFNumber.of(value));
    }
  };

  for (const [key, pageAnnots] of byHighlight) {
    /*
     * ⚠️ **页码从 key 里取** ✅
     *
     * -> key = `页码:高亮 id` ✅ -> 拆出来 ✅
     */
    const pageNumber = Number.parseInt(key.split(':')[0] ?? '', 10);
    const page = pages[pageNumber - 1];
    if (!page) {
      continue;
    }

    /*
     * ⚠️ **每页一个批注对象**，里面带多个矩形（`/QuadPoints`）。
     *
     * PDF 的高亮批注用 `/QuadPoints` 表达"一行一个矩形"（8 个数 = 4 个点）：
     * ```
     * [x1, yTop, x2, yTop, x1, yBottom, x2, yBottom]
     * ```
     * → 一次能表达多行 → **一条高亮 = 一个批注**（更符合 PDF 的语义）。
     */
    const quadPoints: number[] = [];
    for (const annot of pageAnnots) {
      const [x1, y1, x2, y2] = annot.rect;
      // quad points 的顺序：左上、右上、左下、右下
      quadPoints.push(x1, y2, x2, y2, x1, y1, x2, y1);
    }

    const rgb = colorToRgb(pageAnnots[0]?.color ?? 'yellow');
    const first = pageAnnots[0];

    /*
     * ⚠️ **批注的外框 = 所有矩形的并集**（PDF 要求 `Rect` 覆盖 `QuadPoints`）。
     */
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const annot of pageAnnots) {
      minX = Math.min(minX, annot.rect[0]);
      minY = Math.min(minY, annot.rect[1]);
      maxX = Math.max(maxX, annot.rect[2]);
      maxY = Math.max(maxY, annot.rect[3]);
    }

    /*
     * ⚠️⚠️ **必须手写批注字典**（实测踩过的坑）。
     *
     * 之前的写法：
     * ```ts
     * page.node.setAnnots([{ subtype: 'Highlight', rect, color, opacity, contents }]);
     * page.node.setRectangle('QuadPoints', quadPoints);   // ❌ 写到"页"上了！
     * ```
     *
     * 问题：
     * 1. `/QuadPoints` **必须挂在批注上**（不是页上）→ 之前写错地方 → **批注没有高亮形状**
     * 2. `setAnnots` 的参数是**普通对象** → pdf-lib 会转成它的"高层批注对象"
     *    → 那个对象**没有 `QuadPoints` 字段** → 就算写对地方也写不进去
     *
     * → 解法：**用 pdf-lib 的底层 API 手写字典**：
     * ```
     * PDFDict → set(/Type /Annot, /Subtype /Highlight, /Rect [...], /QuadPoints [...], ...)
     * → context.obj(dict) → context.register(ref)
     * → 页的 /Annots 数组里放这个 ref
     * ```
     */
    const context = doc.context;
    const dict = pdfLib.PDFDict.withContext(context);

    dict.set(pdfLib.PDFName.of('Type'), pdfLib.PDFName.of('Annot'));
    dict.set(pdfLib.PDFName.of('Subtype'), pdfLib.PDFName.of('Highlight'));

    /*
     * ⚠️⚠️ **pdf-lib 的 `PDFArray.push()` 只接受一个参数**（实测踩过的坑）。
     *
     * ```js
     * PDFArray.prototype.push = function (object) { ... }   // ← 只有 1 个形参
     * ```
     *
     * → `push(a, b, c, d)` **只 push 了第一个** → 数组里只有 1 个元素
     * → 读回来是 `[ 10 ]` → `asRectangle()` 直接报错：
     * ```
     * Attempted to convert PDFArray with 1 elements to rectangle, but must have exactly 4 elements.
     * ```
     *
     * → 必须**一个一个 push**。
     */
    // 外框
    const rectArray = pdfLib.PDFArray.withContext(context);
    pushNumbers(rectArray, [minX, minY, maxX, maxY]);
    dict.set(pdfLib.PDFName.of('Rect'), context.register(rectArray));

    // 每行一个矩形
    const quadArray = pdfLib.PDFArray.withContext(context);
    pushNumbers(quadArray, quadPoints);
    dict.set(pdfLib.PDFName.of('QuadPoints'), context.register(quadArray));

    // 颜色（PDF 的 /C 是 3 个 0~1 的数）
    const colorArray = pdfLib.PDFArray.withContext(context);
    pushNumbers(colorArray, [rgb[0], rgb[1], rgb[2]]);
    dict.set(pdfLib.PDFName.of('C'), context.register(colorArray));

    // 不透明度（PDF 1.4+ 的 /CA）
    dict.set(pdfLib.PDFName.of('CA'), pdfLib.PDFNumber.of(opacity));
    dict.set(pdfLib.PDFName.of('ca'), pdfLib.PDFNumber.of(opacity));

    /*
     * ⚠️ **批注标志位（/F）**。
     *
     * -> PDF 的 `/F` 是**标志位**（位掩码）
     *    - 位 1（值 1）= Invisible（完全不可见）
     *    - 位 2（值 2）= Hidden（不显示，但打印）
     *    - 位 3（值 4）= Print（打印时显示）
     *    - 位 4（值 8）= NoZoom
     * -> 高亮批注：**不显示图标、但要能打印**
     *    -> `/F = 4`（Print）
     *    -> 阅读器**不画便签图标**
     *
     * ⚠️ **但这不是"黄色便签"的真凶**（实测）
     * -> A/B 对照：只加 `/F` -> **还是出便签** ❌
     * -> **真凶是 `/Contents`**  （见上面的说明）
     * -> `/F` 还是要加（规范 + 部分阅读器认它）
     */
    dict.set(pdfLib.PDFName.of('F'), pdfLib.PDFNumber.of(4));

    /*
     * ⚠️⚠️ **批注文字（/Contents）默认【不写】**（实测踩到的坑）
     *
     * -> `/Contents` 是**批注的弹出文字**
     * -> Chrome 的 PDF 阅读器 hover 到高亮上就显示**一个黄色便签框** ❌
     *    -> 用户反馈："导出后 hover 高亮还是会出现黄色便签 不要这个"
     * -> A/B 对照实验证明：**真凶是 `/Contents`**（不是 `/F`）
     * -> 宿主确实要批注文字 -> `includeAnnotationText: true`
     */
    const contents = (first?.text ?? '').slice(0, 2000);
    if (contents && includeAnnotationText) {
      /*
       * ⚠️⚠️ **必须用 `fromText`**（实测踩过的坑：用户反馈"导出带高亮的 PDF 后
       * hover 上去会出来乱码批注 明明没有批注"）。
       *
       * ```
       * PDFHexString.of('中文测试')      → <中文测试>        ← ❌ 乱码
       * PDFHexString.fromText('中文测试') → <FEFF4E2D65876D…>  ←
       * ```
       *
       * → `of` 把字符串**当原始字节**写进 PDF
       * → 阅读器按 **PDFDocEncoding** 解码 → 中文全变乱码
       * → `fromText` 做 **UTF-16BE + BOM** 编码 → 阅读器能正确识别
       *
       * ⚠️ 老版本 pdf-lib 没有 `fromText` → 退回 `of`（至少英文是对的）。
       */
      const hex = pdfLib.PDFHexString.fromText
        ? pdfLib.PDFHexString.fromText(contents)
        : pdfLib.PDFHexString.of(contents);
      dict.set(pdfLib.PDFName.of('Contents'), hex);
    }

    /*
     * ⚠️ **挂到页的 /Annots 数组上**。
     *
     * → 原来的批注要保留（PDF 里可能有别的批注）
     * → ⚠️ **必须用 `readExistingAnnots`** （见上面的说明 ）
     */
    const annotsArray = readExistingAnnots(page, context, pdfLib);
    annotsArray.push(context.register(context.obj(dict)));

    page.node.set(pdfLib.PDFName.of('Annots'), annotsArray);
  }

  /*
   * ⚠️⚠️ **批注（便签）→ PDF 的 `/Subtype /Text`**
   *
   * -> 和高亮**分开写** -> 类型不同 -> 语义不同
   *    - `/Highlight` = 底色
   *    - `/Text` = 便签图标 （点开有文字 ）
   *
   * ⚠️ **不能把便签挂在高亮上**
   * -> `/Highlight` 没有"弹出一段文字"的语义
   * -> 而且 Chrome 里 hover 高亮会出**黄色便签框** ❌（实测 ）
   *    -> 用户反馈过
   */
  const noteAnnots = annotationsToPdfTextAnnots(
    annotations as never,
    // ⚠️ **优先用"只用来定位"的高亮 ** -> 没有才用要写进 PDF 的那些
    (highlightPositions ?? highlights) as never,
    pageSizesPt,
  );

  if (noteAnnots.length > 0) {
    const notesByPage = new Map<number, typeof noteAnnots>();
    for (const note of noteAnnots) {
      const list = notesByPage.get(note.pageNumber) ?? [];
      list.push(note);
      notesByPage.set(note.pageNumber, list);
    }

    for (const [pageNumber, pageNotes] of notesByPage) {
      const page = pages[pageNumber - 1];
      if (!page) {
        continue;
      }

      const context = doc.context;
      /*
       * ⚠️⚠️ **必须用 `readExistingAnnots`**
       *
       * -> 不然读出来是空的 -> 数组里只剩便签 -> **高亮被冲掉**
       * -> 用户反馈："导出高亮和批注的时候 只能看到有批注 没有高亮"
       */
      const annotsArray = readExistingAnnots(page, context, pdfLib);

      for (const note of pageNotes) {
        const dict = pdfLib.PDFDict.withContext(context);

        dict.set(pdfLib.PDFName.of('Type'), pdfLib.PDFName.of('Annot'));
        /*
         * ⚠️ **`/Text` 才是"便签"**
         * -> Acrobat / WPS / Chrome 都认
         * -> 显示**黄色便签图标** -> 点开有内容
         */
        dict.set(pdfLib.PDFName.of('Subtype'), pdfLib.PDFName.of('Text'));

        // 外框（图标的位置 ）
        const rectArray = pdfLib.PDFArray.withContext(context);
        pushNumbers(rectArray, note.rect);
        dict.set(pdfLib.PDFName.of('Rect'), context.register(rectArray));

        /*
         * ⚠️⚠️ **批注文字（`/Contents`）一定要写**
         *
         * -> 和高亮的策略**正好相反**
         *    - 高亮：**不写** -> 避免 Chrome hover 出黄框
         *    - 批注：**要写** -> 那才是批注的意义
         *
         * ⚠️ **必须用 `fromText`** （UTF-16BE + BOM ）
         * -> `of` 会按 PDFDocEncoding 写 -> 中文全变乱码 （实测踩过的坑 ）
         */
        const contents = note.text.slice(0, 4000);
        /*
         * ⚠️ **`hex` 要在外面用** （`/Popup` 也要写内容 ）
         */
        const hex = contents
          ? pdfLib.PDFHexString.fromText
            ? pdfLib.PDFHexString.fromText(contents)
            : pdfLib.PDFHexString.of(contents)
          : null;
        if (hex) {
          dict.set(pdfLib.PDFName.of('Contents'), hex);
        }

        /*
         * ⚠️ **`/Name /Comment`** -> 便签图标的样子
         * -> Acrobat 里显示**黄色便签**
         */
        dict.set(pdfLib.PDFName.of('Name'), pdfLib.PDFName.of('Comment'));

        // 图标背景色（`/C` ）
        const colorArray = pdfLib.PDFArray.withContext(context);
        pushNumbers(colorArray, note.color);
        dict.set(pdfLib.PDFName.of('C'), context.register(colorArray));

        // ⚠️ **`/F = 4`** （Print -> 打印时也显示 ）
        dict.set(pdfLib.PDFName.of('F'), pdfLib.PDFNumber.of(4));

        // ⚠️ **默认不展开** （点开才看到内容 ）
        dict.set(pdfLib.PDFName.of('Open'), pdfLib.PDFNumber.of(0));

        // 作者（可选 ）
        if (noteAuthor) {
          const author = pdfLib.PDFHexString.fromText
            ? pdfLib.PDFHexString.fromText(noteAuthor)
            : pdfLib.PDFString.of(noteAuthor);
          dict.set(pdfLib.PDFName.of('T'), author);
        }

        annotsArray.push(context.register(context.obj(dict)));

        /*
         * ⚠️⚠️ **必须写 `/Popup`**
         *
         * ## 为什么
         *
         * -> PDF 的 `/Text` 批注 -> **图标**
         * -> **hover 出来的文字** -> 来自 **`/Popup`** （不是 `/Contents` ）
         * -> 用户反馈："hover 到批注按钮上没效果"
         *
         * ## pdf.js 怎么找它
         *
         * -> `AnnotationElement.hasPopupElement`
         *    -> `!!(popupElement || popup || data.popupRef)`
         * -> `popupRef` 来自 `/Popup` -> **有 `/Popup` 才会显示 tooltip**
         * -> `_hasPopupData` -> 看 `contentsObj.str` -> 有文字才显示
         *
         * ## `/Popup` 自己也要有 `/Parent`
         *
         * -> pdf.js 的 `PopupAnnotation` -> 读 **`/Parent` 的 `/Contents`**
         *    -> 所以内容**要写两遍** （父批注 + popup ）
         */
        const popup = pdfLib.PDFDict.withContext(context);
        popup.set(pdfLib.PDFName.of('Type'), pdfLib.PDFName.of('Annot'));
        popup.set(pdfLib.PDFName.of('Subtype'), pdfLib.PDFName.of('Popup'));

        // ⚠️ **弹窗的位置** -> 图标的右边 -> 往下一点
        /*
         * ⚠️⚠️ **y 必须从小到大** （PDF 的矩形规范 ）
         *
         * -> 之前写的是 `y1 - 80` -> **y1 反而比 y2 大**
         * -> 阅读器算不出弹窗位置 -> tooltip **跑到怪地方** 或者**不出现**
         * -> 用户反馈："hover 到批注上还是文字光标"
         *
         * -> 用 `Math.min/Math.max` -> 保证 y1 < y2
         */
        const popupTop = note.rect[1] - 80;
        const popupBottom = note.rect[3];
        const popupRectArray = pdfLib.PDFArray.withContext(context);
        pushNumbers(popupRectArray, [
          note.rect[2],
          Math.min(popupTop, popupBottom),
          note.rect[2] + 160,
          Math.max(popupTop, popupBottom),
        ]);
        popup.set(pdfLib.PDFName.of('Rect'), context.register(popupRectArray));

        if (contents) {
          popup.set(pdfLib.PDFName.of('Contents'), hex);
        }

        // ⚠️ **`/Parent` 指回图标批注** （pdf.js 从父对象读内容 ）
        popup.set(pdfLib.PDFName.of('Parent'), context.register(context.obj(dict)));

        dict.set(pdfLib.PDFName.of('Popup'), context.register(context.obj(popup)));

        /*
         * ⚠️⚠️ **必须写 `/AP`（外观流）**
         *
         * ## 为什么
         *
         * -> 没有 `/AP` -> 阅读器**自己画图标** -> 长得千奇百怪
         *    -> 有的**画不出来** -> 只剩一个**透明方块**
         *    -> **hover 的光标是文字光标** （点不到东西 ）
         *    -> 用户反馈："hover在批注按钮上还是文字光标"
         * -> 有 `/AP` -> 用 PDF **自己画的图标** -> 哪个阅读器都一样
         *    -> 光标也是**手型**
         *
         * ## 画什么
         *
         * -> 一个**黄色便签** （`/Name /Comment` 的标准样子 ）
         * -> 22×22 pt -> 里面画几条**横线** （像便签 ）
         */
        const appearance = buildNoteAppearanceStream(note.rect, note.color, context, pdfLib);
        if (appearance) {
          /*
           * ⚠️⚠️ **`/N` 必须直接指向那个流**
           *
           * -> 不能先 `context.register(...)` 再塞进去
           * -> register 之后拿到的是**间接引用**（`767 0 R`）
           * -> 再 `context.obj(...)` 会被**包成一个新的字典**
           * -> 结果 `/AP << /N 768 0 R >>` 里的 768 是个**空字典**
           *    -> 真正的外观流（767）**没人引用**
           *    -> 阅读器**画不出图标** -> **便签图标整个消失**
           *    -> 用户反馈："改之后无论是 chrome 还是 wps 都看不到批注图标了"
           *
           * -> 正确做法：`/N` 直接放**流对象本身**
           * -> pdf-lib 保存时会自己把它写成间接引用
           */
          const ap = pdfLib.PDFDict.withContext(context);
          ap.set(pdfLib.PDFName.of('N'), appearance);
          dict.set(pdfLib.PDFName.of('AP'), context.register(context.obj(ap)));
        }
      }

      page.node.set(pdfLib.PDFName.of('Annots'), annotsArray);
    }
  }

  return doc.save();
}
