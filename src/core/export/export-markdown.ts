/**
 * 把**高亮 + 批注**导出成 **Markdown**。
 *
 * ## 用途
 *
 * -> 导出到笔记软件（Obsidian / Notion ✅）✅
 * -> 直接贴到邮件 / 聊天里 ✅
 * -> 纯文本 ✅ -> **不带任何样式** ✅ -> 到处都能看 ✅
 *
 * ## 为什么放在包里
 *
 * -> 和高亮的 JSON 导出一个道理 ✅
 *    -> 格式如果各写各的 ✅ -> **互不兼容** ✅
 * -> 包提供**一套标准格式 + 纯函数** ✅ -> 任何后端都能用 ✅
 *
 * ## 包的边界
 *
 * 包**只管格式** ✅ -> 不碰存储 ✅ 不碰文件系统 ✅
 * -> 宿主拿到字符串 ✅ -> 自己决定怎么存 / 怎么下载 ✅
 */

import type { AnnotationRecord } from '../annotation/sticky-note';
import { richTextToPlain } from '../editor/rich-text';
import type { HighlightRecord } from '../types';

/** 导出选项 */
export interface ExportMarkdownOptions {
  /** 文档标题（用作一级标题 ✅） */
  title?: string;
  /** 高亮列表 */
  highlights: readonly HighlightRecord[];
  /** 批注列表 */
  annotations?: readonly AnnotationRecord[];
  /** 每页的尺寸（可选 ✅ -> 用来算页码 ✅） */
  pageSizesPt?: readonly { width: number; height: number }[];
  /**
   * 批注内容是**富文本 HTML** ✅ -> 要不要转成 Markdown 语法 ✅
   *
   * ⚠️ 默认 **true** ✅ -> `<strong>` → `**` ✅ -> `<br>` → 换行 ✅
   * -> `false` ✅ -> 转成**纯文本** ✅（丢掉格式 ✅）
   */
  richText?: boolean;
}

/**
 * 高亮的**最小形状**（导出用）。
 *
 * ⚠️ 和 `HighlightRecord` 同型 ✅ -> 但只取**用得到的字段** ✅
 * -> 避免 core 层依赖太多 ✅
 */
interface HighlightLike {
  id: string;
  text?: string;
  selectedText?: string;
  color?: string;
  position: {
    pageNumber: number;
    boundingRect?: { x1: number; y1: number; x2: number; y2: number };
    rects?: unknown[];
  };
}

/** 取高亮的文字 ✅ */
function highlightText(highlight: HighlightLike): string {
  return highlight.selectedText ?? highlight.text ?? '';
}

/**
 * 富文本 HTML → Markdown ✅（简化版 ✅）。
 *
 * ⚠️ **不是完整的 Markdown 转换器** ✅ -> 只处理包内富文本编辑器能产生的标签 ✅
 * -> 目的是**可读** ✅ -> 不是**无损** ✅
 *
 * @param html 富文本 HTML
 * @returns Markdown 文本
 */
export function htmlToMarkdown(html: string): string {
  if (!html) {
    return '';
  }

  let text = html;

  // ⚠️ **块级元素 → 换行** ✅
  text = text.replace(/<\s*br\s*\/?\s*>/gi, '\n');
  text = text.replace(/<\s*\/\s*(p|div|li|h[1-6])\s*>/gi, '\n');

  // ⚠️ **行内格式 ✅**
  text = text.replace(/<\s*(strong|b)\s*[^>]*>(.*?)<\s*\/\s*\1\s*>/gi, '**$2**');
  text = text.replace(/<\s*(em|i)\s*[^>]*>(.*?)<\s*\/\s*\1\s*>/gi, '*$2*');
  text = text.replace(/<\s*(del|s|strike)\s*[^>]*>(.*?)<\s*\/\s*\1\s*>/gi, '~~$2~~');
  text = text.replace(/<\s*(u|ins)\s*[^>]*>(.*?)<\s*\/\s*\1\s*>/gi, '$2');
  text = text.replace(/<\s*mark\s*[^>]*>(.*?)<\s*\/\s*mark\s*>/gi, '==$1==');

  // ⚠️ **链接 ✅**
  text = text.replace(
    /<\s*a[^>]*href\s*=\s*["']([^"']+)["'][^>]*>(.*?)<\s*\/\s*a\s*>/gi,
    '[$2]($1)',
  );

  // ⚠️ **剩下的标签全去掉 ✅**
  text = text.replace(/<[^>]*>/g, '');

  // ⚠️ **HTML 实体 ✅**
  text = text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

  return text.trim();
}

/**
 * 批注内容 → 文本 ✅。
 *
 * @param annotation 批注
 * @param rich 要不要转成 Markdown 语法 ✅
 * @returns 纯文本 / Markdown
 */
export function annotationToText(annotation: AnnotationRecord, rich = true): string {
  const content = annotation.content ?? '';
  if (!rich) {
    return richTextToPlain(content);
  }
  // ⚠️ **富文本转 Markdown ✅ -> 失败就退回纯文本 ✅**
  const md = htmlToMarkdown(content);
  return md || richTextToPlain(content);
}

/**
 * 把**高亮 + 批注**导出成 Markdown。
 *
 * ## 输出结构
 *
 * ```markdown
 * # 文档标题
 *
 * ## 第 1 页
 *
 * ### 高亮
 * > 选中的原文
 *
 * **批注**：
 * 批注内容
 * ```
 *
 * @param options 选项
 * @returns Markdown 字符串
 */
export function exportMarkdown(options: ExportMarkdownOptions): string {
  const { title, highlights, annotations = [], richText = true } = options;

  const lines: string[] = [];

  if (title) {
    lines.push(`# ${title}`, '');
  }

  /*
   * ⚠️ **按页分组** ✅
   *
   * -> Markdown 里"第几页"是**最重要的定位信息** ✅
   * -> 不分组 ✅ -> 一堆高亮混在一起 ✅ -> 看不出在哪 ✅
   */
  const byPage = new Map<number, HighlightLike[]>();
  for (const highlight of highlights) {
    const pageNumber = highlight.position?.pageNumber ?? 1;
    const list = byPage.get(pageNumber) ?? [];
    list.push(highlight as unknown as HighlightLike);
    byPage.set(pageNumber, list);
  }

  /*
   * ⚠️ **批注按高亮分组** ✅
   *
   * -> 批注靠 `highlightId` 关联高亮 ✅
   * -> 所以每个高亮下面挂它的批注 ✅
   */
  const notesByHighlight = new Map<string, AnnotationRecord[]>();
  for (const annotation of annotations) {
    const list = notesByHighlight.get(annotation.highlightId) ?? [];
    list.push(annotation);
    notesByHighlight.set(annotation.highlightId, list);
  }

  const pages = [...byPage.keys()].sort((a, b) => a - b);

  for (const pageNumber of pages) {
    lines.push(`## 第 ${pageNumber} 页`, '');

    for (const highlight of byPage.get(pageNumber) ?? []) {
      const text = highlightText(highlight);
      if (text) {
        // ⚠️ **引用块** ✅ -> 高亮原文 ✅
        lines.push(`> ${text.replace(/\n/g, '\n> ')}`, '');
      }

      const notes = notesByHighlight.get(highlight.id) ?? [];
      for (const note of notes) {
        const content = annotationToText(note, richText);
        if (!content) {
          continue;
        }
        lines.push('**批注**：', '', content, '');
      }
    }
  }

  /*
   * ⚠️ **有高亮但没批注 ✅** -> 也把批注单独列出来 ✅
   *
   * -> 批注可能关联到**已被删除**的高亮 ✅ -> 不该丢 ✅
   */
  const orphanNotes = annotations.filter((a) => !highlights.some((h) => h.id === a.highlightId));
  if (orphanNotes.length > 0) {
    lines.push('## 其他批注', '');
    for (const note of orphanNotes) {
      const content = annotationToText(note, richText);
      if (content) {
        lines.push(`- ${content.replace(/\n/g, '\n  ')}`);
      }
    }
    lines.push('');
  }

  return lines.join('\n').trimEnd();
}
