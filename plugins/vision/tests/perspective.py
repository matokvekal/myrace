"""
Perspective correction by plate corner detection, an UPPER-BOUND experiment: the hand-drawn plate box (oracle) only says
where the plate is; the four corners are then found automatically (colour segmentation + quadrilateral fit) and the plate
is warped to a front view. Compares the plain crop with the rectified one. Nothing is trained; evaluation boxes are used
only to cut the crop, never to learn.

  python tests/perspective.py        -> reports/perspective/{plain,rect}/NNN.jpg + quads.json
Then: node tests/perspectiveOcr.mjs
"""
import json, os, math
import cv2, numpy as np

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, "reports", "perspective")
for d in ("plain", "rect", "debug"): os.makedirs(os.path.join(out, d), exist_ok=True)

def order(p):
    p = p.reshape(4, 2); s = p.sum(1); d = np.diff(p, axis=1).ravel()
    return np.array([p[np.argmin(s)], p[np.argmin(d)], p[np.argmax(s)], p[np.argmax(d)]], dtype=np.float32)  # tl tr br bl

def find_quad(crop, hint):
    """Plate = the big uniform bright/coloured region around the crop centre, digits filled in."""
    lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32)
    _, labels, centers = cv2.kmeans(lab, 3, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 1.0), 3, cv2.KMEANS_PP_CENTERS)
    labels = labels.reshape(crop.shape[:2])
    cy, cx = crop.shape[0] // 2, crop.shape[1] // 2
    win = labels[cy - crop.shape[0] // 6: cy + crop.shape[0] // 6 + 1, cx - crop.shape[1] // 6: cx + crop.shape[1] // 6 + 1]
    # the plate's background: the brightest of the clusters that is common near the centre
    counts = np.bincount(win.ravel(), minlength=3)
    cand = [k for k in np.argsort(-counts)[:2]]
    k = max(cand, key=lambda k: centers[k][0] + abs(centers[k][1] - 128) + abs(centers[k][2] - 128))
    mask = (labels == k).astype(np.uint8) * 255
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8), iterations=2)
    cs, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not cs: return None, mask
    c = max(cs, key=cv2.contourArea)
    if cv2.contourArea(c) < 0.12 * crop.shape[0] * crop.shape[1]: return None, mask
    hull = cv2.convexHull(c)
    peri = cv2.arcLength(hull, True)
    quad = None
    for eps in (0.02, 0.03, 0.05, 0.08):
        a = cv2.approxPolyDP(hull, eps * peri, True)
        if len(a) == 4: quad = a; break
    if quad is None: quad = cv2.boxPoints(cv2.minAreaRect(hull)).reshape(4, 1, 2)
    return order(quad.astype(np.float32)), mask

res = []; n = 0
for f in sorted(os.listdir(os.path.join(root, "footage", "truth"))):
    t = json.load(open(os.path.join(root, "footage", "truth", f)))
    for r in t["riders"]:
        if not r["sure"]: continue
        n += 1
        img = cv2.imread(os.path.join(root, "footage", t["video"], "ocr", f"{r['file']:05d}.jpg"))
        bx, by, bw, bh = r["box"]; H, W = img.shape[:2]
        x0, y0 = max(0, int(bx - bw * .3)), max(0, int(by - bh * .3)); x1, y1 = min(W, int(bx + bw * 1.3)), min(H, int(by + bh * 1.3))
        crop = img[y0:y1, x0:x1]
        q, mask = find_quad(crop, None)
        # plain crop = same padding as the oracle benchmark (1/4 margin, 1.5x)
        px0, py0 = max(0, int(bx - bw / 4)), max(0, int(by - bh / 4))
        cv2.imwrite(os.path.join(out, "plain", f"{n:03d}.jpg"), img[py0:min(H, py0 + int(bh * 1.5)), px0:min(W, px0 + int(bw * 1.5))])
        info = {"n": n, "video": t["video"], "rider": r["id"], "bib": r["bib"], "quad": False}
        if q is not None:
            wd = (np.linalg.norm(q[1] - q[0]) + np.linalg.norm(q[2] - q[3])) / 2
            ht = (np.linalg.norm(q[3] - q[0]) + np.linalg.norm(q[2] - q[1])) / 2
            tilt = math.degrees(math.atan2(*(q[1] - q[0])[::-1]))
            top, bot = np.linalg.norm(q[1] - q[0]), np.linalg.norm(q[2] - q[3])
            info.update(quad=True, tiltDeg=round(tilt, 1), widthPx=round(float(wd)), heightPx=round(float(ht)), keystone=round(float(max(top, bot) / max(1.0, min(top, bot))), 2), areaVsBox=round(float(cv2.contourArea(q) / (bw * bh)), 2))
            if 20 < wd and 20 < ht and 0.5 < info["areaVsBox"] < 2.0:
                m = max(8, int(ht * 0.25)); W2, H2 = int(wd) + 2 * m, int(ht) + 2 * m
                dst = np.array([[m, m], [m + wd, m], [m + wd, m + ht], [m, m + ht]], np.float32)
                M = cv2.getPerspectiveTransform(q + np.array([x0, y0], np.float32), dst)
                cv2.imwrite(os.path.join(out, "rect", f"{n:03d}.jpg"), cv2.warpPerspective(img, M, (W2, H2), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE))
            else:
                info["quad"] = False; info["why"] = "quad rejected (size or area)"
        else: info["why"] = "no plate-coloured region found"
        dbg = crop.copy()
        if q is not None: cv2.polylines(dbg, [q.astype(np.int32).reshape(-1, 1, 2)], True, (0, 255, 0), 2)
        cv2.imwrite(os.path.join(out, "debug", f"{n:03d}.jpg"), dbg)
        res.append(info)
json.dump(res, open(os.path.join(out, "quads.json"), "w"), indent=1)
ok = [r for r in res if r["quad"]]
print(f"{len(ok)}/{len(res)} plates got a quadrilateral; tilt (deg) median |{np.median([abs(r['tiltDeg']) for r in ok]):.1f}| max |{max(abs(r['tiltDeg']) for r in ok):.1f}|; keystone median {np.median([r['keystone'] for r in ok]):.2f}")
