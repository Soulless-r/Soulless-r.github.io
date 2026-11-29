
import base64, io, math, os
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = r"C:\Windows\Fonts\STXINGKA.TTF"
SCALE = 3.0
TEXT = "幺然"
GAP = 0.60          # 两字重叠系数：行楷 advance 是等宽的，整串渲染会把两字拉得太开
OUT = os.path.join(ROOT, "assets", "img", "signature.svg")
SRC = os.path.join(ROOT, "content", "brand", "src", "signature.png")

def render():
    base = 84
    font = ImageFont.truetype(FONT, int(base * SCALE))
    adv = font.getlength("幺")
    pad = int(base * SCALE * 0.10)
    w = int(adv * GAP) + int(font.getlength("然")) + pad * 2
    h = int(base * SCALE * 1.34)
    img = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(img)
    x = pad
    for ch in TEXT:
        d.text((x, pad * 0.6), ch, font=font, fill=255)
        x += font.getlength(ch) * GAP
    a = np.array(img)
    ys, xs = np.where(a > 8)
    a = a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    return a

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
            if step == 0:
                c1 = p2 * p4 * p6; c2 = p4 * p6 * p8
            else:
                c1 = p2 * p4 * p8; c2 = p2 * p6 * p8
            m = (I == 1) & (B >= 2) & (B <= 6) & (A == 1) & (c1 == 0) & (c2 == 0)
            if m.any():
                I[m] = 0
                changed = True
    return I.astype(bool)

NB = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]

def trace(skel):
    sk = skel.copy()
    H, W = sk.shape
    ys, xs = np.where(sk)
    pix = set(zip(ys.tolist(), xs.tolist()))
    def nbrs(p):
        return [(p[0] + dy, p[1] + dx) for dy, dx in NB if (p[0] + dy, p[1] + dx) in pix]
    deg = {p: len(nbrs(p)) for p in pix}
    visited = set()
    paths = []
    def walk(start, first=None):
        path = [start]; visited.add(start)
        cur = start
        prev = None
        while True:
            cand = [q for q in nbrs(cur) if q not in visited]
            if not cand:
                break
            if prev is not None and len(cand) > 1:
                dy0 = cur[0] - prev[0]; dx0 = cur[1] - prev[1]
                n0 = math.hypot(dy0, dx0) or 1
                cand.sort(key=lambda q: -( (cur[0]-prev[0])*(q[0]-cur[0]) + (cur[1]-prev[1])*(q[1]-cur[1]) ) / (n0 * (math.hypot(q[0]-cur[0], q[1]-cur[1]) or 1)))
            prev, cur = cur, cand[0]
            path.append(cur); visited.add(cur)
        return path
    starts = [p for p in pix if deg[p] == 1]
    starts.sort(key=lambda p: (p[0], p[1]))
    for s in starts:
        if s not in visited:
            paths.append(walk(s))
    rest = [p for p in pix if p not in visited]
    rest.sort(key=lambda p: (p[0], p[1]))
    for s in rest:
        if s not in visited:
            paths.append(walk(s))
    return [p for p in paths if len(p) >= 5]

def simplify(path, eps=1.6):
    arr = np.array([[p[1], p[0]] for p in path], dtype=np.int32).reshape(-1, 1, 2)
    ap = cv2.approxPolyDP(arr, eps, False).reshape(-1, 2)
    return [(int(y), int(x)) for x, y in ap]

ink = render()
H, W = ink.shape
skel = zhang_suen(ink)
raw = trace(skel)
strokes = [simplify(p) for p in raw]

xs_all = [s[0][1] for s in strokes]
xmid = W / 2
# 把碎笔段串成一支笔走出来的顺序：从最靠左上的一段起笔，之后总是接最近的下一段，
# 距离足够近就连成同一笔（中间留一点抬笔的空，不画连接线）。
def chain(strokeList):
    pool = [list(s) for s in strokeList]
    if not pool:
        return []
    pool.sort(key=lambda s: (s[0][0], s[0][1]))
    first = pool.pop(0)
    chains = [[tuple(pt) for pt in first]]
    cur = chains[0][-1]
    while pool:
        best = None
        for i, s in enumerate(pool):
            for rev in (False, True):
                seq = s[::-1] if rev else s
                d = math.hypot(seq[0][0] - cur[0], seq[0][1] - cur[1])
                if best is None or d < best[0]:
                    best = (d, i, rev, seq)
        d, i, rev, seq = best
        pool.pop(i)
        chains.append([tuple(pt) for pt in seq])
        cur = chains[-1][-1]
    return chains

left = [s for s in strokes if np.mean([p[1] for p in s]) < xmid]
right = [s for s in strokes if np.mean([p[1] for p in s]) >= xmid]
chains = chain(left) + chain(right)
strokes = [list(c) for c in chains]
print("笔段", len(left) + len(right), "-> 画笔", len(chains), "(左", len(chain(left)), "/ 右", len(chain(right)), ")")

# 墨迹粗细
ink_u8 = (ink > 0).astype(np.uint8)
dist = cv2.distanceTransform(ink_u8, cv2.DIST_L2, 5)
thick = float(np.percentile(dist[ink_u8 > 0], 88)) * 2.0
maskw = max(5.0, thick * 1.0)
draww = max(4.0, thick * 0.82)

canvas = np.zeros((H, W), np.uint8)
pts = [[np.array([[x, y] for y, x in s], dtype=np.int32)] for s in strokes]
for pl in pts:
    cv2.polylines(canvas, pl, False, 255, int(round(maskw)), cv2.LINE_AA)
covered = float((canvas > 0)[ink_u8 > 0].mean()) * 100

# 逐笔揭开的速度是否均匀：按笔画顺序取前缀，看墨迹被覆盖的比例
def prefix_cover(k):
    c = np.zeros((H, W), np.uint8)
    for pl in pts[:k]:
        cv2.polylines(c, pl, False, 255, int(round(maskw)), cv2.LINE_AA)
    return float((c > 0)[ink_u8 > 0].mean()) * 100
prog = [round(prefix_cover(max(1, int(len(pts) * f))), 1) for f in (0.25, 0.5, 0.75)]

lengths = [sum(math.hypot(s[i + 1][0] - s[i][0], s[i + 1][1] - s[i][1]) for i in range(len(s) - 1)) for s in strokes]
total_len = sum(lengths)
speed = 1.0
durs = [max(0.045, l / total_len * 1.55) for l in lengths]
t = 0.0
delays = []
for d in durs:
    delays.append(t); t += d * 0.94
end_t = t + 0.06

def path_d(s):
    d = "M %d %d" % (s[0][1], s[0][0])
    for i in range(1, len(s)):
        d += " L %d %d" % (s[i][1], s[i][0])
    return d

# 白字 + 透明底（灰度图在 SVG 里是不透明的，会带出一块黑底）
rgba = np.zeros((H, W, 4), dtype=np.uint8)
rgba[..., 0:3] = 255
rgba[..., 3] = ink
glyph = Image.fromarray(rgba, "RGBA")

buf = io.BytesIO()
glyph.save(buf, format="PNG", optimize=True)
b64 = base64.b64encode(buf.getvalue()).decode()
glyph.save(SRC)

parts = []
for i, s in enumerate(strokes):
    parts.append('    <path class="sig-ink" pathLength="1" d="%s" style="--d:%.3fs;--t:%.3fs"/>' % (path_d(s), durs[i], delays[i]))

svg = """<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 %d %d" width="%d" height="%d" role="img" aria-label="幺然">
  <style>
    .sig-ink{stroke-dasharray:1;stroke-dashoffset:1;animation:sigDraw var(--d,0.2s) linear var(--t,0s) forwards}
    @keyframes sigDraw{to{stroke-dashoffset:0}}
    .sig-solid{opacity:0;animation:sigSolidIn .3s linear %.3fs forwards}
    @keyframes sigSolidIn{to{opacity:1}}
    @media (prefers-reduced-motion: reduce){
      .sig-ink{animation:none;stroke-dashoffset:0}
      .sig-solid{opacity:1;animation:none}
    }
  </style>
  <g fill="none" stroke="#fff" stroke-width="%.1f" stroke-linecap="round" stroke-linejoin="round">
%s
  </g>
  <image class="sig-solid" x="0" y="0" width="%d" height="%d" href="data:image/png;base64,__B64__"/>
</svg>
""" % (W, H, W, H, end_t, draww, "\n".join(parts), W, H)
svg = svg.replace("__B64__", b64)

with open(OUT, "w", encoding="utf-8") as f:
    f.write(svg)

print("size", W, "x", H, "| strokes", len(strokes), "(左", len(left), "/ 右", len(right), ")")
print("mask width %.1f px | ink thickness %.1f | coverage %.1f%% | 25/50/75%% -> %s" % (maskw, thick, covered, prog))
print("total %.2fs, end %.2fs | svg %.1f KB" % (total_len, end_t, len(svg.encode()) / 1024))
print("stroke lens:", [round(l, 1) for l in lengths])
