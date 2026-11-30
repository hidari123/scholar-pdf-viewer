import { describe, expect, it } from 'vitest';
import type { ExportHighlightLike, PdfLibLike } from './export-pdf';
import { colorToRgb, exportHighlightedPdf } from './export-pdf';

/** 一条高亮（覆盖 2 行） */
function makeHighlight(overrides: Partial<ExportHighlightLike> = {}): ExportHighlightLike {
  return {
    id: 'h1',
    color: 'yellow',
    selectedText: 'Hello World',
    position: {
      pageNumber: 1,
      boundingRect: {
        x1: 10,
        y1: 20,
        x2: 110,
        y2: 60,
        width: 600,
        height: 800,
        pageNumber: 1,
      },
      rects: [
        { x1: 10, y1: 20, x2: 110, y2: 40, width: 600, height: 800, pageNumber: 1 },
        { x1: 10, y1: 40, x2: 90, y2: 60, width: 600, height: 800, pageNumber: 1 },
      ],
    },
    ...overrides,
  };
}

const pageSizesPt = [{ width: 600, height: 800 }];

describe('colorToRgb', () => {
  it('语义色 → RGB', () => {
    expect(colorToRgb('yellow')).toEqual([1, 0.92, 0.23]);
    expect(colorToRgb('green')).toEqual([0.55, 0.87, 0.55]);
  });

  it('未知色 → 黄色（兜底）', () => {
    expect(colorToRgb('不存在的色')).toEqual([1, 0.92, 0.23]);
  });

  it('#rrggbb → RGB', () => {
    const rgb = colorToRgb('#ff0000');
    expect(rgb[0]).toBeCloseTo(1);
    expect(rgb[1]).toBeCloseTo(0);
    expect(rgb[2]).toBeCloseTo(0);
  });

  it('#rgb（3 位）→ RGB', () => {
    const rgb = colorToRgb('#0f0');
    expect(rgb[0]).toBeCloseTo(0);
    expect(rgb[1]).toBeCloseTo(1);
    expect(rgb[2]).toBeCloseTo(0);
  });

  it('非法的 hex → 兜底色', () => {
    expect(colorToRgb('#zz')).toEqual([1, 0.92, 0.23]);
  });
});

describe('exportHighlightedPdf', () => {
  it('**没有高亮 → 原样返回**（不调 pdf-lib）', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const result = await exportHighlightedPdf({
      pdfBytes: bytes,
      highlights: [],
      pageSizesPt,
    });

    expect(result).toBe(bytes);
  });

  it('pdf-lib 不可用 → 抛出可读的错误', async () => {
    await expect(
      exportHighlightedPdf({
        pdfBytes: new Uint8Array([1]),
        highlights: [makeHighlight()],
        pageSizesPt,
        pdfLib: {} as unknown as PdfLibLike,
      }),
    ).rejects.toThrow(/pdfLib 参数无效/);
  });

  it('**Uint8Array 是大 buffer 的一段 → 只切自己的部分**', async () => {
    let loadedLength = 0;
    const big = new Uint8Array(100);
    const slice = big.slice(10, 20);

    const fakePdfLib = {
      PDFDocument: {
        async load(data: ArrayBuffer) {
          loadedLength = data.byteLength;
          return {
            getPages: () => [],
            context: {},
            async save() {
              return new Uint8Array([1]);
            },
          };
        },
      },
    };

    await exportHighlightedPdf({
      pdfBytes: slice,
      highlights: [makeHighlight()],
      pageSizesPt,
      pdfLib: fakePdfLib as unknown as PdfLibLike,
    });

    expect(loadedLength).toBe(10);
  });
});

/**
 * **真实 pdf-lib 的往返测试**。
 *
 * ⚠️ 需要 `pdf-lib`（可选 peerDependency）→ 装不上就**跳过**（不失败）。
 */
describe('exportHighlightedPdf（真 pdf-lib）', async () => {
  let pdfLib: typeof import('pdf-lib') | null = null;
  try {
    pdfLib = await import('pdf-lib');
  } catch {
    pdfLib = null;
  }

  if (!pdfLib) {
    it('跳过（没装 pdf-lib）', () => {
      expect(true).toBe(true);
    });
    return;
  }

  it('**真的写出了带高亮批注的 PDF**', async () => {
    // 造一个最小 PDF
    const doc = await pdfLib.PDFDocument.create();
    const page = doc.addPage([600, 800]);
    page.drawText('Hello World', { x: 10, y: 760, size: 12 });
    const original = await doc.save();

    const result = await exportHighlightedPdf({
      pdfBytes: original,
      highlights: [makeHighlight()],
      pageSizesPt,
      pdfLib: pdfLib as unknown as PdfLibLike,
    });

    // 读回来验证
    const reloaded = await pdfLib.PDFDocument.load(
      result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength) as ArrayBuffer,
    );
    const reloadedPage = reloaded.getPages()[0];
    if (!reloadedPage) {
      throw new Error('重新加载后没有页');
    }

    /*
     * ⚠️ **`getAnnots` 不在 pdf-lib 的公开类型里**（`PDFPage` 上没有）
     * → 直接从页节点的 `/Annots` 数组读。
     *
     * ⚠️ 数组里是 **`PDFRef`（引用）**，不是字典本身
     * → 要用 `context.lookup(ref)` 解析出来。
     */
    const annotsArray = reloadedPage.node.get(pdfLib.PDFName.of('Annots')) as
      | { asArray?: () => unknown[] }
      | undefined;
    const refs = (annotsArray?.asArray?.() ?? []) as Parameters<
      typeof reloaded.context.lookup
    >[0][];
    const annots = refs.map((ref) => reloaded.context.lookup(ref)) as unknown as {
      dict: { get: (key: unknown) => unknown };
    }[];

    expect(annots.length).toBe(1);

    const annot = annots[0];
    if (!annot) {
      throw new Error('没有批注');
    }
    const subtype = annot.dict.get(pdfLib.PDFName.of('Subtype'));
    expect(String(subtype)).toContain('Highlight');

    /*
     * ⚠️ **`Rect` / `QuadPoints` 存的是"引用"**（`7 0 R`）
     * → 读的时候要 `context.lookup()` 解析出来。
     */
    const resolve = (value: unknown) => {
      if (value && typeof value === 'object' && 'objectNumber' in value) {
        return reloaded.context.lookup(value as Parameters<typeof reloaded.context.lookup>[0]);
      }
      return value;
    };

    const rawRect = annot.dict.get(pdfLib.PDFName.of('Rect'));

    // QuadPoints：2 行 → 16 个数
    const quadPoints = resolve(annot.dict.get(pdfLib.PDFName.of('QuadPoints'))) as {
      size?: () => number;
    };
    expect(quadPoints.size?.() ?? 16).toBe(16);

    /*
     * ⚠️ **`asRectangle()` 读的是数组里的原始值**
     * → 数组里的元素是 `PDFNumber` → 要转成 JS 数字。
     */
    const rectArray = resolve(rawRect) as {
      asRectangle?: () => number[];
      get?: (index: number) => { asNumber?: () => number };
    };
    const r = rectArray.get
      ? [0, 1, 2, 3].map((i) => rectArray.get?.(i)?.asNumber?.() ?? NaN)
      : (rectArray.asRectangle?.() ?? []);
    expect(r[0]).toBeCloseTo(10);
    expect(r[1]).toBeCloseTo(740);
    expect(r[2]).toBeCloseTo(110);
    expect(r[3]).toBeCloseTo(780);
  });

  /*
   * ⚠️⚠️ **多条高亮 -> 多个 `/Highlight` 批注**（实测踩到的坑）。
   *
   * ### 问题
   *
   * -> 之前**按页分组** -> 一页的高亮**全挤进一个** `/Highlight` ✅
   * -> 在 PDF 阅读器里点其中一个 -> **整页所有高亮都被选中** ✅
   * -> 删除也是**一起删** ✅
   * -> 用户反馈："高亮导出成 pdf 之后 选中其中一个 所有高亮都被选中了"
   *
   * ### 现在
   *
   * -> 按**高亮 id** 分组 -> 一条高亮 = 一个批注 ✅
   */
  it('**多条高亮 -> 多个 /Highlight 批注**（点一个只选一个）', async () => {
    const doc = await pdfLib.PDFDocument.create();
    const page = doc.addPage([600, 800]);
    page.drawText('Hello World', { x: 10, y: 760, size: 12 });
    const original = await doc.save();

    const result = await exportHighlightedPdf({
      pdfBytes: original,
      highlights: [
        makeHighlight({ id: 'h1' }),
        makeHighlight({ id: 'h2', color: 'green' }),
      ],
      pageSizesPt,
      pdfLib: pdfLib as unknown as PdfLibLike,
    });

    const reloaded = await pdfLib.PDFDocument.load(
      result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength) as ArrayBuffer,
    );
    const reloadedPage = reloaded.getPages()[0];
    if (!reloadedPage) {
      throw new Error('重新加载后没有页');
    }
    const annotsArray = reloadedPage.node.get(pdfLib.PDFName.of('Annots')) as
      | { asArray?: () => unknown[] }
      | undefined;
    const refs = (annotsArray?.asArray?.() ?? []) as Parameters<
      typeof reloaded.context.lookup
    >[0][];
    const highlightAnnots = refs
      .map((ref) => reloaded.context.lookup(ref) as { get?: (k: unknown) => unknown })
      .filter((dict) => {
        const sub = dict.get?.(pdfLib.PDFName.of('Subtype')) as
          | { toString?: () => string }
          | undefined;
        return sub?.toString?.() === '/Highlight';
      });

    // ⚠️ **两条高亮 -> 两个批注** ✅
    expect(highlightAnnots).toHaveLength(2);

    /*
     * ⚠️ **每个批注的 `/QuadPoints` 只含自己那一条** ✅
     *
     * -> 一条高亮 2 行 -> 16 个数 ✅
     * -> 如果两条挤在一起 -> 32 个数 ✅
     */
    for (const dict of highlightAnnots) {
      const ref = dict.get?.(pdfLib.PDFName.of('QuadPoints'));
      const array = reloaded.context.lookup(
        ref as Parameters<typeof reloaded.context.lookup>[0],
      ) as { size?: () => number };
      expect(array.size?.()).toBe(16);
    }
  });

  /*
   * ⚠️ **同页不同色 -> 颜色各自正确**（实测踩到的坑）。
   *
   * -> 之前颜色取的是**那一页第一个**高亮的颜色 ✅
   * -> 同页两条不同色的高亮 -> **第二条被写成第一条的颜色** ✅
   */
  it('**同页不同色 -> 颜色各自正确**', async () => {
    const doc = await pdfLib.PDFDocument.create();
    const page = doc.addPage([600, 800]);
    page.drawText('Hello World', { x: 10, y: 760, size: 12 });
    const original = await doc.save();

    const result = await exportHighlightedPdf({
      pdfBytes: original,
      highlights: [
        makeHighlight({ id: 'h1', color: 'yellow' }),
        makeHighlight({ id: 'h2', color: 'green' }),
      ],
      pageSizesPt,
      pdfLib: pdfLib as unknown as PdfLibLike,
    });

    const reloaded = await pdfLib.PDFDocument.load(
      result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength) as ArrayBuffer,
    );
    const reloadedPage = reloaded.getPages()[0];
    if (!reloadedPage) {
      throw new Error('重新加载后没有页');
    }
    const annotsArray = reloadedPage.node.get(pdfLib.PDFName.of('Annots')) as
      | { asArray?: () => unknown[] }
      | undefined;
    const refs = (annotsArray?.asArray?.() ?? []) as Parameters<
      typeof reloaded.context.lookup
    >[0][];
    const colors = refs
      .map((ref) => reloaded.context.lookup(ref) as { get?: (k: unknown) => unknown })
      .filter((dict) => {
        const sub = dict.get?.(pdfLib.PDFName.of('Subtype')) as
          | { toString?: () => string }
          | undefined;
        return sub?.toString?.() === '/Highlight';
      })
      .map((dict) => {
        const ref = dict.get?.(pdfLib.PDFName.of('C'));
        const array = reloaded.context.lookup(
          ref as Parameters<typeof reloaded.context.lookup>[0],
        ) as { get?: (index: number) => { asNumber?: () => number } };
        return [0, 1, 2].map((i) => array.get?.(i)?.asNumber?.() ?? NaN);
      });

    expect(colors).toHaveLength(2);
    // ⚠️ **一个黄一个绿** ✅
    // ⚠️ **yellow = [1, 0.92, 0.23]** ✅ **green = [0.55, 0.87, 0.55]** ✅
    expect(colors.some((c) => Math.abs((c[0] ?? 0) - 1) < 0.01)).toBe(true);
    expect(colors.some((c) => Math.abs((c[0] ?? 0) - 0.55) < 0.01)).toBe(true);
    // ⚠️ **两个颜色不能一样** ✅
    expect(colors[0]?.[0]).not.toBeCloseTo(colors[1]?.[0] ?? 0, 2);
  });

  /*
   * ⚠️ **批注文字的编码**（用户反馈"导出后 hover 出现乱码批注"）。
   *
   * ```
   * PDFHexString.of('中文')      → <中文>        ← ❌ 乱码（当原始字节写）
   * PDFHexString.fromText('中文') → <FEFF4E2D6587…> ←  UTF-16BE + BOM
   * ```
   *
   * → 阅读器按 PDFDocEncoding 解码裸字节 → 中文全乱码
   * → `fromText` 会做 UTF-16BE + BOM → 阅读器能正确识别
   */
  it('**批注文字用 UTF-16BE + BOM 编码**（中文不乱码）', async () => {
    const doc = await pdfLib.PDFDocument.create();
    const page = doc.addPage([600, 800]);
    page.drawText('Hello', { x: 10, y: 760, size: 12 });
    const original = await doc.save();

    const chinese = makeHighlight({ selectedText: '中文测试 Hello' });

    const result = await exportHighlightedPdf({
      pdfBytes: original,
      highlights: [chinese],
      pageSizesPt,
      /*
       * ⚠️ **要显式开启批注文字**（第 27 轮改成默认不写）
       *
       * -> 用户反馈："导出后 hover 高亮还是会出现黄色便签"
       * -> A/B 对照：**真凶是 `/Contents`**
       */
      includeAnnotationText: true,
      pdfLib: pdfLib as unknown as PdfLibLike,
    });

    const reloaded = await pdfLib.PDFDocument.load(
      result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength) as ArrayBuffer,
    );
    const reloadedPage = reloaded.getPages()[0];
    if (!reloadedPage) {
      throw new Error('重新加载后没有页');
    }
    const annotsArray = reloadedPage.node.get(pdfLib.PDFName.of('Annots')) as
      | { asArray?: () => unknown[] }
      | undefined;
    const refs = (annotsArray?.asArray?.() ?? []) as Parameters<
      typeof reloaded.context.lookup
    >[0][];
    const annot = reloaded.context.lookup(refs[0] as never) as unknown as {
      dict: { get: (key: unknown) => unknown };
    };

    const contents = String(annot.dict.get(pdfLib.PDFName.of('Contents')));

    // ⚠️ **必须是 FEFF 开头**（UTF-16BE 的 BOM）
    expect(contents.startsWith('<FEFF')).toBe(true);
    // ⚠️ **不能有裸的中文字符**（那是被当原始字节写进去的乱码源）
    expect(/[一-龥]/.test(contents)).toBe(false);
    //  "中" = U+4E2D → UTF-16BE 是 4E2D
    expect(contents).toContain('4E2D');
  });
});

/*
 * ⚠️⚠️ **回归测试：高亮和批注【同时】导出**（实测踩到的坑）。
 *
 * 用户反馈：
 * > "导出高亮和批注的时候 只能看到有批注 没有高亮"
 *
 * ## 原因
 *
 * -> pdf-lib **没有** `getAnnots` 方法 -> `?? []` 兜底 -> **永远读到空数组**
 * -> 写批注时**重建**了一个 `/Annots` 数组 -> 里面**只有便签**
 * -> **高亮被冲掉**
 *
 * -> 修法：用 pdf-lib 自己的 `page.node.Annots()` -> 能跟着引用找到原数组
 */
describe('高亮 + 批注同时导出（真 pdf-lib）', async () => {
  let pdfLib: typeof import('pdf-lib') | null = null;
  try {
    pdfLib = await import('pdf-lib');
  } catch {
    pdfLib = null;
  }

  if (!pdfLib) {
    it('跳过（没装 pdf-lib）', () => {
      expect(true).toBe(true);
    });
    return;
  }

  it('**两种批注都在 /Annots 里**（高亮不会被冲掉）', async () => {
    const doc = await pdfLib.PDFDocument.create();
    const page = doc.addPage([600, 800]);
    page.drawText('Hello World', { x: 10, y: 760, size: 12 });
    const original = await doc.save();

    const result = await exportHighlightedPdf({
      pdfBytes: original,
      highlights: [makeHighlight()],
      annotations: [
        {
          id: 'n1',
          highlightId: 'h1',
          content: '<p>批注</p>',
        },
      ],
      pageSizesPt,
      pdfLib: pdfLib as unknown as PdfLibLike,
    });

    const reloaded = await pdfLib.PDFDocument.load(
      result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength) as ArrayBuffer,
    );
    const reloadedPage = reloaded.getPages()[0];
    if (!reloadedPage) {
      throw new Error('重新加载后没有页');
    }

    const annotsArray = reloadedPage.node.get(pdfLib.PDFName.of('Annots')) as
      | { asArray?: () => unknown[] }
      | undefined;
    const refs = (annotsArray?.asArray?.() ?? []) as Parameters<
      typeof reloaded.context.lookup
    >[0][];
    const subtypes = refs.map((ref) => {
      const dict = reloaded.context.lookup(ref) as { get?: (k: unknown) => unknown };
      const sub = dict.get?.(pdfLib.PDFName.of('Subtype')) as
        | { toString?: () => string }
        | undefined;
      return sub?.toString?.() ?? '?';
    });

    // ⚠️ **高亮和便签都要在**
    expect(subtypes.filter((s) => s === '/Highlight')).toHaveLength(1);
    expect(subtypes.filter((s) => s === '/Text')).toHaveLength(1);
  });

  /*
   * ⚠️⚠️ **回归测试：便签要有 `/Popup`**（实测踩到的坑）。
   *
   * 用户反馈：
   * > "我hover到批注按钮上没效果"
   *
   * ## 原因
   *
   * -> PDF 的 `/Text` 批注 -> 只是**图标**
   * -> **hover 出来的文字** -> 来自 **`/Popup`** （不是 `/Contents` ）
   * -> pdf.js 的 `hasPopupElement` -> 看 `data.popupRef`
   *    -> 没有 `/Popup` -> **不显示 tooltip**
   *
   * ## `/Popup` 自己也要有 `/Parent`
   *
   * -> pdf.js 的 `PopupAnnotation` -> 读**父对象的 `/Contents`**
   * -> 所以内容**要写两遍**
   */
  it('**便签带 /Popup**（hover 能出内容）', async () => {
    const doc = await pdfLib.PDFDocument.create();
    const page = doc.addPage([600, 800]);
    page.drawText('Hello World', { x: 10, y: 760, size: 12 });
    const original = await doc.save();

    const result = await exportHighlightedPdf({
      pdfBytes: original,
      highlights: [],
      annotations: [{ id: 'n1', highlightId: 'h1', content: '<p>便签内容</p>' }],
      highlightPositions: [makeHighlight()],
      pageSizesPt,
      pdfLib: pdfLib as unknown as PdfLibLike,
    });

    const reloaded = await pdfLib.PDFDocument.load(
      result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength) as ArrayBuffer,
    );
    const reloadedPage = reloaded.getPages()[0];
    if (!reloadedPage) {
      throw new Error('重新加载后没有页');
    }

    const annotsArray = reloadedPage.node.get(pdfLib.PDFName.of('Annots')) as
      | { asArray?: () => unknown[] }
      | undefined;
    const refs = (annotsArray?.asArray?.() ?? []) as Parameters<
      typeof reloaded.context.lookup
    >[0][];
    const textAnnots = refs
      .map((ref) => reloaded.context.lookup(ref) as { get?: (k: unknown) => unknown })
      .filter((dict) => {
        const sub = dict.get?.(pdfLib.PDFName.of('Subtype')) as
          | { toString?: () => string }
          | undefined;
        return sub?.toString?.() === '/Text';
      });

    expect(textAnnots).toHaveLength(1);

    const noteDict = textAnnots[0];

    /*
     * ⚠️⚠️ **`/AP`（外观流）要在**
     *
     * -> 没有 `/AP` -> 阅读器自己画图标 -> 长得不一样
     *    -> 有的画不出来 -> **hover 光标是文字光标** （用户反馈 ）
     */
    expect(noteDict?.get?.(pdfLib.PDFName.of('AP'))).toBeTruthy();

    /*
     * ⚠️⚠️ **`/AP` 的 `/N` 必须真的是"流"**
     *
     * -> 之前多套了一层字典 -> `/N` 指向一个**空字典**
     * -> 真正的外观流**没人引用**
     * -> 阅读器**画不出图标** -> **便签图标整个消失**
     *    -> 用户反馈："改之后无论是 chrome 还是 wps 都看不到批注图标了"
     *
     * -> 所以这里要**顺着 `/AP` -> `/N` 查到底**
     * -> 查出来必须**有内容**（`getContentsString` 能读到）
     */
    const apRef = noteDict?.get?.(pdfLib.PDFName.of('AP'));
    const apDict = reloaded.context.lookup(
      apRef as Parameters<typeof reloaded.context.lookup>[0],
    ) as { get?: (k: unknown) => unknown };
    const nRef = apDict.get?.(pdfLib.PDFName.of('N'));
    const appearance = reloaded.context.lookup(
      nRef as Parameters<typeof reloaded.context.lookup>[0],
    ) as { getContentsString?: () => string };
    // ⚠️ **流才有 `getContentsString`** -> 字典没有
    expect(typeof appearance.getContentsString).toBe('function');
    expect(appearance.getContentsString?.()).toContain('re f');

    /*
     * ⚠️⚠️ **`/Popup` 的 Rect y 必须从小到大**
     *
     * -> 之前写的是 `y1 - 80` -> **y1 比 y2 大**
     * -> 阅读器算不出弹窗位置 -> tooltip **不出现** （用户反馈 ）
     */
    const popupRefEarly = noteDict?.get?.(pdfLib.PDFName.of('Popup'));
    const popupDictEarly = reloaded.context.lookup(
      popupRefEarly as Parameters<typeof reloaded.context.lookup>[0],
    ) as { get?: (k: unknown) => unknown };
    /*
     * ⚠️ **`/Rect` 是引用 ** -> 要 `context.lookup` 才是数组
     */
    const popupRectRef = popupDictEarly.get?.(pdfLib.PDFName.of('Rect'));
    const popupRect = reloaded.context.lookup(
      popupRectRef as Parameters<typeof reloaded.context.lookup>[0],
    ) as { asArray?: () => number[] } | undefined;
    const raw = popupRect?.asArray?.() ?? [];
    expect(raw).toHaveLength(4);
    // ⚠️ **数组里是 `PDFNumber` 对象 ** -> 要取 `asNumber()`
    const values = raw.map((n) => (n as { asNumber?: () => number }).asNumber?.() ?? 0);
    // ⚠️ **y1 必须 <= y2**
    expect(values[1]).toBeLessThanOrEqual(values[3] ?? 0);

    // ⚠️ **`/Popup` 要在**
    const popupRef = noteDict?.get?.(pdfLib.PDFName.of('Popup'));
    expect(popupRef).toBeTruthy();

    // ⚠️ **`/Popup` 要有 `/Parent`** （pdf.js 从父对象读内容 ）
    const popup = reloaded.context.lookup(
      popupRef as Parameters<typeof reloaded.context.lookup>[0],
    ) as {
      get?: (k: unknown) => unknown;
    };
    expect(popup.get?.(pdfLib.PDFName.of('Parent'))).toBeTruthy();

    // ⚠️ **`/Popup` 自己也要有内容**
    const popupContents = popup.get?.(pdfLib.PDFName.of('Contents')) as
      | { asString?: () => string; decodeText?: () => string }
      | undefined;
    // ⚠️ **是 hex 字符串 **（UTF-16BE + BOM ）-> 要**解码**
    const hex = popupContents?.asString?.() ?? '';
    expect(hex).toMatch(/^[0-9A-Fa-f]+$/);
    const bytes = Buffer.from(hex, 'hex');
    expect(bytes.subarray(0, 2).toString('hex')).toBe('feff');
    const text = bytes.subarray(2).toString('utf16le');
    // ⚠️ **UTF-16BE ** -> 换字节序
    const beText = Buffer.from(bytes.subarray(2)).swap16().toString('utf16le');
    expect(beText).toContain('便签内容');
    expect(text.length).toBeGreaterThan(0);
  });
});

/*
 * ⚠️⚠️ **导出的高亮【默认不带批注文字】**（实测踩到的坑）。
 *
 * 用户反馈：
 * > "在导出的pdf上hover到高亮上还是会出现黄色便签"
 *
 * -> PDF 的 `/Contents` 是**批注的弹出文字**
 * -> Chrome 的 PDF 阅读器：hover 到高亮上就显示**一个黄色便签框** ❌
 * -> A/B 对照实验：**真凶是 `/Contents`**（不是 `/F`）
 */

/** 记录写到字典里的 key */
function makeRecordingPdfLib() {
  const written: { name: string; value: unknown }[] = [];
  const dict = {
    set(key: { toString(): string }, value: unknown) {
      written.push({ name: key.toString(), value });
    },
  };
  const fakePdfLib = {
    PDFDocument: {
      async load() {
        return {
          getPages: () => [
            {
              node: {
                get: () => undefined,
                set: () => undefined,
              },
            },
          ],
          context: {
            obj: (v: unknown) => v,
            register: (v: unknown) => v,
          },
          async save() {
            return new Uint8Array([1]);
          },
        };
      },
    },
    PDFDict: { withContext: () => dict },
    PDFArray: { withContext: () => ({ push: () => undefined }) },
    PDFName: { of: (n: string) => ({ toString: () => `/${n}` }) },
    PDFNumber: { of: (n: number) => n },
    PDFHexString: { fromText: (t: string) => t, of: (t: string) => t },
  };
  return { fakePdfLib, written };
}

describe('导出 PDF 的批注字典', () => {
  it('**默认不写 /Contents**（Chrome hover 时不出黄色便签）', async () => {
    const { fakePdfLib, written } = makeRecordingPdfLib();

    await exportHighlightedPdf({
      pdfBytes: new Uint8Array([1]),
      highlights: [makeHighlight()],
      pageSizesPt,
      pdfLib: fakePdfLib as unknown as PdfLibLike,
    });

    expect(written.some((w) => w.name === '/Contents')).toBe(false);
  });

  it('**显式开启后才写 /Contents**', async () => {
    const { fakePdfLib, written } = makeRecordingPdfLib();

    await exportHighlightedPdf({
      pdfBytes: new Uint8Array([1]),
      highlights: [makeHighlight()],
      pageSizesPt,
      includeAnnotationText: true,
      pdfLib: fakePdfLib as unknown as PdfLibLike,
    });

    expect(written.some((w) => w.name === '/Contents')).toBe(true);
  });

  it('**写 /F 标志位**（Print）', async () => {
    const { fakePdfLib, written } = makeRecordingPdfLib();

    await exportHighlightedPdf({
      pdfBytes: new Uint8Array([1]),
      highlights: [makeHighlight()],
      pageSizesPt,
      pdfLib: fakePdfLib as unknown as PdfLibLike,
    });

    expect(written.some((w) => w.name === '/F')).toBe(true);
  });
});
