/**
 * E2E 的**统一基址**。
 *
 * ## 为什么要有这个文件
 *
 * 之前 17 个 E2E 脚本各自写了一个默认端口（5180 / 5181 / 5187 / 5190 / 5194 /
 * 5196 / 5198 / 5200 …）→ 每次跑 E2E 都要手动设 `E2E_BASE_URL`，
 * 否则一半脚本连不上。
 *
 * → 现在**所有脚本都用这一个常量**，默认端口固定 **5180**。
 *
 * ## 端口从哪来
 *
 * `demo/vite.config.ts` 里 `server.port = 5180` + `strictPort: true`
 * → Vite **不会**偷偷换端口（端口被占用时直接报错）。
 *
 * ⚠️ demo 消费的是**包的 `dist/`** → 改了包源码要：
 * ```
 * pnpm build        # 重新构建 dist
 * # 然后重启 demo 服务（Vite 会缓存 workspace 依赖）
 * ```
 */

/** 固定的 demo 端口 */
export const DEMO_PORT = 5180;

/** 统一的 E2E 基址 */
export const E2E_BASE_URL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${DEMO_PORT}`;

/**
 * **等滚动停下来**（跳页有动画 -> 断言要等动画跑完）。
 *
 * ⚠️ **为什么需要**（实测踩到的坑）：
 *
 * -> 包现在跳页是**动画滚动**（350ms）-> 脚本刚触发跳页就断言 scrollTop
 *    -> 动画还没跑完 -> 看到的是**中间位置** -> 断言失败 ❌
 * -> 所以：**轮询直到 scrollTop 不再变化**。
 *
 * ⚠️ **不是固定 sleep**：固定 sleep 会让脚本变慢，而且机器慢的时候会 flaky。
 * -> 用"连续两次采样值相同"来判断停下来。
 *
 * @param {import('playwright').Page} page Playwright 页面
 * @param {number} [timeoutMs] 超时（默认 3000）
 * @returns {Promise<number>} 停下来的 scrollTop
 */
export async function waitForScrollIdle(page, timeoutMs = 3000) {
  const started = Date.now();
  let last = -1;

  while (Date.now() - started < timeoutMs) {
    const current = await page.evaluate(() =>
      Math.round(document.querySelector('.scpdf-container')?.scrollTop ?? -1),
    );
    if (current === last && current >= 0) {
      return current;
    }
    last = current;
    await page.waitForTimeout(50);
  }

  return last;
}
