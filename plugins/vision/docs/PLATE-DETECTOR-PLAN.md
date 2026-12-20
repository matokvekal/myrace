# Dedicated bicycle plate detector: infrastructure, dataset plan and licences

Status: **plan and guard tooling only. No detector has been trained.** Track A research (see `VISION-REQUIREMENTS.md`).
The evaluation clips (clip-A to clip-D, the 21 verified plates) are **test data only** and are never used to train, tune thresholds or pick a model.

## 1. Question this answers

Strategy F showed more reads from better localisation *or* more pixels (`results/FOLLOWUP-STRATEGY-F.md`, section 9: a single pass at
3072 matches two tiles). A trained plate detector is worth building only if it beats the **pixel-matched single pass** on read rate at equal
or lower cost, on the untouched evaluation clips, and on a phone.

## 2. Separation of evaluation and training (enforced, not promised)

| Set | Source | Used for | Rule |
| --- | --- | --- | --- |
| **Evaluation (test)** | clip-A to clip-D and the 21 crops | final comparison only | never trained on, never tuned on; fingerprinted |
| Training | public bib datasets (licence-cleared only), owner's *other* footage, synthetic oblique renders | fitting weights | different **source video** from every evaluation clip |
| Validation | held-out videos of the training sources | early stopping, thresholds | never frames of a training video; never evaluation clips |

Tooling: `training/plate/split_guard.py lock` fingerprints every frame of the evaluation clips (2,760 frames now: sha256 + 64-bit average hash);
`check <folders>` fails on an identical or near-copy frame or on a file named `<evaluation clip>__*`. Run `check` before each training run and keep the
output in the run log. Limits: heavily cropped or re-rendered copies are not caught, so the evaluation crops (`datasets/external-benchmark/`) are kept out
of the training folders by path as well. Tested: an evaluation frame copied into the training folder is rejected.
Folders (all git-ignored): `datasets/plate-detector/{train,val}/images`, labels beside them, `eval-lock.json`.

## 3. Data to collect and annotate

- Target (a starting guess, not derived from data): about 1,500 to 3,000 annotated plate instances from at least 10 different videos; at least a quarter oblique (>20°),
  some partly hidden, some in motion blur, bikes from front, rear and side, daylight and shade, several plate colours and layouts.
- Labels: one class `plate`; axis-aligned box (YOLO txt) **plus the four corners** (JSON, order top-left, top-right, bottom-right, bottom-left) so one dataset serves a
  box detector now and a corner head later; flag `occluded` and `unreadable` per plate; the number itself is a separate optional field (kept off the detector's inputs).
- Annotation by hand with a local tool (nothing uploaded). Owner footage stays local; faces are never labelled; no personal data in file names.
- Pre-training only on sets whose licence allows commercial use (section 5). Synthetic oblique plates may be rendered with `training/` tools (own data).

## 4. Infrastructure

1. Local Python environment (PyTorch for fine-tuning), a data loader reading the box + corner format, augmentation (perspective, blur, brightness, partial occlusion).
2. Model: start from **YOLOX-nano/tiny** (already exported and served by the harness; Apache-2.0), fine-tune one class; step 2 adds 4 corner outputs (or a small corner regressor on the detected crop).
3. Export ONNX; run in the harness as a replacement for the DB text detector (a new `detector` option), so Strategies A to F stay selectable and unchanged.
4. Benchmark on the evaluation clips with controls: (a) current detector at 1536, (b) single pass at 3072 (equal pixels), (c) two tiles, (d) trained plate detector; same recogniser,
   same frames, same scorer, plus the stricter "right and no wrong read on that plate" count; report localisation recall (IoU 0.5), corner error, reads gained, ms and memory on a phone.
5. Gate: proceed to the pipeline only if (d) reads at least as many plates as (b) at lower cost and with no more wrong numbers; otherwise keep the higher-resolution single pass.

## 5. Licence register (commercial use) — checked 2026-12-17

Method: code licences read from each repository's licence file through the GitHub API; dataset licences from the dataset card or page where one could be reached.
This is an engineering check, **not legal advice**; items marked not cleared must not enter a commercial build or a training set until resolved.

| Item | Licence found | Commercial use | Verdict |
| --- | --- | --- | --- |
| YOLOX code (Megvii) | Apache-2.0 | yes, with notice | OK. Its released weights are COCO-trained; COCO annotations are CC BY 4.0 and images carry mixed Flickr licences: low risk, have counsel note it |
| PaddleOCR code | Apache-2.0 | yes | OK |
| PP-OCRv5 / v6 weights as used | recorded as Apache-2.0 (PaddleOCR) in `recognition/models.json`; the weights are hosted by the PaddlePaddle project; training data not documented | yes under that licence | OK; keep the notice; confirm on the model card before shipping |
| PaddleDetection (PicoDet) | Apache-2.0 | yes | OK, alternative detector |
| NanoDet (RangiLyu) | Apache-2.0 | yes | OK, alternative detector |
| ONNX Runtime / onnxruntime-web | MIT | yes | OK |
| Ultralytics YOLO (v8 and later) | AGPL-3.0 (commercial use needs a paid enterprise licence) | only with that licence | **Do not use** (AGPL reaches the app and server) |
| YOLOv7 | GPL-3.0 | no (copyleft) | **Do not use** |
| digits-crnn (this project) | own code, trained on own synthetic renders | yes | OK; fonts used for rendering must also be licence-checked before release (not done) |
| OpenCV (dev tool, perspective experiment only) | not read; widely Apache-2.0 | not shipped | not shipped, no action |
| RBNR dataset (MIT CSAIL) | no licence stated; page asks to cite the paper | unclear | **Not cleared**: ask the authors in writing |
| TGCRBNW dataset (ULPGC, ICPR 2021) | no dataset licence found; repository states all rights reserved unless indicated | unclear | **Not cleared**: ask the authors |
| Roboflow "Marathon_Number_Detection" | listing said CC BY 4.0 (could not open the page past a bot check; not confirmed); uploader-supplied images of unknown origin | unclear | **Not cleared** until confirmed in a browser and the image source is known |
| Training Data Pro race-number sample (Hugging Face) | CC BY-NC-ND 4.0 (dataset card) | **no** (non-commercial, no derivatives) | **Excluded** |
| Owner's own footage | owner's | yes, subject to participants' privacy and the updated Terms/Privacy (B-15) | usable locally; never committed |
| GPT / Gemini (benchmark only) | provider terms not read here | not a model dependency of the product | benchmark of crops needs the owner's approval; read the provider's data-use terms first |

Consequence: today the only fully cleared training data is the owner's footage and synthetic data. Public bib datasets need written permission before use. Every
added dependency or dataset goes into this table with date and evidence (backlog B-17).

## 6. Risks

Small data (plates are rarely seen up close in the owner's clips), bias to the colours and layouts of a few events, overfitting to start-grid scenes, plate colour near the
background, and the time and memory budget on phones (3072 px detection costs 3 s per frame on this PC).
