---
'@scholar-space/pdf-viewer': patch
---

`VERSION` 常量改成**构建时注入**，不再写死

之前 `VERSION` 写死成 `'0.1.0'` —— 发了 0.2.0、0.3.0 都忘了改。

宿主拿它做版本判断 / 打点 -> 拿到的是**错的版本**。

现在由构建脚本从 `package.json` 读出来注入 -> **永远不会漂**。

```tsx
import { VERSION } from '@scholar-space/pdf-viewer';

console.log(VERSION); // -> '0.3.2'
```

（不用 `import pkg from '../package.json'` 是因为那会把整个 package.json
打进产物；构建时替换成字符串字面量就没有额外开销。）
