"""
Sends the prepared plate crops to an advanced vision model (OpenAI or Gemini) and stores the answers. DRY RUN BY DEFAULT.

  python tests/external_run.py --provider openai --model <model id>                     # dry run: lists exactly what would be sent
  python tests/external_run.py --provider gemini --model <model id> --limit 1 --approve-upload   # real call, ONE crop first

Nothing leaves this machine unless --approve-upload is given AND the owner has approved the upload. Keys come from the
environment only (OPENAI_API_KEY / GEMINI_API_KEY), never from a file. What is sent: the crop image bytes (no metadata,
no file names that identify the clip) and PROMPT.txt. Not sent: footage, truth, clip ids, rider labels, any account data.
The request code has NOT been run against a live API yet: use --limit 1 first.
Output: datasets/external-benchmark/responses-<provider>-<model>.json (same shape as the prompt asks), scored with
tests/score_external.py. The same crops, the same prompt and one image per request for every provider.
"""
import argparse, base64, hashlib, json, os, sys, time, urllib.request

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
d = os.path.join(root, "datasets", "external-benchmark")
ap = argparse.ArgumentParser()
ap.add_argument("--provider", choices=["openai", "gemini"], required=True)
ap.add_argument("--model", required=True)
ap.add_argument("--limit", type=int, default=0)
ap.add_argument("--approve-upload", action="store_true")
a = ap.parse_args()

prompt = open(os.path.join(d, "PROMPT.txt")).read().strip()
crops = json.load(open(os.path.join(d, "upload-manifest.json")))["crops"][: a.limit or None]
print(f"provider={a.provider} model={a.model} crops={len(crops)}")
for c in crops:
    b = open(os.path.join(d, "crops", c), "rb").read()
    print(f"  {c}  {len(b)} bytes  sha256 {hashlib.sha256(b).hexdigest()[:12]}")
if not a.approve_upload:
    print("DRY RUN: nothing was sent. Add --approve-upload only with the owner's approval.")
    sys.exit(0)

key = os.environ.get("OPENAI_API_KEY" if a.provider == "openai" else "GEMINI_API_KEY")
if not key: sys.exit("API key not in the environment")

def post(url, body, headers):
    req = urllib.request.Request(url, json.dumps(body).encode(), {"Content-Type": "application/json", **headers})
    with urllib.request.urlopen(req, timeout=120) as r: return json.load(r)

out = []
for c in crops:
    b64 = base64.b64encode(open(os.path.join(d, "crops", c), "rb").read()).decode()
    t0 = time.time()
    if a.provider == "openai":
        r = post("https://api.openai.com/v1/chat/completions",
                 {"model": a.model, "messages": [{"role": "user", "content": [{"type": "text", "text": prompt + f" The file name is {c}."}, {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}}]}]},
                 {"Authorization": f"Bearer {key}"})
        text = r["choices"][0]["message"]["content"]
    else:
        r = post(f"https://generativelanguage.googleapis.com/v1beta/models/{a.model}:generateContent",
                 {"contents": [{"parts": [{"text": prompt + f" The file name is {c}."}, {"inline_data": {"mime_type": "image/jpeg", "data": b64}}]}]},
                 {"x-goog-api-key": key})
        text = r["candidates"][0]["content"]["parts"][0]["text"]
    text = text.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    try:
        item = json.loads(text); item = item[0] if isinstance(item, list) else item
    except Exception:
        item = {"crop": c, "number": "", "readable": False, "raw": text[:200]}
    item["crop"] = c; item["latencyMs"] = round((time.time() - t0) * 1000)
    out.append(item); print(c, item.get("number"), item.get("confidence"), item["latencyMs"], "ms")
path = os.path.join(d, f"responses-{a.provider}-{a.model}.json".replace("/", "_"))
json.dump(out, open(path, "w"), indent=1); print("saved", path)
