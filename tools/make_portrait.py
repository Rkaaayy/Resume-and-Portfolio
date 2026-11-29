# Regenerates cv-website/portrait-data.js from a photo (needs: pip install pillow).
# Usage: python tools/make_portrait.py my-photo.jpg cv-website/portrait-data.js 72 100 [left top right bottom]
# The grid (72x100) should match the crop's aspect ratio. The photo itself is NOT shipped on the site.
#
# Clarity tricks used here: a tighter crop (face fills more of the grid), a soft blur outside an
# elliptical "subject" mask so the busy background doesn't compete with the face, then contrast + sharpening.
import base64, sys
from PIL import Image, ImageOps, ImageEnhance, ImageFilter, ImageDraw

src, out = sys.argv[1], sys.argv[2]
W, H = int(sys.argv[3]), int(sys.argv[4])
im = Image.open(src).convert('RGB')
if len(sys.argv) >= 9:
    im = im.crop(tuple(int(v) for v in sys.argv[5:9]))

# soften the background outside an elliptical subject mask
w, h = im.size
mask = Image.new('L', (w, h), 0)
ImageDraw.Draw(mask).ellipse((w * 0.04, -h * 0.10, w * 0.96, h * 1.06), fill=255)
mask = mask.filter(ImageFilter.GaussianBlur(w * 0.10))
blurred = im.filter(ImageFilter.GaussianBlur(w * 0.018))
im = Image.composite(im, blurred, mask)

im = ImageOps.autocontrast(im, cutoff=1.5)
im = ImageEnhance.Color(im).enhance(1.2)
im = ImageEnhance.Contrast(im).enhance(1.18)
small = im.resize((W, H), Image.LANCZOS)
small = small.filter(ImageFilter.UnsharpMask(radius=1.2, percent=140, threshold=2))

raw = small.tobytes()
b64 = base64.b64encode(raw).decode()
with open(out, 'w', encoding='utf-8') as f:
    f.write('/* Portrait as a tiny colour grid (%dx%d). The site draws it with code characters; no photo file is shipped. */\n' % (W, H))
    f.write('const PORTRAIT = { w: %d, h: %d, rgb: "%s" };\n' % (W, H, b64))
print('grid', W, H, 'file kb', round(len(b64) / 1024, 1), 'orig', Image.open(src).size)
