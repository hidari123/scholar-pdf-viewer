/**
 * **公式弹窗**（自己写的，**不用 `window.prompt`、不用浏览器原生的输入框**）。
 *
 * ## 为什么自己写
 *
 * - **`window.prompt`**：
 *   - **阻塞**整个页面 -> 编辑器失焦 -> **选区丢失** ❌
 *   - 样式**完全不可控**（系统样式）-> 用户反馈"很丑" ❌
 *   - 只能输入**一个值** -> 没法边写边看效果 ❌
 * - **原生 `<textarea>`**：样式不可控（和链接弹窗同样的问题）
 *
 * ## 交互
 *
 * ```
 * ┌─────────────────────────────────────────┐
 * │  公式              [行内] [块级]        │  <- 模式切换
 * │  ┌────────────────────────────────────┐ │
 * │  │ E = mc^2                           │ │  <- 自绘输入框
 * │  └────────────────────────────────────┘ │
 * │  ┌────────────────────────────────────┐ │
 * │  │  E=mc²                              │ │  <- 实时预览
 * │  └────────────────────────────────────┘ │
 * │  [常用符号 ▾]              [取消] [插入] │
 * └─────────────────────────────────────────┘
 * ```
 *
 * - **实时预览**：打字就渲染（KaTeX）
 * - **常用符号面板**：点击插入（不用背命令）
 * - **Esc 只关这个弹窗**（不关外层的批注弹窗）
 */

import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormulaMode } from '../core/editor/formula';
import { FORMULA_SYMBOL_GROUPS, FORMULA_SYMBOLS } from '../core/editor/formula';
import { Formula } from './Formula';

export interface FormulaPopoverProps {
  /** 是否打开 */
  open: boolean;
  /** 锚点按钮的位置（视口坐标）-> 弹窗贴着它显示 */
  anchor?: { left: number; top: number; right: number; bottom: number } | null;
  /** 初始 LaTeX 源码（编辑已有公式时传） */
  initialLatex?: string;
  /** 初始模式 */
  initialMode?: FormulaMode;
  /** 确定：回调（LaTeX 源码 + 模式） */
  onSubmit: (latex: string, mode: FormulaMode) => void;
  /** 取消 */
  onCancel: () => void;
  /** 文案 */
  labels: {
    title: string;
    placeholder: string;
    inline: string;
    block: string;
    confirm: string;
    cancel: string;
    symbols: string;
    preview: string;
    empty: string;
    /** 符号分组的标题（按 `FORMULA_SYMBOL_GROUPS` 的顺序） */
    symbolGroups: string[];
  };
  /** 宿主可覆盖图标 */
  icons?: { check?: ReactNode; close?: ReactNode };
}

/**
 * **公式弹窗**。
 */
export function FormulaPopover(props: FormulaPopoverProps) {
  const {
    open,
    anchor,
    initialLatex = '',
    initialMode = 'inline',
    onSubmit,
    onCancel,
    labels,
  } = props;

  const [latex, setLatex] = useState(initialLatex);
  const [mode, setMode] = useState<FormulaMode>(initialMode);
  const [symbolsOpen, setSymbolsOpen] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  /**
   * **打开时重置**（带上要编辑的公式）。
   */
  useEffect(() => {
    if (!open) {
      return;
    }
    setLatex(initialLatex);
    setMode(initialMode);
    setSymbolsOpen(false);
    // 聚焦输入框（用户直接就能打字）
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 0);
  }, [open, initialLatex, initialMode]);

  /*
   * ⚠️ **Esc 只能关掉公式弹窗，不能关掉整个批注弹窗**（和链接弹窗同样的坑）。
   *
   * -> 批注弹窗的 Esc 监听挂在 `document` 上，且是 **`capture: true`**
   * -> **捕获阶段**比输入框的**冒泡阶段**先跑 -> Esc 会把整个批注弹窗关掉 ❌
   * -> -> 公式弹窗也用**捕获阶段**监听 -> 它先跑 -> `stopPropagation`
   */
  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, onCancel]);

  /**
   * **位置**：贴在锚点按钮**下方**（放不下就放上面）。
   */
  const position = useMemo(() => {
    if (!anchor) {
      return null;
    }
    const margin = 12;
    const gap = 6;
    const width = 380;
    const height = 360;

    const viewportWidth = typeof window === 'undefined' ? 1024 : window.innerWidth;
    const viewportHeight = typeof window === 'undefined' ? 768 : window.innerHeight;

    let left = anchor.left;
    left = Math.max(margin, Math.min(left, viewportWidth - width - margin));

    let top = anchor.bottom + gap;
    if (top + height > viewportHeight - margin) {
      const above = anchor.top - gap - height;
      top = above >= margin ? above : Math.max(margin, (viewportHeight - height) / 2);
    }

    return { left, top, width };
  }, [anchor]);

  /**
   * **插入一个符号**（在光标处）。
   */
  const insertSymbol = useCallback((symbol: string) => {
    const el = inputRef.current;
    if (!el) {
      setLatex((prev) => `${prev}${symbol}`);
      return;
    }
    /*
     * ⚠️ **在光标处插入**（不是追加到末尾）。
     * -> `<textarea>` 有 `selectionStart` / `selectionEnd` -> 直接用
     * -> 插完把光标移到符号后面
     */
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    const next = `${el.value.slice(0, start)}${symbol}${el.value.slice(end)}`;
    setLatex(next);

    // 焦点回到输入框，光标落在符号后面
    requestAnimationFrame(() => {
      el.focus();
      const caret = start + symbol.length;
      el.setSelectionRange(caret, caret);
    });
  }, []);

  const handleSubmit = useCallback(() => {
    const trimmed = latex.trim();
    if (!trimmed) {
      return;
    }
    onSubmit(trimmed, mode);
  }, [latex, mode, onSubmit]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="scpdf-formula-popover"
      style={
        position
          ? { position: 'fixed', left: position.left, top: position.top, width: position.width }
          : undefined
      }
      role="dialog"
      aria-label={labels.title}
      onMouseDown={(event) => {
        event.stopPropagation();
      }}
    >
      {/* 头部：标题 + 模式切换 */}
      <div className="scpdf-formula-popover__head">
        <span className="scpdf-formula-popover__title">{labels.title}</span>
        <div className="scpdf-formula-popover__modes">
          <button
            type="button"
            className="scpdf-formula-popover__mode"
            data-active={mode === 'inline' ? 'true' : 'false'}
            aria-pressed={mode === 'inline'}
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={() => {
              setMode('inline');
            }}
          >
            {labels.inline}
          </button>
          <button
            type="button"
            className="scpdf-formula-popover__mode"
            data-active={mode === 'block' ? 'true' : 'false'}
            aria-pressed={mode === 'block'}
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={() => {
              setMode('block');
            }}
          >
            {labels.block}
          </button>
        </div>
      </div>

      {/*
       * 输入区（**自绘样式**，但用的是 `<textarea>`）。
       *
       * ⚠️ **为什么不用 `contenteditable`**：
       * -> `contenteditable` 的光标处理、选区、输入法（IME）**全要自己搞**
       * -> 尤其**中文输入法**：拼音候选框的位置会错
       * -> 而且无障碍要自己补 `role="textbox"`（axe 会挑）
       *
       * ⚠️ **`<textarea>` 也不是"系统默认的框"**：
       * -> 用户嫌弃的是**浏览器原生的 `window.prompt`**（那个才没法改样式）
       * -> `<textarea>` 的**每一处都能改**（边框、圆角、字体、内边距、占位符）
       * -> -> 这里给了完整的自绘样式 -> 和链接弹窗的输入框**一个档次**
       */}
      <textarea
        ref={inputRef}
        className="scpdf-formula-popover__input"
        value={latex}
        rows={2}
        placeholder={labels.placeholder}
        aria-label={labels.placeholder}
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        onChange={(event) => {
          setLatex(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            // ⚠️ **Enter 是"插入"，不是换行**（公式一般不分行）
            // -> Shift+Enter 才是换行
            event.preventDefault();
            handleSubmit();
          }
        }}
      />

      {/* 预览区 */}
      <div className="scpdf-formula-popover__preview">
        <span className="scpdf-formula-popover__preview-label">{labels.preview}</span>
        <div className="scpdf-formula-popover__preview-body">
          {latex.trim() ? (
            <Formula latex={latex} block={mode === 'block'} />
          ) : (
            <span className="scpdf-formula-popover__empty">{labels.empty}</span>
          )}
        </div>
      </div>

      {/* 常用符号 */}
      <div className="scpdf-formula-popover__symbols">
        <button
          type="button"
          className="scpdf-formula-popover__symbols-toggle"
          data-active={symbolsOpen ? 'true' : 'false'}
          aria-expanded={symbolsOpen}
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            setSymbolsOpen((v) => !v);
          }}
        >
          {labels.symbols}
        </button>

        {symbolsOpen ? (
          <div className="scpdf-formula-popover__symbols-panel">
            {FORMULA_SYMBOL_GROUPS.map((group, gi) => {
              const items = FORMULA_SYMBOLS.filter((s) => s.group === group.id);
              if (items.length === 0) {
                return null;
              }
              return (
                <div key={group.id} className="scpdf-formula-popover__symbol-group">
                  <div className="scpdf-formula-popover__symbol-group-title">
                    {labels.symbolGroups[gi] ?? group.labelKey}
                  </div>
                  <div className="scpdf-formula-popover__symbol-grid">
                    {items.map((s) => (
                      <button
                        key={s.latex}
                        type="button"
                        className="scpdf-formula-popover__symbol"
                        title={s.name}
                        aria-label={s.name}
                        onMouseDown={(event) => {
                          event.preventDefault();
                        }}
                        onClick={() => {
                          insertSymbol(s.latex);
                        }}
                      >
                        {/* 符号本身也用公式渲染（比显示源码好看） */}
                        <Formula latex={s.latex} />
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* 底部按钮 */}
      <div className="scpdf-formula-popover__foot">
        <button
          type="button"
          className="scpdf-formula-popover__btn"
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={onCancel}
        >
          {labels.cancel}
        </button>
        <button
          type="button"
          className="scpdf-formula-popover__btn scpdf-formula-popover__btn--primary"
          disabled={!latex.trim()}
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={handleSubmit}
        >
          {labels.confirm}
        </button>
      </div>
    </div>
  );
}
