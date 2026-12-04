"""Draws the still plate for each chapter: the pose illustration with an English and Sanskrit title card.

Plates are drawn at 1920x1080 and the renderer moves a 1280x720 window over them with a slow
"breathing" zoom, so the picture is calm and never shows a distorted limb. Any of the 36 pose
illustrations can be used; a new pose needs only one 900x560 illustration in media/poses/.
"""
from __future__ import annotations

import os
import textwrap

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1920, 1080
CREAM = (251, 245, 236)
INK = (46, 29, 20)
MAROON = (110, 43, 34)
SAFFRON = (196, 102, 26)
MUTED = (122, 94, 76)


class Fonts:
    def __init__(self, font_dir: str):
        def f(name, size):
            return ImageFont.truetype(os.path.join(font_dir, name), size)

        self.title = f("cormorant-garamond-latin-600-normal.woff", 92)
        self.big = f("cormorant-garamond-latin-600-normal.woff", 132)
        self.sanskrit = f("cormorant-garamond-latin-500-italic.woff", 68)
        self.body = f("mukta-latin-400-normal.woff", 38)
        self.small = f("mukta-latin-600-normal.woff", 34)


def cover(img: Image.Image, w: int = W, h: int = H, anchor_y: float = 0.25) -> Image.Image:
    scale = max(w / img.width, h / img.height)
    im = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
    left = (im.width - w) // 2
    top = int((im.height - h) * anchor_y)
    return im.crop((left, top, left + w, top + h))


def _panel(base: Image.Image, box, radius=36, alpha=214):
    overlay = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    x0, y0, x1, y1 = box
    shadow = Image.new("RGBA", base.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((x0 + 6, y0 + 10, x1 + 6, y1 + 10), radius, fill=(60, 30, 10, 60))
    base.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(14)))
    d.rounded_rectangle(box, radius, fill=CREAM + (alpha,))
    d.rectangle((x0, y0 + radius, x0 + 10, y1 - radius), fill=SAFFRON + (255,))
    base.alpha_composite(overlay)


def _wrap(d: ImageDraw.ImageDraw, text: str, font, max_w: int) -> list[str]:
    words, lines, cur = text.split(), [], ""
    for w in words:
        trial = (cur + " " + w).strip()
        if d.textlength(trial, font=font) <= max_w or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def _brandline(d: ImageDraw.ImageDraw, fonts: Fonts):
    text = "Yoginama · illustrated edition"
    tw = d.textlength(text, font=fonts.small)
    d.text((W - tw - 48, H - 70), text, font=fonts.small, fill=MUTED)


def pose_plate(pose_img: Image.Image, fonts: Fonts, title: str, sanskrit: str | None, caption: str) -> Image.Image:
    base = cover(pose_img.convert("RGB")).convert("RGBA")
    d = ImageDraw.Draw(base)
    max_w = 700
    lines = _wrap(d, title, fonts.title, max_w)
    tw = max([d.textlength(x, font=fonts.title) for x in lines] + [d.textlength(sanskrit or "", font=fonts.sanskrit), d.textlength(caption, font=fonts.small)])
    h = 70 + 96 * len(lines) + (84 if sanskrit else 0) + 30
    _panel(base, (48, 48, 48 + min(tw, max_w + 60) + 110, 48 + h))
    d = ImageDraw.Draw(base)
    d.text((96, 70), caption, font=fonts.small, fill=MUTED)
    y = 112
    for line in lines:
        d.text((96, y), line, font=fonts.title, fill=MAROON)
        y += 96
    if sanskrit:
        d.text((96, y + 4), sanskrit, font=fonts.sanskrit, fill=INK)
    _brandline(d, fonts)
    return base.convert("RGB")


def welcome_plate(hero: Image.Image, fonts: Fonts, episode_title: str, package_line: str, disclaimer: str, plate: Image.Image | None = None) -> Image.Image:
    """The teacher sits on the right; the title and safety note sit on a card on the left."""
    base = cover((plate or hero).convert("RGB")).convert("RGBA")
    scale = H / hero.height
    hw = round(hero.width * scale)
    teacher = hero.convert("RGBA").resize((hw, H), Image.LANCZOS)
    mask = Image.new("L", (hw, H), 255)
    md = ImageDraw.Draw(mask)
    for x in range(260):
        md.line((x, 0, x, H), fill=int(255 * x / 260))
    teacher.putalpha(mask)
    base.alpha_composite(teacher, (W - hw + 300, 0))
    _panel(base, (48, 48, 860, H - 48), alpha=236)
    d = ImageDraw.Draw(base)
    d.text((100, 80), package_line, font=fonts.small, fill=MUTED)
    y = 124
    for line in _wrap(d, episode_title, fonts.title, 720):
        d.text((100, y), line, font=fonts.title, fill=MAROON)
        y += 100
    y += 4
    for line in _wrap(d, "Swagatam · Welcome and safety", fonts.sanskrit, 720):
        d.text((100, y), line, font=fonts.sanskrit, fill=INK)
        y += 76
    y += 30
    for line in _wrap(d, disclaimer, fonts.body, 700):
        d.text((100, y), line, font=fonts.body, fill=INK)
        y += 50
    _brandline(d, fonts)
    return base.convert("RGB")


def closing_plate(pose_img: Image.Image, fonts: Fonts, title: str, sanskrit: str | None) -> Image.Image:
    base = cover(pose_img.convert("RGB")).convert("RGBA")
    _panel(base, (48, 48, 820, 360))
    d = ImageDraw.Draw(base)
    d.text((100, 72), "Namaste", font=fonts.big, fill=MAROON)
    d.text((100, 214), title, font=fonts.body, fill=INK)
    if sanskrit:
        d.text((100, 262), sanskrit, font=fonts.sanskrit, fill=INK)
    _brandline(d, fonts)
    return base.convert("RGB")


def poster(plate: Image.Image, fonts: Fonts, episode_title: str, package_line: str) -> Image.Image:
    im = plate.copy().convert("RGBA")
    grad = Image.new("RGBA", im.size, (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    for y in range(H // 2, H):
        a = int(200 * (y - H // 2) / (H // 2))
        gd.line((0, y, W, y), fill=(27, 18, 13, a))
    im.alpha_composite(grad)
    d = ImageDraw.Draw(im)
    d.text((72, H - 250), package_line, font=fonts.small, fill=(243, 230, 214))
    d.text((72, H - 205), episode_title, font=fonts.title, fill=(255, 248, 238))
    return im.convert("RGB").resize((1280, 720), Image.LANCZOS)
