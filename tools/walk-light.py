# Halves the light maps for the walk and fills the gaps between their patches, so no dark lines show at the seams.
# Usage: python3 walk-light.py <work folder> <assets/villa folder>   (the work folder holds uv-low.bin and uv-high.bin)
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
work, src = sys.argv[1:3]
for a in ('low', 'high'):
    uv = np.fromfile(f'{work}/uv-{a}.bin', 'f4').reshape(-1, 6)
    N = 2560; m = Image.new('L', (N, N)); d = ImageDraw.Draw(m)
    for t in uv * N: d.polygon([tuple(t[0:2]), tuple(t[2:4]), tuple(t[4:6])], fill=255)
    inner = np.asarray(m.filter(ImageFilter.MinFilter(5)), 'f4') / 255; full = np.asarray(m, 'f4') / 255
    for kind in ('day', 'lamp'):
        im = np.asarray(Image.open(f'{src}/{a}_{kind}.webp').convert('RGB'), 'f4')
        half = lambda v: v.reshape(N // 2, 2, N // 2, 2, -1).mean((1, 3))
        w = half((inner + full * .02)[..., None]); c = half(im * (inner + full * .02)[..., None]) / np.maximum(w, 1e-6); ok = w[..., 0] > 1e-4
        for _ in range(10):  # grow the patches outwards
            s = np.zeros_like(c); n = np.zeros(ok.shape, 'f4')
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                k = np.roll(ok, (dy, dx), (0, 1)); s += np.roll(c, (dy, dx), (0, 1)) * k[..., None]; n += k
            new = ~ok & (n > 0); c[new] = s[new] / n[new][:, None]; ok |= new
        c[~ok] = c[ok].mean(0)
        Image.fromarray(c.clip(0, 255).round().astype('u1')).convert('RGB' if kind == 'day' else 'L').save(f'{work}/{a}_{kind}.webp', quality=88, method=6)
