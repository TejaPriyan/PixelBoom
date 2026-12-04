#!/usr/bin/env python3
"""Generate small, original test images (no third-party photos) for unit and browser tests.

Run:  python3 scripts/make-fixtures.py
Writes to tests/fixtures/.
"""
import math, os, random, struct
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), '..', 'tests', 'fixtures')
os.makedirs(OUT, exist_ok=True)


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def scene(w=1200, h=800, seed=3):
    """A synthetic 'photo': sky gradient, sun, hills, a simple figure, light noise."""
    rnd = random.Random(seed)
    img = Image.new('RGB', (w, h))
    px = img.load()
    for y in range(h):
        c = lerp((70, 130, 215), (250, 205, 160), (y / h) ** 1.4)
        for x in range(w):
            px[x, y] = c
    d = ImageDraw.Draw(img, 'RGBA')
    # sun with soft halo
    for r, a in ((190, 18), (140, 30), (95, 60), (62, 255)):
        d.ellipse((w * 0.74 - r, h * 0.26 - r, w * 0.74 + r, h * 0.26 + r), fill=(255, 236, 170, a))
    # hills
    for base, col in ((0.62, (64, 120, 92)), (0.72, (40, 96, 70)), (0.84, (24, 70, 52))):
        pts = [(0, h)]
        for x in range(0, w + 20, 20):
            pts.append((x, h * base + 40 * math.sin(x / 140.0 + base * 9) + 22 * math.sin(x / 57.0)))
        pts.append((w, h))
        d.polygon(pts, fill=col + (255,))
    # figure (sharp-edged subject for cut-out tests)
    cx, cy = int(w * 0.34), int(h * 0.58)
    d.ellipse((cx - 46, cy - 150, cx + 46, cy - 58), fill=(238, 190, 150, 255))          # head
    d.rectangle((cx - 66, cy - 60, cx + 66, cy + 150), fill=(196, 52, 70, 255))            # torso
    d.rectangle((cx - 60, cy + 150, cx - 8, cy + 300), fill=(40, 52, 100, 255))            # leg L
    d.rectangle((cx + 8, cy + 150, cx + 60, cy + 300), fill=(40, 52, 100, 255))            # leg R
    d.rectangle((cx - 110, cy - 50, cx - 66, cy + 100), fill=(196, 52, 70, 255))           # arm L
    d.rectangle((cx + 66, cy - 50, cx + 110, cy + 100), fill=(196, 52, 70, 255))           # arm R
    d.ellipse((cx - 18, cy - 112, cx - 6, cy - 100), fill=(40, 30, 30, 255))
    d.ellipse((cx + 6, cy - 112, cx + 18, cy - 100), fill=(40, 30, 30, 255))
    # light noise
    noise = Image.effect_noise((w, h), 14).convert('RGB')
    img = Image.blend(img, noise, 0.04)
    return img.filter(ImageFilter.GaussianBlur(0.6))


photo = scene()
photo.save(os.path.join(OUT, 'scene.png'))
photo.save(os.path.join(OUT, 'scene.jpg'), quality=90, dpi=(72, 72))
photo.save(os.path.join(OUT, 'scene.webp'), quality=88)

# JPEG with EXIF: camera tags + GPS position + a non-trivial orientation
exif = Image.Exif()
exif[0x010F] = 'FixtureCam'
exif[0x0110] = 'FX-1'
exif[0x0112] = 1
gps = exif.get_ifd(0x8825)
gps[1] = 'N'
gps[2] = (12.0, 58.0, 30.0)
gps[3] = 'E'
gps[4] = (77.0, 35.0, 12.0)
photo.save(os.path.join(OUT, 'scene-gps.jpg'), quality=90, exif=exif)

# Same pixels, rotated by orientation tag 6 (browser should show it rotated 90deg clockwise)
exif6 = Image.Exif()
exif6[0x0112] = 6
photo.resize((600, 400)).save(os.path.join(OUT, 'scene-orient6.jpg'), quality=88, exif=exif6)

# Small transparent PNG (RGBA) and a low-resolution image for upscale tests
rgba = Image.new('RGBA', (160, 120), (0, 0, 0, 0))
ImageDraw.Draw(rgba).ellipse((20, 10, 140, 110), fill=(255, 120, 40, 255))
rgba.save(os.path.join(OUT, 'blob-alpha.png'))
photo.resize((320, 213), Image.LANCZOS).save(os.path.join(OUT, 'scene-small.jpg'), quality=88)

# Tiny images of other formats for sniffing tests
tiny = Image.new('RGB', (13, 7), (200, 40, 40))
tiny.save(os.path.join(OUT, 'tiny.gif'))
tiny.save(os.path.join(OUT, 'tiny.bmp'))
tiny.save(os.path.join(OUT, 'tiny.png'))
tiny.save(os.path.join(OUT, 'tiny.webp'), lossless=True)
tiny.save(os.path.join(OUT, 'tiny-lossy.webp'), quality=70)

# Not an image, but with an image extension
with open(os.path.join(OUT, 'not-an-image.png'), 'wb') as f:
    f.write(b'<html><script>alert(1)</script></html>')
# Image header claiming absurd dimensions (decompression bomb check): 60000 x 60000 PNG header only
sig = b'\x89PNG\r\n\x1a\n'
ihdr = struct.pack('>IIBBBBB', 60000, 60000, 8, 2, 0, 0, 0)
import zlib
def chunk(t, data):
    return struct.pack('>I', len(data)) + t + data + struct.pack('>I', zlib.crc32(t + data) & 0xffffffff)
with open(os.path.join(OUT, 'bomb.png'), 'wb') as f:
    f.write(sig + chunk(b'IHDR', ihdr) + chunk(b'IEND', b''))

print('fixtures written to', os.path.abspath(OUT))
for n in sorted(os.listdir(OUT)):
    print(f'  {n:22s} {os.path.getsize(os.path.join(OUT, n)):>8d} bytes')
