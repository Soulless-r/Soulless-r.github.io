# -*- coding: utf-8 -*-
"""把「幺然」做成可以一笔笔描出来的线稿（AE 的 Trim Paths / Write-on）。

字体方正舒体（FZSTK）：细笔、连笔，轮廓干净。取字形轮廓 -> Chaikin 平滑 -> 三次贝塞尔，
每条轮廓一个 path，靠 stroke-dashoffset 从起点描到终点，描完停在线上不再变化。
"""
import math, os
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = r"C:\Windows\Fonts\FZSTK.TTF"
SCALE = 6.0
TEXT = "幺然"
GAP = 0.90
OUT_SVG = os.path.join(ROOT, "assets", "img", "signature-line.svg")
SRC_PNG = os.path.join(ROOT, "content", "brand", "src", "signature.png")
PREVIEW = os.path.join(ROOT, "shots", "_sig-preview.html")

TOTAL = 2.3


def render():
    base = 84
    font = ImageFont.truetype(FONT, int(base * SCALE))
    pad = int(base * SCALE * 0.10)
    w = int(font.getlength("幺") + font.getlength("然") * 0.92) + pad * 2
    h = int(base * SCALE * 1.34)
    img = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(img)
    x = pad
    for ch in TEXT:
        d.text((x, pad * 0.5), ch, font=font, fill=255)
        x += font.getlength(ch) * GAP
    a = np.array(img).astype(np.float32)
    a = cv2.GaussianBlur(a, (0, 0), SCALE * 0.45)
    a = (a > 95).astype(np.uint8) * 255
    ys, xs = np.where(a > 8)
    return a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def chaikin(pts, it=2):
    for _ in range(it):
        out = []
        n = len(pts)
        for i in range(n):
            p, q = pts[i], pts[(i + 1) % n]
            out.append((p[0] * .75 + q[0] * .25, p[1] * .75 + q[1] * .25))
            out.append((p[0] * .25 + q[0] * .75, p[1] * .25 + q[1] * .75))
        pts = out
    return pts


def bezier_d(pts, eps):
    arr = np.array(pts, dtype=np.float32).reshape(-1, 1, 2)
    ap = cv2.approxPolyDP(arr, eps, True).reshape(-1, 2)
    p = [(float(x), float(y)) for x, y in ap]
    if len(p) < 3:
        return ""
    p = p + [p[0], p[1]]
    d = "M%.1f %.1f" % p[0]
    for i in range(len(p) - 1):
        p0 = p[i - 1] if i > 0 else p[i]
        p1, p2 = p[i], p[i + 1]
        p3 = p[i + 2] if i + 2 < len(p) else p2
        c1 = (p1[0] + (p2[0] - p0[0]) / 6.0, p1[1] + (p2[1] - p0[1]) / 6.0)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6.0, p2[1] - (p3[1] - p1[1]) / 6.0)
        d += " C%.1f %.1f %.1f %.1f %.1f %.1f" % (c1[0], c1[1], c2[0], c2[1], p2[0], p2[1])
    return d + " Z"


ink = render()
H, W = ink.shape
ink_u8 = (ink > 0).astype(np.uint8)
dist = cv2.distanceTransform(ink_u8, cv2.DIST_L2, 5)
thick = float(np.percentile(dist[ink_u8 > 0], 88)) * 2.0

contours, _ = cv2.findContours(ink_u8, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
items = []
for c in contours:
    pts = [(float(p[0][0]), float(p[0][1])) for p in c]
    if len(pts) < 12:
        continue
    L = sum(math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) for i in range(1, len(pts)))
    if L < H * 0.08:
        continue
    items.append((pts, L))

# 先写完「幺」再写「然」；每个字里先描大轮廓、再描小口，读起来像按顺序描的
xmid = W / 2.0
def order_key(it):
    cx = sum(p[0] for p in it[0]) / len(it[0])
    return (0 if cx < xmid else 1, -it[1], min(p[1] for p in it[0]))
items.sort(key=order_key)

SW = round(H * 0.038, 1)
total_len = sum(L for _p, L in items) or 1.0
raw_paths = []
for pts, L in items:
    d = bezier_d(chaikin(pts, 2), eps=thick * 0.06)
    if d:
        raw_paths.append((d, TOTAL * (L / total_len)))

raw_total = sum(p[1] for p in raw_paths) or 1.0
scale = TOTAL / raw_total
paths, t = [], 0.0
for d, dur in raw_paths:
    dur *= scale
    paths.append((d, dur, t))
    t += dur * 0.30

svg = ('<svg class="sig-svg" viewBox="0 0 %d %d" width="%d" height="%d" aria-hidden="true" focusable="false">'
       '<g fill="none" stroke="currentColor" stroke-width="%s" stroke-linecap="round" stroke-linejoin="round">'
       % (W, H, W, H, SW))
for d, dur, delay in paths:
    svg += '<path class="sig-line" pathLength="1" d="%s" style="--d:%.2fs;--t:%.2fs"/>' % (d, dur, delay)
svg += "</g></svg>\n"

os.makedirs(os.path.dirname(OUT_SVG), exist_ok=True)
with open(OUT_SVG, "w", encoding="utf-8") as f:
    f.write(svg)

rgba = np.zeros((H, W, 4), dtype=np.uint8)
rgba[..., 0:3] = 255
rgba[..., 3] = ink
Image.fromarray(rgba, "RGBA").save(SRC_PNG)

with open(PREVIEW, "w", encoding="utf-8") as f:
    f.write('<!doctype html><meta charset="utf-8"><body style="margin:0;background:#07080B;display:grid;'
            'place-items:center;height:100vh;color:#F3F5F9">'
            + svg.replace('class="sig-svg"', 'class="sig-svg" style="height:220px;width:auto"') + '</body>')

print("size %dx%d | paths %d | thick %.1f sw %.1f | total %.2fs | svg %.1fKB"
      % (W, H, len(paths), thick, SW, t, os.path.getsize(OUT_SVG) / 1024))
