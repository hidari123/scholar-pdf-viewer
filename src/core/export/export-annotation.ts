/**
 * 把**批注（便签）**转成 **PDF 的 `/Text` 批注**的坐标描述。
 *
 * ## 为什么便签要用 `/Subtype /Text`
 *
 * -> PDF 的批注类型里 ✅ `/Text` 就是"便签 / 注释" ✅
 *    -> Acrobat / WPS / Chrome 打开 ✅ -> 显示**黄色便签图标** ✅
 *    -> 点开 ✅ -> 弹出 `/Contents` 里的文字 ✅
 * -> 高亮用的是 `/Subtype /Highlight` ✅ -> **不能**把便签挂在上面 ✅
 *    -> `/Highlight` 没有"弹出一段文字"的语义 ✅
 *
 * ## ⚠️ **一个高亮有多条批注怎么办**
 *
 * -> PDF 的 `/Text` **没有**"多个批注指向同一处"的语义 ✅
 * -> 所以：**合并成一条** ✅ -> 内容用换行连起来 ✅
 *    -> Acrobat 里点一下 ✅ -> 能看到全部 ✅
 *
 * ## 坐标系
 *
 * 和高亮一样 ✅：**归一化**（视口 px）→ **PDF 点**（72dpi，原点左下 ✅）
 */

import type { AnnotationRecord } from '../annotation/sticky-note';
import { richTextToPlain } from '../editor/rich-text';
import type { HighlightLike, NormPositionLike, PdfBbox } from '../highlight/annotations';

/** 每页的**点尺寸**（72dpi，如 A4 = 595 × 842） */
export type { PageSizePt } from './export-pdf';

/** 一条 PDF 便签批注 */
export interface PdfTextAnnot {
  /** 页码（1 起） */
  pageNumber: number;
  /** PDF 点坐标的矩形（`[x1, y1, x2, y2]`，左下角原点） */
  rect: PdfBbox;
  /** 便签里的文字（纯文本 ✅） */
  text: string;
  /** 关联的高亮 id */
  highlightId: string;
  /** 图标背景色（RGB 0~1 ✅） */
  color: [number, number, number];
}

/** 便签图标的边长（PDF 点 ✅） */
export const PDF_NOTE_ICON_SIZE = 22;

/**
 * **便签图标和高亮之间的间隙**（PDF 点 ✅）。
 *
 * ⚠️ **为什么要留间隙** ✅
 *
 * -> 图标**贴在高亮右边缘** ✅ -> 会**压在高亮上** ✅
 * -> 高亮是半透明黄底 ✅ -> 便签看着像"被文字压住" ✅
 * -> 用户反馈："觉得好像被压在文字下面了" ✅
 */
export const NOTE_ICON_GAP = 4;

/** 便签图标默认的颜色（PDF 点坐标 ✅）—— 和屏幕上的便签一致 ✅ */
const DEFAULT_NOTE_RGB: [number, number, number] = [1, 0.85, 0.3];

/**
 * 归一化矩形 → PDF 点坐标。
 *
 * ⚠️ **和 `highlight/annotations.ts` 同一套换算** ✅ -> 保持一致 ✅
 *
 * @param rect 归一化矩形
 * @param pageSize 页的点尺寸
 * @returns PDF 点坐标；页面尺寸不对时返回 null
 */
function toPdfRect(
  rect: { x1: number; y1: number; x2: number; y2: number; width: number; height: number },
  pageSize: { width: number; height: number },
): PdfBbox | null {
  if (pageSize.width <= 0 || pageSize.height <= 0) {
    return null;
  }

  /*
   * ⚠️⚠️ **归一化坐标不是 0~1 的比例 ✅**
   *
   * -> `NormRect` 记的是**采集时的视口 px** ✅ + 当时的视口尺寸 ✅
   *    -> `x1: 89.6` ✅ `width: 1488` ✅ -> 意思是"离左边 89.6px" ✅
   *    -> **不是** "左边 6% " ✅
   * -> 所以换算要**除以参考尺寸** ✅
   *    -> 比例 = 当前页的点尺寸 / 采集时的参考尺寸 ✅
   *
   * ⚠️ **漏了这个除法 ✅** -> x 坐标会放大好几千倍 ✅
   *    -> 实测：x1 = 89.6 ✅ -> 89.6 × 595 = **53318** ✅
   *    -> 便签图标飞到页面外 ✅ -> **PDF 里看不见** ✅
   *
   * -> 和 `core/highlight/annotations.ts` 的高亮换算**同一套** ✅
   */
  if (rect.width <= 0 || rect.height <= 0) {
    return null;
  }
  const ratioX = pageSize.width / rect.width;
  const ratioY = pageSize.height / rect.height;

  const x1 = rect.x1 * ratioX;
  const x2 = rect.x2 * ratioX;
  /*
   * ⚠️ **PDF 的 y 轴向上** ✅ -> 归一化的 y 向下 ✅ -> 要翻转 ✅
   * -> `y1` 是**上边** ✅ -> PDF 里是 `height - y1*ratioY` ✅
   */
  const top = pageSize.height - rect.y1 * ratioY;
  const bottom = pageSize.height - rect.y2 * ratioY;
  return [x1, bottom, x2, top];
}

/**
 * 找出高亮在页面上的**右上角**（便签图标的位置 ✅）。
 *
 * ⚠️ **和屏幕上的规则一致** ✅
 * -> `sticky-note.ts` 的 `stickyNotePosition` ✅ -> 没指定位置时放高亮右上角 ✅
 *
 * @param position 高亮的位置
 * @param pageSize 页的点尺寸
 * @returns 便签图标的 PDF 点坐标矩形；取不到时返回 null
 */
export function noteIconRect(
  position: NormPositionLike | undefined,
  pageSize: { width: number; height: number },
): PdfBbox | null {
  const rect = position?.boundingRect;
  if (!rect) {
    return null;
  }
  const pdfRect = toPdfRect(rect, pageSize);
  if (!pdfRect) {
    return null;
  }

  /*
   * ⚠️ **贴在高亮的右上角** ✅
   *
   * -> 屏幕上是 `高亮右上角 + (6, -10)` ✅
   * -> PDF 里：**往右让一点** ✅ -> 不然**压在高亮上** ✅
   *    -> 高亮是半透明黄底 ✅ -> 便签看着像"被压住" ✅
   *    -> 用户反馈："觉得好像被压在文字下面了" ✅
   *
   * ⚠️ **图标大小 22pt** ✅ -> 高亮一行高 22pt ✅ -> 正好错开 ✅
   */
  const size = PDF_NOTE_ICON_SIZE;
  /*
   * ⚠️ **不能超出页面** ✅
   *
   * -> 往右让了间隙 ✅ -> 高亮靠右的时候 ✅ -> 图标**跑出页面** ✅
   * -> 阅读器**不显示**跑出去的批注 ✅ -> 又变成"没导出" ✅
   */
  const maxX = pageSize.width - size;
  const x1 = Math.min(Math.max(0, pdfRect[2] + NOTE_ICON_GAP), Math.max(0, maxX));
  const y1 = Math.min(
    Math.max(0, pdfRect[3] - size + NOTE_ICON_GAP),
    Math.max(0, pageSize.height - size),
  );
  return [x1, y1, x1 + size, y1 + size];
}

/**
 * 批注**自己带的位置**（归一化的 x/y ✅）→ PDF 点坐标矩形 ✅。
 *
 * ⚠️ **为什么需要这条** ✅
 *
 * -> 批注的位置**通常靠高亮推出来** ✅（`highlightId` ✅）
 * -> 但宿主**只导批注** ✅ -> 不传高亮 ✅ -> 推不出来 ✅
 * -> 这时候就用批注**自己的** `position` ✅
 *
 * @param position 归一化位置（x/y 是 0~1 的比例 ✅）
 * @param pageSize 页的点尺寸
 * @returns 便签图标的 PDF 点坐标矩形；取不到时返回 null
 */
export function noteRectFromOwnPosition(
  position: { x: number; y: number } | undefined,
  pageSize: { width: number; height: number },
): PdfBbox | null {
  if (!position || pageSize.width <= 0 || pageSize.height <= 0) {
    return null;
  }
  const size = PDF_NOTE_ICON_SIZE;
  const x = position.x * pageSize.width;
  // ⚠️ **PDF 的 y 轴向上** ✅ -> 归一化的 y 向下 ✅ -> 要翻转 ✅
  const y = pageSize.height - position.y * pageSize.height;
  return [x, y - size, x + size, y];
}

/**
 * 把一批批注转成 PDF 便签批注。
 *
 * ## ⚠️ **多条批注挂同一个高亮 → 合并** ✅
 *
 * @param annotations 批注列表
 * @param highlights 高亮列表（用来找位置 ✅）
 * @param pageSizesPt 每页的点尺寸
 * @returns PDF 便签批注列表
 */
export function annotationsToPdfTextAnnots(
  annotations: readonly AnnotationRecord[],
  highlights: readonly HighlightLike[],
  pageSizesPt: readonly { width: number; height: number }[],
): PdfTextAnnot[] {
  /** 高亮 id → 高亮 */
  const highlightById = new Map<string, HighlightLike>();
  for (const highlight of highlights) {
    highlightById.set(highlight.id, highlight);
  }

  /**
   * ⚠️ **按高亮分组** ✅
   *
   * -> key = 高亮 id ✅
   * -> 同一组的多条批注 ✅ -> 合并成**一条** `/Text` ✅
   */
  const groups = new Map<
    string,
    {
      pageNumber: number;
      highlightId: string;
      texts: string[];
      position?: NormPositionLike;
      ownPosition?: { x: number; y: number };
    }
  >();

  for (const annotation of annotations) {
    const content = annotation.content ?? '';
    if (!content) {
      continue;
    }

    const highlight = highlightById.get(annotation.highlightId);
    const pageNumber = highlight?.position?.pageNumber ?? 1;

    const key = annotation.highlightId || `orphan-${annotation.id}`;
    const group = groups.get(key) ?? {
      pageNumber,
      highlightId: annotation.highlightId,
      texts: [],
      position: highlight?.position,
      /**
       * ⚠️ **批注自己也可以带位置** ✅
       *
       * -> 批注的 `position` 是**归一化的 x/y** ✅（屏幕上的图标位置 ✅）
       * -> 宿主如果**不传高亮** ✅（只导批注 ✅）✅
       *    -> 就得靠这个 ✅ -> 否则**没位置** ✅ -> 导出来的 PDF 少了便签 ✅
       */
      ownPosition: annotation.position,
    };
    group.texts.push(richTextToPlain(content));
    groups.set(key, group);
  }

  const result: PdfTextAnnot[] = [];

  for (const group of groups.values()) {
    const pageSize = pageSizesPt[group.pageNumber - 1];
    if (!pageSize) {
      continue;
    }

    /*
     * ⚠️ **先试高亮的位置 ✅ -> 再试批注自己的位置 ✅**
     *
     * -> 正常情况 ✅：批注跟着高亮走 ✅ -> 用高亮的位置 ✅
     * -> 只导批注 ✅：没有高亮 ✅ -> 用批注自己的 `position` ✅
     */
    const rect =
      noteIconRect(group.position, pageSize) ??
      noteRectFromOwnPosition(group.ownPosition, pageSize);
    if (!rect) {
      continue;
    }

    result.push({
      pageNumber: group.pageNumber,
      rect,
      // ⚠️ **多条批注用换行连起来** ✅
      text: group.texts.filter(Boolean).join('\n'),
      highlightId: group.highlightId,
      color: DEFAULT_NOTE_RGB,
    });
  }

  return result;
}
