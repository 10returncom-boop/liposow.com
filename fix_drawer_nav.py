# -*- coding: utf-8 -*-
"""
fix_drawer_nav.py
用途：把手機／平板抽屜選單（.dl）缺少的「證照專區」「翔農氏Blog」補上，
      並沿用各頁 mega 選單既有的相對路徑，避免 prefix 寫錯。
執行：python fix_drawer_nav.py [--dry]
備份：_備份\\before_手機抽屜補證照_20261220\\
"""
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(r"C:\1214_無人機\0010_0016_農翔誌 LipoSow｜農業與無人機知識庫_1350_31m")
BACKUP = ROOT / "_備份" / "before_手機抽屜補證照_20261220"
SKIP_DIRS = {"_備份", "_存檔", "_content", "_shots", "agrisky-site", "admin", "shop"}

CERT_RE = re.compile(r'<a href="([^"]+)">證照專區</a>')
BLOG_RE = re.compile(r'<a href="([^"]+)">翔農氏Blog</a>')
UL_OPEN = '<ul class="dl">'

dry = "--dry" in sys.argv
targets = []
skipped = []

for p in sorted(ROOT.rglob("*.html")):
    rel = p.relative_to(ROOT)
    if any(part in SKIP_DIRS for part in rel.parts) or rel.parts[0].startswith("915_146"):
        continue
    text = p.read_bytes().decode("utf-8")
    i = text.find('id="drawer"')
    if i < 0:
        skipped.append((rel, "no drawer"))
        continue
    m = text.find("<main", i)
    drawer = text[i:m] if m > 0 else text[i:]
    if ">證照專區<" in drawer:
        skipped.append((rel, "already has cert"))
        continue
    cm, bm = CERT_RE.search(text), BLOG_RE.search(text)
    if not cm or not bm:
        skipped.append((rel, "no mega cert/blog href"))
        continue
    j = text.find(UL_OPEN, i)
    if j < 0:
        skipped.append((rel, "no .dl"))
        continue
    inject = '<li><a href="%s">證照專區</a></li><li><a href="%s">翔農氏Blog</a></li>' % (
        cm.group(1),
        bm.group(1),
    )
    pos = j + len(UL_OPEN)
    new = text[:pos] + inject + text[pos:]
    targets.append((p, rel, new, cm.group(1), bm.group(1)))

print("待修改：%d 檔" % len(targets))
for p, rel, new, c, b in targets[:5]:
    print("  %s  cert=%s blog=%s" % (rel, c, b))
print("略過：%d 檔" % len(skipped))
for rel, why in skipped:
    print("  %s (%s)" % (rel, why))

if dry:
    sys.exit(0)

for p, rel, new, c, b in targets:
    dst = BACKUP / rel
    dst.parent.mkdir(parents=True, exist_ok=True)
    if not dst.exists():
        shutil.copy2(p, dst)
    p.write_bytes(new.encode("utf-8"))

print("已寫入 %d 檔；備份在 %s" % (len(targets), BACKUP))
