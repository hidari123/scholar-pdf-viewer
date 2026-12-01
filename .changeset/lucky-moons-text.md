---
'@scholar-space/pdf-viewer': patch
---

选区文本在换行处**补一个空格**，不再出现"单词粘在一起"

之前复制 / 问答 / 翻译拿到的文本，在 PDF 的换行处会**把两个单词粘在一起**：

```
...we sought to enhance the antitumor T-cell responses ofOCDC by incorporating
acetylsalicylic acid (ASA) and low-doseinterleukin (IL)-2 in the combinatorial strategy.
```

（`ofOCDC` 应该是 `of OCDC`，`low-doseinterleukin` 应该是 `low-dose interleukin`）

### 根因

**`Selection.toString()` 本身不插入换行**。

文本层是**一个 pdf.js text item 一个 `<span>`**，而且这些 span 是 `position: absolute; display: block`：

- 绝对定位的元素**不在行内流里** -> 浏览器**不知道 184 和 219 是两行**
- `Selection.toString()` 的规则是"把 range 里的 text node 拼起来，**不加分隔符**"（除非 DOM 里本来就有 `\n`）

### 修法

用选区覆盖的项（文档顺序）+ **几何判断行边界**：相邻项的 `top` 差值超过行高的一半就算换行。

- 用**行高的一半**当阈值 -> 同一行里不同字号的项（正文 + 上标，`top` 差 3px）**不会**被误判
- 跨页**一定**算换行（不同页的 `top` 数值可能碰巧接近）

换行处补**一个空格**（不是 `\n`）—— PDF 的换行常常只是**排版换行**，语义上并没有断句（`polyfunctional` + `T cells` 其实是 `polyfunctional T cells`），补 `\n` 会让宿主做搜索/匹配时被换行打断。

### 影响面

这个 `text` 是**复制 / 问答 / 翻译 / 高亮**四个功能的**唯一来源**，所以改一处，四个全好。

### 新增 `normalizedText`

`ctx.normalizedText` / `selection.normalizedText`（**去掉所有空白**）。

**为什么需要**：高亮是**持久化**的，老高亮里存的是**补空格之前**的文本。宿主拿 `text` 做精确匹配 -> **新旧对不上**。去掉空白后 -> 新旧都能匹配上。

要**保留原文**的场景用 `text`。
