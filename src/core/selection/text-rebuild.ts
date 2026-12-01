/**
 * **按行重建选区文本**（在换行处补空格）。
 *
 * ## 为什么不能用 `selection.toString()`
 *
 * -> 浏览器把文本层拆成**一个 pdf.js text item 一个 `<span>`**，
 *    而且这些 span 是 `position: absolute; display: block`。
 * -> 绝对定位的元素**不在行内流里** -> 浏览器**不知道 184 和 219 是两行**
 * -> `Selection.toString()` 的规则是"把 range 里的 text node 拼起来，
 *    **不加分隔符**"（除非 DOM 里本来就有 `\n`）
 * -> 结果：**换行处的单词粘在一起**
 *
 * 实测（真实 PDF）：
 * ```
 * "...elicits polyfunctionalT cells and demonstrates clinical benefits..."
 *                       ↑ 换行处粘连
 * ```
 *
 * 这个 `text` 是**复制 / 问答 / 翻译 / 高亮**四个功能的**唯一来源**，
 * 所以修一处，四个全好。
 *
 * ## 怎么判断"换行"
 *
 * -> **几何判断**：比较相邻项的 `top`（基线位置）
 * -> `top` 差值 > **行高阈值** -> 认为是**下一行** -> 补一个空格
 * -> 阈值取**该项的行高**（`rect.height`）的一半左右 ->
 *    同一行内不同字号的项（`top` 差几个 px）**不会**被误判成换行
 */

/** 一个文本项（重建文本用） */
export interface RebuildTextItem {
  /** 页码（1 起） */
  pageNumber: number;
  /** 页内项序号（文本流顺序） */
  itemIndex: number;
  /** 该项的文本 */
  text: string;
  /** 该项的顶边（视口坐标） */
  top: number;
  /** 该项的高度（行高） */
  height: number;
}

/** 重建文本的结果 */
export interface RebuiltText {
  /** 重建后的文本（换行处是**空格**） */
  text: string;
  /** 归一化文本（去掉所有空白）—— 给搜索 / 去重用 */
  normalized: string;
}

/**
 * **判断两个相邻项是不是【同一行】**。
 *
 * ⚠️ **不能只看 `top` 完全相等**：
 *
 * -> 同一行里可能有**不同字号**的项（正文 + 上标）-> `top` 差几个 px
 * -> 用**行高的一半**当阈值 -> 这种微小差异**不会**被误判
 *
 * @param a 前一项
 * @param b 后一项
 * @returns 同一行返回 true
 */
function isSameLine(a: RebuildTextItem, b: RebuildTextItem): boolean {
  /*
   * ⚠️ **跨页一定是不同的行**。
   *
   * -> 不同页的 `top` 是**各自页面内的坐标** -> 数值可能碰巧接近
   *    -> 但它们**根本不是同一行** -> 必须补分隔符
   */
  if (a.pageNumber !== b.pageNumber) {
    return false;
  }

  // 用**两者行高的较小值**当基准（更严格 -> 宁可多补空格）
  const lineHeight = Math.min(a.height, b.height);
  if (lineHeight <= 0) {
    return true;
  }

  return Math.abs(b.top - a.top) < lineHeight * 0.5;
}

/**
 * **把选区覆盖的项拼成文本**（换行处补空格）。
 *
 * @param items 选区覆盖的项（**文档顺序**）
 * @returns 重建后的文本 + 归一化文本
 */
export function rebuildSelectionText(items: readonly RebuildTextItem[]): RebuiltText {
  if (items.length === 0) {
    return { text: '', normalized: '' };
  }

  let text = '';

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item) {
      continue;
    }

    if (i > 0) {
      const prev = items[i - 1];
      /*
       * ⚠️ **换行处补一个空格**（用户要求："换行那里的文字加上一个空格吧"）。
       *
       * -> 为什么不补 `\n`：
       *    - 补 `\n` 的话，宿主拿去做搜索/匹配会被换行打断
       *    - 而且**很多 PDF 的换行只是排版换行**，语义上**没有断句**
       *      （"polyfunctional" + "T cells" 其实是 "polyfunctional T cells"）
       *    -> 补**空格**最贴近原文语义 ✅
       */
      if (prev && !isSameLine(prev, item)) {
        text += ' ';
      }
    }

    text += item.text;
  }

  return { text, normalized: normalizeText(text) };
}

/**
 * **归一化文本**（去掉所有空白）—— 给宿主做搜索 / 去重。
 *
 * ⚠️ **为什么需要**：
 *
 * -> 高亮持久化后存的是**某一版**的 `selectedText`
 * -> 补空格之后格式变了 -> 宿主拿旧文本做精确匹配会**匹配不上**
 * -> 归一化后（去掉所有空白）-> **新旧文本都能匹配上** ✅
 *
 * ⚠️ **注意**：这**会**把 "poly functional" 和 "polyfunctional" 当成同一个。
 * -> 对**搜索 / 去重**这是对的（用户不在乎中间有没有空格）
 * -> 对**要保留原文**的场景，用 `text` 不用 `normalized`。
 *
 * @param text 原文
 * @returns 去掉所有空白的结果
 */
export function normalizeText(text: string): string {
  return text.replace(/\s+/g, '');
}
