/**
 * selection 层 —— 选区几何提取（把 DOM Range 变成中立几何）
 */
export * from './actions';
export * from './clipboard';
export * from './dialog-position';
/**
 * ⚠️ **新增**  （选区重构）
 * -> `dom-order`：按【文档顺序】裁剪  （解决反向选择）
 * -> `filter-outliers`：剔除整页矩形 / 旋转文字 / 页边戳
 */
export * from './dom-order';
export * from './extract';
export * from './filter-outliers';
export * from './highlight-actions';
/**
 * ⚠️ **之前没导出**（审计发现的）：
 * -> \`item-geometry\` 的三个函数（\`itemBoxOf\` / \`glyphExtentOf\` / \`clipRectToGlyph\`）
 *    **宿主根本用不到** ❌
 * -> 现在**导出** -> 宿主要自己算选区框时能用
 */
export * from './item-geometry';
export * from './optimize-rects';
export * from './popover-position';
export * from './shape';
/**
 * ⚠️ **文本重建**（换行处补空格）。
 * -> 浏览器的 `selection.toString()` **不插入换行**
 *    -> 文本层是绝对定位的 span -> 浏览器不知道哪里换行 -> 单词粘连
 * -> 这里的 `rebuildSelectionText` 用**几何判断**行边界 -> 补空格
 */
export * from './text-rebuild';
