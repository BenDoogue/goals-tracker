from PIL import Image, ImageDraw

def icon(size, maskable=False, path=None, bg=(31, 111, 92, 255)):
    S = size * 4
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if maskable:
        d.rectangle([0, 0, S, S], fill=bg)
    else:
        d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=bg)
    # progress ring
    pad = S * (0.27 if maskable else 0.2)
    w = int(S * 0.075)
    box = [pad, pad, S - pad, S - pad]
    d.arc(box, 0, 360, fill=(255, 255, 255, 70), width=w)
    d.arc(box, -90, 180, fill=(255, 255, 255, 255), width=w)
    # check mark
    cx, cy = S / 2, S / 2
    u = S * (0.11 if maskable else 0.13)
    pts = [(cx - 1.3 * u, cy + 0.05 * u), (cx - 0.35 * u, cy + 0.95 * u), (cx + 1.4 * u, cy - 0.9 * u)]
    d.line(pts, fill=(255, 255, 255, 255), width=int(S * 0.07), joint="curve")
    for p in (pts[0], pts[-1]):
        r = S * 0.035
        d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=(255, 255, 255, 255))
    im = im.resize((size, size), Image.LANCZOS)
    im.save(path)

icon(192, path="/workspace/goals-tracker/icon-192.png")
icon(512, maskable=True, path="/workspace/goals-tracker/icon-512.png")
icon(180, path="/workspace/goals-tracker/apple-touch-icon.png")
# monochrome badge
S = 96 * 4
b = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(b)
d.line([(S*0.2, S*0.52), (S*0.42, S*0.74), (S*0.82, S*0.28)], fill=(255, 255, 255, 255), width=int(S*0.12), joint="curve")
b.resize((96, 96), Image.LANCZOS).save("/workspace/goals-tracker/badge-96.png")
print("icons ok")
