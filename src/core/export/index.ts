/**
 * export 层 —— 导出（带高亮的 PDF，高亮的 JSON，批注的 Markdown）。
 *
 * ⚠️ **pdf-lib 是可选依赖**（optional peerDependency）
 * → 不用导出的宿主：这段代码不会被打包进去（0 体积）
 * → 用导出的宿主：`npm i pdf-lib`
 */

export * from './export-annotation';
export * from './export-markdown';
export * from './export-pdf';
