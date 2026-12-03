/**
 * Formula —— **把 LaTeX 源码渲染成公式**（React 组件）。
 *
 * ## 和 `core/editor/formula-render.ts` 的分工
 *
 * -> `formula-render.ts` 是**核心**（纯 DOM 操作）
 * -> 这里只是**薄封装**（给"React 管的 DOM"用）
 *
 * ⚠️ **为什么核心要用动态 import**：
 * -> KaTeX 是**可选 peerDependency**
 * -> 主入口**大部分人用不到公式** -> 静态 import 会白白多背一份 ❌
 */

import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import type { KatexLike } from '../core/editor/formula-render';

export type { KatexLike } from '../core/editor/formula-render';

export interface FormulaProps {
  /** LaTeX 源码 */
  latex: string;
  /** 是否是块级公式（独立成行） */
  block?: boolean;
  /**
   * **KaTeX 实例**（宿主可以自己传 -> 避免重复动态 import）。
   *
   * ⚠️ **不传 -> 组件自己动态 import**（首次会等一下）
   */
  katex?: KatexLike | null;
  /** 额外的 class */
  className?: string;
  /** 内容（宿主可覆盖，比如加自己的标记） */
  children?: ReactNode;
}

/**
 * **公式组件**。
 *
 * @param props 参数
 */
export function Formula(props: FormulaProps) {
  const { latex, block = false, katex, className, children } = props;

  const hostRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }
    /*
     * ⚠️ **动态 import 渲染器**（公式是可选能力 -> 别拖慢主入口）。
     */
    let cancelled = false;
    void (async () => {
      const mod = await import('../core/editor/formula-render');
      if (cancelled) {
        return;
      }
      mod.renderFormulaInto(host, latex, block, katex);
    })();
    return () => {
      cancelled = true;
    };
  }, [latex, block, katex]);

  return (
    <span
      ref={hostRef}
      className={`scpdf-formula${block ? ' scpdf-formula--block' : ''}${
        className ? ` ${className}` : ''
      }`}
      data-latex={latex}
    >
      {children}
    </span>
  );
}
