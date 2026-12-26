#!/usr/bin/env python3
"""Regenerate DragonCord's derived logo assets from our original SVG.

Artwork tooling only, not a build-time dependency: Python 3, Pillow, Inkscape.
Run `python3 bundle/scripts/generate-dragon-brand.py` from the checkout.
"""
from io import BytesIO
from pathlib import Path
import argparse
import subprocess
from xml.etree import ElementTree as ET

from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[2]
MASTER = REPO / "bundle/assets/logo/dragon.svg"
NS = {"s": "http://www.w3.org/2000/svg"}
paths = {p.attrib["id"]: p.attrib["d"] for p in ET.parse(MASTER).findall("s:path", NS)}
SHAPE = paths["silhouette"]
HIGHLIGHT = paths["highlight"]
NIGHT = "#10182A"
BLUE = "#397BFF"
ICE = "#9CCBFF"
RES = REPO / "android/installer/app/src/main/res"

def write(path: Path, text: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")

def mark(color=BLUE, accent=ICE, transform=""):
    second = f'<path fill="{accent}" d="{HIGHLIGHT}"/>' if accent else ""
    return f'<g transform="{transform}"><path fill="{color}" fill-rule="evenodd" d="{SHAPE}"/>{second}</g>'

def svg(content: str, width=192, height=192):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">{content}</svg>\n'

def raster(content: str, width: int):
    result = subprocess.run(
        ["inkscape", "--pipe", "--export-type=png", "--export-filename=-", f"--export-width={width}"],
        input=content.encode("utf-8"),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=True,
    )
    return Image.open(BytesIO(result.stdout)).convert("RGBA")

def save_png(image, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, format="PNG", optimize=True)

def vector(mono=False):
    first = "#FFFFFFFF" if mono else BLUE
    h = "" if mono else f'\n        <path android:fillColor="{ICE}" android:pathData="{HIGHLIGHT}" />'
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="192" android:viewportHeight="192">\n'
        '    <group android:scaleX="0.62" android:scaleY="0.62" android:pivotX="96" android:pivotY="96">\n'
        f'        <path android:fillColor="{first}" android:fillType="evenOdd" android:pathData="{SHAPE}" />{h}\n'
        '    </group>\n'
        '</vector>\n'
    )

def logo_assets():
    for workspace in ("android/installer", "android/loader", "bundle"):
        logo = REPO / workspace / "assets/logo"
        word = REPO / workspace / "assets/wordmark"
        for variant, color, accent, title_color, subcolor in (
            ("dark", BLUE, ICE, "#F3F6FB", "#9CCBFF"),
            ("light", "#1844A6", "#397BFF", "#10182A", "#475C86"),
        ):
            write(logo / f"logo-{variant}.svg", svg(mark(color, accent)))
            content = mark(color, accent, "translate(12 16) scale(1.48)")
            content += (
                f'<text x="313" y="151" fill="{title_color}" font-family="DejaVu Sans,Arial,sans-serif" font-size="68" font-weight="700">DragonCord</text>'
                f'<text x="320" y="205" fill="{subcolor}" font-family="DejaVu Sans,Arial,sans-serif" font-size="22" font-weight="600" letter-spacing="4">MOBILE / CONTROL CENTER</text>'
            )
            write(word / f"wordmark+slogan-{variant}.svg", svg(content, 852, 320))

    # Full size settings icon, with the exact native launcher palette.
    logo_full = svg(f'<rect width="192" height="192" rx="38" fill="{NIGHT}"/>' + mark(transform="translate(15 15) scale(.84)"))
    save_png(raster(logo_full, 128), REPO / "bundle/src/assets/icons/dragoncord.png")

    safe = "translate(36.48 36.48) scale(.62)"
    fg = svg(mark(transform=safe))
    mono_fg = svg(mark("#FFFFFF", None, safe))
    # Standalone vector resources are compiled into the installer's APK. The icon step
    # can embed those independent literal-color vector XML resources in the branded client.
    write(RES / "drawable/ic_dragon_foreground.xml", vector())
    write(RES / "drawable/ic_dragon_monochrome.xml", vector(mono=True))
    module_icon = vector().replace(
        '    <group android:scaleX="0.62"',
        '    <path android:fillColor="#10182A" android:pathData="M96,0 A96,96 0,1 1,96,192 A96,96 0,1 1,96,0 Z" />\n'
        '    <group android:scaleX="0.62"',
    )
    write(REPO / "android/loader/app/src/main/res/drawable/ic_dragoncord_module.xml", module_icon)

    densities = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
    square = svg(f'<rect width="192" height="192" fill="{NIGHT}"/>' + mark(transform="translate(13.44 13.44) scale(.86)"))
    round_shape = svg(f'<circle cx="96" cy="96" r="96" fill="{NIGHT}"/>' + mark(transform="translate(23.04 23.04) scale(.76)"))
    for d, factor in densities.items():
        save_png(raster(fg, int(108*factor)), RES / f"drawable-{d}/ic_launcher_foreground.png")
        save_png(raster(mono_fg, int(108*factor)), RES / f"drawable-{d}/ic_launcher_monochrome.png")
        save_png(raster(square, int(48*factor)), RES / f"mipmap-{d}/ic_launcher.png")
        save_png(raster(round_shape, int(48*factor)), RES / f"mipmap-{d}/ic_launcher_round.png")

def wallpaper():
    # Keep the emblem intentionally subtle so message text, embeds and media retain contrast.
    canvas = Image.new("RGBA", (480, 800))
    draw = ImageDraw.Draw(canvas)
    for y in range(12, 800, 24):
        for x in range(12, 480, 24):
            if 90 < x < 390 and 270 < y < 530:
                continue
            draw.rectangle((x, y, x + 1, y + 1), fill=(156, 203, 255, 13))
    stamp = raster(svg(mark()), 230)
    alpha = stamp.getchannel("A").point(lambda x: round(x * .16))
    stamp.putalpha(alpha)
    canvas.alpha_composite(stamp, (125, 266))
    # a short, balanced watermark below the emblem; use the same local family for consistent lettering
    label = raster(svg('<text x="240" y="29" text-anchor="middle" fill="#9CCBFF" font-family="DejaVu Sans,Arial,sans-serif" font-size="25" font-weight="700" letter-spacing="3">DRAGONCORD</text>', 480, 40), 480)
    label.putalpha(label.getchannel("A").point(lambda x: round(x * .16)))
    canvas.alpha_composite(label, (0, 495))
    save_png(canvas, REPO / "bundle/src/lib/addons/themes/builtin/dragoncord-wallpaper.png")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wallpaper-only", action="store_true")
    args = parser.parse_args()
    if not args.wallpaper_only:
        logo_assets()
    wallpaper()
