"""把 NOAA 的地形檔整理成網站用的 assets/map/taiwan.bin。只有要換地形資料時才需要重跑。

用法：python3 tools/pack_terrain.py <etopo2022_taiwan.tif>
來源：NOAA NCEI，ETOPO 2022（15 角秒，公開資料）https://doi.org/10.25921/fd45-gv88
範圍：東經 119.1–122.5、北緯 21.6–25.6，816×960，未壓縮的 32 位元浮點 GeoTIFF
"""
import array
import pathlib
import struct
import sys
import zlib

W, H, WEST, NORTH, PER = 816, 960, 119.1, 25.6, 240
OUT = pathlib.Path(__file__).resolve().parent.parent / "assets" / "map" / "taiwan.bin"


def read_tiff(path):
    b = pathlib.Path(path).read_bytes()
    assert b[:2] == b"II", "只支援 little-endian"
    off = struct.unpack("<I", b[4:8])[0]
    tags = {}
    for i in range(struct.unpack("<H", b[off:off + 2])[0]):
        o = off + 2 + i * 12
        tag, kind, n = struct.unpack("<HHI", b[o:o + 8])
        if kind not in (3, 4):
            continue
        size, code = (2, "H") if kind == 3 else (4, "I")
        q = o + 8 if size * n <= 4 else struct.unpack("<I", b[o + 8:o + 12])[0]
        tags[tag] = struct.unpack(f"<{n}{code}", b[q:q + size * n])
    assert (tags[256][0], tags[257][0], tags[259][0], tags[258][0]) == (W, H, 1, 32)
    tw, th = tags[322][0], tags[323][0]
    grid = array.array("f", bytes(4 * W * H))
    across = (W + tw - 1) // tw
    for i, o in enumerate(tags[324]):
        tile = array.array("f")
        tile.frombytes(b[o:o + tw * th * 4])
        tx, ty = (i % across) * tw, (i // across) * th
        w = min(tw, W - tx)
        for y in range(min(th, H - ty)):
            at = (ty + y) * W + tx
            grid[at:at + w] = tile[y * tw:y * tw + w]
    return grid


def grow(mask, r, value):
    """把等於 value 的區域往外擴 r 格"""
    for _ in range(r):
        prev = bytes(mask)
        for y in range(1, H - 1):
            row = y * W
            for x in range(1, W - 1):
                i = row + x
                if prev[i] != value and value in (prev[i - 1], prev[i + 1], prev[i - W], prev[i + W]):
                    mask[i] = value
    return mask


def main():
    g = read_tiff(sys.argv[1])
    # 只留台灣：左上角的大陸沿岸換成海
    for y in range(H):
        lat = NORTH - (y + 0.5) / PER
        if lat <= 24.2:
            break
        edge = 120.0 + max(0, (lat - 24.9) * 0.35)
        for x in range(int((edge - WEST) * PER)):
            if g[y * W + x] > -40:
                g[y * W + x] = -55.0
    # 西岸的魚塭和潟湖補成陸地，海岸線才乾淨
    land = bytearray(1 if v > 0 else 0 for v in g)
    shut = grow(grow(bytearray(land), 3, 1), 3, 0)
    for i in range(W * H):
        if shut[i] and g[i] <= 0:
            g[i] = 2.0
    # 陸地 2 公尺一階，海底 8 公尺一階；存和鄰格的差，壓縮後約四百多 KB
    q = array.array("h", [int(round(v / 2)) if v > -60 else int(round(v / 8)) * 4 for v in g])
    q = array.array("h", [max(1, a) if v > 0 else min(0, a) for a, v in zip(q, g)])
    lo, hi = bytearray(), bytearray()
    for y in range(H):
        for x in range(W):
            i = y * W + x
            if x and y:
                p = q[i - 1] + q[i - W] - q[i - W - 1]
            else:
                p = q[i - 1] if x else (q[i - W] if y else 0)
            r = (q[i] - p) & 0xFFFF
            lo.append(r & 255)
            hi.append(r >> 8)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(zlib.compress(bytes(lo + hi), 9))
    print(f"{OUT.name}: {OUT.stat().st_size / 1024:.0f} KB，陸地 {sum(1 for v in q if v > 0) * 0.4633 ** 2 * 0.915:,.0f} 平方公里")


if __name__ == "__main__":
    main()
