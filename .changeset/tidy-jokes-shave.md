---
'@scholar-space/pdf-viewer': minor
---

宿主改 `initialPage` 能跳页了，句柄在 React 18 下也能拿到

### `initialPage` 改成别的值会跳过去

之前 `initialPage` 只生效一次，而且打开文档时 `initialPage` 是 1 也会被打上"这份文档跳过了"的标记。之后宿主把 `initialPage` 从 1 改成 3，标记的 key 只有文档 id 没变，effect 直接返回，宿主传的页码被静默丢掉 —— 点引用卡片跳不过去。

现在标记的 key 带上页码，且 `initialPage` 小于等于 1 时不打标记。用户自己翻页不会改 `initialPage`，所以不会被拉回去。

### 句柄：新增 `viewerRef` 和 `onReady`

之前宿主只能通过 `ref` 拿句柄，但那是 React 19 的 `props.ref` 写法 —— React 18 的 `ref` 不会进 props，`useImperativeHandle` 拿到的是 undefined，宿主手里是 null，调用 `goToPage()` 什么都不会发生。

新增 `viewerRef`，这是真的普通 prop，两个版本都能用：

```tsx
const viewerRef = useRef<PdfViewerHandle>(null);
<PdfViewer file={url} viewerRef={viewerRef} />;
viewerRef.current?.goToPage(3);
```

不想管 ref 的话还有回调形式：

```tsx
<PdfViewer file={url} onReady={(handle) => { viewerRef.current = handle; }} />;
```

原有的 `ref` 继续支持，React 19 下行为不变。
