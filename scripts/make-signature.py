
import json, math, os
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = r"C:\Windows\Fonts\STXINGKA.TTF"
SCALE = 3.0
TEXT = "幺然"
GAP = 0.60          # 两字重叠系数：行楷 advance 是等宽的，整串渲染会把两字拉得太开
OUT = os.path.join(ROOT, "assets", "img", "signature.png")
PATH_JS = os.path.join(ROOT, "assets", "js", "signature-path.js")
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

# 一支笔走完全程：就近接笔，两字连成一条不断开的运笔线
# 笔顺按「自上而下、自左而右」排，比纯粹就近接笔更像人在写字：
# 就近接笔会让右下角的笔画先冒出来，看着像碎屑。
def chain(strokeList):
    if not strokeList:
        return []
    pool = sorted([list(s) for s in strokeList],
                  key=lambda s: (min(pt[0] for pt in s) // 26, min(pt[1] for pt in s)))
    chains = [[tuple(pt) for pt in pool[0]]]
    cur = chains[0][-1]
    for s in pool[1:]:
        fwd = [tuple(pt) for pt in s]
        rev = fwd[::-1]
        df = math.hypot(fwd[0][0] - cur[0], fwd[0][1] - cur[1])
        dr = math.hypot(rev[0][0] - cur[0], rev[0][1] - cur[1])
        pick = rev if dr < df else fwd
        chains.append(list(pick))
        cur = pick[-1]
    return chains

ink_u8 = (ink > 0).astype(np.uint8)
dist = cv2.distanceTransform(ink_u8, cv2.DIST_L2, 5)
thick = float(np.percentile(dist[ink_u8 > 0], 88)) * 2.0
r0 = thick * 0.64          # 笔刷半径，直径略大于墨迹，保证笔画不裂
r_lift = r0 * 0.40         # 抬笔过渡更细，看起来像笔尖擦过

xmid = W / 2
left = [s for s in strokes if np.mean([p[1] for p in s]) < xmid]
right = [s for s in strokes if np.mean([p[1] for p in s]) >= xmid]
chains = chain(left) + chain(right)

# 每个采样点用局部墨宽决定笔刷大小：细画的地方笔尖细，就不会把旁边那笔提前带出来
def local_r(x, y):
    xi = int(round(x)); yi = int(round(y))
    xi = min(max(xi, 0), W - 1); yi = min(max(yi, 0), H - 1)
    patch = dist[max(0, yi - 1):yi + 2, max(0, xi - 1):xi + 2]
    half = float(patch.max()) if patch.size else 0.0
    return max(6.0, half * 1.32 + 1.6)

def resample(a, b, step=3.0):
    d = math.hypot(b[0] - a[0], b[1] - a[1])
    n = max(1, int(d / step))
    return [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(1, n + 1)]

pts = []
prev_end = None
stroke_no = 0
for ch in chains:
    seq = [(q[1], q[0]) for q in ch]
    if prev_end is not None:
        for q in resample(prev_end, seq[0], 3.0):
            pts.append([round(q[0], 1), round(q[1], 1), round(r_lift, 2), stroke_no])
    seg = [0.0]
    for i in range(1, len(seq)):
        seg.append(seg[-1] + math.hypot(seq[i][0] - seq[i - 1][0], seq[i][1] - seq[i - 1][1]))
    L = seg[-1] or 1.0
    for i in range(1, len(seq)):
        for q in resample(seq[i - 1], seq[i], 3.0):
            s = seg[i - 1] + math.hypot(q[0] - seq[i - 1][0], q[1] - seq[i - 1][1])
            rloc = local_r(q[0], q[1])
            pts.append([round(q[0], 1), round(q[1], 1), round(rloc, 2), stroke_no])
    pts.append([round(seq[-1][0], 1), round(seq[-1][1], 1), round(local_r(seq[-1][0], seq[-1][1]), 2), stroke_no])
    prev_end = seq[-1]
    stroke_no += 1

cov = np.zeros((H, W), np.uint8)
for x, y, r, _s in pts:
    cv2.circle(cov, (int(round(x)), int(round(y))), int(round(r * 1.12)), 255, -1)
covered = float((cov > 0)[ink_u8 > 0].mean()) * 100

# 白字 + 透明底，浏览器里当画布贴图
rgba = np.zeros((H, W, 4), dtype=np.uint8)
rgba[..., 0:3] = 255
rgba[..., 3] = ink
glyph = Image.fromarray(rgba, "RGBA")
glyph.save(SRC)
glyph.save(OUT)

data = {"w": W, "h": H, "dur": 2.05, "pts": pts}
with open(PATH_JS, "w", encoding="utf-8") as f:
    f.write("window.SIG_PATH=" + json.dumps(data, separators=(",", ":"), ensure_ascii=False) + ";\n")

print("size %dx%d | 笔段 %d -> 画笔 %d | 采样点 %d | 刷半径 %.1f | 覆盖率 %.1f%%" % (
    W, H, len(strokes), len(chains), len(pts), r0, covered))
print("路径长度约 %.0f px | js %.1f KB" % (
    sum(math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) for i in range(1, len(pts))),
    os.path.getsize(PATH_JS) / 1024))