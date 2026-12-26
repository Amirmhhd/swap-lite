#!/usr/bin/env python3
"""Generate SwapLite PNG/ICO icons (binary assets are generated, not committed).

Usage: python3 tools/make_icons.py
Requires: Pillow  (pip install pillow)
"""
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEAL = (45, 212, 191)
ORANGE = (251, 146, 60)
DARK = (11, 18, 32)


def make(size):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    # diagonal gradient
    grad = Image.new("RGB", (size, size))
    px = grad.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / max(1, (2 * size - 2))
            px[x, y] = tuple(int(TEAL[i] + (ORANGE[i] - TEAL[i]) * t) for i in range(3))
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, size - 1, size - 1], radius=int(size * 0.23), fill=255)
    img.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(img)
    s = size / 64.0
    w = max(2, int(5 * s))
    # two swap arrows
    d.line([(17 * s, 24 * s), (42 * s, 24 * s)], fill=DARK, width=w)
    d.line([(34.5 * s, 16.5 * s), (42 * s, 24 * s), (34.5 * s, 31.5 * s)],
           fill=DARK, width=w, joint="curve")
    d.line([(47 * s, 42 * s), (22 * s, 42 * s)], fill=DARK, width=w)
    d.line([(29.5 * s, 34.5 * s), (22 * s, 42 * s), (29.5 * s, 49.5 * s)],
           fill=DARK, width=w, joint="curve")
    return img


def save(img, *parts):
    path = os.path.join(ROOT, *parts)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path)
    print("wrote", os.path.relpath(path, ROOT))


def main():
    master = make(1024)
    for size in (192, 512):
        save(master.resize((size, size), Image.LANCZOS),
             "app", "icons", f"icon-{size}.png")
    for size, name in [(32, "32x32.png"), (128, "128x128.png"),
                       (256, "128x128@2x.png"), (512, "icon.png")]:
        save(master.resize((size, size), Image.LANCZOS),
             "src-tauri", "icons", name)
    ico_path = os.path.join(ROOT, "src-tauri", "icons", "icon.ico")
    master.resize((256, 256), Image.LANCZOS).save(
        ico_path, format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print("wrote", os.path.relpath(ico_path, ROOT))


if __name__ == "__main__":
    main()
