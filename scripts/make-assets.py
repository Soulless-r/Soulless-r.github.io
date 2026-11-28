import os
from PIL import Image

BASE = r"C:\Users\Administrator\ai_manager_workspace\personal-site\assets\img"
SRC = {
    "glass":   r"C:\Users\Administrator\.dsh\attachments\v1\objects\8b\8b00d93ba059ff20b0ef7d928bb881be6f86b34a4ddc4d739d9f86d1d356592d",
    "flat":    r"C:\Users\Administrator\.dsh\attachments\v1\objects\9a\9ad3ff8c4acdd6d7c6b92d42b34f966e82afab2ba08da9ecdbf98de88091f2e0",
    "reverse": r"C:\Users\Administrator\.dsh\attachments\v1\objects\5d\5d4a78d3ea6260f04f1827d48bb9230bd5a05eae4cab616e97266fea6be356a1",
    "icon":    r"C:\Users\Administrator\.dsh\attachments\v1\objects\80\80a4fa4844167d18d27fdd7d3659091505c6c2483443ad6a7f6cec4a59ef01f7",
}

def bg_color(im):
    w, h = im.size
    m = max(20, int(min(w, h) * 0.035))
    boxes = [(0, 0, m, m), (w - m, 0, w, m), (0, h - m, m, h), (w - m, h - m, w, h)]
    px = []
    for b in boxes:
        px += list(im.crop(b).getdata())
    px.sort(key=lambda p: sum(p[:3]))
    return px[len(px) // 2][:3]

def key_out(im, bg, lo=14, hi=95):
    im = im.convert("RGBA")
    px = im.load()
    w, h = im.size
    br, bgc, bb = bg
    out = Image.new("RGBA", (w, h))
    op = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y][:3]
            d = max(abs(r - br), abs(g - bgc), abs(b - bb))
            a = 0 if d <= lo else (255 if d >= hi else int((d - lo) * 255 / (hi - lo)))
            op[x, y] = (r, g, b, a)
    return out

def bbox_of(alpha, thr=24):
    return alpha.split()[3].point(lambda v: 255 if v > thr else 0).getbbox()

def square_crop(im, box, pad=0.16):
    x0, y0, x1, y1 = box
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    side = max(x1 - x0, y1 - y0) * (1 + pad)
    l, t = int(cx - side / 2), int(cy - side / 2)
    size = int(side)
    l = max(0, min(l, im.width - size))
    t = max(0, min(t, im.height - size))
    l = max(0, l); t = max(0, t)
    return im.crop((l, t, l + size, t + size))

report = []

# 1) Hero visual: variant 1, full frame (its own navy vignette reads as intentional inside a glass frame)
glass = Image.open(SRC["glass"]).convert("RGB")
hero = glass.resize((960, 960), Image.LANCZOS)
hero.save(os.path.join(BASE, "logo-hero.jpg"), quality=88, optimize=True)
report.append(("logo-hero.jpg", hero.size, os.path.getsize(os.path.join(BASE, "logo-hero.jpg"))))

# 2) Reverse / white mark, background keyed to transparency (nav + dark scenes)
rev = Image.open(SRC["reverse"])
bg = bg_color(rev)
mark = key_out(rev, bg)
bb = bbox_of(mark)
mark = square_crop(mark, bb, 0.10).resize((512, 512), Image.LANCZOS)
mark.save(os.path.join(BASE, "logo-mark.png"))
report.append(("logo-mark.png", mark.size, os.path.getsize(os.path.join(BASE, "logo-mark.png")), "bg", bg, "bbox", bb))

# 3) Full reverse frame for the about page / cover
revfull = rev.convert("RGB").resize((960, 960), Image.LANCZOS)
revfull.save(os.path.join(BASE, "logo-reverse.jpg"), quality=88, optimize=True)
report.append(("logo-reverse.jpg", revfull.size, os.path.getsize(os.path.join(BASE, "logo-reverse.jpg"))))

# 4) Favicon from variant 4: tight square, opaque navy tile
ic = Image.open(SRC["icon"])
bg4 = bg_color(ic)
tmp = key_out(ic, bg4)
bb4 = bbox_of(tmp)
fav = square_crop(ic.convert("RGB"), bb4, 0.30)
for s in (512, 180, 32, 16):
    fav.resize((s, s), Image.LANCZOS).save(os.path.join(BASE, "favicon-%d.png" % s))
fav.resize((256, 256), Image.LANCZOS).save(
    os.path.join(BASE, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
report.append(("favicon set", fav.size, "bbox4", bb4))

for row in report:
    print(row)
