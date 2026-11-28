from PIL import Image, ImageDraw, ImageFont
import os

OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "content", "gallery", "航拍"))
os.makedirs(OUT, exist_ok=True)

FONT_CJK = "C:/Windows/Fonts/msyhl.ttc"   # 微软雅黑 Light
FONT_MONO = "C:/Windows/Fonts/consola.ttf"

specs = [
    ("01-dusk-skyline.jpg", 1400, 933, "01", "燕郊 · 傍晚天际线"),
    ("02-clouds.jpg", 933, 1400, "02", "云层之上 · 高度 120m"),
    ("03-river.jpg", 1400, 875, "03", "潮白河 · 低空掠过"),
    ("04-night-city.jpg", 933, 1400, "04", "夜里的城市 · 长曝光"),
    ("05-field.jpg", 1400, 1050, "05", "郊外 · 正午硬光"),
    ("06-horizon.jpg", 1400, 788, "06", "地平线 · 逆光"),
]

TOP = (12, 18, 36)
BOTTOM = (6, 7, 12)

for name, w, h, num, label in specs:
    img = Image.new("RGB", (w, h), BOTTOM)
    px = img.load()
    for y in range(h):
        t = y / (h - 1)
        k = t ** 0.85
        row = (
            int(TOP[0] + (BOTTOM[0] - TOP[0]) * k),
            int(TOP[1] + (BOTTOM[1] - TOP[1]) * k),
            int(TOP[2] + (BOTTOM[2] - TOP[2]) * k),
        )
        for x in range(w):
            px[x, y] = row

    # 细网格：仪器台面，不是渐变海报
    grid = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grid)
    step = 64
    for x in range(0, w, step):
        gd.line([(x, 0), (x, h)], fill=(255, 255, 255, 9), width=1)
    for y in range(0, h, step):
        gd.line([(0, y), (w, y)], fill=(255, 255, 255, 9), width=1)
    img = Image.alpha_composite(img.convert("RGBA"), grid)

    d = ImageDraw.Draw(img)
    # 四角裁切记号
    m, ln = 46, 26
    for cx, cy, dx, dy in ((m, m, 1, 1), (w - m, m, -1, 1), (m, h - m, 1, -1), (w - m, h - m, -1, -1)):
        d.line([(cx, cy), (cx + ln * dx, cy)], fill=(255, 255, 255, 34), width=1)
        d.line([(cx, cy), (cx, cy + ln * dy)], fill=(255, 255, 255, 34), width=1)

    f_num = ImageFont.truetype(FONT_MONO, 26)
    f_cjk = ImageFont.truetype(FONT_CJK, 40)

    x0 = m + 6
    y0 = h - m - 96
    d.rectangle([x0, y0, x0 + 7, y0 + 7], fill=(216, 85, 74, 255))
    d.text((x0 + 22, y0 - 9), num, font=f_num, fill=(243, 245, 249, 110))
    d.text((x0 - 2, y0 + 30), label, font=f_cjk, fill=(243, 245, 249, 190))
    d.text((x0, y0 + 82), "PHOTO PENDING", font=ImageFont.truetype(FONT_MONO, 15), fill=(243, 245, 249, 70))

    img.convert("RGB").save(os.path.join(OUT, name), quality=82, optimize=True, progressive=True)
    print(name, os.path.getsize(os.path.join(OUT, name)) // 1024, "KB")
