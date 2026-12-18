"""Annotated frames from the recordings. Output goes to reports/annotated (git-ignored: real footage).
Colours: white = hand-marked plate (truth); green = v5 read matches a truth number; red = a read of a
number nobody wore; grey = text found but not a number; cyan = YOLOX-tiny bike box.
Usage: python tests/annotate.py"""
import json, os, sys
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.join(os.path.dirname(__file__), "..")
F = os.path.join(ROOT, "footage"); OUT = os.path.join(ROOT, "reports", "annotated"); os.makedirs(OUT, exist_ok=True)
font = ImageFont.load_default()
def run(video, file, engine="v5-mobile-en-1536", label=""):
    tr = json.load(open(f"{F}/truth/{video}.json")); truth = tr["riders"]
    od = json.load(open(f"{F}/{video}/ocr-{engine}.json")); ocr = od["frames"]; roi = od["roi"]
    obd = json.load(open(f"{F}/{video}/objects-yolox-tiny.json")); obj = obd["frames"]; oroi = obd["roi"]
    im = Image.open(f"{F}/{video}/ocr/{file:05d}.jpg").convert("RGB"); W, H = im.size  # the OCR band of the frame
    d = ImageDraw.Draw(im); lw = max(2, W // 500)
    fr = ocr[file - 1]
    ob = min(obj, key=lambda x: abs(x["tMs"] - fr["tMs"]))
    sure = {r["bib"] for r in truth if r["sure"]}
    def full(b, rr): return [b["x"]*W, b["y"]*H, (b["x"]+b["w"])*W, (b["y"]+b["h"])*H]
    for b in ob.get("bikes", []):
        d.rectangle(full(b, oroi), outline=(0, 220, 255), width=lw)
    ok = bad = 0
    for r in fr["reads"]:
        xy = full(r["box"], roi); t = r["text"]
        if t in sure: c = (0, 230, 0); ok += 1
        elif t.isdigit() and len(t) >= 2 and r["confidence"] >= .8: c = (255, 0, 0); bad += 1
        elif not t: continue
        else: c = (150, 150, 150)
        d.rectangle(xy, outline=c, width=lw)
        d.text((xy[0], max(0, xy[1] - 12)), f"{t} {r['confidence']:.2f}", fill=c, font=font)
    n = 0
    for r in truth:
        if r["file"] == file:
            x, y, w, h = r["box"]; n += 1
            d.rectangle([x, y, x+w, y+h], outline=(255, 255, 255), width=lw+1)
            d.text((x, y + h + 2), ("truth " if r["sure"] else "review ") + r["bib"], fill=(255, 255, 255), font=font)
    s = 1400 / max(W, H); im = im.resize((int(W*s), int(H*s)), Image.LANCZOS) if s > 1 else im
    d = ImageDraw.Draw(im); d.rectangle([0, 0, 640, 14], fill=(0, 0, 0))
    d.text((4, 1), f"{video} {engine} frame {file} truth plates {n} right {ok} wrong-number {bad} {label}", fill=(255, 255, 0), font=font)
    p = f"{OUT}/{video}-{file}-{engine}.jpg"; im.save(p, quality=88); print(p, n, ok, bad)
for v, f, e, l in [("clip-C", 1, "v5-mobile-en-1536", "SUCCESS: flat rear numbers"),
                   ("clip-C", 1, "digits-crnn-1536", "numeric model, same frame"),
                   ("clip-D", 30, "v5-mobile-en-1536", "side view, small plates"),
                   ("clip-A", 146, "v5-mobile-en-1536", "tilted handlebar plates"),
                   ("clip-A", 146, "v6-tiny-1536", "same frame, v6"),
                   ("clip-A", 21, "v5-mobile-en-1536", "start line-up, 4 plates"),
                   ("clip-B", 201, "v5-mobile-en-1536", "mass start: plates not located")]:
    try: run(v, f, e, l)
    except Exception as ex: print("skip", v, f, e, ex)
