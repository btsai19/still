"""把字型縮到只剩網站用到的字。改了文案後要重跑，否則新字會用系統字型顯示。

用法：python3 tools/subset_fonts.py <原始字型資料夾>
需要：pip install fonttools brotli
原始字型：IBMPlexSansTC-Light/Regular/Medium.ttf（IBM/plex）、MonaSans.ttf（google/fonts）
"""
import pathlib
import re
import sys
from concurrent.futures import ProcessPoolExecutor

from fontTools import subset
from fontTools.varLib import instancer

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "fonts"
ASCII = "".join(chr(c) for c in range(0x20, 0x7F))
PUNCT = "，。、：；「」（）！？—–·…％°−×／"


def used_text():
    files = [ROOT / "index.html", ROOT / "config.js", *ROOT.glob("*.js"), *ROOT.glob("scene/*.js")]
    chars = set(ASCII + PUNCT)
    for f in files:
        text = re.sub(r"/\*.*?\*/|<!--.*?-->|(?:^|(?<=\s))//[^\n]*", "", f.read_text("utf-8"), flags=re.S)  # 註解裡的字不用帶
        chars |= {c for c in text if ord(c) > 0x7F}
    return "".join(sorted(chars))


def rename(font, family):
    """字型授權（OFL）規定，改過的版本不能沿用原廠保留的名稱。版權和授權欄位保留。"""
    names = {1: family, 2: "Regular", 3: f"{family} subset", 4: family, 6: family.replace(" ", ""), 16: family, 17: "Regular"}
    table = font["name"]
    for r in list(table.names):
        if r.nameID in names:
            table.setName(names[r.nameID], r.nameID, r.platformID, r.platEncID, r.langID)


def make(job):
    src, dst, text, *axes = job
    dst.parent.mkdir(parents=True, exist_ok=True)
    opts = subset.Options(flavor="woff2", layout_features=["*"], notdef_outline=True)
    font = subset.load_font(str(src), opts)
    s = subset.Subsetter(opts)
    s.populate(text=text)
    s.subset(font)
    if axes:
        font = instancer.instantiateVariableFont(font, axes[0])
    rename(font, "Still Latin" if "Mona" in src.name else "Still TC")
    subset.save_font(font, str(dst), opts)
    return f"{dst.name}: {dst.stat().st_size / 1024:.0f} KB"


if __name__ == "__main__":
    src = pathlib.Path(sys.argv[1])
    text = used_text()
    jobs = [(src / f"IBMPlexSansTC-{w}.ttf", OUT / f"plex-tc-{w.lower()}.woff2", text) for w in ("Light", "Regular", "Medium")]
    jobs.append((src / "MonaSans.ttf", OUT / "mona-sans.woff2", ASCII + "−–°×"))
    # 車票用 canvas 畫，canvas 不吃寬度軸，另外做一份固定寬體；多帶西歐字母給名字用
    latin = "".join(chr(c) for c in range(0xA0, 0x180))
    jobs.append((src / "MonaSans.ttf", OUT / "mona-wide.woff2", ASCII + latin + "‘’–—", {"wdth": 125}))
    # 名字可能是任何字：完整的 Light 按 Unicode 每 256 個字切一包，打到才下載
    for hi in range(0x4E, 0xA0):
        jobs.append((src / "IBMPlexSansTC-Light.ttf", OUT / "name" / f"{hi:x}.woff2", "".join(chr(hi * 256 + i) for i in range(256))))
    with ProcessPoolExecutor(8) as pool:
        for line in pool.map(make, jobs):
            print(line)
