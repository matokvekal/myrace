"""
Prepares the verified plate crops for a SEPARATE advanced-model benchmark (GPT or Gemini). Nothing is uploaded: this only
writes local files under datasets/external-benchmark/ (git-ignored). Uploading real footage crops needs the owner's approval.

  python tests/crops.py

Output:
  crops/crop-NNN.jpg        tight crop (plate + 20 % margin), shuffled order, no names, no metadata
  upload-manifest.json      what could be sent: crop file names + prompt only (NO answers, no clip ids)
  answers-private.json      crop -> true number, rider label (stays local; used only to score)
  PROMPT.txt                the instruction to give the model
Only riders whose number was verified by eye (sure) are included. The 14 uncertain plates are excluded.
"""
import json, os, random
from PIL import Image

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, "datasets", "external-benchmark")
os.makedirs(os.path.join(out, "crops"), exist_ok=True)
items = []
for f in sorted(os.listdir(os.path.join(root, "footage", "truth"))):
    t = json.load(open(os.path.join(root, "footage", "truth", f)))
    for r in t["riders"]:
        if not r["sure"]:
            continue
        im = Image.open(os.path.join(root, "footage", t["video"], "ocr", f"{r['file']:05d}.jpg")).convert("RGB")
        bx, by, bw, bh = r["box"]
        m = 0.2
        box = (max(0, bx - bw * m), max(0, by - bh * m), min(im.width, bx + bw * (1 + m)), min(im.height, by + bh * (1 + m)))
        items.append((im.crop(tuple(int(v) for v in box)), r["bib"], f"{t['video']}/{r['id']}"))
random.Random(7).shuffle(items)
answers, files = [], []
for n, (im, bib, who) in enumerate(items, 1):
    name = f"crop-{n:03d}.jpg"
    im.save(os.path.join(out, "crops", name), quality=95, exif=b"")  # no metadata
    answers.append({"crop": name, "number": bib, "source": who})
    files.append(name)
prompt = ("Each image is a cropped cycling race number plate (bib), possibly tilted or partly hidden. Reply with JSON only: "
          '[{"crop":"crop-001.jpg","number":"123","confidence":0.0-1.0,"readable":true}]. '
          'Use number "" and readable false when you cannot read all digits. Never guess missing digits.')
open(os.path.join(out, "PROMPT.txt"), "w").write(prompt + "\n")
json.dump({"crops": files, "prompt": "PROMPT.txt", "note": "Not uploaded. Needs the owner's explicit approval."}, open(os.path.join(out, "upload-manifest.json"), "w"), indent=1)
json.dump(answers, open(os.path.join(out, "answers-private.json"), "w"), indent=1)
print(len(files), "crops ->", out)
