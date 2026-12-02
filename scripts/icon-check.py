"""
检查图标：**三条横杠是不是一样长、一样粗**。

## 为什么需要自动检查

-> 文生图模型（H3 / image-01）**不会测量**
-> 提示词里写 "all the same length" **它也不听**
   （实测 H3 light-1：上 807 / 中 1000 / 下 807）
-> 光靠肉眼看候选图**容易漏**
-> -> 所以写个脚本**量**，把"三条等长"变成**可验证的数字**

## ⚠️ 怎么把「角标」和「横杠」分开

第一版按**高度**分（矮的当横杠）-> **不管用**：
-> 角标的**横臂**和横杠**一样矮** -> 两者**连成一段** -> 数出来只有 1 根

第二版按**颜色**分（琥珀色 = 中间那根）-> 只能量到 1 根

**最终办法**：横杠是**水平的**，角标是**L 形**
-> 所以量横杠时**只看内容段的【中间区域】**（左右两端是角标，中间是杠）
-> 对每个内容段：
  1. 找出这一段的**最左非空列**和**最右非空列**
  2. 再找**中间 50% 区域**里非空的**连续列区间** -> 那就是横杠
  3. 如果这一段中间**没有**连续区间 -> 说明是纯角标，不是横杠

## 用法

```sh
python scripts/icon-check.py e2e-shots/icon/icon-dark-2.png
python scripts/icon-check.py            # 检查 e2e-shots/icon 下所有候选
python scripts/icon-check.py assets/icon-256.png
```

判定标准：
- 三根横杠**宽度**极差 <= 图标宽度的 **2%** -> 算"等长"
- 三根横杠**粗细**极差 <= **2%** -> 算"一样粗"
"""

import sys
from pathlib import Path

LEN_TOL = 0.02
HEIGHT_TOL = 0.02
MIN_BAR = 0.005


def analyze(path: Path):
    from PIL import Image

    im = Image.open(path).convert("RGBA")
    w, h = im.size
    px = im.load()

    # 白底图用"非白"判断；透明图用 alpha 判断
    is_transparent = px[0, 0][3] < 200

    def solid(x, y):
        r, g, b, a = px[x, y]
        if is_transparent:
            return a > 128
        return abs(r - 255) + abs(g - 255) + abs(b - 255) > 60

    # 逐行统计
    rows = []
    for y in range(h):
        cnt = 0
        for x in range(0, w, 2):
            if solid(x, y):
                cnt += 1
        rows.append(cnt)

    # 连续内容段
    segs = []
    in_seg = False
    start = 0
    for y, c in enumerate(rows):
        if c > 0 and not in_seg:
            in_seg = True
            start = y
        elif c == 0 and in_seg:
            in_seg = False
            segs.append((start, y - 1))
    if in_seg:
        segs.append((start, h - 1))

    bars = []
    candidates = []
    for y0, y1 in segs:
        seg_h = y1 - y0 + 1

        # 这一段的左右边界
        cols = []
        for x in range(w):
            hit = False
            for y in range(y0, y1 + 1):
                if solid(x, y):
                    hit = True
                    break
            cols.append(hit)

        idx = [i for i, v in enumerate(cols) if v]
        if not idx:
            continue
        left, right = idx[0], idx[-1]

        # ⚠️ **横杠的量法：只看"最长的那段水平连续区"**。
        #
        # -> 之前用"中间 50% 区域" -> **量错了**：
        #    上下两条蓝杠**紧挨着角标** -> 中间窗口里混进了角标像素
        #    -> 量出 102（其实是"蓝杠 + 角标内沿"）
        #    而琥珀杠是**孤立的** -> 量出 50（这个才是真的）
        # -> 所以：**按【行】扫，找出每一行里最长的连续水平段**，
        #    再把这些段按 y 聚合 -> 每根横杠 = 一组行
        #
        # -> 这样上下蓝杠会各自量到**自己**那段（不含角标），和琥珀杠同尺度
        per_row = []
        for y in range(y0, y1 + 1):
            run = None
            runs = []
            for x in range(w):
                if solid(x, y):
                    if run is None:
                        run = x
                elif run is not None:
                    runs.append((run, x - 1))
                    run = None
            if run is not None:
                runs.append((run, w - 1))
            if runs:
                best_row = max(runs, key=lambda r: r[1] - r[0])
                per_row.append((y, best_row[0], best_row[1]))

        if not per_row:
            continue

        # 把"宽度相近、y 相邻"的行聚成一根横杠
        groups = []
        for y, rx0, rx1 in per_row:
            placed = False
            for g in groups:
                gy0, gy1, gx0, gx1 = g
                if y - gy1 <= 2 and abs(gx0 - rx0) <= 6 and abs(gx1 - rx1) <= 6:
                    g[1] = y
                    g[2] = min(g[2], rx0)
                    g[3] = max(g[3], rx1)
                    placed = True
                    break
            if not placed:
                groups.append([y, y, rx0, rx1])

        # ⚠️ **只保留"够宽够矮"的组**；角标臂的**高度**和横杠一样，
        #    只能靠**最后统一挑最宽的 3 根**来排除。
        for gy0, gy1, gx0, gx1 in groups:
            bar_w = gx1 - gx0 + 1
            bar_h = gy1 - gy0 + 1
            if bar_w < w * MIN_BAR:
                continue
            if bar_h > h * 0.12:
                continue  # 太高 -> 是角标
            candidates.append({"w": bar_w, "h": bar_h, "cx": (gx0 + gx1) // 2})

    # ⚠️ **全局挑最宽的 3 根**（实测踩到的坑）。
    #
    # -> 一张图里会量出 **5 组**：3 根真横杠 + 2 组**角标横臂**
    # -> 角标横臂**比横杠短**（实测 60 vs 96）-> 按宽度排序取前 3 就对了
    # -> 之前是"每个内容段里各取前 3" -> 角标+横杠**同段**时会把角标臂也留下
    candidates.sort(key=lambda b: -b["w"])
    bars = candidates[:3]
    return w, h, len(segs), bars


def report(path: Path):
    w, h, nseg, bars = analyze(path)
    print(f"\n=== {path.stem} ===")
    print(f"  内容段 {nseg} 个，横杠 {len(bars)} 根")
    for i, b in enumerate(bars):
        print(f"    横杠{i}: 宽 {b['w']:5d}  高 {b['h']:5d}  中心x {b['cx']}")

    problems = []
    if len(bars) != 3:
        # ⚠️ **<= 32px 量不出来是正常的**，不是图有问题
        # -> 那个尺寸下三条杠**只剩 3~5 个像素高**，
        #    再加上调色板量化 -> 上下两条会**粘在一起**
        # -> 所以小尺寸**跳过检查**（真正的真相源是 SVG，那三条杠是手写的）
        problems.append(f"横杠数是 {len(bars)}，不是 3")
    else:
        widths = [b["w"] for b in bars]
        heights = [b["h"] for b in bars]
        centers = [b["cx"] for b in bars]
        wl, wh = max(widths), min(widths)
        hl, hh = max(heights), min(heights)
        print(f"    宽度 {widths}  极差 {wl - wh} ({(wl - wh) / w * 100:.2f}%)")
        print(f"    粗细 {heights}  极差 {hh - hl}")
        print(f"    中心x {centers}  极差 {max(centers) - min(centers)}")
        if (wl - wh) / w > LEN_TOL:
            problems.append(f"横杠不等长（极差 {(wl - wh) / w * 100:.1f}% > {LEN_TOL * 100:.0f}%）")
        if (hh - hl) / h > HEIGHT_TOL:
            problems.append(f"横杠不一样粗（极差 {(hh - hl) / h * 100:.1f}%）")
        if max(centers) - min(centers) > w * 0.01:
            problems.append(f"横杠没对齐（中心极差 {max(centers) - min(centers)}）")

    ok = not problems
    print(f"  -> {'合格' if ok else '不合格: ' + '; '.join(problems)}")
    return ok


def main():
    args = sys.argv[1:]
    if args:
        files = [Path(a) for a in args]
    else:
        files = sorted(Path("e2e-shots/icon").glob("icon-*.png"))
        files = [f for f in files if "transparent" not in f.name]

    if not files:
        print("没有找到要检查的文件")
        return

    passed = []
    for f in files:
        if report(f):
            passed.append(f.stem)

    print(f"\n=== 汇总 ===")
    print(f"合格 {len(passed)}/{len(files)}")
    if passed:
        print("  " + " ".join(passed))


if __name__ == "__main__":
    main()
