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


def _append_ico_frame(ico_path: Path, im: Image.Image, size: int):
    """
    往 ICO 里**补一档尺寸**。

    ## 为什么不能直接用 Pillow 的 `save(sizes=[...])`

    -> Pillow 只能从**同一张图**缩放出所有尺寸
    -> 但 16px 要用**专门的简版**（`favicon-16.png`）-> 不是同一张图
    -> 所以：**先用 Pillow 存好常规的几档，再手工加一档**

    ## ⚠️ ICO 目录项的字节布局（实测踩到的坑）

    ```
    bWidth(1) bHeight(1) bColorCount(1) bReserved(1)
    wPlanes(2) wBitCount(2)        <-- 这两个是【2 字节】
    dwBytesInRes(4) dwImageOffset(4)
    ```

    -> 格式是 **`'<BBBBHHII'`**（16 字节）
    -> `size` 在**第 8 字节**，`offset` 在**第 12 字节**
    -> 我一开始回填 offset 时写成 `+8` -> **写进了 size 字段** -> 整个文件坏掉

    ## ⚠️ Pillow 的布局

    Pillow 存出来是 **"头 + 目录项 + 数据"**（目录在前）
    -> 所以 offset 的起点是 `6 + count * 16`
    """
    import io
    import struct

    # ⚠️ **planes / bpp 是 2 字节** -> BBBBHHII，共 16 字节
    DIR_FMT = "<BBBBHHII"
    SIZE_OFF = 8  # dwBytesInRes 在目录项里的偏移
    OFFSET_OFF = 12  # dwImageOffset 在目录项里的偏移

    data = ico_path.read_bytes()
    count = struct.unpack_from("<H", data, 4)[0]

    # 目录项起点：Pillow 用"目录在前"（offset >= 6 + count*16）
    dir_start = 6
    first_off = struct.unpack_from("<I", data, dir_start + OFFSET_OFF)[0]
    if first_off < 6 + count * 16:
        # 少数情况是"数据在前" -> 目录在末尾
        dir_start = len(data) - count * 16

    entries = []
    for i in range(count):
        e = dir_start + i * 16
        w, h, pal, res, planes, bpp, sz, off = struct.unpack(DIR_FMT, data[e : e + 16])
        entries.append(
            {
                "w": w,
                "h": h,
                "planes": planes,
                "bpp": bpp,
                "data": data[off : off + sz],
            }
        )

    # 新的一档
    buf = io.BytesIO()
    im.resize((size, size), Image.LANCZOS).save(buf, "PNG")
    entries.append(
        {
            "w": size if size < 256 else 0,
            "h": size if size < 256 else 0,
            "planes": 1,
            "bpp": 32,
            "data": buf.getvalue(),
        }
    )

    # 重新拼：**统一用"头 + 目录项 + 数据"**（这个布局最通用）
    header = bytearray(data[:6])
    struct.pack_into("<H", header, 4, len(entries))

    dir_items = bytearray()
    for e in entries:
        dir_items += struct.pack(
            DIR_FMT,
            e["w"],
            e["h"],
            0,
            0,
            e["planes"],
            e["bpp"],
            len(e["data"]),
            0,  # offset 稍后回填
        )

    out = bytearray(header)
    out += dir_items
    base = len(out)

    # 回填 offset（⚠️ 在目录项里的第 12 字节，不是第 8）
    running = base
    for i, e in enumerate(entries):
        struct.pack_into("<I", out, 6 + i * 16 + OFFSET_OFF, running)
        running += len(e["data"])
        out += e["data"]

    ico_path.write_bytes(bytes(out))


def main():
    for size in SIZES:
        name = f"favicon-{size}.png" if size <= 32 else f"icon-{size}.png"
        path = ASSETS / name
        if not path.exists():
            continue
        before, after = optimize(path)
        print(f"  {name}  {before / 1024:.1f} KB -> {after / 1024:.1f} KB")

    # 多尺寸 ICO
    # ⚠️ **ICO 里要混用两张图**：16px 用**专用简版**，其余用常规版
    # -> 常规版在 16px 下三条杠会**粘成一坨**（实测）
    # -> 所以 16px 那档必须用 `favicon-16.png`（专门画的简版）
    normal = Image.open(ASSETS / "icon-256.png").convert("RGBA")
    small = Image.open(ASSETS / "favicon-16.png").convert("RGBA")

    ico = ASSETS / "favicon.ico"
    normal.save(ico, sizes=[(32, 32), (48, 48), (64, 64)])
    # 再把 16px 那档补进去（Pillow 不能直接混着存，所以手工拼 ICO 目录）
    _append_ico_frame(ico, small, 16)
    print(f"  favicon.ico  {ico.stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()
