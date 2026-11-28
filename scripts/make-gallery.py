from PIL import Image, ImageFilter
import math, os

OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "content", "gallery"))
os.makedirs(OUT, exist_ok=True)

specs = [
    ("01-dusk-skyline.jpg", 1600, 1067, (232, 96, 74), (14, 22, 52)),
    ("02-clouds.jpg", 1067, 1600, (86, 104, 255), (8, 14, 40)),
    ("03-river.jpg", 1600, 1000, (46, 148, 168), (6, 16, 34)),
    ("04-night-city.jpg", 1067, 1600, (232, 120, 90), (5, 8, 24)),
    ("05-field.jpg", 1600, 1200, (120, 160, 120), (10, 24, 30)),
    ("06-horizon.jpg", 1600, 900, (140, 120, 255), (6, 10, 30)),
]

for name, w, h, warm, base in specs:
    img = Image.new("RGB", (w, h), base)
    px = img.load()
    for y in range(h):
        t = y / (h - 1)
        for x in range(0, w, 2):
            v = 0.5 + 0.5 * math.sin((x / w) * 3.1 + t * 2.2)
            k = (t ** 1.6) * (0.55 + 0.45 * v)
            r = base[0] + (warm[0] - base[0]) * k
            g = base[1] + (warm[1] - base[1]) * k
            b = base[2] + (warm[2] - base[2]) * k
            px[x, y] = (int(r), int(g), int(b))
            px[min(x + 1, w - 1), y] = (int(r), int(g), int(b))
    img = img.filter(ImageFilter.GaussianBlur(5))
    img.save(os.path.join(OUT, name), quality=88, optimize=True)

print("regenerated", len(specs))
