/**
 * **pdf.js 的默认接线**（宿主不传 `getPage` / `getDocInfo` 时用）。
 *
 * ## 为什么需要这个（审核发现的**最重要的易用性问题**）
 *
 * ### 问题
 *
 * README 的"最小接入"是这样写的：
 *
 * ```tsx
 * <PdfViewer file="/docs/paper.pdf" />
 * **就这样**——没有 provider、没有 store 初始化、没有后端配置。
 * ```
 *
 * -> 但**照抄这段代码是【不工作的】** ❌
 *    -> 实测：\`pages: 0\` / \`canvases: 0\` ❌
 *    -> 而且**没有任何报错** ❌ -> 宿主完全不知道哪里错了 ❌
 *    -> （因为 \`getPage\` / \`getDocInfo\` 是**可选 prop** ✅ -> 不传就静默不渲染 ❌）
 *
 * ### 为什么之前会这样
 *
 * -> 包**不 import pdf.js**  （core 层零依赖）
 * -> 宿主必须自己：
 *    1. \`import * as pdfjs from 'pdfjs-dist'\`
 *    2. 设 \`GlobalWorkerOptions.workerSrc\` ✅（否则 worker 加载失败 ❌）
 *    3. 传 \`getDocInfo\` / \`getPage\` / \`getPageSizes\`
 * -> 宿主漏了任何一步 -> **白屏 + 无报错** ❌
 *
 * ### 修法
 *
 * -> **包内置一份默认接线**
 *    -> 宿主**不传** -> 用默认的  -> **开箱即用**
 *    -> 宿主**传了** -> 用宿主的  （完全覆盖）
 * -> 默认接线会**自动设好 worker**
 *
 * ⚠️ **仍然是"可替换"的**
 * -> 宿主想自己控制 pdf.js 的版本 / worker / 沙箱 -> 传自己的
 *
 * ⚠️ **动态 import**
 * -> \`pdfjs-dist\` 体积不小  -> 不该拖慢**没用 PDF** 的页面
 * -> -> **用到时才加载**
 */

import { pdfViewerError } from '../errors';
/** 宿主的"取页"回调（和 \`PdfViewer\` 的 prop 同型） */
import { type PdfJsResourcePaths, resolvePdfJsResourcePaths } from './pdfjs-resources';

export type { PdfJsResourcePaths };

export type DefaultGetPage = (pageNumber: number) => Promise<
  | {
      getViewport: (options: { scale: number }) => { width: number; height: number };
      getTextContent: () => Promise<unknown>;
      render: (options: unknown) => { promise: Promise<void>; cancel?: () => void };
      cleanup?: () => void;
    }
  | undefined
>;

/** 宿主需要的"文档信息" */
export interface DefaultDocInfo {
  numPages: number;
  /** 页的尺寸（pt） */
  pageSizes?: { width: number; height: number }[];
  metadata?: unknown;
}

/** 一份已经接好的 pdf.js 上下文 */
export interface PdfJsBridge {
  /**
   * 打开文档。
   *
   * @param data PDF 字节
   * @param password 密码（**加密文档**要用）
   */
  open: (data: Uint8Array, password?: string) => Promise<DefaultDocInfo & { doc: unknown }>;
  /** 取第 n 页（1 起） */
  getPage: (pageNumber: number) => Promise<unknown>;
  /** 各页尺寸（pt） */
  getPageSizes: (numPages: number) => Promise<{ width: number; height: number }[]>;
  /**
   * **把一个链接目标（dest）解析成页码** ✅
   *
   * ⚠️ **为什么需要** ✅
   *
   * -> PDF 里的内部链接**大量是"命名目标"** ✅（`"section.1"` ✅）
   * -> 命名目标要 `getDestination()`（**异步** ✅）才能展开成页引用 ✅
   * -> 包**自己有这个能力** ✅（pdf.js 的 `doc.getDestination()` ✅）
   * -> 宿主不传 `resolvePageRef` ✅ -> **包自己也能解析** ✅
   *
   * @param dest 命名目标（字符串 ✅）或页引用数组 ✅
   * @returns 页码（1 起 ✅）；解析不出来返回 null ✅
   */
  resolvePageRef?: (dest: unknown) => Promise<number | null>;
}

/**
 * **已经初始化好的 pdf.js 桥接**（模块级缓存）。
 *
 * ⚠️ **模块级缓存**：pdf.js 只能初始化一次 ✅（重复设 workerSrc 会出问题 ❌）
 */
let bridgePromise: Promise<PdfJsBridge> | null = null;

/**
 * **动态 import pdf.js 并接好**。
 *
 * ⚠️ **worker 的处理**（实测踩到的坑）：
 * -> pdf.js v6 的 worker 是**独立文件**（\`pdf.worker.min.mjs\`）
 * -> 不设 \`workerSrc\` -> **worker 加载失败** ❌ -> 文档永远不加载 ❌
 * -> 这里用 \`new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url)\`
 *    -> **打包器能静态分析到**  -> 产物里会带上这个 worker
 *
 * @returns 接好的桥接
 */
export async function createDefaultPdfJsBridge(
  resourcePaths?: PdfJsResourcePaths,
): Promise<PdfJsBridge> {
  if (!bridgePromise) {
    bridgePromise = (async () => {
      const pdfjs = await import('pdfjs-dist');

      /*
       * ⚠️ **设置 worker**（不设 -> 文档永远加载不出来 ❌）。
       *
       * -> \`new URL(..., import.meta.url)\` 是**打包器能识别的写法**
       * -> Vite / webpack / rollup 都会把 worker 打进产物
       */
      try {
        const workerUrl = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url);
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.href;
      } catch {
        /*
         * ⚠️ **兜底**：某些环境（老的打包器 / 某些 CDN）不支持这个写法 ❌
         * -> 试试**字符串路径**（pdf.js 会按它自己的规则解析）
         */
        pdfjs.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.mjs';
      }

      /** 当前打开的文档 */
      let currentDoc: {
        numPages: number;
        getPage: (n: number) => Promise<unknown>;
        getMetadata?: () => Promise<unknown>;
      } | null = null;

      /** 页的最小形状（取尺寸用） */
      type PageLike = {
        getViewport: (o: { scale: number }) => { width: number; height: number };
      };

      /**
       * ⚠️⚠️ **当前这次 `open()` 的 promise**（竞态修复）。
       *
       * ### 问题（实测踩到的坑）
       *
       * -> `usePdfDocument` 先 `setData(bytes)` ✅ 再 `await docInfo(bytes)` ✅
       *    -> 而 `docInfo` 里面才调 `bridge.open()` ✅
       * -> `setData` 会**立刻**触发"取可见页"的 effect ✅
       *    -> 那时 `open()` **还没跑完** ✅ -> `currentDoc` 还是 `null` ✅
       *    -> `getPage()` 返回 `undefined` ✅ -> **文本层整个没了** ❌
       *
       * ### 表现
       *
       * -> canvas **能画出来** ✅（走的是另一条路 ✅）
       * -> 但**没有文本层** ❌ -> 选不了字 ❌ -> 高亮不了 ❌
       * -> 而且**不报错** ❌ -> 排查了很久 ❌
       *
       * ### 修法（两层）
       *
       * -> 1. `usePdfDocument` 里**先打开文档再给数据** ✅（根治 ✅）
       * -> 2. 这里 `getPage()` / `getPageSizes()` **先 await `open()`** ✅（兜底 ✅）
       *    -> 就算调用顺序反了 ✅ 也能拿到**已打开**的文档 ✅
       */
      let opening: Promise<void> | null = null;

      /**
       * ⚠️ **`open()` 还没被调用时的等待者**（竞态修复）。
       *
       * -> `open()` 可能**还没被调用** ✅（页面的 effect 先触发了 ✅）
       * -> 这时 `opening` 还是 `null` ✅ -> 直接返回就又踩坑了 ✅
       * -> 所以让 `getPage()` 等到 `open()` **开始**为止 ✅
       *
       * ⚠️ **不能无限等** ✅
       * -> 宿主**完全不用**默认接线（比如自己传了 `getPage`）✅
       *    -> `open()` 永远不会被调 ✅ -> `getPage()` 挂死 ❌
       * -> 所以：**等一小会儿** ✅ -> 还没开就返回 `undefined` ✅
       */
      const OPEN_WAIT_TIMEOUT_MS = 2000;
      let openStarted: Promise<void>;
      let markOpenStarted: () => void = () => undefined;
      openStarted = new Promise<void>((resolve) => {
        markOpenStarted = resolve;
      });

      /**
       * ⚠️ **等文档打开完成**（`open()` 还没被调用时最多等一小会儿 ✅）。
       *
       * @returns 无返回值（等不到就当没打开 ✅）
       */
      const waitForOpen = async (): Promise<void> => {
        if (opening) {
          // ⚠️ **已经在打开了** ✅ -> 等它跑完 ✅
          await opening;
          return;
        }
        /*
         * ⚠️ **`open()` 还没被调用** ✅
         * -> 等它开始 ✅（最多等 `OPEN_WAIT_TIMEOUT_MS` ✅）
         * -> 超时说明**根本没人打算打开** ✅ -> 返回 ✅
         */
        await Promise.race([
          openStarted,
          new Promise<void>((resolve) => {
            setTimeout(resolve, OPEN_WAIT_TIMEOUT_MS);
          }),
        ]);
        if (opening) {
          await opening;
        }
      };

      return {
        async open(data: Uint8Array, password?: string) {
          /*
           * ⚠️ **必须传副本**（pdf.js 会把 buffer 交给 worker ❌）
           * -> 不 copy 的话 -> worker 拿到的是**已经被 detach 的** buffer ❌
           * -> -> 随机报"message length does not match" ❌
           */
          /*
           * ⚠️ **加密文档要传密码**（审核发现的功能缺口）
           *
           * -> 不传 -> pdf.js 抛 `PasswordException` ❌
           * -> -> 加密 PDF 在**默认接线**下打不开 ❌
           * -> -> 这里把密码传进去
           */
          /*
           * ⚠️⚠️ **静态资源路径**（用户反馈："页面刚打开顶部出现乱码"）
           *
           * -> 不配 `standardFontDataUrl` ❌
           *    -> pdf.js 请求不到标准字体 ❌
           *    -> 文档里**没内嵌字体**的页会画歪 ❌
           * -> 宿主可以覆盖 ✅（浅覆盖 ✅）
           */
          const resources = resolvePdfJsResourcePaths(resourcePaths);

          /*
           * ⚠️ **把 promise 存下来**（竞态修复 ✅）
           * -> `getPage()` 会 await 它 ✅
           * -> -> 就算 `getPage` 比 `open` 先到 ✅ 也能拿到文档 ✅
           */
          opening = (async () => {
            const opened = await pdfjs.getDocument({
              data: data.slice(),
              ...(password ? { password } : {}),
              ...(resources.standardFontDataUrl
                ? { standardFontDataUrl: resources.standardFontDataUrl }
                : {}),
              ...(resources.cMapUrl ? { cMapUrl: resources.cMapUrl } : {}),
              ...(resources.wasmUrl ? { wasmUrl: resources.wasmUrl } : {}),
            }).promise;
            currentDoc = opened as never;
          })();

          /*
           * ⚠️ **告诉等待者"open 开始了"** ✅
           * -> `getPage()` 可能在 `open()` 之前就先到了 ✅
           * -> 它在等 `openStarted` ✅ -> 这里 resolve 它 ✅
           */
          markOpenStarted();

          await opening;

          const doc = currentDoc;
          if (!doc) {
            throw pdfViewerError('E_PDF_INVALID', { message: 'PDF 打开失败' });
          }

          const numPages = doc.numPages;

          /*
           * ⚠️ **顺手把每页的尺寸量出来**
           * -> 宿主经常忘了传 \`getPageSizes\` ❌
           * -> -> 跳页 / 打印的缩放会**偏** ❌
           */
          const pageSizes: { width: number; height: number }[] = [];
          for (let i = 1; i <= numPages; i += 1) {
            const page = (await doc.getPage(i)) as PageLike | undefined;
            if (!page) {
              continue;
            }
            const viewport = page.getViewport({ scale: 1 });
            pageSizes.push({ width: viewport.width, height: viewport.height });
          }

          const metadata = doc.getMetadata ? await doc.getMetadata() : undefined;

          return { numPages, pageSizes, metadata, doc };
        },

        async getPage(pageNumber: number) {
          /*
           * ⚠️ **先等 `open()` 跑完**（竞态修复 ✅）
           *
           * -> 页面加载的 effect 可能**比 `open()` 先触发** ✅
           * -> 那时 `currentDoc` 还是 `null` ✅ -> 直接返回 `undefined` ❌
           *    -> **文本层整个没了** ❌（canvas 还在 ✅ -> 不报错 ✅ -> 极难查 ❌）
           */
          await waitForOpen();
          if (!currentDoc) {
            return undefined;
          }
          return currentDoc.getPage(pageNumber);
        },

        async getPageSizes(numPages: number) {
          await waitForOpen();
          const sizes: { width: number; height: number }[] = [];
          for (let i = 1; i <= numPages; i += 1) {
            const page = (await currentDoc?.getPage(i)) as PageLike | undefined;
            if (!page) {
              continue;
            }
            const viewport = page.getViewport({ scale: 1 });
            sizes.push({ width: viewport.width, height: viewport.height });
          }
          return sizes;
        },

        /*
         * ⚠️⚠️ **解析命名目标**（内部链接用 ✅）
         *
         * -> PDF 的内部链接**大量是命名目标** ✅（`"section.1"` ✅）
         * -> 命名目标是**字符串** ✅ -> 要 `getDestination(name)` 展开 ✅
         * -> 展开后是**页引用数组** ✅ -> 再 `getPageIndex()` 换成页码 ✅
         *
         * -> 没有这一步 ✅ -> 命名目标**永远解析不出来** ✅
         *    -> 用户点内部链接**没反应** ❌（用户反馈 ✅）
         */
        async resolvePageRef(dest: unknown) {
          await waitForOpen();
          const doc = currentDoc as
            | {
                getDestination?: (name: string) => Promise<unknown[] | null>;
                getPageIndex?: (ref: unknown) => Promise<number>;
              }
            | undefined;
          if (!doc) {
            return null;
          }

          try {
            let ref: unknown = dest;

            /*
             * ⚠️ **命名目标（字符串）** ✅ -> 先展开成数组 ✅
             */
            if (typeof dest === 'string') {
              if (!doc.getDestination) {
                return null;
              }
              const expanded = await doc.getDestination(dest);
              if (!expanded || expanded.length === 0) {
                return null;
              }
              ref = expanded[0];
            } else if (Array.isArray(dest)) {
              if (dest.length === 0) {
                return null;
              }
              ref = dest[0];
            } else {
              return null;
            }

            if (!doc.getPageIndex) {
              return null;
            }
            const index = await doc.getPageIndex(ref);
            return Number.isInteger(index) && index >= 0 ? index + 1 : null;
          } catch {
            // 解析失败 -> 当作解析不出来 ✅
            return null;
          }
        },
      };
    })();
  }
  return bridgePromise;
}
