# -*- coding: utf-8 -*-
"""把「幺然」压成一条条单线条笔迹（不是轮廓线），输出逐笔描出的 SVG。

字体方正舒体（FZSTK）：细笔连笔，骨架基本就是一支笔的走向。
流程：渲染 -> 轻微平滑 -> Zhang-Suen 细化 -> 剪短毛刺 -> 从端点走线 -> 滑动平均+Chaikin -> 三次贝塞尔。
"""
import math, os
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = os.path.join(r"C:\Windows\Fonts", os.environ.get("SIGFONT", "simkai.ttf"))
SCALE = 6.0
TEXT = "幺然"
GAP = float(os.environ.get("SIGGAP", "0.82"))
OUT_SVG = os.path.join(ROOT, "assets", "img", "signature-line.svg")
SRC_PNG = os.path.join(ROOT, "content", "brand", "src", "signature.png")
PREVIEW = os.path.join(ROOT, "shots", os.environ.get("SIGOUT", "_sig-preview.html"))

TOTAL = float(os.environ.get("SIGTOTAL", "2.3"))
MIN_D = 0.12
PRUNE = float(os.environ.get("SIGPRUNE", "0.45"))  # 毛刺长度阈值（× 墨宽）
MIN_LEN = 0.018     # 短于此比例的笔画直接丢掉（× 字高）


def render():
    base = int(os.environ.get("SIGBASE", "132"))
    font = ImageFont.truetype(FONT, int(base * SCALE))
    pad = int(base * SCALE * 0.10)
    w = int(font.getlength("幺") + font.getlength("然") * GAP) + pad * 2
    h = int(base * SCALE * 1.34)
    img = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(img)
    x = pad
    for ch in TEXT:
        d.text((x, pad * 0.5), ch, font=font, fill=255)
        x += font.getlength(ch) * GAP
    a = np.array(img).astype(np.float32)
    a = cv2.GaussianBlur(a, (0, 0), SCALE * 0.3)
    a = (a > 100).astype(np.uint8) * 255
    ys, xs = np.where(a > 8)
    return a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def zhang_suen(img):
    I = (img > 0).astype(np.uint8)
    changed = True
    while changed:
        changed = False
        for step in (0, 1):
            P = np.pad(I, 1)
            p2 = P[0:-2, 1:-1]; p3 = P[0:-2, 2:]; p4 = P[1:-1, 2:]
            p5 = P[2:, 2:];     p6 = P[2:, 1:-1]; p7 = P[2:, 0:-2]
            p8 = P[1:-1, 0:-2]; p9 = P[0:-2, 0:-2]
            B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9
            seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2]
            A = sum(((seq[i] == 0) & (seq[i + 1] == 1)).astype(np.uint8) for i in range(8))
            c1 = p2 * p4 * (p6 if step == 0 else p8)
            c2 = (p4 if step == 0 else p2) * p6 * p8
            m = (I == 1) & (B >= 2) & (B <= 6) & (A == 1) & (c1 == 0) & (c2 == 0)
            if m.any():
                I[m] = 0
                changed = True
    return I.astype(bool)


NB = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def nbrs_of(skel):
    pix = set(zip(*np.where(skel)))
    return pix, {p: [(p[0] + dy, p[1] + dx) for dy, dx in NB if (p[0] + dy, p[1] + dx) in pix] for p in pix}


def prune(skel, min_len, rounds=6):
    sk = skel.copy()
    for _ in range(rounds):
        pix, nbr = nbrs_of(sk)
        removed = 0
        for leaf in [p for p in pix if len(nbr[p]) == 1]:
            if leaf not in pix:
                continue
            path, prev, cur = [leaf], None, leaf
            while True:
                cand = [q for q in nbr.get(cur, []) if q != prev and q in pix]
                if len(cand) != 1:
                    break
                prev, cur = cur, cand[0]
                path.append(cur)
                if len(nbr.get(cur, [])) >= 3 or len(path) > min_len:
                    break
            short = len(path) <= min_len
            ends_at_junction = len(nbr.get(cur, [])) >= 3
            if short and (ends_at_junction or len(path) <= 2):
                for p in path[:-1]:
                    sk[p] = False
                    removed += 1
        if not removed:
            break
    return sk


def trace(skel, min_px):
    pix, nbr = nbrs_of(skel)
    deg = {p: len(nbr[p]) for p in pix}
    visited, paths = set(), []

    def walk(start):
        path = [start]; visited.add(start)
        cur, prev = start, None
        while True:
            cand = [q for q in nbr[cur] if q not in visited]
            if not cand:
                break
            if prev is not None and len(cand) > 1:
                n0 = math.hypot(cur[0] - prev[0], cur[1] - prev[1]) or 1
                cand.sort(key=lambda q: -((cur[0] - prev[0]) * (q[0] - cur[0]) + (cur[1] - prev[1]) * (q[1] - cur[1]))
                          / (n0 * (math.hypot(q[0] - cur[0], q[1] - cur[1]) or 1)))
            prev, cur = cur, cand[0]
            path.append(cur); visited.add(cur)
        return path

    for s in sorted([p for p in pix if deg[p] == 1], key=lambda p: (p[0], p[1])):
        if s not in visited:
            paths.append(walk(s))
    for s in sorted([p for p in pix if p not in visited], key=lambda p: (p[0], p[1])):
        if s not in visited:
            paths.append(walk(s))
    return [p for p in paths if len(p) >= min_px]


def smooth_pts(pts, win=9, times=2):
    for _ in range(times):
        if len(pts) < win:
            break
        arr = np.array(pts, dtype=np.float32)
        h = win // 2
        pad = np.pad(arr, ((h, h), (0, 0)), mode="edge")
        pts = [tuple(pad[i:i + win].mean(axis=0)) for i in range(len(arr))]
    return pts


def chaikin(pts, it=2):
    for _ in range(it):
        out = [pts[0]]
        for i in range(len(pts) - 1):
            p, q = pts[i], pts[i + 1]
            out.append((p[0] * .75 + q[0] * .25, p[1] * .75 + q[1] * .25))
            out.append((p[0] * .25 + q[0] * .75, p[1] * .25 + q[1] * .75))
        out.append(pts[-1])
        pts = out
    return pts


def bezier_d(pts, eps):
    arr = np.array(pts, dtype=np.float32).reshape(-1, 1, 2)
    ap = cv2.approxPolyDP(arr, eps, False).reshape(-1, 2)
    p = [(float(x), float(y)) for x, y in ap]
    if len(p) < 2:
        return ""
    if len(p) == 2:
        return "M%.1f %.1f L%.1f %.1f" % (p[0][0], p[0][1], p[1][0], p[1][1])
    d = "M%.1f %.1f" % p[0]
    for i in range(len(p) - 1):
        p0 = p[i - 1] if i > 0 else p[i]
        p1, p2 = p[i], p[i + 1]
        p3 = p[i + 2] if i + 2 < len(p) else p2
        c1 = (p1[0] + (p2[0] - p0[0]) / 6.0, p1[1] + (p2[1] - p0[1]) / 6.0)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6.0, p2[1] - (p3[1] - p1[1]) / 6.0)
        d += " C%.1f %.1f %.1f %.1f %.1f %.1f" % (c1[0], c1[1], c2[0], c2[1], p2[0], p2[1])
    return d


ink = render()
H, W = ink.shape
ink_u8 = (ink > 0).astype(np.uint8)
dist = cv2.distanceTransform(ink_u8, cv2.DIST_L2, 5)
thick = float(np.percentile(dist[ink_u8 > 0], 88)) * 2.0

skel = prune(zhang_suen(ink), int(thick * PRUNE))
SHEAR = float(os.environ.get("SIGSHEAR", "0"))
strokes = [[(float(p[1]) + SHEAR * (H * 0.94 - float(p[0])), float(p[0])) for p in s] for s in trace(skel, 4)]

xmid = W / 2.0
def sort_key(s):
    xs = [p[0] for p in s]; ys = [p[1] for p in s]
    return (0 if sum(xs) / len(xs) < xmid else 1, min(ys) // int(thick * 1.1), min(xs))
strokes.sort(key=sort_key)

ordered, prev_end = [], None
for s in strokes:
    pts = list(s)
    if prev_end is not None:
        df = math.hypot(pts[0][0] - prev_end[0], pts[0][1] - prev_end[1])
        dr = math.hypot(pts[-1][0] - prev_end[0], pts[-1][1] - prev_end[1])
        if dr < df:
            pts.reverse()
    ordered.append(pts)
    prev_end = pts[-1]

EXT = thick * float(os.environ.get("SIGEXT", "0"))


def extend(pts, d):
    if len(pts) < 3 or d <= 0:
        return pts
    def go(a, b):
        L = math.hypot(b[0] - a[0], b[1] - a[1]) or 1.0
        return (b[0] + (b[0] - a[0]) / L * d, b[1] + (b[1] - a[1]) / L * d)
    return [go(pts[2], pts[0])] + list(pts) + [go(pts[-3], pts[-1])]


smooth = [chaikin(extend(smooth_pts(p, 13, 3), EXT), 3) for p in ordered]
lens = [sum(math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) for i in range(1, len(p))) for p in smooth]
keep = [(p, L) for p, L in zip(smooth, lens) if L >= H * MIN_LEN]
total_len = sum(L for _p, L in keep) or 1.0
SW = round(H * float(os.environ.get("SIGSW", "0.050")), 1)

LINK_MAX = float(os.environ.get("SIGLINK", "0"))   # 0 = 不提笔连线；>0 时小于该距离（× 字高）的笔画用细线连起来
LINK_W = float(os.environ.get("SIGLINKW", "0.55"))  # 连线的线宽（× 主线宽）

items = []  # (kind, d, length)
for i, (pts, L) in enumerate(keep):
    d = bezier_d(pts, eps=thick * 0.020)
    if not d:
        continue
    if items and LINK_MAX > 0:
        p_end = keep[i - 1][0][-1]
        p_beg = pts[0]
        gap = math.hypot(p_beg[0] - p_end[0], p_beg[1] - p_end[1])
        if 0 < gap <= H * LINK_MAX:
            mx, my = (p_end[0] + p_beg[0]) / 2.0, (p_end[1] + p_beg[1]) / 2.0
            nx, ny = -(p_beg[1] - p_end[1]) / gap, (p_beg[0] - p_end[0]) / gap
            bump = gap * 0.22
            if ny < 0:
                nx, ny = -nx, -ny
            link = [(p_end[0], p_end[1]), (mx + nx * bump, my + ny * bump), (p_beg[0], p_beg[1])]
            ld = bezier_d(chaikin(link, 2), eps=thick * 0.02)
            if ld:
                items.append(("link", ld, gap * 1.12))
    items.append(("ink", d, L))

item_total = sum(max(L, H * 0.03) for _k, _d, L in items) or 1.0
scale = TOTAL / item_total
drawn, t = [], 0.0
for kind, d, L in items:
    dur = max(0.05 if kind == "link" else MIN_D, TOTAL * (max(L, H * 0.03) / item_total))
    drawn.append((kind, d, dur, t))
    t += dur * 0.92

svg = ('<svg class="sig-svg" viewBox="0 0 %d %d" width="%d" height="%d" aria-hidden="true" focusable="false">'
       % (W, H, W, H))
svg += ('<g class="sig-link" fill="none" stroke="currentColor" stroke-width="%s" stroke-linecap="round">' % round(SW * LINK_W, 1))
for kind, d, dur, delay in drawn:
    if kind == "link":
        svg += '<path class="sig-line" pathLength="1" d="%s" style="--d:%.2fs;--t:%.2fs"/>' % (d, dur, delay)
svg += "</g>"
svg += ('<g class="sig-ink" fill="none" stroke="currentColor" stroke-width="%s" stroke-linecap="round" stroke-linejoin="round">' % SW)
for kind, d, dur, delay in drawn:
    if kind == "ink":
        svg += '<path class="sig-line" pathLength="1" d="%s" style="--d:%.2fs;--t:%.2fs"/>' % (d, dur, delay)
svg += "</g></svg>\n"
paths = [x for x in drawn]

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

cov = np.zeros((H, W), np.uint8)
for pts in smooth:
    for x, y in pts:
        cv2.circle(cov, (int(round(x)), int(round(y))), max(2, int(round(thick * 0.5))), 255, -1)
covered = float((cov > 0)[ink_u8 > 0].mean()) * 100

print("size %dx%d | paths %d | thick %.1f sw %.1f | total %.2fs | cover %.1f%% | svg %.1fKB"
      % (W, H, len(paths), thick, SW, t, covered, os.path.getsize(OUT_SVG) / 1024))
