/**
 * **批注导出**的测试（PDF `/Text` 便签 + JSON + Markdown）。
 */

import { describe, expect, it } from 'vitest';
import type { AnnotationRecord } from '../annotation/sticky-note';
import { exportHighlights, importHighlights } from '../highlight/serialize';
import type { HighlightRecord } from '../types';
import { annotationsToPdfTextAnnots, noteIconRect } from './export-annotation';
import { annotationToText, exportMarkdown, htmlToMarkdown } from './export-markdown';

/** 一条高亮（测试用 ✅） */
const highlight: HighlightRecord = {
  id: 'h-1',
  text: 'ARTICLE',
  selectedText: 'ARTICLE',
  color: 'yellow',
  position: {
    pageNumber: 1,
    boundingRect: { x1: 0.1, y1: 0.2, x2: 0.3, y2: 0.24, width: 1, height: 1 },
    rects: [{ x1: 0.1, y1: 0.2, x2: 0.3, y2: 0.24, width: 1, height: 1 }],
  },
} as unknown as HighlightRecord;

/** 一条批注（测试用 ✅） */
const note: AnnotationRecord = {
  id: 'n-1',
  highlightId: 'h-1',
  content: '<p>这是<strong>中文</strong>批注</p>',
  text: 'ARTICLE',
};

describe('annotationsToPdfTextAnnots', () => {
  const pageSizes = [{ width: 595, height: 842 }];

  it('批注 -> PDF 便签 ✅', () => {
    const annots = annotationsToPdfTextAnnots([note], [highlight as never], pageSizes);
    expect(annots).toHaveLength(1);
    expect(annots[0]?.pageNumber).toBe(1);
    expect(annots[0]?.text).toContain('中文');
    expect(annots[0]?.rect).toHaveLength(4);
  });

  it('位置在高亮的右上角**外侧** ✅', () => {
    const annots = annotationsToPdfTextAnnots([note], [highlight as never], pageSizes);
    const rect = annots[0]?.rect;
    expect(rect).toBeTruthy();
    /*
     * ⚠️ **图标要在高亮右边缘的【外侧】** ✅
     * -> 高亮右边缘 = 0.3 * 595 = 178.5 ✅
     * -> 图标 x1 = 178.5 + 4 = **182.5** ✅ -> 不压在高亮上 ✅
     * -> 用户反馈："觉得好像被压在文字下面了" ✅
     */
    expect(rect?.[0]).toBeGreaterThan(178.5);
    expect(rect?.[0]).toBeLessThan(rect?.[2] ?? 0);
  });

  it('同一高亮的多条批注 -> 合并成一条 ✅', () => {
    const annots = annotationsToPdfTextAnnots(
      [note, { ...note, id: 'n-2', content: '<p>第二条</p>' }],
      [highlight as never],
      pageSizes,
    );
    expect(annots).toHaveLength(1);
    expect(annots[0]?.text).toContain('中文');
    expect(annots[0]?.text).toContain('第二条');
  });

  it('找不到高亮 -> 不产出 ✅', () => {
    const annots = annotationsToPdfTextAnnots([note], [], pageSizes);
    expect(annots).toHaveLength(0);
  });

  it('空的批注内容 -> 跳过 ✅', () => {
    const annots = annotationsToPdfTextAnnots(
      [{ ...note, content: '' }],
      [highlight as never],
      pageSizes,
    );
    expect(annots).toHaveLength(0);
  });
});

describe('批注没有高亮时的位置', () => {
  const pageSizes = [{ width: 595, height: 842 }];

  /*
   * ⚠️ **回归测试** ✅
   *
   * -> 「导出带标注的 PDF」✅ -> **不写高亮** ✅
   * -> 但批注**还要有位置** ✅ -> 否则导出来的 PDF **少一个便签** ✅
   * -> 用户反馈："导出标注 下载下来的pdf都是原有pdf" ✅
   */
  it('有 highlightPositions -> 能定位 ✅', () => {
    const annots = annotationsToPdfTextAnnots([note], [highlight as never], pageSizes);
    expect(annots).toHaveLength(1);
  });

  it('批注自带 position -> 也能定位 ✅', () => {
    const withPos: AnnotationRecord = {
      ...note,
      position: { x: 0.5, y: 0.3 },
    };
    // ⚠️ **没有高亮 ✅** -> 靠自己的 position ✅
    const annots = annotationsToPdfTextAnnots([withPos], [], pageSizes);
    expect(annots).toHaveLength(1);
    expect(annots[0]?.rect).toHaveLength(4);
  });

  it('既没高亮也没自己的 position -> 跳过 ✅', () => {
    const annots = annotationsToPdfTextAnnots([note], [], pageSizes);
    expect(annots).toHaveLength(0);
  });
});

/*
 * ⚠️⚠️ **回归测试：坐标换算** ✅
 *
 * -> `NormRect` 记的是**采集时的视口 px** ✅ + 当时的视口尺寸 ✅
 * -> **不是** 0~1 的比例 ✅
 * -> 换算要**除以参考尺寸** ✅
 *    -> 漏了 ✅ -> x 坐标放大好几千倍 ✅ -> 便签飞出页面 ✅ -> **PDF 里看不见** ✅
 * -> 用户反馈："导出标注 下载下来的pdf都是原有pdf" ✅
 */
describe('坐标换算', () => {
  const pageSizes = [{ width: 595, height: 790 }];

  it('坐标落在页面内 ✅', () => {
    /*
     * 真实数据 ✅（250% 缩放下的采集 ✅）：
     * -> x1 = 89.6px ✅ width = 1488px ✅ -> 比例 595/1488 = 0.4 ✅
     * -> PDF 的 x 应该 ≈ 89.6 × 0.4 = **35.8** ✅
     */
    const hl = {
      id: 'h-1',
      position: {
        pageNumber: 1,
        boundingRect: {
          x1: 89.609375,
          y1: 208.95609385,
          x2: 349.97222900390625,
          y2: 238.843843975,
          width: 1488.1899999999998,
          height: 1977.165,
          pageNumber: 1,
        },
        rects: [],
      },
    };
    const annots = annotationsToPdfTextAnnots([note], [hl as never], pageSizes);
    expect(annots).toHaveLength(1);
    const rect = annots[0]?.rect ?? [0, 0, 0, 0];
    // ⚠️ **必须在页面范围内 ✅**
    expect(rect[0]).toBeGreaterThanOrEqual(0);
    expect(rect[2]).toBeLessThanOrEqual(595);
    expect(rect[1]).toBeGreaterThanOrEqual(0);
    expect(rect[3]).toBeLessThanOrEqual(790);
    // ⚠️ **且不能大得离谱 ✅**
    expect(rect[2] - rect[0]).toBeLessThan(60);
  });

  it('参考尺寸为 0 -> 跳过 ✅', () => {
    const hl = {
      id: 'h-1',
      position: {
        pageNumber: 1,
        boundingRect: { x1: 0, y1: 0, x2: 0, y2: 0, width: 0, height: 0, pageNumber: 1 },
        rects: [],
      },
    };
    const annots = annotationsToPdfTextAnnots([note], [hl as never], pageSizes);
    expect(annots).toHaveLength(0);
  });
});

describe('noteIconRect', () => {
  it('没有位置 -> null ✅', () => {
    expect(noteIconRect(undefined, { width: 595, height: 842 })).toBeNull();
  });
});

describe('htmlToMarkdown', () => {
  it('粗体 -> ** ✅', () => {
    expect(htmlToMarkdown('<p>你好<strong>世界</strong></p>')).toContain('**世界**');
  });

  it('斜体 -> * ✅', () => {
    expect(htmlToMarkdown('<em>斜</em>')).toContain('*斜*');
  });

  it('删除线 -> ~~ ✅', () => {
    expect(htmlToMarkdown('<del>删</del>')).toContain('~~删~~');
  });

  it('链接 -> [文字](地址) ✅', () => {
    expect(htmlToMarkdown('<a href="https://a.com">链接</a>')).toContain('[链接](https://a.com)');
  });

  it('换行 -> 换行符 ✅', () => {
    expect(htmlToMarkdown('a<br>b')).toContain('\n');
  });

  it('HTML 实体 -> 字符 ✅', () => {
    expect(htmlToMarkdown('a&amp;b')).toBe('a&b');
  });
});

describe('annotationToText', () => {
  it('富文本 -> Markdown ✅', () => {
    expect(annotationToText(note, true)).toContain('**中文**');
  });

  it('要纯文本 -> 去掉标签 ✅', () => {
    const plain = annotationToText(note, false);
    expect(plain).toContain('中文');
    expect(plain).not.toContain('<');
    expect(plain).not.toContain('**');
  });
});

describe('exportMarkdown', () => {
  it('按页分组 ✅', () => {
    const md = exportMarkdown({ title: '标题', highlights: [highlight], annotations: [note] });
    expect(md).toContain('# 标题');
    expect(md).toContain('## 第 1 页');
    expect(md).toContain('> ARTICLE');
    expect(md).toContain('这是');
  });

  it('没标题就不写一级标题 ✅', () => {
    const md = exportMarkdown({ highlights: [highlight] });
    // ⚠️ **一级标题（`# `）是标题 ✅ -> 没有 ✅**
    expect(md.startsWith('# ')).toBe(false);
    // ⚠️ **二级标题（页）还在 ✅**
    expect(md.startsWith('## ')).toBe(true);
  });

  it('关联到已删高亮的批注 -> 放到"其他批注" ✅', () => {
    const md = exportMarkdown({
      highlights: [],
      annotations: [{ ...note, highlightId: 'gone' }],
    });
    expect(md).toContain('## 其他批注');
  });
});

describe('批注的 JSON 序列化', () => {
  it('传了批注 -> 写进文档 ✅', () => {
    const doc = exportHighlights('doc-1', [highlight], [note]);
    expect(doc.annotations).toHaveLength(1);
    expect(doc.annotations?.[0]?.content).toBe(note.content);
  });

  it('没传批注 -> **不写这个字段** ✅（不破坏老快照 ✅）', () => {
    const doc = exportHighlights('doc-1', [highlight]);
    expect(doc.annotations).toBeUndefined();
    expect('annotations' in doc).toBe(false);
  });

  it('导入时能读出批注 ✅', () => {
    const doc = exportHighlights('doc-1', [highlight], [note]);
    const parsed = importHighlights(JSON.parse(JSON.stringify(doc)));
    expect(parsed?.annotations).toHaveLength(1);
  });

  it('老文件（没 annotations）-> 读出来是空的 ✅', () => {
    const parsed = importHighlights({ version: 1, documentId: 'x', highlights: [] });
    expect(parsed).toBeTruthy();
    expect(parsed?.annotations).toBeUndefined();
  });

  it('坏的批注 -> 丢掉 ✅', () => {
    const parsed = importHighlights({
      version: 1,
      documentId: 'x',
      highlights: [],
      annotations: [{ id: 1 }, null, { id: 'ok', content: 'x' }],
    });
    expect(parsed?.annotations).toHaveLength(1);
    expect(parsed?.annotations?.[0]?.id).toBe('ok');
  });
});
