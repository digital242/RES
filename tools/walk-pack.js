// Step 2 for the walk engine: thins the villa out, cuts it into small groups and writes one compact file.
// Usage: node walk-pack.js <work folder from walk-export.js> <output script>
import { MeshoptSimplifier as Simp, MeshoptClusterizer as Clus } from 'meshoptimizer';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
const [, , dir, out] = process.argv; await Simp.ready; await Clus.ready; Simp.useExperimentalFeatures = true;
const parts = JSON.parse(readFileSync(`${dir}/parts.json`)), f32 = (s) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }, u32 = (s) => new Uint32Array(f32(s).buffer);
const ATLAS = { site: 0, f1: 0, f2: 1, roof: 1 }, TEX = { floor: 'floor', wood: 'wood', sofa: 'fabric', cloth: 'fabric', accent: 'fabric', rug: 'rug', stone: 'stone', tile: 'tiles', paving: 'tiles', brick: 'brick', art1: 'art1', art2: 'art2' };
const STYLE = new Set(['wall', 'wood', 'floor', 'sofa', 'cloth', 'accent', 'rug', 'stone', 'tile']), LOOSE = { sofa: .0025, cloth: .0025, accent: .002, ceramic: .0015, pot: .002, rock: .006, leafSolid: .003, curtain: .002, brass: .001, shade: .001 };
const UV = [[], []], mats = [], matId = {}, V = [], T = [], M = []; let nv = 0, before = 0, after = 0; const report = {};
const lo = [-20, -2, -20], RANGE = 80, dv = new DataView(new ArrayBuffer(40)); // positions: 65536 steps over 80 m = 1.2 mm
for (const p of parts) {
  const [g, name0] = p.name.split('-'), lawn = !p.leaf && !p.door && !name0, name = p.leaf ? `leaf${p.color.map((v) => v.toFixed(2))}` : lawn ? 'lawn' : p.door ? (p.metal > .9 ? 'doorSteel' : 'doorDark') : name0;
  const pos = f32(p.pos), nor = f32(p.nor), uv = f32(p.uv), uv1 = p.uv1 ? f32(p.uv1) : Float32Array.from({ length: p.count * 2 }, (_, i) => (lawn ? (i & 1 ? (pos[(i >> 1) * 3 + 2] + 14) / 40 : (pos[(i >> 1) * 3] + 13.5) / 40) : 0)), rep = p.rep || [1, 1]; let idx = p.idx ? u32(p.idx) : Uint32Array.from({ length: p.count }, (_, i) => i);
  // weld equal corners
  const key = new Map(), remap = new Uint32Array(p.count), P = [], A = []; const q = (v, s) => Math.round(v * s);
  const textured = TEX[name] || p.leaf || lawn;
  for (let i = 0; i < p.count; i++) {
    const u = textured && !lawn ? [uv[i * 2] * rep[0], uv[i * 2 + 1] * rep[1]] : lawn ? [pos[i * 3] / 3, pos[i * 3 + 2] / 3] : [0, 0];
    const k = [q(pos[i * 3], 2e3), q(pos[i * 3 + 1], 2e3), q(pos[i * 3 + 2], 2e3), q(nor[i * 3], 12), q(nor[i * 3 + 1], 12), q(nor[i * 3 + 2], 12), q(u[0], 1e3), q(u[1], 1e3), q(uv1[i * 2], 16384), q(uv1[i * 2 + 1], 16384)].join();
    let n = key.get(k); if (n === undefined) { key.set(k, n = P.length / 3); P.push(q(pos[i * 3], 2e3) / 2e3, q(pos[i * 3 + 1], 2e3) / 2e3, q(pos[i * 3 + 2], 2e3) / 2e3); // exactly equal, or seams tear open
    A.push(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2], u[0], u[1], uv1[i * 2], uv1[i * 2 + 1]); } remap[i] = n;
  }
  idx = idx.map((i) => remap[i]); const Pf = new Float32Array(P), Af = new Float32Array(A), b0 = idx.length / 3; before += b0;
  if (!p.leaf && !lawn) {
    const scale = Simp.getScale(Pf, 3), err = (LOOSE[name] || .0015) / scale;
    [idx] = Simp.simplifyWithAttributes(idx, Pf, 3, Af, 7, [.02, .02, .02, .05, .05, 2, 2].map((w) => w * (LOOSE[name] ? 1.2 : 1)), null, 0, err, []);
  }
  after += idx.length / 3; report[name] = (report[name] || 0) + idx.length / 3;
  const style = STYLE.has(name) ? name : null, mk = name; let mi = matId[mk];
  if (mi === undefined) { mi = matId[mk] = mats.length; mats.push({ name: p.leaf ? 'leaf' : name, style, tex: p.leaf ? 'leaves' : lawn ? 'grass' : TEX[name] || null, color: p.color, emissive: p.emissive, two: p.two, leaf: p.leaf, metal: p.metal }); }
  const atlas = p.leaf ? 3 : lawn ? 2 : ['lamp', 'shade', 'mirror', 'glass'].includes(name) || p.door ? 3 : ATLAS[g];
  if (atlas < 2) for (const i of idx) UV[atlas].push(A[i * 7 + 5], A[i * 7 + 6]);
  const B = Clus.buildMeshlets(idx, Pf, 3, 64, 124, p.two ? 0 : .3);
  for (let i = 0; i < B.meshletCount; i++) {
    const m = Clus.extractMeshlet(B, i);
    M.push({ v: nv, t: T.length / 3, vc: m.vertices.length, tc: m.triangles.length / 3, mat: mi, door: p.door, atlas, two: p.two ? 1 : 0, src: B, i, Pf });
    let ou = 0, ow = 0; if (textured && !lawn) { const mid = (k) => { const v = Array.from(m.vertices, (n) => A[n * 7 + k]); return Math.floor((Math.min(...v) + Math.max(...v)) / 2); }; ou = mid(3); ow = mid(4); } // whole repeats can go: the picture stays the same
    for (const n of m.vertices) {
      for (let k = 0; k < 3; k++) dv.setUint16(k * 2, Math.min(65535, Math.max(0, Math.round((P[n * 3 + k] - lo[k]) / RANGE * 65535))), true);
      let [x, y, z] = [A[n * 7], A[n * 7 + 1], A[n * 7 + 2]]; const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; x /= s; y /= s; z /= s; if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)];
      dv.setInt8(6, Math.round(x * 127)); dv.setInt8(7, Math.round(y * 127)); for (const [k, v] of [[8, A[n * 7 + 3] - ou], [10, A[n * 7 + 4] - ow]]) { if (Math.abs(v) >= 32) throw new Error('surface picture repeats too often'); dv.setInt16(k, Math.round(v * 1023), true); }
      dv.setUint16(12, Math.min(65535, Math.max(0, Math.round(A[n * 7 + 5] * 65535))), true); dv.setUint16(14, Math.min(65535, Math.max(0, Math.round(A[n * 7 + 6] * 65535))), true); V.push(Buffer.from(dv.buffer.slice(0, 16)));
    }
    nv += m.vertices.length; for (const t of m.triangles) T.push(t);
  }
}
const cache = new Map(), head = Buffer.alloc(16), G = Buffer.alloc(M.length * 48); [nv, T.length / 3, M.length, 0].forEach((v, i) => head.writeUInt32LE(v, i * 4));
M.forEach((m, i) => {
  if (!cache.has(m.src)) cache.set(m.src, Clus.computeMeshletBounds(m.src, m.Pf, 3)); const b = [].concat(cache.get(m.src))[m.i], o = i * 48;
  G.writeUInt32LE(m.v, o); G.writeUInt32LE(m.t, o + 4); [m.vc, m.tc, m.mat, m.door, m.atlas, m.two].forEach((v, k) => G.writeUInt8(v, o + 8 + k));
  [b.centerX, b.centerY, b.centerZ, b.radius, b.coneAxisX, b.coneAxisY, b.coneAxisZ, m.two ? 2 : b.coneCutoff].forEach((v, k) => G.writeFloatLE(v, o + 16 + k * 4));
});
const rows = Buffer.concat(V), cols = Buffer.alloc(nv * 20); for (let k = 0; k < 8; k++) { let last = 0; for (let i = 0; i < nv; i++) { const v = rows.readUInt16LE(i * 16 + k * 2); cols.writeUInt16LE((v - last) & 65535, (k * nv + i) * 2); last = v; } }
const tri = Buffer.alloc(Math.ceil(T.length / 4) * 4); tri.set(T); const all = Buffer.concat([head, G, cols, tri]), gz = gzipSync(all, { level: 9 });
// Everything the walk needs in one script: it then also loads by double-click. Pictures are made smaller with ImageMagick.
const files = { villa: gz.toString('base64') }, V0 = new URL('source/assets/villa/', import.meta.url).pathname;
const pic = (name, from, size, q, format = 'webp') => { const o = `${dir}/w-${name}.${format}`; execFileSync('convert', [from, '-resize', `${size}x${size}`, '-quality', q, o]); files[name] = `data:image/${format};base64,${readFileSync(o).toString('base64')}`; };
for (const [n, s, q] of [['floor', 1024, 84], ['wood', 1024, 84], ['tiles', 512, 80], ['stone', 512, 82], ['fabric', 512, 78], ['rug', 512, 78], ['brick', 512, 78], ['grass', 512, 76]]) pic(n, `${V0}${n}.webp`, s, q);
for (const n of ['leaves', 'art1', 'art2']) pic(n, `${dir}/${n}.png`, 256, 90);
['low', 'high'].forEach((n, i) => writeFileSync(`${dir}/uv-${n}.bin`, Buffer.from(new Float32Array(UV[i]).buffer))); execFileSync('python3', [new URL('walk-light.py', import.meta.url).pathname, dir, V0]);
for (const n of ['low_day', 'low_lamp', 'high_day', 'high_lamp', 'lawn_day', 'lawn_lamp']) files[n] = `data:image/webp;base64,${readFileSync(`${n.startsWith('lawn') ? V0 : `${dir}/`}${n}.webp`).toString('base64')}`;
for (const h of [6, 8, 12, 16, 18, 19, 20, 22]) files[`around${h}`] = `data:image/webp;base64,${readFileSync(`${dir}/around-${h}.webp`).toString('base64')}`;
const js = `// The villa for the walk: made by tools/walk-pack.js\nwindow.OBE_WALK = ${JSON.stringify({ materials: mats, files })};\n`; writeFileSync(out, js); console.log('script', js.length, Object.entries(files).map(([k, v]) => `${k} ${v.length >> 10}k`).join(', '));
console.log({ before, after, vertices: nv, groups: M.length, raw: all.length, gz: gz.length }); console.log(Object.entries(report).sort((a, b) => b[1] - a[1]).map((e) => e.join(' ')).join(', ')); console.log(mats.map((m, i) => i + m.name + ':' + (m.tex || '-')).join(' '));
