#!/usr/bin/env python3
"""Render Tended launcher icons and splash artwork from the web app's own logo.

Usage: generate_brand_assets.py <frontend/public/tended-icon.svg> <android/app/src/main/res>

The web product's `tended-icon.svg` is the single source of truth for the mark, so the
Android icon always matches the logo users see in the app. Outputs:
  * mipmap-<density>/ic_launcher.png and ic_launcher_round.png (legacy launchers, < API 26)
  * mipmap-<density>/ic_launcher_foreground.png (adaptive icon foreground, API 26+)
  * drawable-<density>/tended_splash_icon.png (Android 12+ splash screen icon)
"""
import re
import sys
from pathlib import Path

import cairosvg

DENSITIES = {"mdpi": 1.0, "hdpi": 1.5, "xhdpi": 2.0, "xxhdpi": 3.0, "xxxhdpi": 4.0}


def split_svg(svg: str) -> tuple[str, str]:
    """Returns (background fill, inner artwork) of the 64x64 mark."""
    bg = re.search(r'<rect\s+width="64"\s+height="64"[^>]*fill="(#[0-9A-Fa-f]{6})"[^>]*/>', svg)
    if not bg:
        raise SystemExit("tended-icon.svg: could not find the 64x64 background tile")
    body = svg[svg.index(">", svg.index("<svg")) + 1 : svg.rindex("</svg>")]
    inner = body.replace(bg.group(0), "")
    return bg.group(1), inner


def render(svg: str, size: int, out: Path) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    cairosvg.svg2png(bytestring=svg.encode(), write_to=str(out), output_width=size, output_height=size)


def main() -> None:
    src, res = Path(sys.argv[1]), Path(sys.argv[2])
    svg = src.read_text(encoding="utf-8")
    bg, inner = split_svg(svg)
    ns = 'xmlns="http://www.w3.org/2000/svg"'

    # Legacy square + round icons: whole tile; round one is clipped to a circle.
    square = f'<svg {ns} viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="{bg}"/>{inner}</svg>'
    round_ = f'<svg {ns} viewBox="0 0 64 64"><circle cx="32" cy="32" r="32" fill="{bg}"/><g transform="translate(32 32) scale(0.9) translate(-32 -32)">{inner}</g></svg>'
    # Adaptive foreground: 108dp canvas, artwork (44 units wide) kept inside the 66dp safe zone.
    fg = f'<svg {ns} viewBox="0 0 108 108"><g transform="translate(54 54) scale(1.04) translate(-32 -32)">{inner}</g></svg>'
    # Splash: the full tile as the web splash shows it, inside the 2/3 visible circle.
    splash = f'<svg {ns} viewBox="0 0 108 108"><g transform="translate(27 27) scale(0.84375)">{svg[svg.index(">", svg.index("<svg")) + 1 : svg.rindex("</svg>")]}</g></svg>'

    for name, scale in DENSITIES.items():
        render(square, round(48 * scale), res / f"mipmap-{name}/ic_launcher.png")
        render(round_, round(48 * scale), res / f"mipmap-{name}/ic_launcher_round.png")
        render(fg, round(108 * scale), res / f"mipmap-{name}/ic_launcher_foreground.png")
        render(splash, round(288 * scale), res / f"drawable-{name}/tended_splash_icon.png")

    colors = res / "values/tended_brand_colors.xml"
    colors.parent.mkdir(parents=True, exist_ok=True)
    colors.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
        f'    <color name="tended_launcher_background">{bg}</color>\n'
        "</resources>\n",
        encoding="utf-8",
    )
    print(f"Rendered Tended icons from {src} (background {bg})")


if __name__ == "__main__":
    main()
