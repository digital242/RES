// Runs inside each worker: unpacks the villa, sets the light and draws its share of every picture.
// The function is sent to the worker as text, so it may not use anything from outside itself.
export function workerMain() {
  let E, mem, mats, M, texId, ready, lawnless, size = 0; const P = {}, A = {}, sky = {}; let cam = null, now = null, tinted = '', styled = null, exposure = 0;
  const f32 = () => new Float32Array(mem.buffer), i32 = () => new Int32Array(mem.buffer), u8 = () => new Uint8Array(mem.buffer);
  const lin = (c) => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4), hex = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
  const bytes = (b64) => Uint8Array.from(atob(b64.slice(b64.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  async function pixels(url, flip) {
    const b = await createImageBitmap(new Blob([bytes(url)], { type: url.slice(5, url.indexOf(';')) })), k = new OffscreenCanvas(b.width, b.height), g = k.getContext('2d', { willReadFrequently: true });
    if (flip) { g.translate(0, b.height); g.scale(1, -1); } g.drawImage(b, 0, 0); b.close(); const d = g.getImageData(0, 0, k.width, k.height); k.width = k.height = 1; return d;
  }
  const put = (data) => { const p = E.alloc(data.byteLength); u8().set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), p); return p; };

  // the film response: AgX with the contrast and colour of an interior photograph, then the screen's own curve
  function tone() {
    const N = 33, MAX = 1.6, t = new Uint16Array(N ** 3 * 4), mul = (m, r, g, b) => [m[0] * r + m[3] * g + m[6] * b, m[1] * r + m[4] * g + m[7] * b, m[2] * r + m[5] * g + m[8] * b];
    const I1 = [.6274, .0691, .0164, .3293, .9195, .088, .0433, .0113, .8956], I2 = [.856627153315983, .137318972929847, .11189821299995, .0951212405381588, .761241990602591, .0767994186031903, .0482516061458583, .101439036467562, .811302368396859];
    const O1 = [1.1271005818144368, -.1413297634984383, -.14132976349843826, -.11060664309660323, 1.157823702216272, -.11060664309660294, -.016493938717834573, -.016493938717834257, 1.2519364065950405], O2 = [1.6605, -.1246, -.0182, -.5876, 1.1329, -.1006, -.0728, -.0083, 1.1187];
    const cl = (v) => Math.min(1, Math.max(0, v)), curve = (x) => { const a = x * x, b = a * a; return 15.5 * b * a - 40.14 * b * x + 31.96 * b - 6.868 * a * x + .4298 * a + .1191 * x - .00232; };
    let o = 0;
    for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
      let c = [r, g, b].map((v) => (v / (N - 1) * MAX) ** 4); c = mul(I2, ...mul(I1, ...c)).map((v) => curve(cl((Math.log2(Math.max(v, 1e-10)) + 12.47393) / 16.5)));
      c = mul(O2, ...mul(O1, ...c).map((v) => Math.max(0, v) ** 2.2)).map((v) => cl(v) ** (1 / 2.2)).map((v) => (v + (v * v * (3 - 2 * v) - v) * .55) ** 2.2);
      const l = c[0] * .2126 + c[1] * .7152 + c[2] * .0722; for (let k = 0; k < 3; k++) { const v = cl(l + (c[k] - l) * 1.22); t[o + k] = Math.round((v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055) * 32640); } t[o + 3] = 32640; o += 4;
    } return t;
  }

  async function start({ wasm, walk, px: MAXPX }) {
    E = (await WebAssembly.instantiate(bytes(wasm), {})).instance.exports; mem = E.memory; mats = walk.materials; const F = walk.files;
    const raw = new Uint8Array(await new Response(new Blob([bytes(F.villa)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), h = new Uint32Array(raw.buffer, 0, 4), [nv, nt, ng] = h;
    // corners are stored column by column as differences, which packs smaller
    const cut = 16 + ng * 48, G = put(raw.subarray(16, cut)), T = put(raw.subarray(cut + nv * 20)), col = new Uint16Array(raw.buffer, cut, nv * 10), V = E.alloc(nv * 20), u = new Uint16Array(mem.buffer, V, nv * 10), f = new Float32Array(mem.buffer, V, nv * 5);
    for (let k = 0; k < 10; k++) { let a = 0; for (let i = 0; i < nv; i++) { a = a + col[k * nv + i] & 65535; if (k < 4) u[i * 10 + k] = a; else if (k < 6) f[i * 5 + k - 2] = (a << 16 >> 16) / 1023; else if (k < 8) u[i * 10 + k + 2] = a; } }
    P.bg = E.alloc(2560 * 512 * 4); P.tone = put(tone()); P.z = E.alloc(MAXPX * 4); P.id = E.alloc(MAXPX * 4); P.out = E.alloc(MAXPX * 4); P.hz = E.alloc(MAXPX / 8); P.z2 = E.alloc(MAXPX * 4); P.id2 = E.alloc(MAXPX * 4); P.sum = E.alloc(MAXPX * 8); P.dst = E.alloc(MAXPX * 4); P.lut = E.alloc(2048); P.nt = nt;
    E.setup(V, T, G, ng, P.bg, P.tone, P.z, P.id, P.out, P.hz); E.mirrors(P.z2, P.id2);
    const names = [...new Set(mats.map((m) => m.tex).filter(Boolean))]; texId = Object.fromEntries(names.map((n, i) => [n, i]));
    const soft = Uint8Array.from({ length: 256 }, (_, i) => Math.round(255 * Math.sqrt(lin(i / 255))));
    // one picture after the other: decoding all at once needs far more memory and is no faster
    for (const n of names) { const p = (await pixels(F[n], true)), d = p.data, dull = { grass: .22, leaves: .12 }[n]; if (dull) for (let i = 0; i < d.length; i += 4) { const l = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11; for (let k = i; k < i + 3; k++) d[k] += (l - d[k]) * dull; } for (let i = 0; i < d.length; i += 4) { d[i] = soft[d[i]]; d[i + 1] = soft[d[i + 1]]; d[i + 2] = soft[d[i + 2]]; } E.texture(texId[n], put(d), Math.log2(p.width)); }
    for (const [i, n] of ['low', 'high', 'lawn'].entries()) { const a = await pixels(F[`${n}_day`]), d = a.data, e = (await pixels(F[`${n}_lamp`])).data; for (let k = 0; k < d.length; k += 4) d[k + 3] = e[k]; E.lightmap(i, put(d), a.width); }
    P.sm = E.alloc(2048 * 2048 * 4); P.sky = Object.fromEntries(Object.entries(F).filter(([k]) => k.startsWith('around')));
    f32().set(Array.from({ length: 512 }, (_, i) => (i < 256 ? lin(i / 255) * 1.6 : ((i - 256) / 255) ** 2.2 * 2.4)), P.lut >> 2);
  }

  // surfaces: colour of the chosen interior times the exposure of the eye
  function paint() {
    const x = Math.sqrt(exposure), F = f32(), I = i32();
    mats.forEach((m, i) => {
      const p = E.material(i) >> 2, plain = ['lamp', 'shade', 'mirror', 'doorDark', 'doorSteel', 'leaf'].includes(m.name), L = now; let c = m.style && styled[m.style] ? hex(styled[m.style]) : m.color, l = [0, 0, 0];
      if (m.name === 'lamp' || m.name === 'shade') { const s = m.name === 'lamp' ? .6 + L.lamp * 3.4 : .1 + L.lamp * .75; l = c.map((v, k) => v * L.flat[k] * .6 + m.emissive[k] * s); c = [1, 1, 1]; }
      else if (plain) l = L.flat; if (m.name === 'leaf') l = L.flat.map((v, k) => v + L.sun[k] * .3);
      if (m.name === 'mirror') { c = [.5, .53, .54]; l = L.room; } if (m.name === 'curtain') c = c.map((v) => v * 1.2); const shine = m.name === 'lamp' || m.name === 'shade' ? 0 : { floor: .1, wood: .065, tile: .05, ceramic: .06, screen: .05, sofa: .015, cloth: .015, accent: .015, rug: .012, leafSolid: .05, lawn: .012, leaf: .01 }[m.name] ?? (m.metal > .6 ? .06 : .03); // the soft shine every surface has
      const e = x * (plain ? 1 : Math.sqrt(6) / (32767 * 128)), k = e * (m.tex ? 1 / (255 * 16384) : 1);
      F.set([...c.map((v) => Math.sqrt(v) * k), shine * e * e, ...l.map(Math.sqrt), 0], p); I.set([m.tex ? texId[m.tex] : -1, m.leaf ? 1 : 0, m.name === 'glass' ? 1 : m.name === 'mirror' ? 2 : 0, ['curtain', 'lamp', 'shade'].includes(m.name) ? 1 : 0], p + 8);
    });
  }
  async function light(L) {
    now = L; paint(); const [a, b, t] = L.around;
    for (const h of [a, b]) sky[h] ??= new Uint8Array((await pixels(P.sky[`around${h}`])).data.buffer);
    for (const h in sky) if (+h !== a && +h !== b) delete sky[h];
    const o = new Uint8Array(mem.buffer, P.bg, 2560 * 512 * 4), p = sky[a], q = sky[b], w = Math.round(t * 256); if (!w) o.set(p); else for (let i = 0; i < o.length; i++) o[i] = p[i] + ((q[i] - p[i]) * w >> 8);
    if (!L.quick) { E.shadows(P.sm, 2048, ...L.dir); for (let i = 0; i < 3; i++) E.sunlight(i); }
    for (let i = 0; i < 3; i++) E.relight(i, ...L.day, ...L.warm, ...L.sun, P.lut); tinted = '';
  }
  // Halton points: where in each screen point the next sample looks
  const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r - .5; };
  let spare = null;
  function draw(m) {
    if (m.buf) spare = m.buf; const t0 = performance.now(), { w, h, y0, y1, n, c } = m; if (m.exposure !== exposure) { exposure = m.exposure; paint(); }
    const go = (jx, jy) => { E.doors(c.door); E.camera(c.x, c.y, c.z, Math.sin(c.yaw), Math.cos(c.yaw), Math.sin(c.pitch), Math.cos(c.pitch), c.f * h, w, h, jx, jy); const k = E.raster(y0, y1); E.shade(y0, y1); E.reflect(y0, y1); E.glass(y0, y1, ...now.glass); return k; };
    let tris; if (!n) { E.fade(); tris = go(0, 0); E.copy(P.dst, y0, y1); } else { tris = go(halton(n, 2), halton(n, 3)); E.gather(P.sum, n, y0, y1, n === 1 ? 1 : 0); if (!m.show) { postMessage({ id: m.id, n, ms: performance.now() - t0 }); return; } E.settle(P.sum, P.dst, n, y0, y1); }
    // the page hands every picture's memory back, so that nothing piles up while walking
    const len = (y1 - y0) * w * 4, px = spare && spare.byteLength >= len && spare.byteLength < len * 3 ? spare : new ArrayBuffer(Math.ceil(len * 1.15 / 4) * 4); spare = null; new Uint8Array(px).set(new Uint8Array(mem.buffer, P.dst + y0 * w * 4, len)); postMessage({ id: m.id, n, y0, y1, w, h, px, tris, ms: performance.now() - t0 }, [px]);
  }
  let queue = Promise.resolve();
  onmessage = ({ data: m }) => { queue = queue.then(async () => {
    if (m.start) { const t = performance.now(); await start(m.start); postMessage({ ready: true, ms: performance.now() - t }); }
    else if (m.style) { styled = m.style; if (now) paint(); }
    else if (m.light) { const t = performance.now(); await light(m.light); postMessage({ lit: m.light.id, ms: performance.now() - t }); }
    else draw(m);
  }).catch((e) => postMessage({ error: String(e && e.stack || e) })); };
}
