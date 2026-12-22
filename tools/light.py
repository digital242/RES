# Denoises the baked light and writes the web textures plus the final mesh data.
# Usage: python light.py <work folder> <assets/villa folder>
import sys, json, os, numpy as np
from PIL import Image
from scipy import ndimage as nd
sys.path.insert(0, os.path.dirname(__file__))
W, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True)
DAY_MAX, LAMP_MAX = 1.6, 2.4

def denoise(a):
    """Variance-aware bilateral filter in log space. Atlas islands are far apart in value, so edges hold."""
    empty = a.max(-1) <= 0
    if empty.any(): i = nd.distance_transform_edt(empty, return_distances=False, return_indices=True); a = a[tuple(i)]
    lum = np.log(a.mean(-1) + .004); med = nd.median_filter(lum, 3); hot = lum > med + .5
    a = np.where(hot[..., None], np.stack([nd.median_filter(a[..., k], 3) for k in range(a.shape[-1])], -1), a)
    for step, sig in ((1, .30), (2, .16), (4, .09)):
        guide = nd.gaussian_filter(np.log(a.mean(-1) + .004), .7); tot = np.zeros_like(a); w = np.zeros(guide.shape, 'f4')
        for dy in (-2, -1, 0, 1, 2):
            for dx in (-2, -1, 0, 1, 2):
                g = np.roll(guide, (dy * step, dx * step), (0, 1)); k = np.exp(-(dx * dx + dy * dy) / 3 - ((g - guide) / sig) ** 2).astype('f4')
                tot += np.roll(a, (dy * step, dx * step), (0, 1)) * k[..., None]; w += k
        a = tot / w[..., None]
    return a
def raw(a, k): return np.load(f'{W}/raw_{a}_{k}.npy').astype('f4')
def srgb(x): x = np.clip(x, 0, 1); return np.where(x < .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055)
def save(name, x, small, q):
    rng = np.random.default_rng(1); im = Image.fromarray(np.clip(x * 255 + rng.random(x.shape), 0, 255).astype('u1'))
    im.save(f'{OUT}/{name}.webp', quality=q, method=5)
    if small: im.resize((im.width // 2, im.height // 2), Image.BOX).save(f'{OUT}/{name}_s.webp', quality=q, method=5)
def run(job):
    a, kind = job; small = a != 'lawn'
    if kind == 'day':
        d = denoise(raw(a, 'sky')); f = f'{W}/raw_{a}_sun.npy'
        if os.path.exists(f): d = d + denoise(raw(a, 'sun'))
        print(a, 'day p50 p95 p99.5', np.percentile(d.mean(-1), [50, 95, 99.5]).round(3)); save(f'{a}_day', srgb(d / DAY_MAX), small, 90)
    else:
        l = denoise(raw(a, 'lamp')) @ np.array([.3, .5, .2], 'f4')[:, None]; print(a, 'lamp', np.percentile(l, [50, 95, 99.5]).round(3)); save(f'{a}_lamp', (np.clip(l[..., 0] / LAMP_MAX, 0, 1)) ** (1 / 2.2), small, 88)
if __name__ == '__main__':
    from multiprocessing import Pool
    jobs = [(a, k) for a in ('low', 'high', 'lawn') for k in ('day', 'lamp') if os.path.exists(f'{W}/raw_{a}_{"sky" if k == "day" else "lamp"}.npy')]
    with Pool(2) as p: p.map(run, jobs, 1)
