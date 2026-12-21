# -*- coding: utf-8 -*-
"""
add_drawer_quick.py
用途：抽屜選單（.dl）頂端加一列「熱門」快捷入口：證照專區／實戰主題區／翔農氏Blog。
      同時收回上一版插在清單最前面的兩個 <li>，避免重複項目。
      並把 style.css 版本字串 20261220g → 20261220h（150 檔）。
執行：python add_drawer_quick.py [--dry]
備份：_備份\\before_手機抽屜熱門列_20261220\\
"""
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(r"C:\1214_無人機\0010_0016_農翔誌 LipoSow｜農業與無人機知識庫_1350_31m")
BACKUP = ROOT / "_備份" / "before_手機抽屜熱門列_20261220"
SKIP_DIRS = {"_備份", "_存檔", "_content", "_shots", "agrisky-site", "admin", "shop"}

CERT_RE = re.compile(r'<a href="([^"]+)">證照專區</a>')
BLOG_RE = re.compile(r'<a href="([^"]+)">翔農氏Blog</a>')
PRAC_RE = re.compile(r'<a href="([^"]+)">實戰主題區（50 篇）</a>')
OLD_TOP = re.compile(r'<ul class="dl"><li><a href="[^"]+">證照專區</a></li><li><a href="[^"]+">翔農氏Blog</a></li>')
OLD_BLOG = re.compile(r'<li><a href="[^"]+">翔農氏Blog</a></li>(<li><a href="[^"]+">無人機技術</a>)')

STRIP = (
    '<div class="d-quick"><span class="dq-lab">熱門</span>'
    '<a class="hot" href="{cert}">證照專區</a>'
    '<a href="{prac}">實戰主題區</a>'
    '<a href="{blog}">翔農氏Blog</a></div>'
)

dry = "--dry" in sys.argv
rows = []
skipped = []

for p in sorted(ROOT.rglob("*.html")):
    rel = p.relative_to(ROOT)
    if any(x in SKIP_DIRS for x in rel.parts) or rel.parts[0].startswith("915_146"):
        continue
    t = p.read_bytes().decode("utf-8")
    i = t.find('id="drawer"')
    if i < 0:
        skipped.append((rel, "no drawer"))
        continue
    if 'class="d-quick"' in t:
        skipped.append((rel, "already has quick"))
        continue
    cm, bm, pm = CERT_RE.search(t), BLOG_RE.search(t), PRAC_RE.search(t)
    if not (cm and bm and pm):
        skipped.append((rel, "missing anchor href"))
        continue
    t, n1 = OLD_TOP.subn('<ul class="dl">', t)
    t, n2 = OLD_BLOG.subn(r'\1', t)
    j = t.find('<ul class="dl">', i)
    if j < 0:
        skipped.append((rel, "no .dl"))
        continue
    strip = STRIP.format(cert=cm.group(1), prac=pm.group(1), blog=bm.group(1))
    t = t[:j] + strip + t[j:]
    t, k = re.subn(r'style\.css\?v=20261220g', 'style.css?v=20261220h', t)
    rows.append((p, rel, t, n1, n2, k))

ver = sum(r[5] for r in rows)
print("待改：%d 檔；版本字串替換：%d 處；略過 %d" % (len(rows), ver, len(skipped)))
for rel, why in skipped:
    print("  skip %s (%s)" % (rel, why))
print("樣本：", rows[0][1], " 清回 li:", rows[0][3], rows[0][4], " ver:", rows[0][5])
if dry:
    sys.exit(0)

for p, rel, t, n1, n2, k in rows:
    dst = BACKUP / rel
    dst.parent.mkdir(parents=True, exist_ok=True)
    if not dst.exists():
        shutil.copy2(p, dst)
    p.write_bytes(t.encode("utf-8"))
print("完成；備份：%s" % BACKUP)
