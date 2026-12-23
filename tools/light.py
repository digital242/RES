# Denoises the baked light and writes the web textures plus the final mesh data.
# Needs numpy, scipy and pillow next to bpy, which brings the denoiser.
# Usage: python light.py <work folder> <assets/villa folder>
import sys, os, glob, ctypes as C, numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
W, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True)
DAY_MAX, LAMP_MAX = 1.6, 2.4

def library():
    """Intel Open Image Denoise, taken from the installed Blender module (OIDN=<path> overrides)."""
    p = os.environ.get('OIDN') or (glob.glob(os.path.join(sys.prefix, 'lib/python*/site-packages/bpy/lib/libOpenImageDenoise.so.2')) + [None])[0]
    if not p: sys.exit('Open Image Denoise not found: run with the Python that has bpy, or set OIDN')
    L = C.CDLL(p); V, S, I = C.c_void_p, C.c_size_t, C.c_int
    for n, r, t in (('NewDevice', V, [I]), ('CommitDevice', None, [V]), ('NewFilter', V, [V, C.c_char_p]), ('SetSharedFilterImage', None, [V, C.c_char_p, V, I, S, S, S, S, S]),
                    ('SetFilterBool', None, [V, C.c_char_p, C.c_bool]), ('CommitFilter', None, [V]), ('ExecuteFilter', None, [V]), ('GetDeviceError', I, [V, C.POINTER(C.c_char_p)]), ('ReleaseFilter', None, [V]), ('ReleaseDevice', None, [V])):
        f = getattr(L, 'oidn' + n); f.restype, f.argtypes = r, t
    return L
def covered(a, n):
    """Texels that belong to a surface. A dark texel inside one is a real sample, not a hole."""
    f = f'{W}/uv_{a}.npy'
    if not os.path.exists(f): return np.ones((n, n), bool)
    im = Image.new('1', (n, n)); d = ImageDraw.Draw(im)
    for t in (np.load(f).reshape(-1, 6) * n - .5).tolist(): d.polygon(t, fill=1)
    on = np.array(im); core = nd.binary_erosion(on); return core | (on & ~nd.binary_dilation(core, iterations=2))  # rim texels are partly outside and bake too dark
def spread(a, on):
    """Continue each surface past its edge with its local average, so nothing dark bleeds in."""
    w = nd.uniform_filter(on.astype('f4'), 7); m = np.stack([nd.uniform_filter(a[..., k] * on, 7) for k in range(3)], -1) / np.maximum(w, 1e-6)[..., None]
    i = nd.distance_transform_edt(~on, return_distances=False, return_indices=True); return np.where(on[..., None], a, m[tuple(i)])
def denoise(a, on):
    x = np.ascontiguousarray(spread(a, on), 'f4'); y = np.empty_like(x); h, w = x.shape[:2]; L = library(); dev = L.oidnNewDevice(1); L.oidnCommitDevice(dev); f = L.oidnNewFilter(dev, b'RT'); L.oidnSetFilterBool(f, b'hdr', True)
    for n, b in ((b'color', x), (b'output', y)): L.oidnSetSharedFilterImage(f, n, b.ctypes.data, 3, w, h, 0, 0, 0)
    L.oidnCommitFilter(f); L.oidnExecuteFilter(f); msg = C.c_char_p(); bad = L.oidnGetDeviceError(dev, C.byref(msg))
    if bad: raise RuntimeError(f'denoise failed: {msg.value}')
    L.oidnReleaseFilter(f); L.oidnReleaseDevice(dev); core = nd.binary_erosion(on, iterations=2); return spread(np.maximum(y, 0), core | (on & ~nd.binary_dilation(core, iterations=3)))  # drop the rim that took on its neighbour's light
def raw(a, k): return np.load(f'{W}/raw_{a}_{k}.npy').astype('f4')
def srgb(x): x = np.clip(x, 0, 1); return np.where(x < .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055)
def save(name, x, small, q):
    rng = np.random.default_rng(1); im = Image.fromarray(np.clip(x * 255 + rng.random(x.shape), 0, 255).astype('u1'))
    im.save(f'{OUT}/{name}.webp', quality=q, method=5)
    if small: im.resize((im.width // 2, im.height // 2), Image.BOX).save(f'{OUT}/{name}_s.webp', quality=q, method=5)
def run(job):
    a, kind = job; small = a != 'lawn'; on = covered(a, raw(a, 'lamp').shape[0])
    if small: on &= nd.uniform_filter(sum(raw(a, k).mean(-1) for k in ('sky', 'sun', 'lamp')), 7) > .004  # buried faces get no light: continue the lit part over them
    if kind == 'day':
        d = denoise(raw(a, 'sky'), on); f = f'{W}/raw_{a}_sun.npy'
        if os.path.exists(f): d = d + denoise(raw(a, 'sun'), on)
        print(a, 'day p50 p95 p99.5', np.percentile(d.mean(-1), [50, 95, 99.5]).round(3)); save(f'{a}_day', srgb(d / DAY_MAX), small, 95)
    else:
        l = denoise(raw(a, 'lamp'), on) @ np.array([.3, .5, .2], 'f4')[:, None]; print(a, 'lamp', np.percentile(l, [50, 95, 99.5]).round(3)); save(f'{a}_lamp', (np.clip(l[..., 0] / LAMP_MAX, 0, 1)) ** (1 / 2.2), small, 93)
if __name__ == '__main__':
    from multiprocessing import Pool
    jobs = [(a, k) for a in ('low', 'high', 'lawn') for k in ('day', 'lamp') if os.path.exists(f'{W}/raw_{a}_{"sky" if k == "day" else "lamp"}.npy')]
    with Pool(2) as p: p.map(run, jobs, 1)
