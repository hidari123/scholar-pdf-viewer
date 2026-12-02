/*
 * @Author: hidari
 * @Date: 2026-10-30 14:21:21
 * @LastEditors: hidari
 * @LastEditTime: 2026-11-13 15:19:59
 * Copyright (c) 2026 by hidari, All Rights Reserved.
 */
import { describe, expect, it } from 'vitest';

// SSR 冒烟：包的入口必须在纯 Node 环境（无 window/document/navigator）下可直接 import。
// 它守卫的是一整类 bug：模块顶层访问 DOM（如 navigator.userAgent 探测浏览器）。
describe('SSR smoke', () => {
  it('主入口可在 Node 环境直接 import（顶层无 DOM 访问）', async () => {
    const main = await import('../src/index');
    /*
     * ⚠️ **这里 import 的是【源码】**，不是构建产物。
     *
     * -> 版本号是**构建时注入**的（`__SCPDF_VERSION__`）-> 源码直跑时未定义
     * -> -> 源码直跑时拿到的是兜底值 `'0.0.0-dev'`
     * -> -> 这里只断言"是个字符串"（真正的版本号由构建产物保证）
     */
    expect(typeof main.VERSION).toBe('string');
    expect(main.VERSION.length).toBeGreaterThan(0);
  });

  it('pdfjs-dist 可在 Node 环境直接 import（import 无副作用）', async () => {
    const pdfjs = await import('pdfjs-dist');
    expect(typeof pdfjs.getDocument).toBe('function');
  });

  it('idb 可在 Node 环境直接 import（openDB 调用前不碰 IndexedDB）', async () => {
    const idb = await import('idb');
    expect(typeof idb.openDB).toBe('function');
  });

  it('core 子路径入口可在 Node 环境直接 import', async () => {
    const core = await import('../src/core/index');
    expect(core).toBeTypeOf('object');
  });
});

/**
 * **版本号不能写死**（实测踩到的坑）。
 *
 * -> 之前 `VERSION` 写死成 `'0.1.0'` -> 发了 0.2.0 / 0.3.0 都忘了改
 * -> 宿主拿它做版本判断 / 打点 -> 拿到的是**错的**版本 ❌
 * -> 现在由**构建时注入**（`scripts/build.mjs`）-> 永远不会漂
 */
describe('VERSION', () => {
  /*
   * ⚠️⚠️ **必须【读文件】，不能 `import('../dist/index.js')`**（CI 踩到的坑）。
   *
   * -> `pnpm verify` 的 gate 顺序是 **typecheck 在 build 之前**
   *    （`scripts/verify.mjs`：lint → typecheck → test → … → build）
   * -> CI 的全新 checkout 里**没有 `dist/`**
   * -> -> `import('../dist/index.js')` 让 **TypeScript 在编译期**就要解析它
   *    -> 解析不到 -> **TS2307** -> typecheck 红 -> verify job 红 ❌
   *
   * -> 之前写的"dist 不存在就 return 跳过"**没用**：
   *    那是**运行时**跳过，但 TS 在**编译期**就已经报错了。
   *
   * -> 现在**只读文件**（`readFileSync`）+ 正则抠版本号
   *    -> TS **不需要**解析 `dist/` 里的任何东西 -> 编译期不报错 ✅
   */
  it('构建产物里的版本号 == package.json 的 version', () => {
    const { readFileSync, existsSync } = require('node:fs') as typeof import('node:fs');
    const { join } = require('node:path') as typeof import('node:path');

    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'));
    const distEntry = join(process.cwd(), 'dist', 'index.js');

    // dist 还没构建（源码直跑 / typecheck 阶段）-> 跳过
    if (!existsSync(distEntry)) {
      return;
    }

    const dist = readFileSync(distEntry, 'utf8');

    /*
     * ⚠️ **匹配构建产物里的 `VERSION` 赋值**。
     *
     * -> 压缩后长这样：`var VERSION = true ? "0.3.1" : __SCPDF_VERSION_FALLBACK__`
     * -> 版本号字面量在产物里**只出现一次**（`build.mjs` 只注入这一处）
     * -> -> 直接抓那个字面量，和 package.json 对比
     */
    const matched = dist.match(/VERSION\s*=\s*[^;]*?"([^"]+)"/);

    expect(matched?.[1]).toBe(pkg.version);
  });
});
