/**
 * **构建期注入的全局常量**。
 *
 * ⚠️ **`__SCPDF_VERSION__` 在【构建时】被替换成版本号字符串**（见 `scripts/build.mjs`）。
 *
 * -> 源码里写 `VERSION` -> 产物里就是 `'0.3.0'` 这样的字面量
 * -> 不用 `import pkg from '../package.json'`（那会把整个 package.json 打进产物）
 *
 * ⚠️ **为什么版本号不能写死**：
 * - 之前 `VERSION` 写死成 `'0.1.0'` -> 发了 0.2.0 / 0.3.0 都忘了改
 * - 宿主拿它做版本判断 / 打点 -> 拿到的是**错的**版本
 * - -> 从 package.json 读 -> **永远不会漂**
 */
declare const __SCPDF_VERSION__: string;
