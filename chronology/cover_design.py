"""Draws the sides of an album that nobody has scanned, in the colors of its front cover.

They are SVG images with the browser's fonts, so titles in any script work.
"""
import base64
import hashlib
from html import escape

from PIL import Image

# Part of the address of every drawing. Raise it when they change, because browsers keep them for a month.
DESIGN = 2

SIZE = 1200
SERIF = "Georgia, 'Times New Roman', 'Noto Serif', serif"
SANS = "'Helvetica Neue', Helvetica, Arial, 'Noto Sans', sans-serif"
LIGHT_INK, DARK_INK = "#f4ead6", "#241c16"


def art_version(album, face):
    """What the address of a side ends with. It changes with the picture, and a scan doesn't depend on the design."""
    return str(album.art_version) if face in album.scans else f"{album.art_version}.{DESIGN}"


# Palettes

# Faded print colors: the background and an accent that can be read on it.
AGED = [
    ("#2f3e46", "#d9a05b"), ("#5b2e24", "#e0b072"), ("#3f4a34", "#d8b65e"), ("#27394f", "#d98e63"),
    ("#6a4a2c", "#ecc98a"), ("#c9a66b", "#5a2a1e"), ("#d8c7a3", "#8a3b24"), ("#4a2f3f", "#dba27f"),
    ("#8f4a2e", "#ecc58f"), ("#8a9a83", "#2f2a22"), ("#1f4643", "#e2ab6a"), ("#3a322b", "#c98a4b"),
]


def palette_from_text(text):
    """Always the same colors for the same album."""
    background, accent = AGED[hashlib.sha256(text.encode()).digest()[0] % len(AGED)]
    return {"background": background, "ink": _ink_on(background), "accent": accent}


def palette_from_image(file):
    with Image.open(file) as image:
        small = image.convert("RGB").resize((64, 64))
    quantized = small.quantize(8)
    colors = quantized.getpalette()
    ranked = [
        (count, tuple(value / 255 for value in colors[index * 3:index * 3 + 3]))
        for count, index in sorted(quantized.getcolors(), reverse=True)
    ]
    background = ranked[0][1]
    # The most colorful one that stands out from the background, preferring what there is more of.
    accent = max(
        (color for _, color in ranked),
        key=lambda color: _contrast(color, background) + 4 * (max(color) - min(color)),
    )
    background, accent = _to_hex(background), _to_hex(accent)
    ink = _ink_on(background)
    if _contrast(_from_hex(accent), _from_hex(background)) < 1.8:
        accent = ink
    return {"background": background, "ink": ink, "accent": accent}


def _readable(color, background, otherwise):
    return color if _contrast(_from_hex(color), _from_hex(background)) >= 3 else otherwise


def _ink_on(background):
    return max(LIGHT_INK, DARK_INK, key=lambda ink: _contrast(_from_hex(ink), _from_hex(background)))


def _contrast(one, other):
    light, dark = sorted((_luminance(one), _luminance(other)), reverse=True)
    return (light + 0.05) / (dark + 0.05)


def _luminance(color):
    red, green, blue = (c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in color)
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue


def _to_hex(color):
    return "#" + "".join(f"{round(value * 255):02x}" for value in color)


def _from_hex(color):
    return tuple(int(color[start:start + 2], 16) / 255 for start in (1, 3, 5))


# Drawings

def draw(album, face, front_file=None, textured=True):
    """The paper texture takes a phone a while to draw, so a crate full of covers goes without."""
    palette = album.palette or palette_from_text(f"{album.artist} {album.title}")
    title, artist = album.title or "Untitled", album.artist or "Unknown artist"
    sides = [side for disc in album.discs for side in disc["sides"]]

    if face == "front":
        body = _front(title, artist, palette)
    elif face == "back":
        body = _back(title, artist, album.released, sides, palette)
    elif face == "inside-left":
        body = _inside_left(title, artist, palette, front_file)
    elif face == "inside-right":
        body = _inside_right(title, sides, palette)
    else:
        disc = int(face.removeprefix("sleeve-"))
        body = _sleeve(title, artist, album.discs[disc - 1]["sides"] if disc <= len(album.discs) else [], palette)
    return _page(body, textured)


def _page(body, textured):
    texture = '<rect width="100%" height="100%" filter="url(#paper)"/>' if textured else ""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{SIZE}" height="{SIZE}" viewBox="0 0 {SIZE} {SIZE}">'
        '<defs><filter id="paper" x="0" y="0" width="100%" height="100%">'
        '<feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="3" seed="4"/>'
        '<feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.45  0 0 0 0 0.4  0 0 0 0.22 0"/></filter>'
        '<radialGradient id="wear" r="0.75"><stop offset="0.72" stop-color="#000" stop-opacity="0"/>'
        '<stop offset="1" stop-color="#000" stop-opacity="0.28"/></radialGradient></defs>'
        f'{body}'
        f'{texture}'
        '<rect width="100%" height="100%" fill="url(#wear)"/></svg>'
    ).encode()


def _front(title, artist, palette):
    lines, size = _fit(title, 960, 150, 4)
    parts = [_fill(palette["background"])]
    parts.append(f'<circle cx="600" cy="420" r="250" fill="{palette["accent"]}"/>')
    parts += [
        f'<circle cx="600" cy="420" r="{radius}" fill="none" stroke="{palette["background"]}" '
        f'stroke-width="3" stroke-opacity="0.5"/>' for radius in range(90, 250, 22)
    ]
    parts.append(f'<circle cx="600" cy="420" r="14" fill="{palette["background"]}"/>')
    baseline = 1080 - (len(lines) - 1) * size * 1.05
    parts.append(_text(120, baseline - size - 24, _shorten(artist, 44), 40, palette["ink"], SANS, spacing=4))
    parts += _lines(120, baseline, lines, size, palette["ink"], SERIF)
    return "".join(parts)


def _back(title, artist, released, sides, palette):
    ink = palette["ink"]
    accent = _readable(palette["accent"], palette["background"], ink)
    lines, size = _fit(title, 960, 78, 2)
    parts = [_fill(palette["background"])]
    parts += _lines(100, 160, lines, size, ink, SERIF)
    below = 160 + (len(lines) - 1) * size * 1.05 + 60
    parts.append(_text(100, below, _shorten(artist, 50), 34, accent, SANS, spacing=3))
    parts.append(f'<rect x="100" y="{below + 36:.0f}" width="1000" height="3" fill="{ink}" opacity="0.6"/>')
    parts += _track_columns(sides, below + 110, 1040, ink, accent)
    if released:
        parts.append(_text(1100, 1120, str(released.year), 26, ink, SANS, anchor="end", spacing=3))
    return "".join(parts)


def _fold(at, until, darkness):
    """The shade beside the fold, darkest at the fold itself and gone before anyone can see where it ends."""
    stops = "".join(
        f'<stop offset="{i / 8:g}" stop-color="#000" stop-opacity="{darkness * (1 - i / 8) ** 2:.3f}"/>' for i in range(9)
    )
    return (
        f'<defs><linearGradient id="fold" gradientUnits="userSpaceOnUse" x1="{at}" x2="{until}" y1="0" y2="0">'
        f'{stops}</linearGradient></defs>'
        f'<rect x="{min(at, until)}" width="{abs(until - at)}" height="1200" fill="url(#fold)"/>'
    )


def _inside_left(title, artist, palette, front_file):
    if not front_file:
        return _front(title, artist, palette)
    # Images inside an SVG texture can't be loaded from elsewhere, so the front is part of the file.
    picture = base64.b64encode(front_file.read_bytes()).decode()
    return (
        f'{_fill(palette["background"])}'
        f'<image href="data:image/jpeg;base64,{picture}" x="-500" y="-420" width="2200" height="2200"/>'
        f'<rect width="100%" height="100%" fill="{palette["background"]}" opacity="0.45"/>'
        f'{_fold(1200, 960, 0.3)}'
    )


def _inside_right(title, sides, palette):
    ink = palette["ink"]
    accent = _readable(palette["accent"], ink, palette["background"])
    # Paper in the other tone, so that the inside looks different from the back.
    lines, size = _fit(title, 960, 64, 2)
    parts = [_fill(ink), _fold(0, 200, 0.2)]
    parts += _lines(140, 150, lines, size, palette["background"], SERIF)
    top = 150 + (len(lines) - 1) * size * 1.05 + 90
    parts += _track_columns(sides, top, 1090, palette["background"], accent, left=140)
    return "".join(parts)


def _sleeve(title, artist, sides, palette):
    paper = LIGHT_INK
    ink = palette["background"] if _contrast(_from_hex(palette["background"]), _from_hex(paper)) > 3 else DARK_INK
    parts = [
        _fill(paper),
        f'<circle cx="600" cy="600" r="560" fill="none" stroke="{ink}" stroke-width="2" opacity="0.25"/>',
        # The hole that shows the label of the record.
        f'<circle cx="600" cy="600" r="196" fill="{palette["accent"]}"/>',
        f'<circle cx="600" cy="600" r="196" fill="none" stroke="{ink}" stroke-width="4" opacity="0.5"/>',
        '<circle cx="600" cy="600" r="14" fill="#171310"/>',
        _text(600, 130, _shorten(title, 46), 38, ink, SERIF, anchor="middle"),
        _text(600, 180, _shorten(artist, 60), 24, ink, SANS, anchor="middle", spacing=3),
    ]
    names = " / ".join(side["name"] for side in sides)
    parts.append(_text(600, 1100, names, 44, ink, SERIF, anchor="middle", spacing=6))
    return "".join(parts)


def _track_columns(sides, top, bottom, ink, accent, left=100):
    sides = [side for side in sides if side["tracks"]]
    if not sides:
        return []
    columns = 2 if len(sides) > 1 else 1
    rows = -(-len(sides) // columns)
    width = (1100 - left) / columns
    # Every row of sides is as tall as its longest side, plus a heading and a gap.
    lengths = [max(len(side["tracks"]) for side in sides[row * columns:(row + 1) * columns]) for row in range(rows)]
    step = min(52, (bottom - top) / (sum(lengths) + 2.2 * rows))
    size = step * 0.62

    parts = []
    y = top
    for row in range(rows):
        for column, side in enumerate(sides[row * columns:(row + 1) * columns]):
            x = left + column * width
            parts.append(_text(x, y, f"Side {side['name']}", size * 1.15, accent, SERIF, spacing=1))
            for number, track in enumerate(side["tracks"], 1):
                line = y + (number + 0.3) * step
                room = int((width - 145) / (size * 0.52))
                parts.append(_text(x, line, _shorten(track["title"], room), size, ink, SANS))
                if track["seconds"]:
                    length = f"{track['seconds'] // 60}:{track['seconds'] % 60:02}"
                    parts.append(_text(x + width - 40, line, length, size, ink, SANS, anchor="end", opacity=0.7))
        y += (lengths[row] + 2.2) * step
    return parts


def _fill(color):
    return f'<rect width="100%" height="100%" fill="{color}"/>'


def _text(x, y, text, size, color, font, anchor="start", spacing=0, opacity=1):
    # Characters that XML can't contain would make the whole image unreadable.
    text = "".join(character for character in text if character.isprintable())
    return (
        f'<text x="{x:.0f}" y="{y:.0f}" font-family="{font}" font-size="{size:.1f}" fill="{color}" '
        f'text-anchor="{anchor}" letter-spacing="{spacing}" opacity="{opacity}">{escape(text)}</text>'
    )


def _lines(x, y, lines, size, color, font):
    return [_text(x, y + number * size * 1.05, line, size, color, font) for number, line in enumerate(lines)]


def _width(text, size):
    # Chinese, Japanese and Korean characters are about twice as wide.
    return sum(1.0 if ord(character) > 0x2E7F else 0.54 for character in text) * size


def _shorten(text, length):
    return text if len(text) <= length else text[:max(1, length - 1)].rstrip() + "…"


def _fit(text, width, size, max_lines):
    """Breaks a title into lines, and makes the text smaller until it fits."""
    while True:
        lines = [""]
        for word in text.split():
            candidate = f"{lines[-1]} {word}".strip()
            if lines[-1] and _width(candidate, size) > width:
                lines.append(word)
            else:
                lines[-1] = candidate
        if len(lines) <= max_lines and all(_width(line, size) <= width for line in lines):
            return lines, size
        if size < 30:
            return [_shorten(line, int(width / size / 0.54)) for line in lines[:max_lines]], size
        size *= 0.88
