/**
 * hooks —— React 状态桥（core ↔ React）
 */
export * from './useCurrentPage';
export * from './usePdfDocument';
export * from './usePrint';
export * from './useStore';
export * from './useTextSelection';
/*
 * ⚠️ **工具栏的两个 hook 不导出**（内部实现细节）。
 *
 * -> `useToolbarCompact`（窄屏检测）/ `useToolbarDropdown`（下拉定位）
 *    都是**工具栏自己**用的 -> 宿主不需要
 * -> 导出它们会**白占体积**（主入口的 size-limit 卡在 41 kB）
 */
export * from './useVisiblePages';
export * from './useZoom';
