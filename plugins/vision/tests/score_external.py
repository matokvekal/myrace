"""
Scores one or more advanced-model answer files against the private answers and prints one comparison table.
  python tests/score_external.py [label=]responses-a.json [label=]responses-b.json ...
Right = exact number. Wrong = a different number (the dangerous case). Abstained = readable false or empty.
Also prints the local engines' result on the same crops when reports/perspective/ocr.json exists (plain crops, conf >= 0.8).
"""
import json, os, sys
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ans = {a["crop"]: a["number"] for a in json.load(open(os.path.join(root, "datasets/external-benchmark/answers-private.json")))}
rows = []
for arg in sys.argv[1:]:
    label, _, path = arg.rpartition("=")
    resp = {r["crop"]: r for r in json.load(open(path))}
    right = wrong = abst = missing = 0; lat = []
    for c, n in ans.items():
        r = resp.get(c)
        if r is None: missing += 1; continue
        if "latencyMs" in r: lat.append(r["latencyMs"])
        if not r.get("readable", True) or not str(r.get("number", "")).strip(): abst += 1
        elif str(r["number"]).strip() == n: right += 1
        else: wrong += 1
    rows.append((label or os.path.basename(path), right, wrong, abst, missing, round(sum(lat) / len(lat)) if lat else "-"))
print("| model | right | wrong | abstained | no answer | mean latency ms |\n| --- | --- | --- | --- | --- | --- |")
for r in rows: print(f"| {r[0]} | {r[1]}/{len(ans)} | {r[2]} | {r[3]} | {r[4]} | {r[5]} |")
# local engines on the same plates (crop order differs, so match through the private source ids)
p = os.path.join(root, "reports/perspective/ocr.json")
if os.path.exists(p):
    q = json.load(open(os.path.join(root, "reports/perspective/quads.json")))
    for model in ("v5-mobile-en", "v6-tiny"):
        res = [x for x in json.load(open(p)) if x["model"] == model and x["kind"] == "plain"]
        right = sum(1 for x in res if x["read"] == x["bib"] and x["confidence"] >= 0.8)
        wrong = sum(1 for x in res if x["read"] and x["read"] != x["bib"] and x["confidence"] >= 0.8)
        print(f"| local {model} (plain crop, 0.25 margin) | {right}/{len(q)} | {wrong} | {len(q)-right-wrong} | 0 | - |")
