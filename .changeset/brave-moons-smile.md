---
'@scholar-space/pdf-viewer': minor
---

导出带高亮的 PDF 时，每条高亮是一个独立批注

之前导出时按页分组，一页的高亮全挤进一个 `/Highlight` 批注。在 PDF 阅读器里点其中一个，命中的就是那一个批注，整页所有高亮都会被选中，删除也是一起删。

现在按高亮 id 分组（key 是"页码:高亮 id"），一条高亮一个批注。同一条高亮跨多行还是在一个批注里，跨页时每页各一个（PDF 的批注不能跨页）。

顺带修了同页不同色高亮的颜色被写成第一条颜色的问题 —— 颜色之前取的是分组后第一条的。

### 破坏性变更：`PdfAnnot` 加了必填的 `id` 字段

`PdfAnnot` 是从主入口导出的公开类型。外部如果自己构造这个对象，TypeScript 会报缺 `id`。用 `highlightsToPdfAnnots` / `highlightToPdfAnnots` 生成的则不受影响。

```ts
const annot: PdfAnnot = {
  id: 'h1', // <- 新增
  pageNumber: 1,
  rect: [10, 20, 110, 40],
  text: '选中的文字',
  color: 'yellow',
};
```
