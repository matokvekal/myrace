"""
Keeps the evaluation footage out of training. Two commands:

  python training/plate/split_guard.py lock                 # fingerprint every frame of the evaluation clips (clip-A..D) -> eval-lock.json
  python training/plate/split_guard.py check <folder>...    # fail if any image in the folders matches an evaluation frame

A match is the same file bytes (sha256) OR a near copy (64-bit average hash within 6 bits: re-encodes, resizes, crops of the
same frame are caught only when the crop is mild). Training and validation images must also never come from the same video
as an evaluation clip: put the SOURCE video id in the file name prefix (`<source>__<name>.jpg`) and list evaluation sources
in eval-lock.json (`sources`); `check` rejects those prefixes. Run `check` before every training run and put its output in the run log.
"""
import hashlib, json, os, sys
from PIL import Image

root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
lock_path = os.path.join(root, "datasets", "plate-detector", "eval-lock.json")
EXT = (".jpg", ".jpeg", ".png")

def ahash(path):
    im = Image.open(path).convert("L").resize((8, 8))
    px = list(im.getdata()); m = sum(px) / 64
    return sum(1 << i for i, v in enumerate(px) if v > m)

def sha(path): return hashlib.sha256(open(path, "rb").read()).hexdigest()
def walk(folder):
    for d, _, fs in os.walk(folder):
        for f in fs:
            if f.lower().endswith(EXT): yield os.path.join(d, f)

cmd = sys.argv[1] if len(sys.argv) > 1 else ""
if cmd == "lock":
    fp = []
    srcs = sorted(x for x in os.listdir(os.path.join(root, "footage")) if x.startswith("clip-"))
    for s in srcs:
        for sub in ("ocr", "all"):
            for p in walk(os.path.join(root, "footage", s, sub)): fp.append({"sha": sha(p), "ah": ahash(p)})
    os.makedirs(os.path.dirname(lock_path), exist_ok=True)
    json.dump({"sources": srcs, "frames": len(fp), "fingerprints": fp}, open(lock_path, "w"))
    print(f"locked {len(fp)} evaluation frames from {srcs}")
elif cmd == "check":
    lock = json.load(open(lock_path))
    shas = {f["sha"] for f in lock["fingerprints"]}; hashes = [f["ah"] for f in lock["fingerprints"]]
    bad = n = 0
    for folder in sys.argv[2:]:
        for p in walk(folder):
            n += 1
            name = os.path.basename(p)
            if any(name.startswith(s + "__") for s in lock["sources"]): print("SOURCE OF EVALUATION CLIP:", p); bad += 1; continue
            if sha(p) in shas: print("IDENTICAL TO EVALUATION FRAME:", p); bad += 1; continue
            h = ahash(p)
            if any(bin(h ^ e).count("1") <= 6 for e in hashes): print("NEAR COPY OF EVALUATION FRAME:", p); bad += 1
    print(f"checked {n} images, {bad} problem(s)")
    sys.exit(1 if bad else 0)
else:
    sys.exit(__doc__)
