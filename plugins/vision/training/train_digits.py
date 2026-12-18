"""Trains the dedicated numeric recognizer (strategy E): 1-4 digits or nothing, CTC, grayscale 32x128.

Trains on TRAIN fonts, keeps the checkpoint that reads the fixed VAL set best, and never opens the test set
(tests/recognizers.mjs reports on it). Run `python training/data.py` first.

  python training/train_digits.py [--steps 9000] [--out assets/models/digits-crnn]
  python training/train_digits.py --export-only     (writes inference.onnx from the saved checkpoint)

Needs torch, numpy, pillow and onnx.
"""
import argparse
import json
import os
import time

import numpy as np
import torch
from PIL import Image
from torch import nn

from data import ROOT, Renderer, font_split

H, W = 32, 128


def tensor(img):
    """The same preprocessing as recognition/tensors.ts: height 32, width kept in proportion, the rest 0."""
    width = min(W, max(16, -(-H * img.width // img.height)))
    a = np.asarray(img.resize((width, H), Image.BILINEAR), np.float32) / 127.5 - 1
    out = np.zeros((1, H, W), np.float32)
    out[0, :, :width] = a
    return out


class Data(torch.utils.data.IterableDataset):
    def __iter__(self):
        info = torch.utils.data.get_worker_info()
        r = Renderer(font_split()["train"], info.seed % (2**32) if info else 1)
        while True:
            img, label = r.sample()
            yield tensor(img), label


def collate(batch):
    x = torch.from_numpy(np.stack([b[0] for b in batch]))
    lengths = torch.tensor([len(b[1]) for b in batch])
    targets = torch.tensor([int(c) + 1 for b in batch for c in b[1]] or [1])
    return x, targets, lengths, [b[1] for b in batch]


def block(i, o, pool):
    return nn.Sequential(nn.Conv2d(i, o, 3, padding=1, bias=False), nn.BatchNorm2d(o), nn.SiLU(), nn.MaxPool2d(pool))


class Net(nn.Module):
    """About 0.8 M parameters: convolutions only, so it runs on any ONNX Runtime backend."""

    def __init__(self):
        super().__init__()
        self.features = nn.Sequential(block(1, 32, 2), block(32, 64, 2), block(64, 96, (2, 1)), block(96, 128, (2, 1)))
        self.sequence = nn.Sequential(
            nn.Conv1d(256, 160, 5, padding=2), nn.BatchNorm1d(160), nn.SiLU(),
            nn.Conv1d(160, 160, 5, padding=4, dilation=2), nn.BatchNorm1d(160), nn.SiLU(),
            nn.Conv1d(160, 11, 1))

    def forward(self, x):
        f = self.features(x).flatten(1, 2)  # N, 128x2, W/4
        return self.sequence(f).permute(0, 2, 1)  # N, steps, classes (0 = blank, 1..10 = digits)


class Probabilities(nn.Module):
    def __init__(self, net):
        super().__init__()
        self.net = net

    def forward(self, x):
        return self.net(x).softmax(-1)


def decode(logits):
    out = []
    for row in logits.argmax(-1).tolist():
        text, previous = "", 0
        for c in row:
            if c and c != previous:
                text += str(c - 1)
            previous = c
        out.append(text)
    return out


def validation():
    folder = os.path.join(ROOT, "datasets", "digits", "val")
    with open(os.path.join(folder, "labels.json")) as f:
        items = json.load(f)["items"]
    x = torch.from_numpy(np.stack([tensor(Image.open(os.path.join(folder, i["file"]))) for i in items]))
    return x, [i["label"] for i in items]


def score(net, x, labels):
    net.eval()
    with torch.no_grad():
        read = [t for part in x.split(256) for t in decode(net(part))]
    net.train()
    return sum(g == t for g, t in zip(read, labels)) / len(labels)


def export(net, checkpoint, out):
    net.load_state_dict(torch.load(checkpoint, weights_only=True))
    net.eval()
    model = os.path.join(out, "inference.onnx")
    torch.onnx.export(Probabilities(net), torch.zeros(1, 1, H, W), model, input_names=["x"], output_names=["probs"], opset_version=17, dynamo=False)
    with open(os.path.join(out, "dict.json"), "w") as f:
        json.dump(list("0123456789"), f)
    params = sum(p.numel() for p in net.parameters())
    print(f"saved {model}: {os.path.getsize(model) / 1e6:.2f} MB, {params / 1e6:.2f} M parameters")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--steps", type=int, default=9000)
    p.add_argument("--batch", type=int, default=96)
    p.add_argument("--out", default=os.path.join(ROOT, "assets", "models", "digits-crnn"))
    p.add_argument("--export-only", action="store_true")
    a = p.parse_args()
    if a.export_only:
        export(Net(), os.path.join(a.out, "checkpoint.pt"), a.out)
        return
    torch.manual_seed(7)
    torch.set_num_threads(3)
    val_x, val_labels = validation()
    loader = torch.utils.data.DataLoader(Data(), batch_size=a.batch, num_workers=2, collate_fn=collate, prefetch_factor=4)
    net = Net()
    opt = torch.optim.AdamW(net.parameters(), lr=2e-3, weight_decay=0.01)
    schedule = torch.optim.lr_scheduler.OneCycleLR(opt, 3e-3, total_steps=a.steps, pct_start=0.1)
    ctc = nn.CTCLoss(blank=0, zero_infinity=True)
    os.makedirs(a.out, exist_ok=True)
    checkpoint = os.path.join(a.out, "checkpoint.pt")
    best, start = 0.0, time.time()
    for step, (x, targets, lengths, labels) in enumerate(loader, 1):
        logits = net(x)
        loss = ctc(logits.log_softmax(-1).permute(1, 0, 2), targets, torch.full((len(labels),), logits.shape[1]), lengths)
        opt.zero_grad()
        loss.backward()
        nn.utils.clip_grad_norm_(net.parameters(), 5)
        opt.step()
        schedule.step()
        if step % 500 == 0 or step >= a.steps:
            exact = score(net, val_x, val_labels)
            print(f"step {step}/{a.steps} loss {loss.item():.3f} validation exact {exact:.3f} {time.time() - start:.0f}s", flush=True)
            if exact >= best:
                best = exact
                torch.save(net.state_dict(), checkpoint)
        if step >= a.steps:
            break
    export(net, checkpoint, a.out)
    print(f"best validation {best:.3f}, {time.time() - start:.0f}s")


if __name__ == "__main__":
    main()
