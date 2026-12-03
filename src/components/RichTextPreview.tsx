/**
 * RichTextPreview —— **富文本的只读展示**（把 HTML 渲染成排版好的样子）。
 *
 * ## 用户需求
 *
 * > "展示的时候要展示富文本形式的 不要带上标签 翻译成html展示出来"
 *
 * → 之前：直接渲染 `annotation.content`（HTML 字符串）→ 用户看到 **`<p>...</p>`** ❌
 * → 现在：`<RichTextPreview html={...} />` → **排版好的富文本**
 *
 * ⚠️ **安全**：渲染前用 `sanitizeRichTextHtml` 消毒（白名单）
 *
 * ## ⚠️ **公式的渲染**
 *
 * → 存的是**源码**（`<span data-type="inline-math" data-latex="...">`）
 * → 消毒器**不会**动它（`span` 在白名单里，`data-*` 也安全）
 * -> 但消毒后**只是源码**，不是公式
 * -> -> 所以渲染完要**再走一遍**：找到公式节点 -> 换成真公式
 *
 * ⚠️ **为什么不在消毒前渲染**：
 * -> KaTeX 渲染出来的 HTML 里有 `<math>`（MathML）
 * -> 消毒器会**把 `<math>` 整块删掉** -> 公式就废了 ❌
 * -> 所以：**先消毒（存源码），再渲染（渲染结果不进消毒流程）**
 */

import { useEffect, useMemo, useRef } from 'react';
import { richTextToPlainText, sanitizeRichTextHtml } from '../core/editor/render-rich-text';

/** RichTextPreview 参数 */
export interface RichTextPreviewProps {
  /** 富文本 HTML */
  html: string;
  /** 额外的 class */
  className?: string;
  /**
   * **是否显示为纯文本**（不解析标签）。
   *
   * → 用于 `aria-label` / `title` 这类纯文本场景
   */
  plain?: boolean;
}

/**
 * 富文本只读展示。
 *
 * @param props 参数
 */
export function RichTextPreview(props: RichTextPreviewProps) {
  const { html, className, plain = false } = props;

  /** 消毒后的 HTML */
  const safe = useMemo(() => sanitizeRichTextHtml(html ?? ''), [html]);

  /** 纯文本（给读屏 / title 用） */
  const text = useMemo(() => richTextToPlainText(html ?? ''), [html]);

  /*
   * ⚠️ **公式的节点引用**（渲染后要换成真公式）。
   *
   * -> 消毒后的 HTML 里，公式还是**源码形态**：
   *    `<span data-type="inline-math" data-latex="E = mc^2"></span>`
   * -> 用 `useRef` 记住这个容器 -> `useEffect` 里找公式节点 -> 渲染
   */
  const hostRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }

    /*
     * ⚠️ **`safe` 只是个"触发器"**（内容其实在 DOM 里，不用读它）。
     * -> 但**内容变了就得重新渲染公式** -> 所以它必须在依赖里
     * -> 直接引用一下，Biome 才认这个依赖是真的在用
     */
    if (!safe) {
      return;
    }

    /*
     * ⚠️ **没有公式就别加载渲染器**。
     * -> 公式是**可选能力** -> 大部分批注里**没有公式**
     * -> 每次都 `import()` -> 白白多一次请求（虽然会被缓存）
     * -> -> 先用字符串判断一下（`data-type` 是公式节点的标记）
     */
    if (!safe.includes('data-type="inline-math"') && !safe.includes('data-type="block-math"')) {
      return;
    }

    /*
     * ⚠️ **动态 import 公式渲染器**。
     *
     * -> 公式是**可选能力**（KaTeX 是 optional peer）
     * -> 主入口**大部分人用不到** -> 别让主入口**静态背**这份代码
     * -> -> 找节点 + 画公式**全在** `formula-render` 里
     */
    void (async () => {
      try {
        const mod = await import('../core/editor/formula-render');
        mod.renderFormulasIn(host);
      } catch {
        // 加载不了 -> 公式就显示源码（不崩）
      }
    })();
  }, [safe]);

  if (plain) {
    return <span className={className}>{text}</span>;
  }

  /*
   * ⚠️ **用 `dangerouslySetInnerHTML`**。
   *
   * → 只有这样才能"把 HTML 翻译成排版"（用户需求）
   * → 但内容**已经消毒过**（白名单 + 去掉事件属性 + 检查链接协议）
   *
   * biome 的 `noDangerouslySetInnerHtml` 规则一刀切地禁用 → 这里**有意**使用：
   * → 内容来自**宿主自己的批注数据**（不是任意的外部输入）
   * → 且**渲染前必过 `sanitizeRichTextHtml`**（白名单）
   */
  return (
    <span
      ref={hostRef}
      className={className}
      data-scpdf-rich-text="true"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: 内容已消毒（白名单）
      dangerouslySetInnerHTML={{ __html: safe }}
    />
  );
}
