# -*- coding: utf-8 -*-
"""把「幺然」两个字渲染成白字透明底的位图，供首页 h1 使用。

用的字体是华文行楷（STXINGKA.TTF）：一笔一画的毛笔行楷，是最像手写签名的那个。
逐字绘制并按 advance*GAP 叠回去，否则等宽 advance 会把两个字拉开。
"""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = os.path.join(r"C:\Windows\Fonts", os.environ.get("SIGFONT", "STXINGKA.TTF"))
TEXT = os.environ.get("SIGTEXT", "幺然")
GAP = float(os.environ.get("SIGGAP", "0.60"))      # 字与字的重叠比例
BASE = int(os.environ.get("SIGBASE", "520"))       # 单字像素高度，2x 屏用
OUT = os.path.join(ROOT, "assets", "img", "signature.png")
SRC = os.path.join(ROOT, "content", "brand", "src", "signature.png")

font = ImageFont.truetype(FONT, BASE)
pad = int(BASE * 0.16)
w = int(sum(font.getlength(c) for c in TEXT) * GAP + pad * 2)
h = int(BASE * 1.5)
img = Image.new("L", (w, h), 0)
d = ImageDraw.Draw(img)
x = pad
for ch in TEXT:
    d.text((x, pad * 0.3), ch, font=font, fill=255)
    x += font.getlength(ch) * GAP

box = img.getbbox()
img = img.crop(box)
rgba = Image.new("RGBA", img.size, (255, 255, 255, 0))
rgba.putalpha(img)
for p in (OUT, SRC):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    rgba.save(p)
print("signature.png %dx%d %.1fKB" % (rgba.size[0], rgba.size[1], os.path.getsize(OUT) / 1024))
