// Walk through the villa. Drawn by a small engine (tools/walk) on the ordinary processor,
// so it opens at once and runs the same in every browser, with or without a graphics card.
import engine from './walk-engine.js';
import { workerMain } from './walk-worker.js';
import { COLLIDERS } from './colliders.js';
import { groundAt, ROOMS, F1, F2 } from './plan.js';

const $ = (s) => document.querySelector(s), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, EYE = 1.6, RADIUS = .24;
const size = ([a, b, c, d]) => `about ${(c - a).toFixed(1)} × ${(d - b).toFixed(1)} m`;
const lin = (c) => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4), hex = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const GARDEN = { id: 'garden', f: 1, name: 'Garden', stand: [6.7, 19.5], look: [6.4, 10], out: true };

const STYLES = [
  { name: 'Warm oak', wall: '#efe5d6', wood: '#c9935f', floor: '#dcb083', sofa: '#ddd2c2', cloth: '#f3ece1', accent: '#ad5633', rug: '#e8dfd0', stone: '#e4dccf', tile: '#e3dccf' },
  { name: 'Pale ash', wall: '#eef0ef', wood: '#ddd0bb', floor: '#d3cbbd', sofa: '#8b949b', cloth: '#fafafa', accent: '#345468', rug: '#d9dcde', stone: '#c9cdce', tile: '#dfe3e4' },
  { name: 'Dark walnut', wall: '#cfc5b4', wood: '#6b4630', floor: '#835a41', sofa: '#47524b', cloth: '#e4d9c6', accent: '#c48b3a', rug: '#a8977e', stone: '#6b6762', tile: '#b9b2a6' },
];

/* ---------- time of day: [hour, sky top, horizon, sun colour, sun, skylight colour, skylight, lamps, exposure outside, inside] ---------- */
const DAY = [
  [6, '#4a6ba2', '#f6bd96', '#ffa468', 2.2, '#ffd9c4', .5, .7, .95, 2.7],
  [8, '#4d92d6', '#d3e8f7', '#ffe0ba', 5, '#f4f6ff', .9, .35, .68, 2.35],
  [12, '#3f8ad8', '#d3e7f7', '#fff3e0', 6, '#ffffff', 1, .3, .62, 2.15],
  [16, '#4685c8', '#e4ebee', '#ffdcae', 5.2, '#fff8ee', .92, .35, .66, 2.35],
  [18, '#46629c', '#f7b27c', '#ff9a58', 3.2, '#ffdcc2', .58, .7, .85, 2.5],
  [19, '#34508c', '#e6a894', '#ff8f68', 1.1, '#d9c4dc', .36, .95, 1.05, 2.1],
  [20, '#152450', '#4a5a90', '#9fb2e6', .3, '#7f92d2', .15, 1, 1.35, 1.7],
  [22, '#0a1433', '#223462', '#9fb2e6', .3, '#6379bd', .075, 1, 1.5, 1.6],
];
function sample(h) {
  const i = clamp(DAY.findIndex((d) => d[0] >= h), 1, DAY.length - 1), a = DAY[i - 1], b = DAY[i], t = clamp((h - a[0]) / (b[0] - a[0]), 0, 1);
  const c = (k) => mix(hex(a[k]), hex(b[k]), t), n = (k) => a[k] + (b[k] - a[k]) * t;
  return { top: c(1), horizon: c(2), sunColor: c(3), sun: n(4), skyColor: c(5), sky: n(6), lamp: n(7), out: n(8), inside: n(9) };
}

function lightAt(hour) {
  const s = sample(hour), night = clamp((hour - 18.8) / 1.4, 0, 1), P = Math.PI, i = Math.max(1, DAY.findIndex((d) => d[0] >= hour));
  const az = (clamp(hour, 6, 19.4) - 12.7) / 6.7 * 1.15, el = Math.max(.13, Math.sin(clamp((hour - 5.4) / 14.4, .02, .98) * P) * .98);
  let dir = [-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)]; if (night > .5) { const l = Math.hypot(.5, .7, .55); dir = [-.5 / l, .7 / l, .55 / l]; }
  const day = s.skyColor.map((v) => v * s.sky * 1.9), warm = mix(hex('#ffe6cc'), hex('#ffd3a4'), night).map((v) => v * s.lamp), sun = s.sunColor.map((v) => v * s.sun / P);
  const flat = s.skyColor.map((v, k) => (v + hex('#77705c')[k]) * .5 * s.sky * 2.6 / P + warm[k] * .02), room = day.map((v, k) => v * .16 + warm[k] * .3);
  return { dir, day, warm, sun, flat, room, lamp: s.lamp, out: s.out, inside: s.inside, glass: night > .5 ? [12, 16, 28, 14] : [206, 220, 230, 11], around: [DAY[i - 1][0], DAY[i][0], (hour - DAY[i - 1][0]) / (DAY[i][0] - DAY[i - 1][0])] };
}

/* ---------- the villa's data and the workers, prepared before the tour is on screen ---------- */
let prepared; const RATIO = Math.min(devicePixelRatio || 1, 1.5), MAXPX = Math.round(clamp(screen.width * screen.height * RATIO ** 2, 6e5, 2.3e6));
export function prepareWalk() {
  return prepared ??= (async () => {
    await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'js/walk-data.js'; s.onload = () => { s.remove(); ok(); }; s.onerror = () => no(new Error('js/walk-data.js is missing')); document.head.append(s); });
    const url = URL.createObjectURL(new Blob([`(${workerMain})()`], { type: 'text/javascript' })), count = clamp((navigator.hardwareConcurrency || 4) - 1, 1, (navigator.deviceMemory || 8) < 4 || matchMedia('(pointer: coarse)').matches ? 2 : 4), start = { wasm: engine, walk: window.OBE_WALK, px: MAXPX + 20000 }; delete window.OBE_WALK;
    const crew = await Promise.all(Array.from({ length: count }, () => new Promise((ok, no) => { const w = new Worker(url); w.onmessage = ({ data }) => (data.ready ? ok(w) : no(new Error(data.error))); w.onerror = (e) => no(new Error(e.message || 'worker')); w.postMessage({ start }); })));
    URL.revokeObjectURL(url); return crew;
  })();
}

export async function startWalk(root, onReady) {
  const crew = await prepareWalk(), stage = root.querySelector('.x-canvas'), g2 = stage.getContext('2d', { alpha: false });
  let hour = 9, style = 0, room = null, L = lightAt(hour), exposure = 0, busy = false, moving = true, visible = true;
  const walk = { x: 7, z: 9, y: F1, yaw: 0, pitch: 0, gyaw: 0, gpitch: 0, vx: 0, vz: 0, goal: null, door: 0 }, keys = new Set(), stick = { x: 0, y: 0 };

  /* ---------- pictures: every worker draws a band, sized so that all finish together ---------- */
  let W = 0, H = 0, tall = false, share = crew.map(() => 1 / crew.length), scale = .6, id = 0, wait = 0, still = 0, asked = 0, parts = [], lightWait = 0; const cost = crew.map(() => 0), spare = crew.map(() => null); let onLit = null;
  const stats = { ms: 0, frames: 0, scale: 0, tris: 0, light: 0 };
  const fov = () => (tall ? 78 : 64) * Math.PI / 180;
  function ask(n, show) {
    const k = n ? 1 : scale, w = Math.max(160, Math.round(W * k)), h = Math.max(120, Math.round(H * k)), c = { x: walk.x, y: walk.y + EYE, z: walk.z, yaw: walk.yaw, pitch: walk.pitch, f: .5 / Math.tan(fov() / 2), door: walk.door * 1.5 };
    id++; wait = crew.length; parts = []; asked = performance.now(); let y = 0, sum = 0;
    crew.forEach((q, i) => { sum += share[i]; const y1 = i === crew.length - 1 ? h : Math.min(h - 8 * (crew.length - 1 - i), Math.max(y + 8, Math.round(h * sum / 8) * 8)); const buf = spare[i]; spare[i] = null; q.postMessage({ id, w, h, y0: y, y1, n, show, c, exposure, buf }, buf ? [buf] : []); y = y1; });
  }
  crew.forEach((q, i) => { q.onmessage = ({ data: d }) => {
    if (d.error) { console.warn(d.error); return; }
    if (d.lit) { stats.light = Math.max(stats.light * (lightWait < crew.length), d.ms); if (!--lightWait) { still = 0; const f = onLit; onLit = null; f?.(); wake(); } return; }
    if (d.id !== id) return; cost[i] = d.ms; if (d.px) { d.i = i; parts.push(d); }
    if (--wait) return;
    const top = Math.max(...cost), all = share.map((s, k) => s / Math.max(cost[k], .3)), t = all.reduce((a, b) => a + b); if (!d.n) share = share.map((s, k) => s * .6 + all[k] / t * .4);
    if (parts.length) { const { w, h } = parts[0]; if (stage.width !== w || stage.height !== h) { stage.width = w; stage.height = h; } for (const p of parts) { g2.putImageData(new ImageData(new Uint8ClampedArray(p.px, 0, p.w * (p.y1 - p.y0) * 4), p.w, p.y1 - p.y0), 0, p.y0); spare[p.i] = p.px; } parts = []; }
    if (!d.n) { stats.ms = stats.ms * .8 + top * .2; stats.tris = d.tris; stats.frames++; stats.scale = scale; const to = clamp(scale * Math.sqrt(12.5 / Math.max(top, 1)), .36, 1); scale += (to - scale) * (to < scale ? .3 : .06); }
    placeMarker();
  }; });
  function resize() { const b = stage.parentElement, r = Math.min(devicePixelRatio || 1, 1.5), w = b.clientWidth * r, h = b.clientHeight * r, k = Math.min(1, Math.sqrt(MAXPX / (w * h))); W = Math.floor(w * k); H = Math.floor(h * k); tall = W < H; wake(); }

  /* ---------- light ---------- */
  let lightId = 0, lightNext = false;
  const shine = () => new Promise((ok) => {
    L = lightAt(hour); const night = hour >= 19.5, h = Math.floor(hour), m = Math.round((hour - h) * 4) * 15 % 60, part = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : hour < 19.5 ? 'Evening' : 'Night'; void night;
    const text = `${part} · ${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; $('#x-time-text').textContent = text; $('#x-time').setAttribute('aria-valuetext', text); $('#x-time').style.setProperty('--p', `${(hour - 6) / 16 * 100}%`);
    if (lightWait) { lightNext = true; ok(); return; }
    lightWait = crew.length; onLit = () => { ok(); if (lightNext) { lightNext = false; shine(); } }; lightId++; for (const q of crew) q.postMessage({ light: { ...L, id: lightId } });
  });
  // Eyes adapt: brighter indoors, darker on the balcony and in the garden.
  const wanted = () => (!room || room.id === 'balcony' ? L.out : L.inside);

  /* ---------- rooms ---------- */
  const veil = $('#x-veil'), menu = $('#x-rooms'), fade = (on) => new Promise((r) => { veil.classList.toggle('on', on); setTimeout(r, calm ? 0 : 200); });
  function setRoom(r) { room = r; $('#x-room-name').textContent = r ? r.name : 'Garden'; $('#x-room-size').textContent = r ? size(r.rect) : ''; $('#x-room-note').textContent = r ? r.note : 'Walk up the steps and the front door opens.'; for (const b of menu.querySelectorAll('button')) b.setAttribute('aria-current', b.dataset.id === (r ? r.id : 'garden')); }
  function stand(r) {
    const [x, z] = r.stand; Object.assign(walk, { x, z, y: r.out ? 0 : r.f === 2 ? F2 : F1, vx: 0, vz: 0, goal: null }); walk.yaw = walk.gyaw = Math.atan2(x - r.look[0], z - r.look[1]); walk.pitch = walk.gpitch = r.out ? .06 : -.1; setRoom(r.out ? null : r); exposure = wanted(); wake();
  }
  async function enter(r) { if (busy) return; busy = true; menu.open = false; await fade(true); stand(r); const f = stats.frames; for (let i = 0; i < 60 && stats.frames < f + 2; i++) await new Promise((k) => setTimeout(k, 16)); busy = false; fade(false); hint(); }
  for (const [title, list] of [['First floor', ROOMS.filter((r) => r.f === 1)], ['Second floor', ROOMS.filter((r) => r.f === 2)], ['Outside', [GARDEN]]]) {
    const d = document.createElement('div'), h = document.createElement('b'); h.textContent = title; d.append(h);
    for (const r of list) { const b = document.createElement('button'); b.type = 'button'; b.textContent = r.name; b.dataset.id = r.id; b.onclick = () => enter(r); d.append(b); } menu.lastElementChild.append(d);
  }
  addEventListener('pointerdown', (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.open) { menu.open = false; menu.firstElementChild.focus(); } });
  let hinted = false;
  function hint() { if (hinted) return; hinted = true; const h = $('#x-hint'); h.classList.add('on'); setTimeout(() => h.classList.remove('on'), 9000); }

  /* ---------- pointer ---------- */
  const mark = $('#x-mark'); let spot = null, drag = null;
  function floorHit(e) { // furthest clear spot on the way to where the pointer meets the floor
    const b = stage.getBoundingClientRect(), k = Math.tan(fov() / 2), px = ((e.clientX - b.left) / b.width * 2 - 1) * k * b.width / b.height, py = (1 - (e.clientY - b.top) / b.height * 2) * k;
    const sy = Math.sin(walk.yaw), cy = Math.cos(walk.yaw), sp = Math.sin(walk.pitch), cp = Math.cos(walk.pitch), dx = cy * px + sy * sp * py - sy * cp, dy = cp * py + sp, dz = -sy * px + cy * sp * py - cy * cp; if (dy > -.04) return null;
    const t = -EYE / dy, X = walk.x + dx * t, Z = walk.z + dz * t, L = Math.hypot(X - walk.x, Z - walk.z); if (L > 11 || L < .35) return null;
    let gx = walk.x, gz = walk.z;
    for (let s = .1; s <= L; s += .1) { const x = walk.x + (X - walk.x) * s / L, z = walk.z + (Z - walk.z) * s / L; if (blocked(x, z)) break; gx = x; gz = z; }
    return Math.hypot(gx - walk.x, gz - walk.z) < .3 ? null : { x: gx, z: gz, y: walk.y };
  }

  function placeMarker() {
    if (!spot) { mark.hidden = true; return; }
    const sy = Math.sin(walk.yaw), cy = Math.cos(walk.yaw), sp = Math.sin(walk.pitch), cp = Math.cos(walk.pitch), x = spot.x - walk.x, y = spot.y - walk.y - EYE, z = spot.z - walk.z, d = -sy * cp * x + sp * y - cy * cp * z; if (d < .2) { mark.hidden = true; return; }
    const w = stage.clientWidth, h = stage.clientHeight, f = h * .5 / Math.tan(fov() / 2), X = w / 2 + (cy * x - sy * z) / d * f, Y = h / 2 - (sy * sp * x + cp * y + cy * sp * z) / d * f, s = .36 * f / d; mark.hidden = false; mark.style.transform = `translate(${X.toFixed(1)}px,${Y.toFixed(1)}px) scale(${(s / 40).toFixed(3)},${(s / 40 * EYE / Math.hypot(x, y, z)).toFixed(3)})`;
  }
  stage.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, far: 0, id: e.pointerId }; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', (e) => {
    if (drag && drag.id === e.pointerId) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.far += Math.abs(dx) + Math.abs(dy); if (drag.far > 5) { stage.classList.add('dragging'); spot = null; }
      walk.gyaw += dx * .0042; walk.gpitch = clamp(walk.gpitch + dy * .0036, -1.1, 1); wake(); return;
    }
    if (busy || e.pointerType === 'touch') return; spot = floorHit(e); placeMarker();
  });
  const end = (e) => { if (!drag) return; const tap = drag.far < 8 && e.type === 'pointerup'; drag = null; stage.classList.remove('dragging'); if (!tap || busy) return; const g = floorHit(e); if (g) { walk.goal = { ...g, stuck: 0 }; wake(); } };
  stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end); stage.addEventListener('pointerleave', () => { if (!drag) { spot = null; placeMarker(); } });

  /* ---------- walking ---------- */
  const blocked = (x, z) => {
    if (x < -6.3 || x > 20.3 || z < -6.3 || z > 25) return true;
    for (const [a, b, c, d] of COLLIDERS[walk.y > 2.4 ? 2 : 1]) if (x > a - RADIUS && x < c + RADIUS && z > b - RADIUS && z < d + RADIUS) return true;
    return false;
  };
  const inView = () => { const b = root.getBoundingClientRect(); return b.top < innerHeight * .5 && b.bottom > innerHeight * .5; };
  const CODES = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', KeyD: 'r', ArrowLeft: 'tl', ArrowRight: 'tr' };
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !inView() || document.body.classList.contains('menu-open') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (CODES[e.code]) { keys.add(CODES[e.code]); walk.goal = null; e.preventDefault(); wake(); }
  });
  addEventListener('keyup', (e) => keys.delete(CODES[e.code])); addEventListener('blur', () => keys.clear());
  const pad = $('#x-stick'), knob = pad.firstElementChild;
  const steer = (e) => { const b = pad.getBoundingClientRect(), R = b.width / 2; let x = (e.clientX - b.left - R) / R, y = (e.clientY - b.top - R) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } stick.x = x; stick.y = y; knob.style.transform = `translate(${x * R * .55}px,${y * R * .55}px)`; walk.goal = null; wake(); };
  const drop = () => { stick.x = stick.y = 0; knob.style.transform = ''; };
  pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); steer(e); });
  pad.addEventListener('pointermove', (e) => pad.hasPointerCapture(e.pointerId) && steer(e));
  pad.addEventListener('pointerup', drop); pad.addEventListener('pointercancel', drop);

  function step(dt) {
    const on = (k) => (keys.has(k) ? 1 : 0);
    walk.gyaw += (on('tl') - on('tr')) * dt * 1.9;
    let mx = on('r') - on('l') + stick.x, mz = on('b') - on('f') + stick.y;
    const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
    let wx = mx * Math.cos(walk.yaw) + mz * Math.sin(walk.yaw), wz = -mx * Math.sin(walk.yaw) + mz * Math.cos(walk.yaw);
    if (walk.goal) { const dx = walk.goal.x - walk.x, dz = walk.goal.z - walk.z, d = Math.hypot(dx, dz); if (d < .08) walk.goal = null; else { const k = Math.min(1, d * 1.6 + .15) / d; wx = dx * k; wz = dz * k; } }
    const k = 1 - Math.exp(-dt * 9), sp = 2.5; walk.vx += (wx * sp - walk.vx) * k; walk.vz += (wz * sp - walk.vz) * k;
    const nx = walk.x + walk.vx * dt, nz = walk.z + walk.vz * dt, ox = walk.x, oz = walk.z;
    if (!blocked(nx, walk.z)) walk.x = nx; else walk.vx = 0;
    if (!blocked(walk.x, nz)) walk.z = nz; else walk.vz = 0;
    const moved = Math.hypot(walk.x - ox, walk.z - oz);
    if (walk.goal && moved < .002 && ++walk.goal.stuck > 20) walk.goal = null;
    const gy = groundAt(walk.x, walk.z, walk.y); walk.y += (gy - walk.y) * (1 - Math.exp(-dt * 14));
    const a = 1 - Math.exp(-dt * 16); walk.yaw += (walk.gyaw - walk.yaw) * a; walk.pitch += (walk.gpitch - walk.pitch) * a;
    const f = walk.y > 2.4 ? 2 : 1, r = ROOMS.find((q) => q.f === f && walk.x > q.rect[0] && walk.x < q.rect[2] && walk.z > q.rect[1] && walk.z < q.rect[3]);
    const out = f === 1 && (walk.z > 12.6 || walk.x < 0 || walk.x > 13 || walk.z < 0);
    if (r && r !== room) setRoom(r); else if (!r && out && room) setRoom(null);
    return moved > .0004 || Math.abs(walk.gyaw - walk.yaw) + Math.abs(walk.gpitch - walk.pitch) > .0004 || Math.abs(gy - walk.y) > .001;
  }
  function swing(dt) { // front door
    const near = walk.y < 2 && Math.hypot(walk.x - 6.6, walk.z - 10.8) < 1.45 ? 1 : 0, d = near - walk.door; if (Math.abs(d) < .002) return false; walk.door += d * (1 - Math.exp(-dt * 5)); return true;
  }

  /* ---------- loop: light pictures while moving, then sharper and sharper ones at rest ---------- */
  let last = performance.now(); const wake = () => { moving = true; still = 0; }, SHOW = new Set([1, 3, 6, 12]);
  new ResizeObserver(resize).observe(stage.parentElement); resize();
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; last = performance.now(); wake(); }).observe(root);
  function frame(now) {
    requestAnimationFrame(frame); if (!visible) return; const dt = Math.min((now - last) / 1000, .05); last = now;
    if (!busy && step(dt)) wake(); if (swing(dt)) wake(); const d = wanted() - exposure; if (Math.abs(d) > .004) { exposure += d * (1 - Math.exp(-dt * 4)); wake(); }
    if (lightWait || (wait && now - asked < 3000)) return; // one picture at a time
    if (moving) { moving = false; ask(0, true); } else if (still < 12) { still++; ask(still, SHOW.has(still)); }
  }

  /* ---------- controls ---------- */
  $('#x-time').addEventListener('input', (e) => { hour = +e.target.value; shine(); });
  const paint = () => { styleBtns.forEach((b, i) => b.setAttribute('aria-pressed', i === style)); $('#x-style-name').textContent = STYLES[style].name; for (const q of crew) q.postMessage({ style: STYLES[style] }); wake(); };
  $('#x-prompt').onclick = () => { style = (style + 1) % STYLES.length; paint(); };
  const styleBtns = STYLES.map((s, i) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', `${s.name} interior`); b.title = s.name; b.style.background = `linear-gradient(135deg, ${s.wood} 0 50%, ${s.wall} 50%)`; b.onclick = () => { style = i; paint(); }; $('#x-styles').append(b); return b; });

  paint(); stand(ROOMS[0]); await shine(); requestAnimationFrame(frame);
  for (let i = 0; i < 200 && !stats.frames; i++) await new Promise((r) => setTimeout(r, 16)); onReady?.(); hint();
  return { enter: (k) => enter(k === 'garden' ? GARDEN : ROOMS.find((r) => r.id === k)), walk, stats, setHour(h) { hour = h; $('#x-time').value = h; return shine(); }, setStyle(i) { style = i; paint(); }, get busy() { return busy; }, get sharp() { return still === 12 && !wait; }, crew: crew.length };
}
