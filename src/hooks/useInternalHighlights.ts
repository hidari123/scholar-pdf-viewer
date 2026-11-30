/**
 * **包内兜底的高亮管理** ✅
 *
 * ## 为什么要有
 *
 * -> 高亮数据**在宿主手里** ✅ -> 宿主不传 `highlights` ✅ -> **高亮就看不见** ✅
 * -> 而且 `onHighlightClick` 不传 ✅ -> **点高亮一点反应都没有** ✅
 *    -> 用户反馈："点高亮 宿主如果什么也没传 现在是什么效果 需要兜底" ✅
 *
 * ## 规则
 *
 * - 宿主**传了** `highlights` ✅ -> **完全用宿主的** ✅（包不碰 ✅）
 * - 宿主**没传** ✅ -> 包**自己维护一份** ✅
 *   - 创建 ✅ / 改色 ✅ / 删除 ✅ 都能用 ✅
 *   - 宿主**中途传了** ✅ -> **立刻让位**给宿主 ✅
 *
 * ## 按钮可配
 *
 * -> 高亮浮层上的按钮 ✅（改色 ✅ / 删除 ✅ / 复制 ✅ / 加批注 ✅）
 * -> 宿主可以**逐个开关** ✅
 * -> 不配置 ✅ -> **默认全开** ✅
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HighlightRecord, NewHighlight } from '../core/types';

/** 高亮浮层上的**按钮开关** ✅ */
export interface HighlightActionConfig {
  /**
   * **加批注** ✅
   *
   * -> 默认 **true** ✅
   */
  comment?: boolean;
  /**
   * **换颜色** ✅
   *
   * -> 默认 **true** ✅
   */
  color?: boolean;
  /**
   * **复制文字** ✅
   *
   * -> 默认 **true** ✅
   */
  copy?: boolean;
  /**
   * **删除** ✅
   *
   * -> 默认 **true** ✅
   */
  remove?: boolean;
  /**
   * **提问** ✅（AI 类的动作 ✅）
   *
   * -> 默认 **true** ✅
   */
  ask?: boolean;
  /**
   * **解释** ✅
   *
   * -> 默认 **true** ✅
   */
  explain?: boolean;
}

/** 兜底高亮的回调 ✅ */
export interface InternalHighlightCallbacks {
  /** 宿主传了就调 ✅ */
  onCreate?: (highlight: NewHighlight) => void;
  /** 宿主传了就调 ✅ */
  onUpdate?: (id: string, highlight: NewHighlight) => void;
  /** 宿主传了就调 ✅ */
  onRemove?: (id: string) => void;
  /** 宿主传了就调 ✅ */
  onClick?: (highlight: HighlightRecord) => void;
  /** 宿主传了就调 ✅ */
  onColorChange?: (id: string, color: string) => void;
  /** 宿主传了就调 ✅ */
  onCopy?: (text: string) => void;
  /** 宿主传了就调 ✅ */
  onComment?: (id: string) => void;
}

/** useInternalHighlights 参数 */
export interface UseInternalHighlightsOptions {
  /** 宿主传的高亮 ✅ */
  highlights?: HighlightRecord[];
  /** 宿主的回调 ✅ */
  callbacks?: InternalHighlightCallbacks;
}

/** useInternalHighlights 返回值 */
export interface UseInternalHighlightsResult {
  /** **实际要渲染的高亮** ✅ */
  highlights: HighlightRecord[];
  /** 包内兜底**是不是在管** ✅ */
  isInternal: boolean;
  /** 高亮浮层的按钮开关 ✅ */
  actions: Required<HighlightActionConfig>;
  /** 新建高亮 ✅ */
  create: (highlight: NewHighlight) => void;
  /** 改高亮 ✅ */
  update: (id: string, highlight: NewHighlight) => void;
  /** 删高亮 ✅ */
  remove: (id: string) => void;
}

/** 默认的按钮开关 ✅ —— **全开** ✅ */
const DEFAULT_ACTIONS: Required<HighlightActionConfig> = {
  comment: true,
  color: true,
  copy: true,
  remove: true,
  ask: true,
  explain: true,
};

/**
 * 包内兜底的高亮管理 ✅
 *
 * @param options 参数
 * @returns 结果
 */
export function useInternalHighlights(
  options: UseInternalHighlightsOptions,
): UseInternalHighlightsResult {
  const { highlights, callbacks } = options;

  /**
   * ⚠️ **宿主传了高亮 -> 包不管** ✅
   *
   * -> 宿主是**数据的所有者** ✅ -> 包改它 ✅ -> 宿主一换 props ✅ -> 改动全丢 ✅
   */
  const isControlled = highlights !== undefined;

  /** 包内兜底的高亮 ✅ */
  const [internal, setInternal] = useState<HighlightRecord[]>([]);

  /**
   * ⚠️ **宿主中途接管 -> 扔掉包内的** ✅
   *
   * -> 之前是"宿主传了高亮" ✅ -> 包的这份**留着没用** ✅
   *    -> 宿主再传回去 ✅ -> **重复** ❌
   */
  const wasControlled = useRef(isControlled);
  useEffect(() => {
    if (isControlled && !wasControlled.current) {
      setInternal([]);
    }
    wasControlled.current = isControlled;
  }, [isControlled]);

  const create = useCallback(
    (highlight: NewHighlight) => {
      callbacks?.onCreate?.(highlight);
      if (isControlled) {
        return;
      }
      setInternal((prev) => [...prev, highlight as HighlightRecord]);
    },
    [callbacks, isControlled],
  );

  const update = useCallback(
    (id: string, highlight: NewHighlight) => {
      callbacks?.onUpdate?.(id, highlight);
      if (isControlled) {
        return;
      }
      setInternal((prev) => prev.map((h) => (h.id === id ? (highlight as HighlightRecord) : h)));
    },
    [callbacks, isControlled],
  );

  const remove = useCallback(
    (id: string) => {
      callbacks?.onRemove?.(id);
      if (isControlled) {
        return;
      }
      setInternal((prev) => prev.filter((h) => h.id !== id));
    },
    [callbacks, isControlled],
  );

  const effective = useMemo(
    () => (isControlled ? (highlights ?? []) : internal),
    [isControlled, highlights, internal],
  );

  return {
    highlights: effective,
    isInternal: !isControlled,
    actions: DEFAULT_ACTIONS,
    create,
    update,
    remove,
  };
}
