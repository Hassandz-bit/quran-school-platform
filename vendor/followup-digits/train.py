"""Rebuild with Python 3.12, PyTorch CPU, Pillow, numpy. Pass the local mnist.npz path."""
import hashlib
import json
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
import torch
from torch import nn
from torch.nn import functional as F

source = Path(sys.argv[1])
assert hashlib.sha256(source.read_bytes()).hexdigest() == "731c5ac602752760c8e48fbffcf8c3b850d9dc2a2aedcf2cc48468fc17b673d1"
data = np.load(source, allow_pickle=False)
torch.manual_seed(42)
random.seed(42)
torch.set_num_threads(2)


def normalize(image):
    image = image.point(lambda x: 255 if x >= 95 else 0)
    image = image.crop(image.getbbox())
    scale = 19 / max(image.size)
    box = Image.new("L", (24, 24))
    w, h = [max(1, round(n * scale)) for n in image.size]
    box.paste(image.resize((w, h), Image.Resampling.NEAREST), ((24-w)//2, (24-h)//2))
    return np.array(box)


def tensor(images):
    return torch.from_numpy(np.stack(images)).float().unsqueeze(1) / 255


def symbol(k):
    p = Image.new("L", (48, 48))
    pen = ImageDraw.Draw(p)
    jitter = lambda: random.randint(-4, 4)
    width = random.randint(2, 7)
    if k == 10:
        for a, b in [(6, 42), (42, 6)]:
            pen.line((a+jitter(), 6+jitter(), b+jitter(), 42+jitter()), 255, width)
    else:
        pen.line((6, 24, 42, 24+jitter()), 255, width)
    return normalize(p)


images = [normalize(Image.fromarray(a)) for a in data["x_train"]]
labels = data["y_train"].tolist()
for i in range(4000):
    k = 10 + i % 2
    images.append(symbol(k))
    labels.append(k)
for f in ["DejaVuSans", "DejaVuSerif", "DejaVuSans-Bold", "DejaVuSansMono"]:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/"+f+".ttf", 45)
    for i in range(600):
        p = Image.new("L", (64, 64))
        ImageDraw.Draw(p).text((32, 32), str(i % 10), font=font, anchor="mm", fill=255)
        images.append(normalize(p))
        labels.append(i % 10)
x, y = tensor(images), torch.tensor(labels)
xt = tensor([normalize(Image.fromarray(a)) for a in data["x_test"]])
yt = torch.tensor(data["y_test"].astype("int64"))
layers = []
for a, b in [(1, 8), (8, 16), (16, 24)]:
    layers.extend([nn.Conv2d(a, b, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2)])
model = nn.Sequential(*layers, nn.Flatten(), nn.Linear(216, 12))
optimizer = torch.optim.AdamW(model.parameters(), lr=.003)
for epoch in range(12):
    if epoch == 9:
        optimizer.param_groups[0]["lr"] = .0007
    for ids in torch.randperm(len(x)).split(192):
        batch = x[ids]
        if random.random() < .25:
            batch = F.max_pool2d(batch, 3, 1, 1)
        affine = torch.eye(2, 3).expand(len(ids), -1, -1) + .09*torch.randn(len(ids), 2, 3)
        grid = F.affine_grid(affine, batch.shape, align_corners=False)
        batch = F.grid_sample(batch, grid, align_corners=False, mode="nearest")
        loss = F.cross_entropy(model(batch), y[ids])
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
    with torch.no_grad():
        probs = torch.cat([model(b).softmax(1) for b in xt.split(200)])
        conf, guess = probs.max(1)
        ok = (yt >= 1) & (yt <= 5)
        accept = (conf > .97) & (guess >= 1) & (guess <= 5)
        print(epoch, int(ok.sum()), int((ok & accept & (guess == yt)).sum()),
              int((ok & accept & (guess != yt)).sum()), flush=True)
    weights = [[round(t, 7) for t in w.flatten().tolist()] for w in model.parameters()]
    Path(__file__).with_name("digits.json").write_text(json.dumps(weights, separators=(",", ":"))+"\n")
