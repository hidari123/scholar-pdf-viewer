"""
把 MiniMax H3 生成的图标**抠成真透明**。

## 为什么需要这一步

H3 输出的 PNG **没有 alpha 通道** —— 背景是**不透明的纯白**。

实测（`icon-dark-2.png`，4096×4096）：

- 四角区域最常见色：`(255,255,255)` x260941（**纯白**，不是棋盘格）
- 图形色：`(81,123,160)`（灰调蓝）/ `(197,121,0)`（琥珀）

⚠️ 之前误以为背景是"棋盘格"，其实那是**我在预览图上画的棋盘格**
   （H3 给的其实是**纯白底**）-> 抠图算法按棋盘格抠 -> 什么也抠不掉。

## 做法

1. 逐像素算**到纯白的色距**
2. 纯白（含抗锯齿过渡）-> alpha = 0
3. 中间地带 -> 线性插值（软边，不锯齿）
4. 裁掉四周空白，缩到 1024

用法：
```sh
python scripts/icon-transparency.py                 # 处理 e2e-shots/icon 下所有 png
python scripts/icon-transparency.py in.png out.png  # 处理单个文件
```
"""

import sys
from pathlib import Path

from PIL import Image

WHITE = (255, 255, 255)

# 色距 <= NEAR -> 完全透明；>= FAR -> 完全不透明
NEAR = 12
FAR = 90


def white_distance(rgb):
    """到纯白的色距（各通道差之和）。"""
    return sum(abs(a - b) for a, b in zip(rgb, WHITE))


def key_out(src: Path, dst: Path):
    im = Image.open(src).convert("RGB")
    w, h = im.size
    px = im.load()

    alpha = Image.new("L", (w, h), 255)
    apx = alpha.load()
    for y in range(h):
        for x in range(w):
            d = white_distance(px[x, y])
            if d <= NEAR:
                apx[x, y] = 0
            elif d < FAR:
                apx[x, y] = int(255 * (d - NEAR) / (FAR - NEAR))

    out = im.convert("RGBA")
    out.putalpha(alpha)

    # ---- 裁掉四周全透明的空白 ----
    bbox = alpha.getbbox()
    if bbox:
        out = out.crop(bbox)

    # ---- ⚠️ **别直接 resize 成正方形**（实测踩到的坑）----
    #
    # -> 裁出来的图形是 **3288×3246**（略微长方形）
    # -> 直接 `resize((1024,1024))` -> **把图形拉变形**了（宽高比变了）
    # -> 而且 resize 会把边缘那点抗锯齿残留**放大** -> bbox 又变成满图
    #
    # -> 正确做法：**pad 成正方形**（四周补透明）-> 图形不变形
    side = max(out.size)
    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    square.alpha_composite(out, ((side - out.size[0]) // 2, (side - out.size[1]) // 2))
    out = square

    # ---- 缩到 1024（等比）----
    if side > 1024:
        out = out.resize((1024, 1024), Image.LANCZOS)

    out.save(dst, "PNG")
    return out.size


def main():
    args = sys.argv[1:]
    if len(args) >= 2:
        src, dst = Path(args[0]), Path(args[1])
        size = key_out(src, dst)
        print(f"{src} -> {dst}  {size[0]}x{size[1]}")
        return

    d = Path("e2e-shots/icon")
    files = sorted(d.glob("icon-*.png"))
    if not files:
        print("没有找到 icon-*.png")
        return
    for f in files:
        if f.name.endswith("-transparent.png"):
            continue
        dst = f.with_name(f.stem + "-transparent.png")
        size = key_out(f, dst)
        print(f"  {f.name} -> {dst.name}  {size[0]}x{size[1]}")


if __name__ == "__main__":
    main()
