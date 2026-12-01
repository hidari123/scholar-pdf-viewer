/**
 * 剪贴板写入 —— **选区复制**和**高亮复制**共用同一套实现。
 *
 * ## 为什么单独抽一个文件
 *
 * -> 选区浮层的复制（`PdfViewer` 内置动作）和高亮浮层的复制
 *    （`highlight-actions.ts`）都要"写剪贴板 + 给用户一个提示"。
 * -> 两处各写一遍 -> 迟早会不一致（一个提示了、另一个没提示）。
 * -> 用户反馈："选择高亮后的弹窗 复制的时候也要弹窗提示复制成功"。
 *
 * ## 为什么提示走回调而不是直接依赖 toast
 *
 * -> `core/` 是**不依赖 React** 的纯逻辑层（不能 import 组件）。
 * -> toast 的控制器在 `components/Toast.tsx` -> 由调用方注入。
 * -> 这样 `core/` 保持可测试（单测里传个假回调即可）。
 */

/** 复制结果的回调 */
export type ClipboardResultHandler = (result: {
  /** 是否成功 */
  ok: boolean;
}) => void;

/**
 * **写剪贴板**（带提示回调）。
 *
 * ⚠️ **为什么不用 `navigator.clipboard.writeText` 直接调用**：
 *
 * -> 剪贴板 API 在**非安全上下文**（http 页面）下 `navigator.clipboard` 是 `undefined`
 *    -> 直接 `navigator.clipboard?.writeText(...)` 会**静默失败**（可选链吞掉了）
 *    -> 用户点了复制，什么都没发生，也没有提示 -> 体验上像是按钮坏了。
 * -> 这里把"API 不存在"当成**失败**处理 -> 走 `onResult({ ok: false })` -> 弹错误提示。
 *
 * @param text 要复制的文字
 * @param onResult 结果回调（成功/失败都会调用）
 */
export function copyTextToClipboard(text: string, onResult?: ClipboardResultHandler): void {
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;

  if (!clipboard?.writeText) {
    onResult?.({ ok: false });
    return;
  }

  void clipboard.writeText(text).then(
    () => {
      onResult?.({ ok: true });
    },
    () => {
      onResult?.({ ok: false });
    },
  );
}
