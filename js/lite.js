// The 3D tour for browsers without WebGL. The same villa, drawn beforehand: the house turns through 24 views,
// and every room is a 360 degree picture cube, drawn here point by point, which needs no graphics card. Pictures: tools/lite-pictures.js
import { ROOMS } from './plan.js';
import { SPOTS } from './spots.js';
import { OFFLINE, script } from './offline-files.js';
const DIR = 'assets/lite/', TURNS = 24, FACE = 768, STRIP = FACE * 6; // cube pictures side by side: front, right, back, left, up, down
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function startLite(root, noWebGL) {
  const $ = (s) => root.querySelector(s), chips = $('#x-chips'), stage = document.createElement('div');
  root.dataset.lite = ''; stage.className = 'x-lite'; stage.tabIndex = 0; stage.setAttribute('role', 'group'); stage.setAttribute('aria-label', '3D view of the villa. Drag, or use the arrow keys, to turn it.');
  stage.innerHTML = '<img class="l-back" alt=""><div class="l-flat"><img alt="The villa"></div><canvas class="l-room" hidden></canvas>';
  $('.x-canvas').after(stage);
  const behind = stage.children[0], flat = stage.children[1], pic = flat.firstElementChild, view = stage.children[2], pen = view.getContext('2d');
  if (noWebGL) {
    const help = document.createElement('details'); help.className = 'l-help';
    help.innerHTML = '<summary>Get the full 3D walk</summary><ol><li>In Chrome, open the menu, then Settings, then System.</li><li>Turn on “Use graphics acceleration when available”.</li><li>Press Relaunch and open this page again.</li></ol>'; root.append(help);
  }
  const src = (n) => `${DIR}${n}.webp`, turns = Array.from({ length: TURNS }, (_, i) => { const m = new Image(); m.src = src(`house-${i}`); return m; });
  let mode, floor = 1, room, turn = 0, yaw = 0, pitch = 0, drag = null, W = 1, Hh = 1, cube = null, queued = false, rest = 0;

  const chip = (name, go) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.onclick = go; return b; };
  function setMode(m, buttons) {
    mode = root.dataset.mode = m; view.hidden = m !== 'walk'; flat.hidden = behind.hidden = m === 'walk';
    $('#x-prompt').textContent = m === 'house' ? 'Drag to turn the house' : m === 'floor' ? 'Choose a room' : 'Drag to look around'; $('#x-prompt').disabled = true;
    $('#x-back').textContent = m === 'walk' ? 'Back to the floor' : 'Back to the house';
    flat.querySelectorAll('button').forEach((b) => b.remove()); chips.replaceChildren(...buttons); chips.scrollLeft = 0; draw();
  }
  function toHouse() { setMode('house', [chip('Second floor', () => toFloor(2)), chip('First floor', () => toFloor(1))]); }
  function toFloor(f) {
    floor = f; pic.src = behind.src = src(`floor-${f}`); const rooms = ROOMS.filter((r) => r.f === f);
    setMode('floor', rooms.map((r) => chip(r.name, () => enter(r))));
    for (const r of rooms) { const b = document.createElement('button'), s = document.createElement('span'), [x, y] = SPOTS[r.id]; b.type = 'button'; b.className = 'x-room'; b.style.cssText = `position:absolute;border:0;left:${x}%;top:${y}%`; s.textContent = r.name; b.append(s); b.onclick = () => enter(r); flat.append(b); }
  }
  async function enter(r) {
    room = r; floor = r.f; const strip = new Image(); strip.src = OFFLINE ? await script(`${r.id}.webp`) : src(r.id); await strip.decode(); if (room !== r) return;
    const sheet = document.createElement('canvas'); sheet.width = STRIP; sheet.height = FACE; const k = sheet.getContext('2d', { willReadFrequently: true }); k.drawImage(strip, 0, 0); cube = new Uint32Array(k.getImageData(0, 0, STRIP, FACE).data.buffer);
    yaw = 0; pitch = -6; const [a, b, c, d] = r.rect;
    $('#x-room-name').textContent = r.name; $('#x-room-size').textContent = `about ${(c - a).toFixed(1)} × ${(d - b).toFixed(1)} m`; $('#x-room-note').textContent = r.note;
    setMode('walk', ROOMS.filter((q) => q.f === r.f && q !== r).map((q) => chip(q.name, () => enter(q))));
  }
  const back = () => (mode === 'walk' ? toFloor(floor) : toHouse());
  $('#x-back').onclick = back;

  function draw() {
    if (mode === 'walk') { // quick and light while turning, sharp once it rests
      if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (mode === 'walk') paint(Math.min(.6, 700 / Math.max(W, Hh)), false); }); }
      clearTimeout(rest); rest = setTimeout(() => mode === 'walk' && paint(Math.min(1.5, devicePixelRatio, 1500 / Math.max(W, Hh)), true), 140); return;
    }
    if (mode === 'house') { const m = turns[((Math.round(turn) % TURNS) + TURNS) % TURNS]; if (pic.src !== m.src) pic.src = m.src; if (behind.src !== turns[0].src) behind.src = turns[0].src; }
    const w = W < Hh ? W * 1.55 : Math.max(W, Hh * 1.6); flat.style.width = `${w}px`; flat.style.height = `${w / 1.6}px`;
  }
  // For every point on screen, find the direction it looks in and read the cube picture there.
  function paint(scale, smooth) {
    const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(Hh * scale)), img = pen.createImageData(w, h), out = new Uint32Array(img.data.buffer);
    const f = h / 2 / Math.tan((W < Hh ? 78 : 64) * Math.PI / 360), a = pitch * Math.PI / 180, b = yaw * Math.PI / 180, sa = Math.sin(a), ca = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b);
    for (let j = 0, n = 0; j < h; j++) {
      const cy = h / 2 - j - .5, y = cy * ca + f * sa, zz = f * ca - cy * sa, ay = Math.abs(y);
      for (let i = 0; i < w; i++, n++) {
        const cx = i + .5 - w / 2, x = cx * cb - zz * sb, z = zz * cb + cx * sb, ax = Math.abs(x), az = Math.abs(z); let face, u, v;
        if (ay > ax && ay > az) { face = y > 0 ? 4 : 5; u = x / ay; v = z / y; } else if (az >= ax) { face = z > 0 ? 0 : 2; u = x / z; v = -y / az; } else { face = x > 0 ? 1 : 3; u = -z / x; v = -y / ax; }
        u = (u + 1) * FACE / 2 - .5; v = (v + 1) * FACE / 2 - .5;
        const u0 = u < 0 ? 0 : u | 0, v0 = v < 0 ? 0 : v | 0, at = v0 * STRIP + face * FACE + u0;
        if (!smooth) { out[n] = cube[at]; continue; }
        const p = Math.max(0, u - u0) * 256 | 0, q = Math.max(0, v - v0) * 256 | 0, r = u0 < FACE - 1 ? 1 : 0, d = v0 < FACE - 1 ? STRIP : 0, A = cube[at], B = cube[at + r], C = cube[at + d], D = cube[at + d + r];
        const w1 = (256 - p) * (256 - q), w2 = p * (256 - q), w3 = (256 - p) * q, w4 = p * q, mix = (k) => ((A >> k & 255) * w1 + (B >> k & 255) * w2 + (C >> k & 255) * w3 + (D >> k & 255) * w4) >> 16;
        out[n] = 0xff000000 | mix(16) << 16 | mix(8) << 8 | mix(0);
      }
    }
    view.width = w; view.height = h; pen.putImageData(img, 0, 0);
  }
  const move = (dx, dy) => { if (mode === 'walk') { yaw += dx * .24; pitch = clamp(pitch + dy * .2, -80, 80); } else if (mode === 'house') turn -= dx * .02; draw(); };
  stage.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; drag = e; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', (e) => { if (!drag) return; move(e.clientX - drag.clientX, e.clientY - drag.clientY); drag = e; });
  for (const n of ['pointerup', 'pointercancel']) stage.addEventListener(n, () => { drag = null; });
  stage.addEventListener('keydown', (e) => { const k = { ArrowLeft: [50, 0], ArrowRight: [-50, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key]; if (k) { e.preventDefault(); move(...k); } });
  addEventListener('keydown', (e) => { const b = root.getBoundingClientRect(); if (e.key === 'Escape' && mode !== 'house' && !document.body.classList.contains('menu-open') && b.top < innerHeight / 2 && b.bottom > innerHeight / 2) back(); });
  new ResizeObserver(() => { W = stage.clientWidth; Hh = stage.clientHeight; draw(); }).observe(stage);
  toHouse();
  return { lite: true, busy: false, get mode() { return mode; }, enter: (id) => enter(ROOMS.find((r) => r.id === id)), toFloor, toHouse, paint };
}
