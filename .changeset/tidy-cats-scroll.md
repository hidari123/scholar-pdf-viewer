---
'@scholar-space/pdf-viewer': minor
---

新增 `scrollToHighlight`：宿主可以跳到某一条高亮所在的**那一段**

之前包只提供了"跳到第 N 页"。宿主要跳到某条高亮，只能自己算位置再调 `scrollToPage`，很容易算偏（高亮在页内的哪个位置、页顶在文档里的哪个位置，两套坐标要自己对齐）。

现在 `PdfViewerHandle` 新增了一个方法：

```ts
const ok = viewerRef.current?.scrollToHighlight(highlightId);
```

`id` 就是宿主存高亮时用的那个 id。返回 `true` 表示找到了并跳过去了，`false` 表示这个 id 不存在（比如高亮在**还没渲染**的虚拟页上，且没有归一化位置信息）。

### 归一化 → 像素的换算口径必须和渲染层一致

高亮画在一处、滚动跳到另一处，是这类功能最常见的 bug。包内部的做法是：

1. **优先**用 DOM 实测（`getBoundingClientRect`）—— 最准，就是渲染结果
2. 高亮所在页**还没渲染**时，退回到归一化坐标换算，换算口径和 `AnnotationLayer.tsx` 完全一致（`ratio = viewport / norm.width|height`，用**每个矩形自己的**参考尺寸）

### 偏移量

跳过去之后高亮在视口上方 **100px** 处（不是贴着顶边）—— 贴着顶边的话，上下文全被切掉了，看不出这是哪一段。
