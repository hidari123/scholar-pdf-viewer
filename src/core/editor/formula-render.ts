/**
 * **把 LaTeX 源码渲染成公式**（DOM 层）。
 *
 * ## 为什么单独一个文件（而且是**动态 import**）
 *
 * -> 公式是**可选能力**（KaTeX 是 optional peerDependency）
 * -> 主入口**大部分人用不到公式**（只是看 PDF）
 * -> -> 静态 import -> 主入口**白白多背**一份代码 ❌
 * -> -> **动态 import** -> 只有**真的有公式**时才加载
 *
 * ⚠️ **和 `core/editor/formula.ts` 的分工**：
 * -> `formula.ts` —— **纯数据**（符号表 / 存储格式 / 常量），**不碰 DOM**
 * -> `formula-render.ts` —— **碰 DOM**（找公式节点 + 画公式）
 */

/** 公式节点的 `data-type` 值 */
const INLINE_MATH_TYPE = 'inline-math';
/** 公式节点的 `data-type` 值（块级） */
const BLOCK_MATH_TYPE = 'block-math';

/** KaTeX 的最小类型（避免强依赖 katex 的类型） */
export interface KatexLike {
  render: (latex: string, element: HTMLElement, options?: Record<string, unknown>) => void;
}

/** 公式的渲染状态（写在挂载点的 `data-scpdf-formula` 上） */
export type FormulaRenderStatus = 'rendered' | 'fallback' | 'empty';

/**
 * **把公式渲染到一个 DOM 节点里**（**核心**，不经过 React）。
 *
 * @param mount 挂载点（会被清空）
 * @param latex LaTeX 源码
 * @param block 是否块级公式（独立成行）
 * @param katex KaTeX 实例（不传 -> 动态 import）
 */
export function renderFormulaInto(
  mount: HTMLElement,
  latex: string,
  block = false,
  katex?: KatexLike | null,
): void {
  // 空公式 -> 不渲染（留个空节点）
  if (!latex) {
    mount.dataset.scpdfFormula = 'empty';
    return;
  }

  /*
   * ⚠️ **先画源码**（同步）。
   *
   * -> 这样**即使 KaTeX 没装 / 加载失败**，用户也能看到自己写了什么
   * -> 异步加载成功后**再替换**成渲染结果
   * -> 避免"等一下才出现东西"的闪烁
   */
  mount.textContent = latex;
  mount.className = 'scpdf-formula__pending';

  const run = (instance: KatexLike) => {
    try {
      instance.render(latex, mount, {
        throwOnError: false,
        displayMode: block,
        strict: 'ignore',
      });
      mount.dataset.scpdfFormula = 'rendered';
      mount.className = block ? 'scpdf-formula--block' : 'scpdf-formula--inline';
    } catch {
      // ⚠️ **公式写错**（`throwOnError: false` 时不该走到这，但兜底）
      mount.dataset.scpdfFormula = 'fallback';
      mount.className = 'scpdf-formula--fallback';
    }
  };

  if (katex) {
    run(katex);
    return;
  }

  void (async () => {
    try {
      const mod = (await import('katex')) as unknown as { default: KatexLike };
      run(mod.default);
    } catch {
      // ⚠️ **KaTeX 没装** -> 保持源码（降级，不崩）
      mount.dataset.scpdfFormula = 'fallback';
      mount.className = 'scpdf-formula--fallback';
    }
  })();
}

/**
 * **把一个容器里的所有公式节点渲染出来**。
 *
 * ⚠️ **为什么整体放在这里**（而不是在调用方）：
 * -> 调用方（`RichTextPreview`）在**主入口**里
 * -> 这段逻辑（选择器 + 循环 + DOM 操作）**不常用**
 * -> -> 放这里 -> 主入口只留一句 `import()` -> **主入口不背这份代码** ✅
 *
 * @param host 容器（`dangerouslySetInnerHTML` 生成的）
 */
export function renderFormulasIn(host: HTMLElement): void {
  /*
   * ⚠️ **用 CSS 选择器找公式节点**（不解析 HTML 字符串）。
   *
   * -> `data-type` 的值和 `@tiptap/extension-mathematics` 一致
   * -> 所以 TipTap 存出来的、宿主手写的，都能认出来
   */
  const nodes = host.querySelectorAll<HTMLElement>(
    `[data-type="${INLINE_MATH_TYPE}"], [data-type="${BLOCK_MATH_TYPE}"]`,
  );

  for (const node of nodes) {
    const latex = node.getAttribute('data-latex') ?? '';
    const isBlock = node.getAttribute('data-type') === BLOCK_MATH_TYPE;

    /*
     * ⚠️ **不能塞 React 组件进去**。
     * -> 这些节点在 `dangerouslySetInnerHTML` 生成的 DOM 里
     * -> React **不知道**它们的存在 -> 用 React 渲染进去会**和 React 的 DOM 树打架**
     * -> -> 直接调 `renderFormulaInto`（纯 DOM 操作）
     */
    const mount = document.createElement('span');
    mount.className = 'scpdf-formula__mount';
    node.replaceChildren(mount);

    renderFormulaInto(mount, latex, isBlock);
  }
}
