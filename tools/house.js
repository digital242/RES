// Models the villa in metres from the 13.0 x 12.5 m floor plans and the facade photo, and writes it for bake.py.
// x runs left to right seen from the street, z runs from the back wall (0) to the front (12.5).
// Usage: node house.js <folder with the cloth pieces> <out folder>
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { ROOMS, F1, F2, ROOF, CLEAR } from '../js/plan.js';

const [, , IN, OUT] = process.argv;
const CLOTH = Object.fromEntries(['pillow', 'cushion', 'duvet', 'throw'].map((n) => [n, JSON.parse(readFileSync(`${IN}/${n}.json`))]));
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646, span = (a, b) => a + rand() * (b - a);

/* ---------- geometry collector: everything is merged per group and material ---------- */
const NO_UV = new Set(['art1', 'art2', 'curtain']);
class Builder {
  constructor() { this.bins = {}; this.colliders = { 1: [], 2: [] }; this.base = new THREE.Matrix4(); this.g = 'f1'; this.y = 0; this.lights = []; }
  light(kind, x, y, z, more = {}) { const v = new THREE.Vector3(x, y, z).applyMatrix4(this.base); this.lights.push({ kind, p: v.toArray(), g: this.g, ...more }); return this; }
  // Following parts are placed relative to this point; ry turns them.
  at(x, z, ry = 0, level = this.level) {
    this.level = level; this.y = level === 2 ? F2 : level === 1 ? F1 : 0;
    this.g = level === 2 ? 'f2' : level === 1 ? 'f1' : 'site';
    this.p = { x, z, ry };
    this.base.makeRotationY(ry).setPosition(x, this.y, z);
    return this;
  }
  add(mat, geo, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, own = false) {
    if (geo.index) geo = geo.toNonIndexed();
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);
    geo.applyMatrix4(m.premultiply(this.base));
    if (!own && !NO_UV.has(mat)) boxUV(geo);
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    ((this.bins[this.g] ??= {})[mat] ??= []).push(geo);
    return this;
  }
  box(mat, w, h, d, x = 0, y = 0, z = 0, ry = 0) { return this.add(mat, new THREE.BoxGeometry(w, h, d), x, y + h / 2, z, ry); }
  soft(mat, w, h, d, x = 0, y = 0, z = 0, r = .06, ry = 0) {
    return this.add(mat, new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2) * .98), x, y + h / 2, z, ry);
  }
  cyl(mat, r, h, x = 0, y = 0, z = 0, r2 = r, seg = 28) { return this.add(mat, new THREE.CylinderGeometry(r2, r, h, seg), x, y + h / 2, z); }
  ball(mat, r, x = 0, y = 0, z = 0) { return this.add(mat, new THREE.SphereGeometry(r, 20, 14), x, y, z); }
  shadow() { return this; } // contact shadows now come from the light bake
  // One of the simulated cloth pieces from cloth.py
  cloth(mat, name, x, y, z, ry = 0, rx = 0, rz = 0, s = [1, 1, 1]) {
    const d = CLOTH[name], g = new THREE.BufferGeometry();
    for (const [k, v, n] of [['position', d.p, 3], ['normal', d.n, 3], ['uv', d.u, 2]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(v), n));
    g.scale(...s); return this.add(mat, g, x, y, z, ry, rx, rz, true);
  }
  // Upholstered block: rounded, slightly domed, with a piped seam. crown is the bulge in metres.
  cushion(mat, w, h, d, x = 0, y = 0, z = 0, { r = .05, crown = .025, ry = 0, rx = 0, seam = true, lie = 'y' } = {}) {
    r = Math.min(r, w / 2 - .001, h / 2 - .001, d / 2 - .001);
    let g = new THREE.BoxGeometry(2, 2, 2, 12, 6, 12); g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g, 1e-4);
    const p = g.attributes.position, half = [w / 2, h / 2, d / 2], v = [0, 0, 0], q = span(0, 9);
    for (let i = 0; i < p.count; i++) {
      const u = [p.getX(i), p.getY(i), p.getZ(i)];
      for (let k = 0; k < 3; k++) v[k] = Math.sign(u[k]) * (1 - (1 - Math.abs(u[k])) ** 1.7) * half[k];
      const inn = v.map((c, k) => clampTo(c, half[k] - r)), dir = v.map((c, k) => c - inn[k]), l = Math.hypot(...dir) || 1;
      for (let k = 0; k < 3; k++) v[k] = inn[k] + dir[k] / l * Math.min(l, r);
      const ax = v[0] / half[0], ay = v[1] / half[1], az = v[2] / half[2], ripple = 1 + .22 * Math.sin(v[0] * 13 + q) * Math.sin(v[2] * 11 + v[1] * 9 + q * 2);
      const o = lie === 'y' ? [ax, az] : [ax, ay], bulge = crown * (1 - o[0] ** 4) * (1 - o[1] ** 4) * ripple;
      if (lie === 'y') v[1] += Math.sign(ay) * bulge * Math.abs(ay); else v[2] += Math.sign(az) * bulge * Math.abs(az);
      p.setXYZ(i, ...v);
    }
    g.computeVertexNormals(); const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, 0));
    this.add(mat, g, x, y + h / 2, z, ry, rx);
    if (seam) {
      const e = .004, W = w / 2 - e, a = lie === 'y' ? d / 2 - e : h / 2 - e, pts = [];
      for (let i = 0; i < 28; i++) { const t = i / 28 * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), f = (n) => Math.sign(n) * Math.abs(n) ** .22; const A = f(c) * W, B2 = f(s) * a; pts.push(lie === 'y' ? new THREE.Vector3(A, h * .24, B2) : new THREE.Vector3(A, B2, d * .24)); }
      this.add(mat, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 40, .0055, 5, true), x, y + h / 2, z, ry, rx);
    }
    void m; return this;
  }
  // Box given by its min and max corners in house coordinates.
  span(group, mat, x0, x1, y0, y1, z0, z1) {
    const b = this.base, g = this.g; this.base = new THREE.Matrix4(); this.g = group;
    this.box(mat, x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, y0, (z0 + z1) / 2);
    this.base = b; this.g = g; return this;
  }
  block(w, d, x = 0, z = 0) { // solid footprint for walking
    const { x: px, z: pz, ry } = this.p, c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
    const cx = px + x * Math.cos(ry) + z * Math.sin(ry), cz = pz - x * Math.sin(ry) + z * Math.cos(ry);
    const hw = (w * c + d * s) / 2, hd = (w * s + d * c) / 2;
    this.colliders[this.level].push([cx - hw, cz - hd, cx + hw, cz + hd]);
    return this;
  }
}
const clampTo = (v, m) => Math.min(m, Math.max(-m, v));
function boxUV(geo) { // projected along the main axis of each triangle, in metres
  const p = geo.attributes.position, uv = new Float32Array(p.count * 2), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c);
    const ax = Math.abs(b.x), ay = Math.abs(b.y), az = Math.abs(b.z);
    for (let k = i; k < i + 3; k++) {
      if (ay >= ax && ay >= az) { uv[k * 2] = p.getX(k); uv[k * 2 + 1] = p.getZ(k); }
      else if (ax > az) { uv[k * 2] = p.getZ(k); uv[k * 2 + 1] = p.getY(k); }
      else { uv[k * 2] = p.getX(k); uv[k * 2 + 1] = p.getY(k); }
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/* ---------- walls ---------- */
// axis 'x': the wall runs along x between a and b and is c0..c1 thick in z. axis 'z' swaps them.
// openings: [from, to, bottom, top, walkable]
// The lining of an outer wall only gets a board on its room side.
const trim = (a, b, e) => (a === .16 ? [a, b + e] : b === 12.84 || b === 12.34 || b === 10.74 ? [a - e, b] : [a - e, b + e]);
function wall(B, level, axis, c0, c1, a, b, mat, open = [], top = CLEAR[level]) {
  const y = level === 2 ? F2 : F1, g = level === 2 ? 'f2' : 'f1';
  const put = (u0, u1, v0, v1) => {
    if (u1 - u0 < .005 || v1 - v0 < .005) return;
    axis === 'x' ? B.span(g, mat, u0, u1, y + v0, y + v1, c0, c1) : B.span(g, mat, c0, c1, y + v0, y + v1, u0, u1);
    if (mat === 'wall' && v0 === 0 && v1 > .3) { const e = .012, [d0, d1] = trim(c0, c1, e); axis === 'x' ? B.span(g, 'ceil', u0, u1, y, y + .09, d0, d1) : B.span(g, 'ceil', d0, d1, y, y + .09, u0, u1); }
  };
  const solid = (u0, u1) => u1 - u0 > .01 && B.colliders[level].push(axis === 'x' ? [u0, c0, u1, c1] : [c0, u0, c1, u1]);
  let u = a, s = a;
  for (const [o0, o1, v0, v1, walk] of [...open].sort((p, q) => p[0] - q[0])) {
    put(u, o0, 0, top); put(o0, o1, 0, v0); put(o0, o1, v1, top); u = o1;
    if (walk) { solid(s, o0); s = o1; }
  }
  put(u, b, 0, top); solid(s, b);
}
// Window frame and glass across an opening; cols are the mullion positions from 0 to 1.
function glaze(B, level, axis, c, a, b, v0, v1, cols = [.5], rows = [], frameMat = 'dark', only) {
  const y = level === 2 ? F2 : F1, g = level === 2 ? 'f2' : 'f1', t = .05, d = .07;
  const put = (m, u0, u1, w0, w1, dd) => axis === 'x'
    ? B.span(g, m, u0, u1, y + w0, y + w1, c - dd / 2, c + dd / 2) : B.span(g, m, c - dd / 2, c + dd / 2, y + w0, y + w1, u0, u1);
  put(frameMat, a, b, v0, v0 + t, d); put(frameMat, a, b, v1 - t, v1, d);
  put(frameMat, a, a + t, v0, v1, d); put(frameMat, b - t, b, v0, v1, d);
  for (const k of cols) { const u = a + (b - a) * k; put(frameMat, u - t / 2, u + t / 2, v0, v1, d); }
  for (const k of rows) { const v = v0 + (v1 - v0) * k; put(frameMat, a, b, v - t / 2, v + t / 2, d); }
  const [g0, g1] = only || [a, b];
  put('glass', g0, g1, v0, v1, .012);
}
function curtains(B, level, axis, c, a, b, h, width = .55) {
  B.at(0, 0, 0, level);
  for (const [s, e] of [[a - .12, a - .12 + width], [b + .12 - width, b + .12]]) {
    const n = 110, geo = new THREE.PlaneGeometry(1, h, n, 5), p = geo.attributes.position, uv = geo.attributes.uv, pleats = Math.round(width / .085), q = span(0, 6), run = [];
    for (let i = 0, L = 0, o = null; i <= n; i++) { const t = i / n, w = Math.sin(t * pleats * 6.283 + Math.sin(t * 9 + q) * .7) * .038, u = s + (e - s) * t; if (o) L += Math.hypot(u - o[0], w - o[1]); o = [u, w]; run.push([u, w, L]); }
    for (let i = 0; i < p.count; i++) {
      const [u, w, L] = run[i % (n + 1)], v = p.getY(i) / h + .5, k = .72 + .28 * (1 - v) + .05 * Math.sin(v * 5 + u * 20), off = c + w * k;
      axis === 'x' ? p.setXYZ(i, u, v * h + .015, off) : p.setXYZ(i, off, v * h + .015, u); uv.setXY(i, L, v * h);
    }
    geo.computeVertexNormals(); B.add('curtain', geo);
  }
  const y = h + .02, rod = new THREE.CylinderGeometry(.011, .011, b - a + .4, 8).rotateZ(Math.PI / 2); if (axis === 'x') B.add('metal', rod, (a + b) / 2, y, c);
}
// Inner door: frame plus a leaf standing open. dir is the side the leaf swings to.
function door(B, level, axis, c, a, b, dir, hinge = 0) {
  const y = level === 2 ? F2 : F1, g = level === 2 ? 'f2' : 'f1', h = 2.3, t = .05, d = .18;
  const put = (m, u0, u1, v0, v1, c0, c1) => axis === 'x'
    ? B.span(g, m, u0, u1, y + v0, y + v1, c0, c1) : B.span(g, m, c0, c1, y + v0, y + v1, u0, u1);
  put('wood', a, a + t, 0, h, c - d / 2, c + d / 2); put('wood', b - t, b, 0, h, c - d / 2, c + d / 2); put('wood', a, b, h - t, h, c - d / 2, c + d / 2);
  const w = b - a - .1, u = hinge ? b - .09 : a + .05, c0 = dir > 0 ? c + .07 : c - .07 - w;
  put('wood', u, u + .04, .01, h - t, c0, c0 + w);
  const k = dir > 0 ? c0 + w - .08 : c0 + .08;
  put('metal', u - .05, u + .09, 1, 1.03, k - .05, k + .05);
}

/* ---------- plants: tree and shrub leaves are added in the browser (js/garden.js) ---------- */
function tree(B, x, z, h) { B.at(x, z, 0, 0).cyl('bark', .16 * h / 6, h * .5, 0, 0, 0, .08 * h / 6, 9); }
function boulder(B, x, z, r) {
  const g = new THREE.IcosahedronGeometry(r, 2), p = g.attributes.position, a = span(0, 9);
  for (let i = 0; i < p.count; i++) {
    const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i), k = 1 + .16 * Math.sin(X / r * 3 + a) * Math.cos(Z / r * 3.4 + a) + .1 * Math.sin(Y / r * 5 + a);
    p.setXYZ(i, X * k * 1.25, Y * k * .72, Z * k);
  }
  g.computeVertexNormals(); B.at(x, z, a, 0).add('rock', g, 0, r * .45, 0);
}
function pottedPlant(B, h = 1.3) { // fiddle-leaf fig: broad, folded, drooping leaves
  B.block(.4, .4).add('pot', new THREE.LatheGeometry([[0, 0], [.13, 0], [.15, .015], [.205, .34], [.2, .355], [.185, .355], [.18, .31], [0, .31]].map(([a, b]) => new THREE.Vector2(a, b)), 32));
  const stem = new THREE.CatmullRomCurve3([[0, .3, 0], [.02, .3 + h * .3, .015], [-.015, .3 + h * .6, -.01], [.02, .28 + h * .92, .02]].map((p) => new THREE.Vector3(...p)));
  B.add('bark', new THREE.TubeGeometry(stem, 10, .012, 6));
  const n = Math.round(15 + h * 9);
  for (let i = 0; i < n; i++) {
    const k = i / n, L = .3 * (1 - k * .35) * span(.85, 1.1), W = L * .34, g = new THREE.PlaneGeometry(1, 1, 6, 8), p = g.attributes.position, up = .25 + k * .95, droop = span(.5, 1) * (1.15 - k * .6);
    for (let j = 0; j < p.count; j++) {
      const s = p.getX(j) * 2, t = p.getY(j) + .5, wd = W * Math.sin(Math.PI * Math.min(1, t * .93 + .05)) ** .7 * (.72 + .45 * t), a = up - droop * t * t;
      const wave = Math.sin(t * 17 + i) * .006 * Math.abs(s);
      p.setXYZ(j, s * wd, L * t * Math.sin(up - droop * t * .5) + Math.abs(s) ** 1.4 * W * .28 + wave, .035 + L * t * Math.cos(a * .8));
    }
    g.computeVertexNormals(); const c = stem.getPoint(.25 + .75 * k); B.add('leafSolid', g, c.x, c.y, c.z, i * 2.4 + span(-.3, .3));
  }
  return B;
}

/* ---------- furniture. Local z+ is the front of each piece ---------- */
function bed(B, w = 1.8) {
  const k = w / 1.8;
  B.block(w, 2.1, 0, 1.05).soft('wood', w + 1.3, 1.15, .05, 0, .1, .03, .012)
    .soft('wood', w + .1, .2, 2.08, 0, .1, 1.13, .015).box('metal', w - .3, .1, 1.8, 0, 0, 1.13).cushion('cloth', w + .02, .24, 1.99, 0, .27, 1.13, { r: .06, crown: .005 });
  for (const s of [-1, 0, 1]) B.cushion('sofa', (w + .1) / 3 - .006, .82, .09, s * (w + .1) / 3, .4, .1, { r: .035, crown: .014, lie: 'z', seam: false });
  B.cloth('cloth', 'duvet', 0, 0, 1.14, 0, 0, 0, [k, 1, 1]).cloth('accent', 'throw', 0, .004, 1.14, 0, 0, 0, [k, 1, 1]);
  for (const s of [-1, 1]) {
    B.cloth('cloth', 'pillow', s * w * .245, .69, .33, s * .05, .95).cloth('cloth', 'pillow', s * w * .25, .645, .47, s * -.06, .62).cloth(s > 0 ? 'accent' : 'sofa', 'cushion', s * w * .19, .73, .64, s * .16, 1.12);
    const x = s * (w / 2 + .35);
    B.soft('wood', .48, .4, .4, x, .1, .25, .008).box('metal', .44, .1, .34, x, 0, .24).box('metal', .465, .006, .01, x, .3, .447).block(.46, .4, x, .25)
      .cyl('brass', .062, .014, x, .5, .23).cyl('brass', .007, .24, x, .51, .23, .007, 10).cyl('shade', .13, .19, x, .7, .23, .095, 32).light('table', x, .79, .23);
  }
  return B;
}
function wardrobe(B, w, d = .55, h = 2.5) {
  B.box('wood', w, h, d).block(w, d);
  const n = Math.max(2, Math.round(w / .55));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + w * (i + .5) / n;
    B.box('wood', w / n - .012, h - .1, .02, x, .06, d / 2 + .01).box('metal', .015, .5, .02, x + (i % 2 ? -1 : 1) * (w / n / 2 - .06), .95, d / 2 + .03);
  }
  return B;
}
function sofa(B, w, d = .95, seats = 3) {
  B.block(w, d).cushion('sofa', w - .04, .2, d - .04, 0, .1, 0, { r: .025, crown: 0, seam: false }).cushion('sofa', w - .04, .5, .16, 0, .26, -d / 2 + .1, { r: .05, crown: .01, lie: 'z', seam: false });
  for (const s of [-1, 1]) B.cushion('sofa', .16, .48, d, s * (w / 2 - .08), .1, 0, { r: .05, crown: .006 });
  const sw = (w - .33) / seats;
  for (let i = 0; i < seats; i++) {
    const x = -w / 2 + .165 + sw * (i + .5);
    B.cushion('sofa', sw - .008, .17, d - .22, x, .29, .1, { r: .05, crown: .03 }).cushion('sofa', sw - .02, .46, .17, x, .45, -d / 2 + .28, { r: .065, crown: .045, lie: 'z', rx: -.16 });
  }
  B.cloth('accent', 'cushion', -w / 2 + .42, .69, -d / 2 + .47, .28, 1.2).cloth('cloth', 'cushion', w / 2 - .42, .69, -d / 2 + .47, -.25, 1.22).cloth('cloth', 'cushion', -w / 2 + .72, .67, -d / 2 + .53, .1, 1.1, 0, [.85, .9, .85]);
  for (const a of [-1, 1]) for (const b of [-1, 1]) B.box('metal', .03, .1, .03, a * (w / 2 - .1), 0, b * (d / 2 - .1));
  return B;
}
function chair(B, x, z, ry, mat = 'sofa') {
  const p = { ...B.p }, c = Math.cos(p.ry), s = Math.sin(p.ry);
  B.at(p.x + x * c + z * s, p.z - x * s + z * c, p.ry + ry);
  B.block(.4, .4).cushion(mat, .47, .075, .46, 0, .41, .01, { r: .034, crown: .014 });
  const back = new THREE.BoxGeometry(.5, .36, .035, 10, 6, 1), q = back.attributes.position; // curved back rest
  for (let i = 0; i < q.count; i++) { const X = q.getX(i), Y = q.getY(i); q.setXYZ(i, X * (1 - .1 * (Y / .18) ** 2), Y - X * X * .35, q.getZ(i) + X * X * 1.15 - Y * .16); }
  back.computeVertexNormals(); B.add(mat, back, 0, .66, -.235);
  for (const a of [-1, 1]) for (const b of [-1, 1]) { const g = new THREE.CylinderGeometry(.017, .011, .43, 10); g.translate(0, .215, 0); g.rotateX(b * -.1); g.rotateZ(a * .1); B.add('wood', g, a * .225, 0, b * .215); }
  for (const a of [-1, 1]) B.cyl('wood', .011, .32, a * .17, .4, -.215, .011, 8);
  return B.at(p.x, p.z, p.ry);
}
function pendant(B, x, z, drop = 1.1, r = .24) {
  const top = CLEAR[B.level]; 
  return B.cyl('metal', .008, drop, x, top - drop, z, .008, 6).add('brass', new THREE.SphereGeometry(r, 28, 12, 0, 6.3, 0, 1.5), x, top - drop - r * .85, z).ball('lamp', r * .42, x, top - drop - r * .75, z).light('pendant', x, top - drop - r * .95, z, { r });
}
function picture(B, mat, w, h, x, y, z, ry = 0) {
  const c = Math.cos(ry), s = Math.sin(ry);
  return B.box('metal', w + .05, h + .05, .03, x, y - .025, z, ry).add(mat, new THREE.PlaneGeometry(w, h), x + s * .018, y + h / 2, z + c * .018, ry);
}
function rug(B, w, d, x = 0, z = 0) { return B.soft('rug', w, .018, d, x, .001, z, .008); }
function bathroom(B, level, z0, z1) {
  const d = z1 - z0;
  B.at(0, 0, 0, level).box('tile', 2.9, .012, d, 1.71, 0, (z0 + z1) / 2)
    .box('stone', .012, 2.6, d - .04, .27, .01, (z0 + z1) / 2).box('stone', 2.86, 1.2, .012, 1.71, .01, z0 + .008);
  // glass-screened shower at the outer wall
  B.box('ceramic', .92, .05, d - .06, .74, .01, (z0 + z1) / 2).box('glass', .012, 2, d * .6, 1.22, .05, z0 + d * .3 + .03).box('metal', .025, 2, .025, 1.22, .05, z0 + d * .6 + .03)
    .cyl('steel', .012, 1.1, .32, 1, z0 + d * .5).box('steel', .34, .015, .015, .48, 2.1, z0 + d * .5).cyl('steel', .12, .015, .64, 2.08, z0 + d * .5);
  B.at(1.72, z0 + .3, 0, level).shadow(.4, .6).block(.4, .6).soft('ceramic', .4, .4, .18, 0, .36, -.17, .04).soft('ceramic', .36, .4, .5, 0, .01, .08, .12).soft('ceramic', .38, .04, .46, 0, .41, .1, .02);
  B.at(2.62, z0 + .27, 0, level).shadow(.9, .5).block(.95, .5).box('wood', .95, .5, .48, 0, .3).box('stone', 1, .04, .52, 0, .8).soft('ceramic', .46, .13, .34, 0, .84, .02, .06)
    .cyl('brass', .012, .26, 0, .84, -.18).box('brass', .02, .02, .14, 0, 1.08, -.12).box('mirror', .85, .95, .02, 0, 1.2, -.25).box('lamp', .85, .03, .04, 0, 2.18, -.24).light('strip', 0, 2.16, -.2, { l: .8, axis: 'x' });
}
function spots(B, level, pts, y = CLEAR[level]) { B.at(0, 0, 0, level); for (const [x, z] of pts) B.cyl('lamp', .036, .004, x, y - .005, z).add('ceil', new THREE.TorusGeometry(.043, .007, 8, 24), x, y - .003, z, 0, Math.PI / 2).light('spot', x, y - .03, z); }

/* ---------- the house ---------- */
function build(B) {
  const W = (l, ax, c0, c1, a, b, o, mat = 'wall') => wall(B, l, ax, c0, c1, a, b, mat, o);
  const OUT = { 1: 3.6, 2: 3.2 };
  const ext = (l, ax, out, inn, a, b, o) => { // stucco outside, painted inside
    const [o0, o1] = out, [i0, i1] = inn;
    wall(B, l, ax, o0, o1, a, b, 'stucco', o, OUT[l]); wall(B, l, ax, i0, i1, Math.max(a, .16), Math.min(b, b === 10.9 ? 10.74 : ax === 'z' ? 12.34 : b), 'wall', o); // stops short of the outer skin
  };
  // slabs
  B.span('f1', 'paving', 0, 13, 0, F1 - .02, 0, 12.5).span('f1', 'floor', .2, 12.8, F1 - .02, F1, .2, 10.9).span('f1', 'floor', .2, 4.7, F1 - .02, F1, 10.9, 12.3);
  B.span('f1', 'paving', 4.7, 13, F1 - .02, F1, 10.9, 12.5);
  const hole = [8.72, 3.99, 12.74, 6.37];
  for (const [x0, z0, x1, z1] of [[.17, .17, hole[0], 12.33], [hole[0], .17, 12.83, hole[1]], [hole[0], hole[3], 12.83, 10.75]]) {
    const zz = x0 < 1 ? [[z0, 10.75], [10.75, z1]] : [[z0, z1]];
    zz.forEach(([a, b], i) => { const e = i ? 4.7 : x1; B.span('f2', 'ceil', x0, e, 3.75, F2 - .02, a, b).span('f2', 'floor', x0, e, F2 - .02, F2, a, b); });
  }

  // outer walls, both floors
  const bathWin = { 1: [[4.55, 5.43, 1.55, 2.3], [6.56, 7.5, 1.55, 2.3]], 2: [[4.5, 5.4, 1.55, 2.3], [6.5, 7.4, 1.55, 2.3]] };
  const back = { 1: [[1.13, 3.4, 1.12, 2.5], [5.5, 7.85, .5, 2.6], [9.65, 11.95, .9, 2.6]], 2: [[1.1, 3.4, .9, 2.6], [5.4, 7.8, .5, 2.6], [9.65, 11.95, .9, 2.6]] };
  const tall = { 1: [.95, 4, .12, 2.95], 2: [.95, 4, .35, 2.9] };
  const mainOpen = { 1: [[5.6, 7.6, 0, 2.6, true], [9.25, 11.7, 0, 2.75]], 2: [[5.6, 7.1, 0, 2.6, true], [9.3, 11.7, 0, 2.6]] };
  for (const l of [1, 2]) {
    ext(l, 'z', [0, .16], [.16, .26], 0, 12.5, bathWin[l]);
    ext(l, 'x', [0, .16], [.16, .26], .16, 12.84, back[l]);
    ext(l, 'z', [12.84, 13], [12.74, 12.84], 0, 10.9, [[4.6, 5.8, .9, 2.9]]);
    ext(l, 'x', [12.34, 12.5], [12.24, 12.34], .16, 4.76, [tall[l]]);
    ext(l, 'z', [4.6, 4.76], [4.55, 4.6], 10.9, 12.34, []);
    ext(l, 'x', [10.74, 10.9], [10.64, 10.74], 4.7, 12.84, mainOpen[l]);
    for (const [a, b, v0, v1] of bathWin[l]) glaze(B, l, 'z', .1, a, b, v0, v1, []);
    for (const [a, b, v0, v1] of back[l]) glaze(B, l, 'x', .1, a, b, v0, v1, [.33, .67]);
    glaze(B, l, 'z', 12.9, 4.6, 5.8, .9, 2.9, [.5]);
    const [a, b, v0, v1] = tall[l]; glaze(B, l, 'x', 12.38, a, b, v0, v1, [.2, .6], l === 1 ? [.68] : [.2, .82]);
  }
  glaze(B, 1, 'x', 10.8, 9.25, 11.7, 0, 2.75, [.4, .97], [.78]);
  glaze(B, 2, 'x', 10.8, 9.3, 11.7, 0, 2.6, [.5], [.78]);
  glaze(B, 2, 'x', 10.8, 5.6, 7.1, 0, 2.6, [.5], [.82], 'dark', [5.6, 6.35]);
  // the balcony door is slid open on its right half; the fixed left half blocks the way
  B.colliders[2].push([5.6, 10.7, 6.35, 10.9]);

  // inner walls, first floor
  const D = (a, b) => [a, b, 0, 2.3, true];
  W(1, 'z', 4.06, 4.18, .26, .93); W(1, 'z', 4.06, 4.18, 3.2, 3.9);
  W(1, 'x', 3.9, 4.02, .26, 4.8);
  W(1, 'z', 8.59, 8.71, .26, 3.98, [D(2.78, 3.7)]); W(1, 'x', 3.86, 3.98, 8.71, 12.74);
  W(1, 'z', 3.16, 3.28, 4.02, 8.0, [D(4.98, 5.76), D(6.95, 7.77)]);
  W(1, 'x', 5.93, 6.05, .26, 4.75, [D(3.38, 4.32)]);
  W(1, 'x', 7.87, 7.99, .26, 3.28); W(1, 'z', 4.55, 4.75, 5.93, 10.9);
  W(1, 'x', 6.38, 6.5, 8.6, 12.74);
  door(B, 1, 'z', 8.65, 2.78, 3.7, 1, 1); door(B, 1, 'z', 3.22, 4.98, 5.76, -1, 1); door(B, 1, 'z', 3.22, 6.95, 7.77, -1, 1); door(B, 1, 'x', 5.99, 3.38, 4.32, 1, 1);
  // inner walls, second floor
  W(2, 'z', 4.53, 4.7, .26, 3.94); W(2, 'x', 3.82, 3.94, .26, 4.7, [D(3.32, 4.26)]);
  W(2, 'z', 3.16, 3.28, 3.94, 7.9, [D(4.88, 5.68), D(6.88, 7.7)]);
  W(2, 'x', 5.86, 5.98, .26, 4.7, [D(3.35, 4.3)]); W(2, 'x', 7.79, 7.91, .26, 3.28); W(2, 'z', 4.55, 4.7, 5.86, 10.9);
  W(2, 'z', 8.59, 8.71, .26, 3.98, [D(2.72, 3.6)]); W(2, 'x', 3.86, 3.98, 8.71, 12.74);
  W(2, 'x', 6.38, 6.5, 8.6, 12.74); W(2, 'z', 8.66, 8.78, 6.5, 10.64, [D(6.66, 7.56)]);
  door(B, 2, 'x', 3.88, 3.32, 4.26, -1, 1); door(B, 2, 'z', 3.22, 4.88, 5.68, -1, 1); door(B, 2, 'z', 3.22, 6.88, 7.7, -1, 1); door(B, 2, 'x', 5.92, 3.35, 4.3, 1, 1);
  door(B, 2, 'z', 8.65, 2.72, 3.6, 1, 1); door(B, 2, 'z', 8.72, 6.66, 7.56, 1, 0);

  // stairs: up along the front lane, landing at the window, back along the rear lane
  const rise = (F2 - F1) / 22;
  for (let i = 0; i < 11; i++) {
    const x = 8.85 + i * .236, y = F1 + rise * (i + 1);
    B.span('f1', 'wood', x, x + .27, y - .05, y, 5.2, 6.36);
    const x2 = 11.45 - i * .236, y2 = y + rise * 11;
    B.span('f1', 'wood', x2 - .27, x2, y2 - .05, y2, 4, 5.12);
  }
  B.span('f1', 'wood', 11.44, 12.74, F1 + rise * 11 - .12, F1 + rise * 11, 4, 6.37);
  for (let i = 0; i < 23; i++) B.span('f1', 'wood', 8.8 + i * .118, 8.835 + i * .118, F1, 3.7, 5.14, 5.18);
  B.colliders[1].push([8.72, 5.1, 11.45, 5.22], [8.72, 3.98, 8.8, 5.12]);
  B.colliders[2].push([8.72, 5.1, 11.45, 5.22], [8.68, 5.12, 8.78, 6.38]);
  B.span('f2', 'glass', 8.7, 8.715, F2, F2 + 1, 5.2, 6.36).span('f2', 'metal', 8.685, 8.73, F2 + 1, F2 + 1.04, 5.14, 6.38);

  facade(B); furnish(B); garden(B);
}

function facade(B) {
  // tall dark frame joining the two left windows, with the white panel between
  B.span('f1', 'dark', .8, .92, .45, 4.05, 12.48, 12.68).span('f1', 'dark', 4.03, 4.15, .45, 4.05, 12.48, 12.68).span('f1', 'dark', .8, 4.15, .42, .55, 12.48, 12.66);
  B.span('f1', 'dark', .92, 4.03, 3.42, 3.52, 12.48, 12.66).span('f1', 'stucco', .92, 4.03, 3.52, 4.05, 12.48, 12.6);
  B.span('f2', 'dark', .8, .92, 4.05, 7.25, 12.48, 12.68).span('f2', 'dark', 4.03, 4.15, 4.05, 7.25, 12.48, 12.68).span('f2', 'dark', .8, 4.15, 6.97, 7.25, 12.48, 12.68);
  B.span('f2', 'dark', .92, 4.03, 4.3, 4.38, 12.48, 12.66).span('f2', 'stucco', .92, 4.03, 4.05, 4.3, 12.48, 12.6);
  // white pier beside the door, right-hand column, wall lamp
  B.span('f1', 'stucco', 7.86, 8.5, F1, 3.6, 10.9, 11.35).span('f1', 'stucco', 12.45, 13, F1, 3.6, 10.9, 12.3).span('f2', 'stucco', 12.55, 13, F2, ROOF, 10.9, 12.2);
  B.span('f1', 'metal', 8.13, 8.23, 2.25, 2.5, 11.35, 11.43).span('f1', 'lamp', 8.14, 8.22, 2.235, 2.25, 11.36, 11.42); B.at(0, 0, 0, 1).light('table', 8.18, 1.72, 11.42);
  B.colliders[1].push([7.86, 10.9, 8.5, 11.35], [12.45, 10.9, 13, 12.3]); B.colliders[2].push([12.55, 10.9, 13, 12.2]);
  // fluted cladding
  const flute = (g, x0, x1, y0, y1) => {
    B.span(g, 'dark', x0, x1, y0, y1, 10.89, 10.93);
    for (let x = x0 + .04; x < x1 - .03; x += .098) B.span(g, 'dark', x, x + .055, y0, y1, 10.92, 10.98);
  };
  flute('f1', 8.5, 9.23, F1, 3.6); flute('f1', 11.72, 12.45, F1, 3.6);
  B.span('f1', 'dark', 9.23, 11.72, F1 + 2.75, 3.6, 10.89, 10.95); for (let y = 3.24; y < 3.58; y += .1) B.span('f1', 'dark', 9.23, 11.72, y, y + .055, 10.95, 11);
  flute('f2', 4.78, 5.58, F2, ROOF); flute('f2', 7.12, 9.28, F2, ROOF); flute('f2', 11.72, 12.55, F2, ROOF);
  B.span('f2', 'dark', 5.58, 7.12, F2 + 2.6, ROOF, 10.89, 10.95).span('f2', 'dark', 9.28, 11.72, F2 + 2.6, ROOF, 10.89, 10.95);
  // front door surround with the narrow window above it
  B.span('f1', 'dark', 5.5, 5.62, F1, F1 + 2.72, 10.72, 10.96).span('f1', 'dark', 7.58, 7.7, F1, F1 + 2.72, 10.72, 10.96).span('f1', 'dark', 5.5, 7.7, F1 + 2.6, F1 + 2.72, 10.72, 10.96)
    .span('f1', 'dark', 5.6, 7.6, F1 + 2.28, F1 + 2.34, 10.76, 10.92).span('f1', 'glass', 5.6, 7.6, F1 + 2.34, F1 + 2.6, 10.83, 10.84);
  // balcony with glass rail
  B.span('f2', 'stucco', 4.76, 13.35, 3.66, 3.98, 10.9, 13.05).span('f2', 'dark', 4.7, 13.42, 3.98, F2, 10.9, 13.12).span('f2', 'soffit', 4.77, 13.25, 3.6, 3.66, 10.9, 12.9);
  B.span('f2', 'tile', 4.76, 13.2, F2, F2 + .012, 10.9, 12.9);
  B.span('f2', 'glass', 4.8, 13.28, F2, F2 + 1.05, 12.95, 12.965).span('f2', 'glass', 13.27, 13.285, F2, F2 + 1.05, 10.92, 12.96).span('f2', 'glass', 4.8, 4.815, F2, F2 + 1.05, 12.5, 12.96);
  B.span('f2', 'dark', 4.78, 13.3, F2 + 1.05, F2 + 1.08, 12.94, 12.98).span('f2', 'dark', 13.26, 13.3, F2 + 1.05, F2 + 1.08, 10.92, 12.98).span('f2', 'dark', 4.78, 4.82, F2 + 1.05, F2 + 1.08, 12.5, 12.98);
  B.colliders[2].push([4.7, 12.88, 13.4, 13], [13.1, 10.9, 13.4, 13], [4.6, 10.9, 4.8, 13]);
  // roof
  B.span('roof', 'ceil', .17, 12.83, ROOF, ROOF + .12, .17, 12.33).span('roof', 'soffit', 4.76, 13.2, ROOF - .02, ROOF + .1, 10.9, 12.85);
  B.span('roof', 'stucco', 0, 4.86, ROOF + .004, 8.1, 0, 12.5).span('roof', 'dark', -.14, 5, 8.1, 8.2, -.14, 12.68).span('roof', 'dark', -.08, 4.94, 8.0, 8.1, -.08, 12.6);
  B.span('roof', 'stucco', 4.8, 13.24, ROOF + .1, 7.62, 0, 12.9).span('roof', 'dark', 4.86, 13.4, 7.62, 7.74, -.12, 13.04).span('roof', 'dark', 4.86, 13.34, 7.56, 7.62, -.06, 12.98);
  spots(B, 1, [[5.7, 11.5], [6.9, 11.5], [5.7, 12.4], [6.9, 12.4], [11, 11.6], [9.4, 11.6]], 3.15);
  const f = B.g; B.at(0, 0, 0, 2); B.g = 'roof'; for (const x of [6, 8.4, 10.8]) B.cyl('lamp', .036, .004, x, ROOF - F2 - .026, 11.7).light('spot', x, ROOF - F2 - .05, 11.7); B.g = f;
}

function furnish(B) {
  // kitchen
  B.at(0, 0, 0, 1);
  const run = (x0, x1, z0, z1, fx, fz) => {
    B.box('wood', x1 - x0, .8, z1 - z0, (x0 + x1) / 2, .08, (z0 + z1) / 2).box('stone', x1 - x0 + .03, .04, z1 - z0 + .03, (x0 + x1) / 2, .88, (z0 + z1) / 2);
    B.colliders[1].push([x0, z0, x1, z1]);
    const along = fz ? x1 - x0 : z1 - z0, n = Math.round(along / .6);
    for (let i = 1; i < n; i++) fz ? B.box('metal', .008, .76, .006, x0 + along * i / n, .1, fz > 0 ? z1 + .001 : z0 - .001) : B.box('metal', .006, .76, .008, x1 + .001, .1, z0 + along * i / n);
  };
  run(.26, 4.06, .26, .88, 0, 1); run(.26, .88, .88, 3.28, 1, 0); run(.26, 3.2, 3.28, 3.9, 0, -1);
  B.box('steel', .7, .02, .42, 2.25, .905, .56).box('metal', .6, .03, .32, 2.25, .9, .56).cyl('steel', .015, .32, 2.25, .92, .34).box('steel', .02, .02, .2, 2.25, 1.23, .43)
    .box('screen', .56, .015, .62, .58, .92, 1.95).box('metal', .5, .06, .9, .52, 1.95, 1.95).box('metal', .22, 1, .3, .4, 2, 1.95)
    .box('wood', .34, .75, 1.0, .44, 1.5, 1.0).box('wood', .34, .75, .7, .44, 1.5, 2.85).box('stone', .012, .6, 2.4, .27, .92, 2.08).box('lamp', .03, .015, .95, .55, 1.485, 1.0).light('strip', .55, 1.47, 1.0, { l: .9, axis: 'z' });
  B.box('steel', .82, 2, .66, 3.62, 0, 3.55).box('metal', .008, 1.9, .01, 3.62, .05, 3.215).box('metal', .02, .7, .03, 3.57, .9, 3.2).box('metal', .02, .7, .03, 3.67, .9, 3.2).box('wood', .9, .75, .64, 3.6, 2.05, 3.57);
  B.colliders[1].push([3.2, 3.2, 4.06, 3.9]);
  for (const [x, h, r] of [[1.1, .24, .06], [1.27, .16, .07], [3.4, .2, .08]]) B.cyl('pot', r, h, x, .92, .5);
  // dining: round table, eight chairs
  B.at(6.45, 2.05, 0, 1); rug(B, 3.3, 3.2);
  B.shadow(1.9, 1.9).block(1.3, 1.3).cyl('wood', .92, .045, 0, .72, 0, .92, 56).cyl('wood', .3, .7, 0, .02, 0, .1).cyl('wood', .42, .03, 0, .01, 0).cyl('pot', .07, .2, 0, .765, 0, .05);
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; chair(B, Math.sin(a) * 1.2, Math.cos(a) * 1.2, a + Math.PI); }
  pendant(B, 0, 0, 1.25, .34);
  // living
  B.at(9.9, 8.55, 0, 1); rug(B, 3.3, 2.7);
  B.at(9.95, 6.98, 0, 1); sofa(B, 2.3);
  B.at(8.15, 8.7, Math.PI / 2, 1); sofa(B, 2.1);
  B.at(10, 8.65, 0, 1).shadow(1.1, .8).block(1.1, .7).soft('stone', 1.15, .07, .75, 0, .32, 0, .03).box('wood', .8, .3, .5, 0, .02).cyl('pot', .06, .16, -.25, .39, 0, .08).soft('accent', .28, .03, .2, .2, .39, .05, .01);
  B.at(12.5, 8.6, -Math.PI / 2, 1).block(3.6, .4).soft('wood', 3.6, .34, .4, 0, .22, 0, .02).box('wood', 4.08, 3.245, .03, 0, .05, -.21).box('screen', 1.75, 1, .04, 0, 1.05, -.17).box('lamp', 3.4, .02, .03, 0, .19, -.15).light('strip', 0, .17, -.12, { l: 3.3, axis: 'z' });
  for (let i = 0; i < 27; i++) B.box('wood', .05, 3.245, .03, -1.99 + i * .153, .05, -.18);
  B.cyl('pot', .08, .26, -1.4, .56, 0, .05).cyl('ceramic', .1, .16, 1.4, .56, 0, .07);
  pendant(B.at(10, 8.6, 0, 1), 0, 0, .35, .26);
  B.at(5.15, 7.2, 0, 1); pottedPlant(B, 1.7);
  B.at(12.3, 10.2, 0, 1); pottedPlant(B, 1.5);
  picture(B.at(4.77, 8.7, 0, 1), 'art1', .95, 1.25, 0, 1.15, 0, Math.PI / 2);
  B.at(4.98, 8.7, Math.PI / 2, 1).shadow(1.5, .4).block(1.5, .38).soft('wood', 1.5, .7, .36, 0, .12, 0, .02).cyl('shade', .13, .22, .5, 1.1, 0, .1, 32).light('table', .5, 1.2, 0).cyl('brass', .05, .28, .5, .82, 0, .02).cyl('pot', .07, .2, -.45, .82, 0, .1);
  // hall console below the kitchen wall
  B.at(3.98, 4.24, 0, 1).box('wood', 1.3, .85, .36, 0, 0).block(1.3, .36); picture(B, 'art2', .6, .8, 0, 1.3, -.2);
  // bedrooms, first floor
  B.at(12.72, 1.95, -Math.PI / 2, 1); bed(B); rug(B, 2.8, 1.8, 0, 1.6);
  B.at(9.02, 1.4, Math.PI / 2, 1); wardrobe(B, 2.2);
  B.at(.28, 10.25, Math.PI / 2, 1); bed(B); rug(B, 2.8, 1.8, 0, 1.6);
  B.at(1.72, 8.29, 0, 1); wardrobe(B, 2.85);
  picture(B.at(4.54, 11.2, 0, 1), 'art2', .8, 1.05, 0, 1.2, 0, -Math.PI / 2);
  // bathrooms
  bathroom(B, 1, 4.02, 5.93); bathroom(B, 1, 6.05, 7.87); bathroom(B, 2, 3.94, 5.86); bathroom(B, 2, 5.98, 7.79);

  // study
  B.at(6.5, 1.75, 0, 2); rug(B, 3, 2.5); B.shadow(1.1, 1.1).block(1.05, 1.05).soft('wood', 1.1, .045, 1.1, 0, .71, 0, .02).cyl('metal', .05, .7, 0, 0, 0).cyl('metal', .32, .02, 0, .005, 0);
  for (let i = 0; i < 4; i++) chair(B, Math.sin(i * Math.PI / 2) * .85, Math.cos(i * Math.PI / 2) * .85, i * Math.PI / 2 + Math.PI, 'accent');
  B.soft('metal', .34, .015, .24, -.1, .755, .1, .005).soft('screen', .34, .22, .012, -.1, .76, -.03, .005);
  pendant(B, 0, 0, 1.1, .26);
  B.at(4.88, 1.9, Math.PI / 2, 2).block(2.6, .34);
  for (let i = 0; i < 6; i++) B.box('wood', 2.6, .035, .32, 0, .05 + i * .46);
  for (let i = 0; i < 5; i++) B.box('wood', .035, 2.35, .32, -1.28 + i * .64, .05);
  for (let s = 0; s < 5; s++) for (let c = 0; c < 4; c++) for (let k = 0, x = -1.24 + c * .64; k < 5; k++) {
    const w = span(.03, .06); if (rand() > .28) B.box(['accent', 'cloth', 'sofa', 'stone', 'metal'][k], w, span(.22, .34), .2, x + w / 2, .087 + s * .46, .02); x += w + .006;
  }
  // family area
  B.at(6.6, 8.2, 0, 2); rug(B, 2.8, 2.9);
  B.at(5.22, 8.1, Math.PI / 2, 2); sofa(B, 2.5);
  B.at(5.95, 9.7, 0, 2).shadow(1.4, .7).block(1.4, .7).cushion('sofa', 1.4, .4, .75, 0, .06, 0, { r: .06, crown: .02 });
  B.at(6.75, 7.55, 0, 2).shadow(.55, .55).block(.5, .5).cyl('stone', .27, .03, 0, .42, 0).cyl('metal', .02, .42).cyl('metal', .16, .015);
  B.at(7.2, 8.45, 0, 2).shadow(.85, .85).block(.75, .75).cyl('wood', .41, .035, 0, .34, 0).cyl('wood', .28, .32, 0, .01, 0, .2).cyl('pot', .06, .14, .1, .375, 0, .08);
  B.at(8.45, 9.2, -Math.PI / 2, 2).block(2, .34).soft('wood', 2, .36, .36, 0, .2, 0, .02).box('screen', 1.45, .84, .035, 0, 1.05, .16 - .34);
  B.at(8.2, 10.3, 0, 2); pottedPlant(B, 1.6); pendant(B.at(6.7, 8.1, 0, 2), 0, 0, .4, .26);
  picture(B.at(4.715, 8.1, 0, 2), 'art2', 1.0, 1.3, 0, 1.2, 0, Math.PI / 2);
  // bedrooms, second floor
  B.at(12.72, 8.85, -Math.PI / 2, 2); bed(B, 1.9); rug(B, 3, 1.9, 0, 1.6); B.at(11.6, 6.79, 0, 2); wardrobe(B, 2.2);
  B.at(9.1, 10.2, 0, 2); pottedPlant(B, 1.4);
  B.at(.28, 10.15, Math.PI / 2, 2); bed(B); rug(B, 2.8, 1.8, 0, 1.6); B.at(1.72, 8.21, 0, 2); wardrobe(B, 2.85); picture(B.at(4.54, 11.2, 0, 2), 'art1', .8, 1.05, 0, 1.2, 0, -Math.PI / 2);
  B.at(12.72, 1.95, -Math.PI / 2, 2); bed(B); rug(B, 2.8, 1.8, 0, 1.6); B.at(9.02, 1.4, Math.PI / 2, 2); wardrobe(B, 2.2);
  B.at(.28, 1.95, Math.PI / 2, 2); bed(B); rug(B, 2.8, 1.8, 0, 1.6); B.at(4.22, 1.5, -Math.PI / 2, 2); wardrobe(B, 2.4);
  // balcony seats and planters
  for (const x of [9.3, 11.3]) { B.at(x, 11.75, x < 10 ? .35 : -.35, 2).shadow(.8, .8).block(.7, .7).soft('wood', .78, .06, .75, 0, .28, 0, .02).cushion('cloth', .66, .14, .64, 0, .34, .03, { crown: .02 }).cushion('cloth', .66, .46, .14, 0, .44, -.26, { crown: .03, lie: 'z', rx: -.14 }); for (const s of [-1, 1]) B.box('wood', .05, .56, .7, s * .38); }
  B.at(10.3, 11.7, 0, 2).cyl('stone', .26, .4, 0, 0, 0).block(.4, .4); B.at(8, 11.2, 0, 2); pottedPlant(B, 1.1);

  // curtains and ceiling spots
  curtains(B, 1, 'x', 12.12, .95, 4, 3.1, .7); curtains(B, 1, 'x', 10.52, 9.25, 11.7, 3.1, .6); curtains(B, 1, 'x', .4, 9.65, 11.95, 2.9, .5); curtains(B, 1, 'x', .4, 5.5, 7.85, 2.9, .45);
  curtains(B, 2, 'x', 12.12, .95, 4, 3.05, .8); curtains(B, 2, 'x', 10.52, 9.3, 11.7, 3, .6); curtains(B, 2, 'x', .4, 9.65, 11.95, 2.9, .5); curtains(B, 2, 'x', .4, 1.1, 3.4, 2.9, .5); curtains(B, 2, 'x', .4, 5.4, 7.8, 2.9, .45);
  for (const r of ROOMS) if (r.id !== 'balcony') {
    const [x0, z0, x1, z1] = r.rect, nx = x1 - x0 > 5 ? 4 : 2, nz = z1 - z0 > 5 ? 4 : 2, p = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) p.push([x0 + (x1 - x0) * (i + .5) / nx, z0 + (z1 - z0) * (j + .5) / nz]);
    spots(B, r.f, p);
  }
}

function garden(B) {
  // the lawn is drawn in the browser
  // steps, path and planter
  for (let i = 0; i < 3; i++) B.span('site', 'paving', 4.8, 8.6, 0, F1 - .02 - i * .14, 12.5, 12.95 + i * .4);
  B.span('site', 'paving', 4.2, 9.2, -.1, .02, 13.7, 15.2).span('site', 'brick', 5.2, 8.2, -.1, .035, 13.75, 26).span('site', 'paving', 5.0, 5.2, -.1, .045, 13.75, 26).span('site', 'paving', 8.2, 8.4, -.1, .045, 13.75, 26);
  B.span('site', 'paving', -30, 43, -.1, .012, 26, 28).span('site', 'soffit', -30, 43, -.12, .006, 28, 35);
  B.span('site', 'paving', .3, 4.6, 0, .42, 12.72, 13.5);
  B.span('site', 'paving', -1.4, 14.4, -.1, .02, -1.2, 0).span('site', 'paving', -1.2, 0, -.1, .02, 0, 12.5).span('site', 'paving', 13, 14.2, -.1, .02, 0, 12.5);
  // garden wall
  for (const [a, b, c, d] of [[-7, -6.85, -7, 22], [20.85, 21, -7, 22], [-7, 21, -7, -6.85]]) B.span('site', 'stucco', a, b, 0, 1.7, c, d).span('site', 'dark', a - .04, b + .04, 1.7, 1.76, c - .04, d + .04);
    for (const [x, z, r] of [[4.1, 14.5, .36], [3.9, 15.3, .3], [.2, 15.7, .36], [1.6, 15.8, .3], [9.8, 15.4, .34], [12, 15.8, .42], [14.2, 15.5, .6]]) boulder(B, x, z, r);
  B.at(11.6, 12.75, 0, 0).ball('pot', .26, 0, .26, 0);
  for (const [x, z, h, m] of [[-5.4, 6.2, 5.6, 'leafDark'], [-5, -.5, 7, 'leaf'], [-4.6, -4.4, 6, 'leafDark'], [17.6, 8.6, 5.6, 'leafDark'], [18, 1.5, 7, 'leaf'], [17.5, -4.6, 6, 'leafDark'], [2.5, -5, 6.2, 'leaf'], [9.8, -5.2, 6.8, 'leafDark'], [-5.4, 17.5, 5, 'leaf'], [18.8, 17.8, 5.2, 'leaf']]) tree(B, x, z, h, m);
}

/* ---------- write it out ---------- */
const B = new Builder(); build(B);
const index = [], chunks = []; let at = 0, tris = 0;
for (const [g, bins] of Object.entries(B.bins)) for (const [mat, list] of Object.entries(bins)) {
  const geo = mergeGeometries(list), n = geo.attributes.position.count; index.push({ g, mat, n, at }); tris += n / 3;
  for (const k of ['position', 'normal', 'uv']) { const a = Float32Array.from(geo.attributes[k].array); chunks.push(Buffer.from(a.buffer)); at += a.byteLength; }
}
writeFileSync(`${OUT}/house.bin`, Buffer.concat(chunks));
writeFileSync(`${OUT}/house.json`, JSON.stringify({ index, lights: B.lights }));
const r3 = (v) => Math.round(v * 1000) / 1000;
writeFileSync(new URL('../js/colliders.js', import.meta.url), `// Written by tools/house.js: solid footprints per floor as [x0, z0, x1, z1].\nexport const COLLIDERS = ${JSON.stringify(Object.fromEntries(Object.entries(B.colliders).map(([k, l]) => [k, l.map((c) => c.map(r3))])))};\n`);
console.log(tris, 'triangles', B.lights.length, 'lights', index.length, 'meshes');
