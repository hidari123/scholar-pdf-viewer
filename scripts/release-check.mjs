import { spawnSync } from 'node:child_process';

/**
 * release:check = **发布前的最后一道门禁**。
 *
 * ⚠️ **为什么不用 `pnpm size && pnpm publint && pnpm attw`**：
 *
 * -> `&&` 是 **bash / zsh** 的语法，**Windows PowerShell 5.1 不认**
 *    -> 在 Windows 上直接报 `The token '&&' is not a valid statement separator`
 *    -> 发版流程走不通 ❌
 * -> 和 `verify.mjs` 一样：**每个 gate 是单条命令**，零 shell 拼接
 *    -> 任何 OS / 任何 shell 行为一致（第 7 步 `&&` 教训）
 *
 * ⚠️ **顺序有含义**：三个 gate 都检查 `dist/` -> 必须在 build 之后跑。
 * -> 这里不跑 build（调用方应该已经 build 过）-> 缺 dist 会直接红。
 */
const gates = [
  { name: 'size', args: ['run', 'size'] },
  { name: 'publint', args: ['run', 'publint'] },
  { name: 'attw', args: ['run', 'attw'] },
];

for (const gate of gates) {
  console.log(`\n[release:check] ▶ ${gate.name}`);
  const result = spawnSync('pnpm', gate.args, { stdio: 'inherit', shell: true });
  if (result.status !== 0) {
    console.error(
      `\n[release:check] ✗ ${gate.name} 失败 (exit ${result.status})，后续 gate 不再执行`,
    );
    process.exit(result.status ?? 1);
  }
}

console.log('\n[release:check] ✓ 全绿：size + publint + attw');
