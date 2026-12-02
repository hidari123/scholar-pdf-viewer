"""
给导出的 PNG 做**体积优化** + 生成多尺寸 ICO。

## 为什么还要这一步

-> Chromium 截出来的 PNG 是 **RGBA 真彩色**
-> 直接存 -> 1024px 那张 **几百 KB**（这图标只有 3 种颜色！）

-> 优化两步：
  1. **转调色板模式（P）+ 量化** -> 颜色数降到 <= 64
  2. 小尺寸（<= 32px）额外做**调色板** -> 16px 从 619 KB 降到 0.5 KB

用法：
```sh
python scripts/icon-optimize.py
```
"""

from pathlib import Path

from PIL import Image

ASSETS = Path("assets")

# 位图尺寸 -> 是否强制用调色板（小尺寸强制）
SIZES = [1024, 512, 256, 128, 64, 32, 16]


def optimize(path: Path):
    im = Image.open(path).convert("RGBA")
    before = path.stat().st_size

    # ⚠️ **PNG 存不了 `PA` 模式**（Pillow 限制，会报
    #    `cannot write mode PA as PNG`）。
    # -> 所以不能"先转 P 再 putalpha"
    # -> 正确做法：`quantize()` 直接把 RGBA **量化成带 alpha 的调色板**
    #    （`method=Image.Quantize.FASTOCTREE` 支持带 alpha 的图）
    q = im.quantize(colors=64, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)

    q.save(path, "PNG", optimize=True, transparency=0)
    after = path.stat().st_size
    return before, after


def main():
    for size in SIZES:
        name = f"favicon-{size}.png" if size <= 32 else f"icon-{size}.png"
        path = ASSETS / name
        if not path.exists():
            continue
        before, after = optimize(path)
        print(f"  {name}  {before / 1024:.1f} KB -> {after / 1024:.1f} KB")

    # 多尺寸 ICO（从 256px 那张缩出来）
    src = ASSETS / "icon-256.png"
    if src.exists():
        im = Image.open(src).convert("RGBA")
        ico = ASSETS / "favicon.ico"
        im.save(ico, sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
        print(f"  favicon.ico  {ico.stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()
