/*
 * @Author: hidari
 * @Date: 2026-10-30 15:37:52
 * @LastEditors: hidari
 * @LastEditTime: 2026-10-30 16:28:17
 * Copyright (c) 2026 by hidari, All Rights Reserved.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
// 样式契约：包不注入样式，消费者自己 import（或 CDN link）
import '@scholar-space/pdf-viewer/styles.css';
// ⚠️ **KaTeX 的 CSS 单独引**（公式渲染用）
// -> 包的 CSS 是**全局的**（`.katex {...}`）-> 混进 `styles.css` 会污染宿主
// -> 所以单独一个文件 -> 宿主想用公式才引
import '@scholar-space/pdf-viewer/katex.css';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('#root element missing');

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
