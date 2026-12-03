"""HMarkdown icon generator.

Hassan's hand-drawn sketch -> a calligraphic "hmd" written as one continuous
broad-nib pen stroke (thick/thin from the pen angle), extruded in gold 3D, on a
navy tile with faint optimisation level sets and TeX math symbols (Latin Modern
Math glyph outlines) placed where they are in the sketch.

usage: python make_icon.py out.svg [simple]
  simple = no symbols / contours, larger letters (for 16-48 px icon sizes)
"""
import math
import sys

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

SIMPLE = len(sys.argv) > 2 and sys.argv[2] == "simple"
MATH_FONT = "/usr/share/texmf/fonts/opentype/public/lm-math/latinmodern-math.otf"

# --------------------------------------------------------------------------
# 1. The pen path (design units, y down), traced from the sketch.
# Each stroke: list of cubic segments (p0, c1, c2, p3); consecutive segments share ends.
# --------------------------------------------------------------------------

def chain(start, *segs):
    out, p = [], start
    for c1, c2, p3 in segs:
        out.append((p, c1, c2, p3))
        p = p3
    return out

MAIN = chain(
    (112, 112),
    ((134, 86), (176, 80), (204, 100)),         # small curl at the top of h
    ((238, 132), (262, 250), (282, 382)),       # long sweeping ascender of h
    ((300, 300), (350, 252), (404, 254)),       # h shoulder
    ((462, 258), (474, 326), (482, 392)),       # h leg
    ((488, 330), (502, 288), (532, 286)),       # m first arch
    ((566, 284), (574, 334), (578, 388)),
    ((584, 324), (604, 284), (636, 284)),       # m second arch
    ((672, 284), (676, 348), (684, 404)),
    ((694, 474), (764, 506), (834, 486)),       # swash under the d
    ((888, 470), (908, 430), (914, 378)),
    ((922, 296), (928, 176), (904, 86)),        # d stem rising
    ((898, 66), (888, 58), (876, 60)),          # small flick at the top
)
BOWL = chain(
    (912, 312),
    ((870, 274), (806, 292), (806, 348)),       # bowl of d
    ((806, 404), (872, 418), (912, 372)),
)
HAIRLINE = chain(
    (40, 262),
    ((100, 226), (180, 210), (252, 228)),       # thin entry stroke through the h
)

NIB_ANGLE = math.radians(38)
W_MAX, W_MIN = 36.0, 6.5


def bez(seg, t):
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = seg
    u = 1 - t
    x = u**3 * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t**3 * x3
    y = u**3 * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t**3 * y3
    dx = 3 * u * u * (x1 - x0) + 6 * u * t * (x2 - x1) + 3 * t * t * (x3 - x2)
    dy = 3 * u * u * (y1 - y0) + 6 * u * t * (y2 - y1) + 3 * t * t * (y3 - y2)
    return x, y, dx, dy


def stroke_outline(segs, width_fn, n=90, taper=0.0):
    """Union of thin quads along the stroke (one path, nonzero fill) + round ends."""
    pts = []
    for si, seg in enumerate(segs):
        for i in range(n + (1 if si == len(segs) - 1 else 0)):
            pts.append(bez(seg, i / n))
    total = len(pts)
    rings = []
    for k, (x, y, dx, dy) in enumerate(pts):
        L = math.hypot(dx, dy) or 1.0
        theta = math.atan2(dy, dx)
        w = width_fn(theta)
        if taper:  # thin out the very start and end like a lifted pen
            s = min(k, total - 1 - k) / (taper * total)
            w *= min(1.0, 0.35 + 0.65 * s)
        nx, ny = -dy / L, dx / L
        rings.append(((x + nx * w / 2, y + ny * w / 2), (x - nx * w / 2, y - ny * w / 2), (x, y, w)))
    d = []
    for (a1, b1, _), (a2, b2, _) in zip(rings, rings[1:]):
        # consistent orientation for every quad -> nonzero fill unions them
        d.append(f"M{a1[0]:.1f} {a1[1]:.1f}L{a2[0]:.1f} {a2[1]:.1f}L{b2[0]:.1f} {b2[1]:.1f}L{b1[0]:.1f} {b1[1]:.1f}Z")
    for x, y, w in (rings[0][2], rings[-1][2]):
        r = w / 2
        d.append(f"M{x - r:.1f} {y:.1f}a{r:.1f} {r:.1f} 0 1 0 {2 * r:.1f} 0a{r:.1f} {r:.1f} 0 1 0 {-2 * r:.1f} 0Z")
    return "".join(d)


def nib(theta):
    return W_MIN + (W_MAX - W_MIN) * abs(math.sin(theta - NIB_ANGLE))


letters = (
    stroke_outline(MAIN, nib, taper=0.04)
    + stroke_outline(BOWL, lambda t: 0.85 * nib(t), taper=0.06)
    + stroke_outline(HAIRLINE, lambda t: 4.2, taper=0.25)
)

# Bounding box of the letters in design units (approximate, incl. width).
BX0, BY0, BX1, BY1 = 0, 50, 950, 510

# --------------------------------------------------------------------------
# 2. Math symbols (Latin Modern Math), positions follow the sketch.
# --------------------------------------------------------------------------
font = TTFont(MATH_FONT)
gs, cmap, upm = font.getGlyphSet(), font.getBestCmap(), font["head"].unitsPerEm


def glyph(ch, x, y, size, rot=0.0):
    """Glyph outline as an SVG path, baseline-left at (x, y), em size in design units."""
    pen = SVGPathPen(gs)
    s = size / upm
    c, sn = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    # font units are y-up: flip y, then rotate, then translate
    gs[cmap[ord(ch)]].draw(TransformPen(pen, (s * c, s * sn, s * sn, -s * c, x, y)))
    return pen.getCommands()


SYMBOLS = [  # (char, x, y, size, rotation, opacity)
    ("\U0001D452", 236, 66, 140, -8, 0.9),    # e (top, by the h curl)
    ("$", 340, 204, 150, 0, 0.8),             # dollar - the Markdown math delimiter
    ("#", 462, 206, 128, 0, 0.8),             # hash - the Markdown heading
    ("\u221A", 566, 168, 112, 0, 0.85),       # square root
    ("\U0001D6FC", 690, 176, 148, 0, 0.9),    # alpha
    ("\U0001D701", 736, 286, 128, 6, 0.8),    # zeta
    ("\U0001D714", -6, 382, 140, 0, 0.85),    # omega
    ("\U0001D719", 172, 578, 148, -4, 0.85),  # phi
    ("\U0001D452", 334, 540, 124, 0, 0.75),   # e
    ("\U0001D70B", 462, 600, 138, 0, 0.85),   # pi
    ("\U0001D715", 588, 612, 134, 8, 0.8),    # partial
]
symbols_svg = "" if SIMPLE else "\n".join(
    f'<path d="{glyph(ch, x, y, s, r)}" opacity="{o}"/>' for ch, x, y, s, r, o in SYMBOLS
)

# --------------------------------------------------------------------------
# 3. Placement in the 512 x 512 tile.
# --------------------------------------------------------------------------
target_w = 430 if SIMPLE else 398
S = target_w / (BX1 - BX0)
cx = 256 - (BX1 - BX0) * S / 2 - 8
# centre the letters alone (simple) or letters + symbols (full)
vy0, vy1 = (BY0, BY1) if SIMPLE else (0, 626)
cy = 256 - (vy0 + vy1) / 2 * S + (0 if SIMPLE else 12)
T = f"translate({cx:.2f} {cy:.2f}) scale({S:.4f})"

depth = 9 if SIMPLE else 16
ext = []
for i in range(depth, 0, -1):
    t = i / depth  # 1 = back, 0 = next to the face
    r = int(78 + (176 - 78) * (1 - t)); g = int(44 + (112 - 44) * (1 - t)); b = int(10 + (28 - 10) * (1 - t))
    ext.append(f'<use href="#hmd" transform="translate({i * 0.85:.2f} {i * 1.05:.2f})" fill="rgb({r},{g},{b})"/>')
ext = "\n    ".join(ext)

contours = "" if SIMPLE else "\n".join(
    f'<ellipse cx="268" cy="270" rx="{40 + 46 * k}" ry="{22 + 26 * k}" transform="rotate(-24 268 270)" '
    f'fill="none" stroke="#8fb4ff" stroke-opacity="{0.10 - 0.012 * k:.3f}" stroke-width="1.4"/>'
    for k in range(7)
)
descent = ""

svg = f'''<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 512 512" width="512" height="512">
<title>HMarkdown</title>
<defs>
  <radialGradient id="bg" cx="0.38" cy="0.32" r="0.9">
    <stop offset="0" stop-color="#1d2a5c"/><stop offset="0.55" stop-color="#111a3d"/><stop offset="1" stop-color="#070b1d"/>
  </radialGradient>
  <linearGradient id="gold" x1="0" y1="{BY0}" x2="0" y2="{BY1}" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#fff6d8"/><stop offset="0.35" stop-color="#ffd978"/>
    <stop offset="0.7" stop-color="#f0b342"/><stop offset="1" stop-color="#c98a22"/>
  </linearGradient>
  <linearGradient id="ink" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#d9ecff"/><stop offset="1" stop-color="#8fc4ff"/>
  </linearGradient>
  <filter id="shadow" x="-20%" y="-20%" width="140%" height="160%">
    <feGaussianBlur stdDeviation="7"/>
  </filter>
  <clipPath id="tile"><rect width="512" height="512" rx="112"/></clipPath>
  <path id="hmd" d="{letters}"/>
</defs>
<g clip-path="url(#tile)">
  <rect width="512" height="512" fill="url(#bg)"/>
  {contours}
  {descent}
  <g fill="url(#ink)">
  <g transform="{T}">
{symbols_svg}
  </g>
  </g>
  <g transform="{T}">
    <use href="#hmd" transform="translate({depth * 0.85 + 8:.1f} {depth * 1.05 + 12:.1f})" fill="#000" opacity="0.55" filter="url(#shadow)"/>
    {ext}
    <use href="#hmd" transform="translate(-1.4 -1.4)" fill="#fffbe9"/>
    <use href="#hmd" fill="url(#gold)"/>
  </g>
  <rect x="1.5" y="1.5" width="509" height="509" rx="110.5" fill="none" stroke="#ffffff" stroke-opacity="0.08" stroke-width="3"/>
</g>
</svg>
'''
open(sys.argv[1], "w").write(svg)
