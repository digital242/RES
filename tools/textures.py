# Draws the seamless surface maps. Usage: python textures.py <out folder>   (numpy, scipy, pillow)
# Colour maps are light and nearly neutral, because the chosen interior style tints them.
import numpy as np, sys, os
from scipy.ndimage import gaussian_filter, map_coordinates
from PIL import Image
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
R = np.random.default_rng(5); N = 1024
Y, X = np.mgrid[0:N, 0:N] / N

def noise(fx, fy, slope=1.0, n=N, seed=None):  # tileable, band-limited around fx, fy cycles
    r = np.random.default_rng(seed) if seed is not None else R
    kx, ky = np.meshgrid(np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n)
    k = np.sqrt((kx / fx) ** 2 + (ky / fy) ** 2); a = 1 / (1 + k ** 2) ** (slope); a[0, 0] = 0
    f = np.real(np.fft.ifft2(np.fft.fft2(r.normal(size=(n, n))) * a)); return (f - f.mean()) / f.std()
def at(f, x, y): return map_coordinates(f, [np.mod(y, 1) * f.shape[0], np.mod(x, 1) * f.shape[1]], order=1, mode='wrap')
def s01(v, a, b): t = np.clip((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def save(name, a, q=88):
    a = np.clip(a, 0, 1); im = Image.fromarray((a * 255 + R.uniform(0, 1, a.shape)).clip(0, 255).astype('uint8')); im.save(f'{OUT}/{name}.webp', quality=q, method=6)
def normal(name, h, k, q=86):  # h in texels of height
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * .5 * k; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * .5 * k
    l = np.sqrt(gx ** 2 + gy ** 2 + 1); save(name, np.dstack([-gx / l * .5 + .5, gy / l * .5 + .5, 1 / l * .5 + .5]), q)
def rgb(v, warm=0.0): return np.dstack([v + warm, v, v - warm * 1.6])

# --- wood: growth rings cut lengthwise, fibres and pores. u runs along the grain, v across it
A, Bn, C, D = noise(1.2, 4, 1.6), noise(3, 60, 1.1), noise(5, 260, 1.0), noise(2, 6, 1.4)
def grain(u, v, off):
    a = at(A, u * .5 + off, v * .5 + off * 1.7); w = v * 7 + a * 1.15 + at(D, u + off, v) * .22
    ring = (np.mod(w, 1)); ring = s01(ring, 0, .75) * (1 - s01(ring, .86, 1))
    fib = at(Bn, u + off, v + off * 3); por = at(C, u * 1.0 + off * 2, v + off)
    pores = s01(por, 1.25, 2.3) * (.35 + .65 * ring)
    t = .5 + .20 * (ring - .5) + .055 * fib + .035 * por + .05 * at(D, u + off * 2, v * 1.0)
    return t, pores
def wood_rgb(t, p, tone):  # light oak that keeps its colour when tinted
    lo, hi = np.array([.60, .52, .44]), np.array([1.0, .965, .92]); m = np.clip(t + tone, 0, 1)[..., None]
    return (lo + (hi - lo) * m) * (1 - .34 * p[..., None])

# floor: 2 m tile, planks 200 mm wide and about 1 m long, along x
rows = 10; col, hgt, rgh = np.zeros((N, N, 3)), np.zeros((N, N)), np.zeros((N, N)); r = np.minimum((Y * rows).astype(int), rows - 1)
for i in range(rows):
    s = r == i; o = R.uniform(); cut = [(o + k) % 1 for k in (0, R.uniform(.42, .58))]
    x = X[s]; y = Y[s] * rows - i; which = ((x - cut[0]) % 1 > (cut[1] - cut[0]) % 1).astype(int)
    for k in (0, 1):
        q = which == k; off = R.uniform(0, 9); tone = R.uniform(-.15, .15); t, p = grain(x[q] * .8, y[q] * .16 + R.uniform(), off)
        d = np.minimum(np.minimum(y[q], 1 - y[q]) * .2, np.minimum((x[q] - cut[0]) % 1, np.minimum((cut[0] - x[q]) % 1, np.minimum((x[q] - cut[1]) % 1, (cut[1] - x[q]) % 1))) * 2)
        gap = 1 - s01(d, .0006, .0032); c = wood_rgb(t, p, tone) * (1 - .62 * gap[:, None]); m = np.zeros_like(s); m[s] = q
        col[m] = c; hgt[m] = t * .35 - p * .7 - gap * 3.2; rgh[m] = .5 + .16 * (1 - t) + .25 * p + .3 * gap
save('floor', col, 90); normal('floor_n', gaussian_filter(hgt, .6, mode='wrap'), .8); save('floor_r', rgh + .045 * noise(5, 5), 80)
# veneer: 1.2 m tile, grain along y
t, p = grain(Y * .7, X * 1.1, 3.3); wx = np.minimum(X, 1 - X); b = s01(wx, 0, .06)[..., None]; t2, p2 = grain(Y * .7, (X - .5) * 1.1, 3.3)
save('wood', wood_rgb(t, p, .04) * b + wood_rgb(t2, p2, .04) * (1 - b), 90); normal('wood_n', t * .3 - p * .8, .8); save('wood_r', .46 + .15 * (1 - t) + .2 * p, 80)

# --- woven linen: 0.3 m tile, 150 threads
T = 128; slubx, sluby = noise(3, 200, .8), noise(200, 3, .8)
u, v = X * T + .1 * noise(6, 6), Y * T + .1 * noise(6, 6); over = (np.floor(u) + np.floor(v)) % 2
warp, weft = np.sin(np.pi * (u % 1)) ** .7 * (1 + .1 * sluby), np.sin(np.pi * (v % 1)) ** .7 * (1 + .1 * slubx)
h = np.where(over > 0, warp * (.55 + .45 * np.sin(np.pi * (v % 1))), weft * (.55 + .45 * np.sin(np.pi * (u % 1))))
save('fabric', rgb(np.clip(.72 + .27 * h + np.where(over > 0, sluby, slubx) * .035, 0, 1), .004), 84); normal('fabric_n', gaussian_filter(h, .5, mode='wrap') * 1.5, 1.0, 84)
# --- rug: looped wool, 0.6 m tile
g = noise(70, 70, 3); rib = np.sin(X * 2 * np.pi * 40 + g * .35) * .5 + .5
h = gaussian_filter(rib * .7 + .25 * g, 1, mode='wrap'); save('rug', rgb(np.clip(.8 + .16 * (h - h.mean()) / h.std() * .55, 0, 1)), 82); normal('rug_n', h * 4, .8, 82)
# --- plaster and render: 1.5 m tile
h = noise(9, 9, 1.1) * .5 + noise(120, 120, 1.2) * .5; normal('plaster_n', h, .13, 84); h = noise(260, 260, 1.4) + .6 * noise(60, 60, 1.2); normal('render_n', h, .32, 84)
# --- honed stone: 2.4 m tile, soft veins
w1, w2 = noise(3, 3, 1.3), noise(4, 4, 1.3); ang = X * 2 + Y; f = 0
for fr, am, wd in ((1, .20, .06), (2, .12, .035), (3, .07, .02)): q = np.abs(((ang * fr + w1 * .16 + w2 * .05 * fr) % 1) - .5); f = f + am * (np.exp(-(q / wd) ** 2) * np.clip(.55 + .5 * at(w2, X * 2, Y * 2), 0, 1.4))
b = .93 + .025 * noise(6, 6, 1.1) + .012 * noise(200, 200); save('stone', rgb(b - f * .8, .006), 90); save('stone_r', .26 + f * .5 + .04 * noise(12, 12, 1.2), 80)
# --- large tiles with joints: 1.8 m tile, 3 x 3, concrete look
n = 3; tx, ty = X * n, Y * n; ed = np.minimum(np.minimum(tx % 1, 1 - tx % 1), np.minimum(ty % 1, 1 - ty % 1)) * .6; tone = R.uniform(-.045, .045, (n, n))[(ty.astype(int)) % n, (tx.astype(int)) % n]
j = 1 - s01(ed, .0015, .0042); c = .88 + tone + .035 * noise(5, 5, 1.1) + .02 * noise(90, 90) - .05 * s01(noise(130, 130, 2), 1.8, 2.6)
save('tiles', rgb(c * (1 - .42 * j), .004), 88); normal('tiles_n', -j * 2.5 + .06 * noise(90, 90), .8); save('tiles_r', .5 + .06 * noise(7, 7, 1.2) + .35 * j, 80)
# --- clay pavers: 1.2 m tile, 12 x 6
rw, cl = 12, 6; ry = np.floor(Y * rw); bx = X * cl + (ry % 2) * .5; bi = np.floor(bx).astype(int) % cl
ed = np.minimum(np.minimum(bx % 1, 1 - bx % 1) * .2, np.minimum(Y * rw % 1, 1 - Y * rw % 1) * .1) + .0016 * noise(60, 60, 1.2); j = 1 - s01(ed, .002, .006)
tn = R.uniform(-1, 1, (rw, cl))[ry.astype(int), bi]; hue = R.uniform(-1, 1, (rw, cl))[ry.astype(int), bi]; g = noise(50, 50, .9)
c = np.dstack([.50 + .07 * tn + .02 * hue + .03 * g, .315 + .05 * tn - .015 * hue + .025 * g, .25 + .04 * tn - .02 * hue + .02 * g]); m = np.dstack([.60 + .04 * g, .56 + .04 * g, .50 + .04 * g])
save('brick', c * (1 - j[..., None]) + m * j[..., None], 88); normal('brick_n', -j * 4 + .35 * g + .5 * tn, .7)
# --- lawn: 3 m tile, thousands of blades drawn dark to light
from PIL import ImageDraw
im = Image.new('RGB', (N, N), (66, 78, 42)); d = ImageDraw.Draw(im); patch = noise(3, 3, 1.5); K = 60000
for i in range(K):
    x, y, a, L = R.uniform(0, N), R.uniform(0, N), R.uniform(0, 6.3), R.uniform(7, 19); k = i / K; p = patch[int(y), int(x)]; dry = R.uniform() < .06
    g = 84 + 78 * k + R.uniform(-12, 12) + 5 * p; c = (int(g * (1.12 if dry else .80 + .03 * p)), int(g), int(g * (.66 if dry else .46))); ex, ey = x + np.cos(a) * L, y + np.sin(a) * L
    for ox in (0, N if ex < 0 else -N if ex > N else 0):
        for oy in (0, N if ey < 0 else -N if ey > N else 0): d.line((x + ox, y + oy, ex + ox, ey + oy), fill=c, width=1 + (i % 3 == 0))
        if ox == 0 and 0 <= ex <= N: break
g = np.asarray(im) / 255.; save('grass', g, 84); normal('grass_n', gaussian_filter(g[..., 1], .8, mode='wrap') * 9, .8, 80)
