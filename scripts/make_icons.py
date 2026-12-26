#!/usr/bin/env python3
"""Génère les icônes PWA d'ARVEXA (thème sombre #0A0A0A / or #B8860B)."""
from PIL import Image, ImageDraw, ImageFont

GOLD = (184, 134, 11)
GOLD_LIGHT = (222, 178, 78)
DARK = (10, 10, 10)
DARK_2 = (26, 26, 24)

SERIF_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
    "/usr/share/fonts/truetype/chinese/NotoSerifSC-Bold.ttf",
]

def find_font():
    for p in SERIF_CANDIDATES:
        try:
            ImageFont.truetype(p, 100)
            return p
        except Exception:
            continue
    return None

def draw_icon(size: int, maskable: bool = False) -> Image.Image:
    img = Image.new("RGB", (size, size), DARK)
    d = ImageDraw.Draw(img)

    # Fond : halo central très sombre
    cx = cy = size // 2
    for r in range(size * 2, 0, -4):
        t = min(1.0, r / (size * 1.6))
        c = tuple(int(DARK[i] * (1 - t) + DARK_2[i] * t) for i in range(3))
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=c)

    # Marge : 10% — 22% pour maskable (zone sûre Android)
    pad = int(size * (0.22 if maskable else 0.10))

    # Double anneau or
    ring_outer = size // 2 - pad
    for w, col in ((max(2, size // 128), GOLD_LIGHT), (max(2, size // 170), GOLD)):
        d.ellipse([cx - ring_outer, cy - ring_outer, cx + ring_outer, cy + ring_outer],
                  outline=col, width=w)
        ring_outer -= size // 26

    # Lettre A
    fp = find_font()
    letter = "A"
    target_h = int(size * (0.40 if maskable else 0.52))
    if fp:
        fsize = target_h
        font = ImageFont.truetype(fp, fsize)
        bbox = d.textbbox((0, 0), letter, font=font)
        while bbox[3] - bbox[1] > target_h and fsize > 10:
            fsize -= 4
            font = ImageFont.truetype(fp, fsize)
            bbox = d.textbbox((0, 0), letter, font=font)
        w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
        d.text((cx - w / 2 - bbox[0], cy - h / 2 - bbox[1] - size * 0.01),
               letter, font=font, fill=GOLD_LIGHT)
    else:
        d.text((cx, cy), letter, fill=GOLD_LIGHT, anchor="mm")

    # Filet horizontal sous la lettre
    line_y = cy + target_h // 2 + int(size * 0.06)
    half = int(size * (0.13 if maskable else 0.18))
    d.line([cx - half, line_y, cx + half, line_y], fill=GOLD, width=max(2, size // 128))
    return img

for path, size, maskable in [
    ("icon.png", 512, False),
    ("icon-192.png", 192, False),
    ("icon-maskable.png", 512, True),
    ("badge-icon.png", 72, False),
    ("apple-touch-icon.png", 180, False),
]:
    draw_icon(size, maskable).save(path, "PNG", optimize=True)
    print("OK", path, size)

draw_icon(64, False).save("favicon.png", "PNG", optimize=True)
print("OK favicon.png 64")
