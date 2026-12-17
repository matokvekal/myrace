"""Synthetic number-plate crops for the numeric recognizer, with three separated splits.

  train   rendered on the fly; TRAIN fonts only.
  val     fixed files; VAL fonts only. Used to choose the checkpoint, never to report accuracy.
  test    fixed files; TEST fonts only (includes Arial, which the scene benchmark draws with). Used to report.

  python training/data.py            # writes datasets/digits/{val,test}/ once
  python training/data.py --sheet    # also a contact sheet to look at

A crop is what the text detector hands to a recognizer: the digits with some of the plate around them.
Synthetic pictures: a good score here says nothing certain about race footage.
"""
import argparse
import glob
import json
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), "..")
# Whole font families go to one split, so a test face was never seen in training in any weight.
TEST_FAMILIES = ("arial", "ariblk", "liberation", "helvet", "calibri", "georgia", "leelawa", "gadugi")
VAL_FAMILIES = ("verdana", "trebuc", "candara", "corbel", "constan", "cambria", "pala")
# Fonts whose digits are pictures, missing, or unlike anything printed on a plate.
NOT_TEXT = ("symbol", "wingding", "webding", "marlett", "segmdl", "holo", "emoji", "segoeicons", "mtextra", "bssym", "refspcl")
# Faces close to what race plates use get more weight in training.
PLATE_LIKE = ("bahnschrift", "impact", "tahoma", "segoeui", "franklin", "consola", "dejavu", "framd", "seguibl")

CONDITIONS = ("clean", "perspective", "motion-blur", "low-light", "glare-shadow", "occluded", "small")


def font_split():
    split = {"train": [], "val": [], "test": []}
    for path in sorted(glob.glob("C:/Windows/Fonts/*.ttf") + glob.glob("/usr/share/fonts/**/*.ttf", recursive=True)):
        name = os.path.basename(path).lower()
        if any(x in name for x in NOT_TEXT):
            continue
        try:
            f = ImageFont.truetype(path, 40)
            # A font without digits draws the same "missing glyph" box for each of them.
            if not f.getmask("1").getbbox() or bytes(f.getmask("1")) == bytes(f.getmask("8")):
                continue
        except OSError:
            continue
        key = "test" if name.startswith(TEST_FAMILIES) else "val" if name.startswith(VAL_FAMILIES) else "train"
        split[key].append(path)
    return split


class Renderer:
    def __init__(self, fonts, seed):
        self.fonts = fonts
        self.plate_like = [f for f in fonts if os.path.basename(f).lower().startswith(PLATE_LIKE)] or fonts
        self.cache = {}
        self.r = random.Random(seed)
        self.n = np.random.default_rng(seed)

    def font(self, path, size):
        if (path, size) not in self.cache:
            self.cache[(path, size)] = ImageFont.truetype(path, size)
        return self.cache[(path, size)]

    def text(self, negative):
        r = self.r
        if not negative:
            digits = r.choices((1, 2, 3, 4), (2, 3, 3, 3))[0]
            return str(r.randint(10 ** (digits - 1), 10**digits - 1))
        if r.random() < 0.2:
            return ""  # bare plate, road, clothing
        return "".join(r.choice("ABCDEFGHIJKLMNOPQRSTUVWXYZ &-.") for _ in range(r.randint(2, 9)))

    def plate(self, text):
        """The flat plate, cut the way a detector box cuts it."""
        r = self.r
        path = r.choice(self.plate_like if r.random() < 0.5 else self.fonts)
        font = self.font(path, r.choice((40, 48, 56)))
        ground = r.choices(("white", "yellow", "black", "colour"), (6, 1.5, 1, 1.5))[0]
        if ground == "white":
            bg, fg = (r.randint(205, 255),) * 3, (r.randint(0, 50),) * 3
        elif ground == "yellow":
            bg, fg = (r.randint(220, 255), r.randint(190, 235), r.randint(0, 70)), (r.randint(0, 40),) * 3
        elif ground == "black":
            bg, fg = (r.randint(0, 45),) * 3, (r.randint(200, 255),) * 3
        else:
            bg, fg = (r.randint(0, 200), r.randint(0, 120), r.randint(0, 200)), (r.randint(225, 255),) * 3
        box = font.getbbox(text or "0")
        tw, th = box[2] - box[0], box[3] - box[1]
        px, top, bottom = int(th * r.uniform(0.05, 0.6)), int(th * r.uniform(0.04, 0.45)), int(th * r.uniform(0.04, 0.45))
        img = Image.new("RGB", (max(8, tw + 2 * px), max(8, th + top + bottom)), bg)
        d = ImageDraw.Draw(img)
        band = tuple(r.randint(0, 220) for _ in range(3))
        for edge, size in (("top", top), ("bottom", bottom)):
            if size >= 5 and r.random() < 0.3:  # sponsor or event strip, sometimes with lettering cut by the box
                h = r.randint(3, size)
                y = 0 if edge == "top" else img.height - h
                d.rectangle((0, y, img.width, y + h), fill=band)
                if h >= 7 and r.random() < 0.6:
                    small = self.font(r.choice(self.fonts), max(7, h))
                    d.text((r.randint(0, max(1, img.width // 3)), y - 1), r.choice(("GRAN FONDO", "SPRINT", "CUP 2026", "VELO CLUB")), font=small, fill=bg)
        if text:
            d.text((px - box[0], top - box[1]), text, font=font, fill=fg)
        if r.random() < 0.15:  # pin holes
            for x in (3, img.width - 4):
                d.ellipse((x - 2, 2, x + 2, 6), fill=(60, 60, 60))
        if r.random() < 0.2:  # the plate's edge and what is behind it
            side = r.choice(("left", "right"))
            w = r.randint(1, max(2, px // 2))
            x = 0 if side == "left" else img.width - w
            d.rectangle((x, 0, x + w, img.height), fill=tuple(r.randint(20, 140) for _ in range(3)))
        return img.convert("L"), bg

    def turn(self, img, angle):
        """Yaw like a plate seen from the side (one edge shorter, narrower), then a little roll."""
        r = self.r
        w, h = img.size
        fill = int(np.asarray(img)[0].mean())
        if angle:
            nw = max(6, int(w * np.cos(angle)))
            inset = h * r.uniform(0.02, 0.22) * np.sin(angle)
            left = r.random() < 0.5
            quad = [(0, inset if left else 0), (nw, 0 if left else inset), (nw, h if left else h - inset), (0, h - inset if left else h)]
            rows, rhs = [], []
            for (x, y), (u, v) in zip(quad, [(0, 0), (w, 0), (w, h), (0, h)]):
                rows += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
                rhs += [u, v]
            c = np.linalg.solve(np.array(rows, np.float64), np.array(rhs, np.float64))
            img = img.transform((nw, h), Image.PERSPECTIVE, tuple(c), Image.BILINEAR, fillcolor=fill)
        if r.random() < 0.6:
            img = img.rotate(r.uniform(-9, 9), Image.BILINEAR, expand=True, fillcolor=fill)
        return img

    def occlude(self, img):
        """A cable, a spoke, a glove at the edge: little enough that a person still reads the number."""
        r = self.r
        d = ImageDraw.Draw(img)
        w, h = img.size
        shade = r.randint(0, 200)
        if r.random() < 0.6:
            x = r.uniform(0, w)
            d.line((x, -2, x + r.uniform(-h, h), h + 2), fill=shade, width=max(1, int(h * r.uniform(0.02, 0.07))))
        else:
            cx, cy = r.choice((0, w)), r.choice((0, h))
            rx, ry = h * r.uniform(0.15, 0.4), h * r.uniform(0.15, 0.4)
            d.ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=shade)
        return img

    def motion(self, a, length, angle):
        """Average of copies shifted along the direction of travel."""
        out = np.zeros_like(a)
        steps = max(2, int(round(length)))
        for i in range(steps):
            t = (i / (steps - 1) - 0.5) * length
            out += np.roll(a, (int(round(t * np.sin(angle))), int(round(t * np.cos(angle)))), axis=(0, 1))
        return out / steps

    def light(self, a):
        r = self.r
        h, w = a.shape
        yy, xx = np.mgrid[0:h, 0:w]
        if r.random() < 0.7:  # one side in shade
            edge = r.uniform(0.2, 0.8) * w + (yy - h / 2) * r.uniform(-0.8, 0.8)
            dark = r.uniform(0.35, 0.75)
            side = xx > edge if r.random() < 0.5 else xx <= edge
            a = np.where(side, a * dark, a)
        if r.random() < 0.6:  # sun on the laminate
            cx, cy, rad = r.uniform(0, w), r.uniform(0, h), h * r.uniform(0.4, 1.1)
            a = a + r.uniform(60, 150) * np.exp(-(((xx - cx) ** 2 + (yy - cy) ** 2) / rad**2))
        return a

    def sample(self, condition=None, negative=None):
        """(grayscale image, label). `condition` fixes one difficulty; None mixes them for training and validation."""
        r = self.r
        if negative is None:
            negative = r.random() < 0.16
        text = self.text(negative)
        img, _ = self.plate(text)
        pick = (lambda name, p: condition == name) if condition else (lambda name, p: r.random() < p)
        angle = r.uniform(0.5, 1.1) if pick("perspective", 0.4) else r.uniform(0, 0.25)
        img = self.turn(img, angle)
        if pick("occluded", 0.15):
            img = self.occlude(img)
        # The size the digits had in the camera picture, before the model's resize.
        height = r.randint(12, 18) if pick("small", 0.15) else r.randint(20, 52)
        if height < img.height:
            img = img.resize((max(4, img.width * height // img.height), height), Image.BILINEAR)
        if r.random() < 0.3:
            img = img.filter(ImageFilter.GaussianBlur(r.uniform(0.3, 0.9)))
        a = np.asarray(img, np.float32)
        if pick("motion-blur", 0.25):
            a = self.motion(a, img.height * r.uniform(0.07, 0.2), r.uniform(-0.3, 0.3))
        if pick("glare-shadow", 0.2):
            a = self.light(a)
        if pick("low-light", 0.15):
            a = a * r.uniform(0.18, 0.4) + r.uniform(0, 15)
            a = a + self.n.normal(0, r.uniform(3, 9), a.shape)
        else:
            a = (a - 128) * r.uniform(0.6, 1.2) + 128 + r.uniform(-25, 25) + self.n.normal(0, r.uniform(0, 6), a.shape)
        return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)), text if text.isdigit() else ""


def write_fixed(split, seed, per_condition, negatives, mixed):
    fonts = font_split()[split]
    r = Renderer(fonts, seed)
    folder = os.path.join(ROOT, "datasets", "digits", split)
    os.makedirs(folder, exist_ok=True)
    items = []

    def save(img, label, condition):
        name = f"{len(items):05d}.png"
        img.save(os.path.join(folder, name))
        items.append({"file": name, "label": label, "condition": condition})

    for condition in CONDITIONS:
        for _ in range(per_condition):
            save(*r.sample(condition, negative=False), condition)
    for _ in range(negatives):
        save(*r.sample(None, negative=True), "negative")
    for _ in range(mixed):
        save(*r.sample(None, negative=False), "mixed")
    with open(os.path.join(folder, "labels.json"), "w") as f:
        json.dump({"split": split, "seed": seed, "fonts": [os.path.basename(x) for x in fonts], "items": items}, f)
    print(f"{split}: {len(items)} crops, {len(fonts)} fonts")
    return folder, items


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--sheet", action="store_true")
    a = p.parse_args()
    print({k: len(v) for k, v in font_split().items()})
    write_fixed("val", 1001, per_condition=120, negatives=200, mixed=400)
    folder, items = write_fixed("test", 2002, per_condition=200, negatives=300, mixed=400)
    if a.sheet:
        sheet = Image.new("L", (8 * 170, 8 * 64), 128)
        for i, item in enumerate(items[:: max(1, len(items) // 64)][:64]):
            img = Image.open(os.path.join(folder, item["file"]))
            img = img.resize((max(8, min(166, img.width * 56 // img.height)), 56))
            sheet.paste(img, ((i % 8) * 170, (i // 8) * 64))
        sheet.save(os.path.join(ROOT, "datasets", "digits", "sheet.png"))


if __name__ == "__main__":
    main()
