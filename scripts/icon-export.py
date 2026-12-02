"""
把选定的图标导出成**各种尺寸**的成品。

用法：
```sh
python scripts/icon-export.py e2e-shots/icon/icon-dark-2-transparent.png
```

产出（都放在 `assets/` 下）：

- `icon-1024.png` / `icon-512.png` / `icon-256.png` / `icon-128.png` / `icon-64.png`
- `favicon-32.png` / `favicon-16.png`
- `favicon.ico` —— 多尺寸 ICO
"""

import sys
from pathlib import Path

from PIL import Image

OUT = Path("assets")


def export(src: Path):
    OUT.mkdir(exist_ok=True)
    im = Image.open(src).convert("RGBA")

    print(f"源图: {src}  {im.size[0]}x{im.size[1]}")

    for size in (1024, 512, 256, 128, 64):
        out = im.resize((size, size), Image.LANCZOS)
        p = OUT / f"icon-{size}.png"
        # ⚠️ **PNG 要转成调色板模式**（实测踩到的坑）。
        # -> 直接存 RGBA -> 1024px 那张 **256 KB**（这图标只有 3 种颜色！）
        # -> 转成 P 模式 + 量化 -> 十几 KB
        p8 = out.convert("P", palette=Image.Palette.ADAPTIVE, colors=64)
        p8.save(p, "PNG", optimize=True)
        print(f"  {p}  ({p.stat().st_size / 1024:.1f} KB)")

    # ⚠️ **小尺寸的 PNG 要转成调色板模式**（实测踩到的坑）：
    # -> 直接存 RGBA -> 16px 那张居然 **619 KB**
    # -> PNG 过滤器在这种纯色小块上很浪费 -> 转成 P 模式 + 量化 -> 几百字节
    for size in (32, 16):
        out = im.resize((size, size), Image.LANCZOS)
        p = OUT / f"favicon-{size}.png"
        p8 = out.convert("P", palette=Image.Palette.ADAPTIVE, colors=64)
        p8.save(p, "PNG", optimize=True)
        print(f"  {p}  ({p.stat().st_size / 1024:.1f} KB)")

    # 多尺寸 ICO
    ico = OUT / "favicon.ico"
    im.save(ico, sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
    print(f"  {ico}  ({ico.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    src = Path(sys.argv[1] if len(sys.argv) > 1 else "e2e-shots/icon/icon-dark-2-transparent.png")
    export(src)
    print("\n完成")
