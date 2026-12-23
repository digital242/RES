// 3D explorer: whole house -> open floor -> walk through a room.
import * as THREE from 'three';
import { createVilla, light, STYLES } from './villa.js';
import { wantsFull } from './graphics.js';
import { groundAt, ROOMS, CLEAR, F1, F2, ROOF } from './plan.js';

const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (t) => (t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const EYE = 1.6, RADIUS = .24;
const FLOORS = {
  1: { name: 'First floor', text: '2 bedrooms, 2 bathrooms, kitchen, dining and living', y0: F1, y1: F2 },
  2: { name: 'Second floor', text: '4 bedrooms, 2 bathrooms, study, family area, balcony', y0: F2, y1: ROOF },
};
const size = ([a, b, c, d]) => `about ${(c - a).toFixed(1)} × ${(d - b).toFixed(1)} m`;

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
  const c = (k) => new THREE.Color(a[k]).lerp(new THREE.Color(b[k]), t), n = (k) => a[k] + (b[k] - a[k]) * t;
  return { top: c(1), horizon: c(2), sunColor: c(3), sun: n(4), skyColor: c(5), sky: n(6), lamp: n(7), out: n(8), inside: n(9) };
}
const skyMaterial = () => new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, sunColor: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() }, night: { value: 0 }, gain: { value: 1 } },
  vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `varying vec3 d; uniform vec3 top, horizon, sunColor, sunDir; uniform float night, gain;
    float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
    float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x), mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x), f.y); }
    float fbm(vec2 p){ float a = .5, s = 0.; for(int i=0;i<5;i++){ s += a*ns(p); p = p*2.03+7.; a *= .5; } return s; }
    void main(){
      vec3 v = normalize(d); float y = max(v.y, 0.);
      vec3 c = mix(horizon, top, pow(smoothstep(0., .5, y), .6));
      float s = max(dot(v, sunDir), 0.);
      c += sunColor * (pow(s, 900.) * 2. * (1.-night) + pow(s, 14.) * .16 * (1.-night*.7));
      vec2 q = v.xz / (y + .16);
      float cl = smoothstep(.5, .86, fbm(q * vec2(.75, 1.5) + 3.)) * smoothstep(.03, .3, y);
      c = mix(c, mix(vec3(1.), sunColor, .3) * mix(1., .16, night), cl * .6);
      c += step(.9986, h2(floor(v.xz / (y + .3) * 210.))) * night * smoothstep(.12, .5, y) * .8;
      gl_FragColor = vec4(c * gain, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

// AgX film response with the contrast and colour of an interior photograph.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `vec3 CustomToneMapping( vec3 color ) {
  color = pow(AgXToneMapping(color), vec3(1.0 / 2.2)); color = mix(color, color * color * (3. - 2. * color), .55); color = pow(color, vec3(2.2));
  return clamp(mix(vec3(dot(color, vec3(.2126, .7152, .0722))), color, 1.22), 0., 1.); }`);

const pause = () => new Promise((r) => setTimeout(r, 6));
// Ask for the best 3D context first, then for plainer ones that weaker or blocked graphics cards may still give.
function openGL(canvas) {
  const base = { alpha: true, depth: true, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: false };
  for (const extra of [{ antialias: true, powerPreference: 'high-performance' }, { antialias: true }, { antialias: false, powerPreference: 'low-power' }]) {
    const gl = canvas.getContext('webgl2', { ...base, ...extra }); if (gl) return gl;
  }
  throw Object.assign(new Error('This browser gives no WebGL 2'), { noWebGL: true });
}

export async function startExplorer(root, onReady, onProgress) {
  const stage = root.querySelector('.x-canvas'), ui = root;
  const renderer = new THREE.WebGLRenderer({ canvas: stage, context: openGL(stage) });
  const small = Math.min(innerWidth, innerHeight) < 620;
  // Sharp when the picture stands still, lighter while it moves; the speed test below sets how light.
  let best = Math.min(devicePixelRatio, small ? 1.5 : 1.75), quick = best, ratio = 1;
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 1, .06, 5000);
  camera.rotation.order = 'YXZ';
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 24), skyMaterial());
  scene.add(sky); scene.fog = new THREE.Fog('#cfe3f2', 90, 2300);
  const envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), sky.material));
  const envGround = new THREE.Mesh(new THREE.CircleGeometry(19, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#8f8b7d' })); envGround.position.y = -.4; envScene.add(envGround);
  const pmrem = new THREE.PMREMGenerator(renderer);

  await new Promise((r) => setTimeout(r, 30)); // let the loading note paint
  const villa = await createVilla(small, sky.material.uniforms, onProgress), { groups, materials } = villa;
  for (const g of Object.values(groups)) scene.add(g);
  sky.renderOrder = 2; // drawn last, only where nothing covers it
  for (const t of villa.textures) { renderer.initTexture(t); await pause(); } // one at a time, so the page keeps scrolling

  const sun = new THREE.DirectionalLight('#fff', 3);
  sun.castShadow = true; sun.shadow.mapSize.set(small ? 2048 : 4096, small ? 2048 : 4096);
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 14, bottom: -14, near: 5, far: 75 });
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .03; sun.target.position.set(6.5, 2, 7);
  const hemi = new THREE.HemisphereLight('#fff', '#b9a88f', 1);
  scene.add(sun, sun.target, hemi);

  // floor bands and room patches used for hovering
  const bands = {}, patches = {}, glow = () => new THREE.MeshBasicMaterial({ color: '#ffc65c', transparent: true, opacity: 0, depthWrite: false });
  for (const f of [1, 2]) {
    const { y0, y1 } = FLOORS[f], m = bands[f] = new THREE.Mesh(new THREE.BoxGeometry(13.9, y1 - y0, 13.5), glow());
    m.position.set(6.62, (y0 + y1) / 2, 6.52); m.userData.floor = f; scene.add(m);
  }
  for (const r of ROOMS) {
    const [a, b, c, d] = r.rect, m = patches[r.id] = new THREE.Mesh(new THREE.PlaneGeometry(c - a, d - b).rotateX(-Math.PI / 2), glow());
    m.position.set((a + c) / 2, (r.f === 2 ? F2 : F1) + .05, (b + d) / 2); m.userData.room = r; m.visible = false; m.renderOrder = 5; scene.add(m);
  }
  const marker = new THREE.Mesh(new THREE.RingGeometry(.13, .18, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: .85, depthWrite: false }));
  marker.visible = false; marker.renderOrder = 6; scene.add(marker);

  /* ---------- state ---------- */
  let mode = 'house', floor = 0, room = null, dirty = true, hour = 9, style = 0, busy = false;
  const orbit = { th: -.32, ph: 1.46, r: 25, tx: 6.6, ty: 3.9, tz: 8, gth: -.32, gph: 1.46, gr: 25 };
  const walk = { x: 7, z: 9, y: F1, yaw: 0, pitch: 0, gyaw: 0, gpitch: 0, vx: 0, vz: 0, goal: null };
  const pose = { p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 36 };
  let flight = null; const lift = { roof: 0, f2: 0 }, liftTo = { roof: 0, f2: 0 };
  const keys = new Set(), stick = { x: 0, y: 0 };

  /* ---------- light ---------- */
  function applyTime() {
    const s = sample(hour), night = clamp((hour - 18.8) / 1.4, 0, 1), inside = mode === 'walk';
    const az = (clamp(hour, 6, 19.4) - 12.7) / 6.7 * 1.15, el = Math.max(.13, Math.sin(clamp((hour - 5.4) / 14.4, .02, .98) * Math.PI) * .98);
    const dir = new THREE.Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    if (night > .5) dir.set(-.5, .7, .55).normalize();
    sun.position.copy(sun.target.position).addScaledVector(dir, 38); sun.color.copy(s.sunColor); sun.intensity = s.sun;
    const u = sky.material.uniforms; u.top.value.copy(s.top); u.horizon.value.copy(s.horizon); u.sunColor.value.copy(s.sunColor); u.sunDir.value.copy(dir); u.night.value = night;
    scene.fog.color.copy(s.horizon);
    const day = 1 - night, cut = mode === 'floor'; view.lamp = s.lamp;
    light.uDay.value.copy(s.skyColor).multiplyScalar(s.sky * (cut ? 1.9 : inside ? 1.9 : 1));
    light.uLamp.value.set('#ffe6cc').lerp(new THREE.Color('#ffd3a4'), night).multiplyScalar(s.lamp * (cut ? 1.5 : 1)); // indoors the white balance follows the daylight
    hemi.color.copy(s.skyColor); hemi.intensity = s.sky * 2.6; hemi.groundColor.set('#77705c');
    villa.land.setTime(s.lamp, night); envGround.material.color.set('#6d6f55').multiplyScalar(.04 + .7 * day);
    materials.lamp.emissiveIntensity = .6 + s.lamp * 3.4; materials.shade.emissiveIntensity = .1 + s.lamp * .75;
    view.outside = s.out; view.inside = s.inside; view.night = night; reflect(); renderer.shadowMap.needsUpdate = true; dirty = true;
    const h = Math.floor(hour), m = Math.round((hour - h) * 60 / 15) * 15 % 60, part = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : hour < 19.5 ? 'Evening' : 'Night';
    const text = `${part} · ${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
    $('#x-time-text').textContent = text; $('#x-time').setAttribute('aria-valuetext', text);
    $('#x-time').style.setProperty('--p', `${(hour - 6) / 16 * 100}%`);
  }
  // Reflections: the sky outdoors, the room itself indoors.
  const view = { outside: 1, inside: 1, now: 0, night: 0, lamp: 0 }, SIZE = small ? 256 : 512, shiny = new Set(); let probe = null, timer = 0;
  scene.traverse((o) => o.material?.isMeshStandardMaterial && shiny.add(o.material));
  function capture(from, near, far, at) {
    const rt = pmrem.fromScene(from, 0, near, far, { size: SIZE, position: at }); for (const m of shiny) m.envMap = rt.texture; probe?.dispose(); probe = rt; dirty = true;
  }
  function reflect(now) {
    clearTimeout(timer); const r = mode === 'walk' && room;
    const go = () => {
      light.uProbe.value.w = 0; sky.material.uniforms.gain.value = 1;
      if (!r) { capture(envScene, .1, 50, new THREE.Vector3()); return; }
      const [a, b, c, d] = r.rect, y = r.f === 2 ? F2 : F1, at = new THREE.Vector3((a + c) / 2, y + 1.5, (b + d) / 2), hide = [marker, ...Object.values(patches), ...Object.values(bands)].filter((o) => o.visible);
      hide.forEach((o) => { o.visible = false; }); capture(scene, .15, 5000, at); hide.forEach((o) => { o.visible = true; });
      light.uBox0.value.set(a, y, b); light.uBox1.value.set(c, y + CLEAR[r.f], d); light.uProbe.value.set(at.x, at.y, at.z, r.id === 'balcony' ? 0 : 1);
    };
    if (now) go(); else timer = setTimeout(go, 90);
  }
  // Eyes adapt: brighter exposure indoors, darker on the balcony and in the garden.
  function adapt(dt) {
    const open = mode !== 'walk' || !room || room.id === 'balcony', to = mode === 'floor' ? view.outside * 1.12 + view.night * .3 : open ? view.outside : view.inside;
    const d = to - view.now; if (Math.abs(d) > .003) { view.now += d * (1 - Math.exp(-dt * 3.5)); dirty = true; }
    renderer.toneMappingExposure = view.now; sky.material.uniforms.gain.value = clamp(.95 / view.now, .4, 1);
  }

  /* ---------- camera ---------- */
  const tall = () => camera.aspect < 1, fit = () => (tall() ? Math.max(1.05, .74 / camera.aspect) : Math.max(1, 1.5 / camera.aspect));
  function orbitPose() {
    const s = Math.sin(orbit.ph), o = pose; const r = orbit.r * (mode === 'floor' ? Math.max(1, 1.16 / camera.aspect) : fit());
    o.p.set(orbit.tx + r * s * Math.sin(orbit.th), Math.max(.6, orbit.ty + r * Math.cos(orbit.ph)), orbit.tz + r * s * Math.cos(orbit.th));
    o.q.setFromRotationMatrix(new THREE.Matrix4().lookAt(o.p, new THREE.Vector3(orbit.tx, orbit.ty, orbit.tz), camera.up)); o.fov = tall() && mode === 'house' ? 52 : 36;
  }
  function walkPose() {
    pose.p.set(walk.x, walk.y + EYE, walk.z); pose.q.setFromEuler(new THREE.Euler(walk.pitch, walk.yaw, 0, 'YXZ')); pose.fov = camera.aspect < 1 ? 78 : 64;
  }
  const fly = (ms, done) => { flight = { p: camera.position.clone(), q: camera.quaternion.clone(), fov: camera.fov, t0: performance.now(), ms: calm ? 1 : ms, done }; busy = true; };
  const veil = $('#x-veil');
  const fade = (on) => new Promise((r) => { veil.classList.toggle('on', on); setTimeout(r, calm ? 0 : 260); });

  /* ---------- moving between views ---------- */
  function setMode(m) {
    mode = m; ui.dataset.mode = m;
    $('#x-prompt').textContent = m === 'house' ? 'Choose your floor' : m === 'floor' ? 'Choose a room' : 'Try a different interior';
    $('#x-prompt').disabled = m !== 'walk';
    $('#x-back').textContent = m === 'walk' ? 'Back to the floor' : 'Back to the house';
    for (const r of ROOMS) { patches[r.id].visible = m === 'floor' && r.f === floor; labels[r.id].hidden = !patches[r.id].visible; }
    for (const f of [1, 2]) { bands[f].visible = m === 'house'; floorBtns[f].hidden = m !== 'house'; }
    chips.replaceChildren(...(m === 'floor' ? ROOMS.filter((r) => r.f === floor).map((r) => chip(r.name, () => enter(r))) : m === 'house' ? [2, 1].map((f) => chip(FLOORS[f].name, () => toFloor(f))) : []));
    hover(null); keys.clear(); walk.goal = null; marker.visible = false; dirty = true;
  }
  function chip(name, go) { const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.onclick = go; return b; }

  function toHouse() {
    floor = 0; liftTo.roof = liftTo.f2 = 0; setMode('house'); show(0);
    Object.assign(orbit, { tx: 6.6, ty: 3.9, tz: 8, gth: -.32, gph: 1.46, gr: 25 }); fly(1500); applyTime();
  }
  function toFloor(f) {
    floor = f; liftTo.roof = 1; liftTo.f2 = f === 1 ? 1 : 0; setMode('floor');
    Object.assign(orbit, { tx: 6.5, ty: f === 2 ? F2 : F1, tz: 6.75, gth: -.12, gph: .46, gr: 24 }); orbit.th = -.12; orbit.ph = .46; orbit.r = 24; fly(1700); applyTime();
  }
  async function enter(r) {
    if (busy) return;
    floor = r.f; busy = true;
    const [x, z] = r.stand, dx = r.look[0] - x, dz = r.look[1] - z;
    Object.assign(walk, { x, z, y: r.f === 2 ? F2 : F1, vx: 0, vz: 0, goal: null });
    walk.yaw = walk.gyaw = Math.atan2(-dx, -dz); walk.pitch = walk.gpitch = -.1;
    setMode('walk'); setRoom(r);
    fly(1500, async () => {
      busy = true; await fade(true);
      liftTo.roof = liftTo.f2 = lift.roof = lift.f2 = 0; applyLift(); applyTime(); reflect(true); view.now = view.inside; dirty = true;
      requestAnimationFrame(() => requestAnimationFrame(() => { fade(false); busy = false; }));
    });
    hint();
  }
  async function leave() {
    if (busy) return; busy = true; await fade(true);
    const f = walk.y > 2.4 ? 2 : 1; floor = f; lift.roof = 1; lift.f2 = f === 1 ? 1 : 0; toFloor(f); applyLift(); flight.t0 = -1e6; await new Promise((r) => setTimeout(r, 60)); fade(false);
  }
  const back = () => (mode === 'walk' ? leave() : mode === 'floor' ? toHouse() : 0);
  function setRoom(r) {
    room = r; if (!busy) reflect(); $('#x-room-name').textContent = r ? r.name : 'Garden'; $('#x-room-size').textContent = r ? size(r.rect) : ''; $('#x-room-note').textContent = r ? r.note : 'Walk back up the steps to go inside.';
  }
  let hinted = false;
  function hint() { if (hinted) return; hinted = true; const h = $('#x-hint'); h.classList.add('on'); setTimeout(() => h.classList.remove('on'), 9000); }
  function applyLift() {
    const e = (v) => ease(v) * 15;
    groups.roof.position.y = e(lift.roof) + (lift.f2 ? e(lift.f2) * .6 : 0); groups.f2.position.y = e(lift.f2);
    groups.roof.visible = lift.roof < .97; groups.f2.visible = lift.f2 < .97;
    shadows(lift.roof === liftTo.roof && lift.f2 === liftTo.f2);
  }
  // Shadows are costly: while things move, every third picture is enough.
  function shadows(last) { if (last || ++tick % 3 === 0) renderer.shadowMap.needsUpdate = true; }

  /* ---------- on-screen labels ---------- */
  const labels = {}, floorBtns = {}, layer = $('#x-labels'), chips = $('#x-chips');
  for (const f of [2, 1]) {
    const b = floorBtns[f] = document.createElement('button'); b.type = 'button'; b.className = 'x-floor';
    const t = document.createElement('b'), s = document.createElement('span'); t.textContent = FLOORS[f].name; s.textContent = FLOORS[f].text; b.append(t, s);
    b.onclick = () => toFloor(f); b.onpointerenter = b.onfocus = () => show(f); b.onpointerleave = b.onblur = () => show(0); layer.append(b);
  }
  for (const r of ROOMS) {
    const b = labels[r.id] = document.createElement('button'); b.type = 'button'; b.className = 'x-room'; b.hidden = true;
    const s = document.createElement('span'); s.textContent = r.name; b.append(s); b.setAttribute('aria-label', `Walk into ${r.name}, ${size(r.rect)}`);
    b.onclick = () => enter(r); b.onpointerenter = b.onfocus = () => hover(r); b.onpointerleave = b.onblur = () => hover(null); layer.append(b);
  }
  let shown = 0, hot = null;
  function show(f) { if (shown === f) return; shown = f; for (const k of [1, 2]) { bands[k].material.opacity = k === f ? .3 : 0; floorBtns[k].classList.toggle('on', k === f); } dirty = true; }
  function hover(r) {
    if (hot === r) return; hot = r;
    for (const q of ROOMS) { patches[q.id].material.opacity = q === r ? .5 : 0; labels[q.id].classList.toggle('on', q === r); }
    dirty = true;
  }
  const v = new THREE.Vector3();
  function placeLabels() {
    const w = stage.clientWidth, h = stage.clientHeight;
    const put = (el, x, y, z, max = Infinity) => { v.set(x, y, z).project(camera); el.style.transform = `translate(${Math.min((v.x + 1) / 2 * w, max).toFixed(1)}px,${((1 - v.y) / 2 * h).toFixed(1)}px)`; };
    if (mode === 'house') for (const f of [1, 2]) put(floorBtns[f], 13.4, (FLOORS[f].y0 + FLOORS[f].y1) / 2, 11.5, w - floorBtns[f].offsetWidth - 4); // keep the whole label on screen
    if (mode === 'floor') for (const r of ROOMS) if (r.f === floor) { const [a, b, c, d] = r.rect; put(labels[r.id], (a + c) / 2, (r.f === 2 ? F2 : F1) + .6, (b + d) / 2); }
  }

  /* ---------- pointer ---------- */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const aim = (e) => { const b = stage.getBoundingClientRect(); ndc.set((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2); ray.setFromCamera(ndc, camera); };
  const pick = (list) => ray.intersectObjects(list, false)[0]?.object.userData;
  let drag = null;
  stage.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, far: 0, id: e.pointerId }; if (e.pointerType === 'mouse' || mode === 'walk') stage.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', (e) => {
    if (drag && drag.id === e.pointerId) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.far += Math.abs(dx) + Math.abs(dy);
      if (drag.far > 5) stage.classList.add('dragging');
      if (mode === 'walk') { walk.gyaw += dx * .0042; walk.gpitch = clamp(walk.gpitch + dy * .0036, -1.1, 1); }
      else { orbit.gth -= dx * .0052; orbit.gph = mode === 'house' ? clamp(orbit.gph - dy * .004, .55, 1.5) : clamp(orbit.gph - dy * .004, .08, 1.05); }
      dirty = true; return;
    }
    if (busy || e.pointerType === 'touch') return;
    aim(e);
    if (mode === 'house') { const f = pick([bands[1], bands[2]])?.floor || 0; show(f); stage.style.cursor = f ? 'pointer' : ''; }
    else if (mode === 'floor') { const r = pick(ROOMS.filter((q) => q.f === floor).map((q) => patches[q.id]))?.room || null; hover(r); stage.style.cursor = r ? 'pointer' : ''; }
    else { stage.style.cursor = ''; const g = floorHit(); marker.visible = !!g; if (g) marker.position.set(g.x, g.y + .03, g.z); dirty = true; }
  });
  const end = (e) => {
    if (!drag) return; const tap = drag.far < 8 && e.type === 'pointerup'; drag = null; stage.classList.remove('dragging');
    if (!tap || busy) return; aim(e);
    if (mode === 'house') { const f = pick([bands[1], bands[2]])?.floor; if (f) toFloor(f); }
    else if (mode === 'floor') { const r = pick(ROOMS.filter((q) => q.f === floor).map((q) => patches[q.id]))?.room; if (r) enter(r); }
    else { const g = floorHit(); if (g) walk.goal = { ...g, stuck: 0 }; }
  };
  stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
  stage.addEventListener('pointerleave', () => { if (!drag) { show(0); hover(null); marker.visible = false; dirty = true; } });
  function floorHit() { // furthest clear spot on the way to where the pointer meets the floor
    const o = ray.ray.origin, d = ray.ray.direction; if (d.y > -.04) return null;
    const t = (walk.y - o.y) / d.y, X = o.x + d.x * t, Z = o.z + d.z * t, L = Math.hypot(X - walk.x, Z - walk.z); if (L > 11 || L < .35) return null;
    let gx = walk.x, gz = walk.z;
    for (let s = .1; s <= L; s += .1) { const x = walk.x + (X - walk.x) * s / L, z = walk.z + (Z - walk.z) * s / L; if (blocked(x, z)) break; gx = x; gz = z; }
    return Math.hypot(gx - walk.x, gz - walk.z) < .3 ? null : { x: gx, z: gz, y: walk.y };
  }

  /* ---------- walking ---------- */
  const blocked = (x, z) => {
    if (x < -6.3 || x > 20.3 || z < -6.3 || z > 25) return true;
    for (const [a, b, c, d] of villa.colliders[walk.y > 2.4 ? 2 : 1]) if (x > a - RADIUS && x < c + RADIUS && z > b - RADIUS && z < d + RADIUS) return true;
    return false;
  };
  const inView = () => { const b = root.getBoundingClientRect(); return b.top < innerHeight * .5 && b.bottom > innerHeight * .5; };
  const CODES = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', KeyD: 'r', ArrowLeft: 'tl', ArrowRight: 'tr' };
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !inView() || document.body.classList.contains('menu-open') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === 'Escape' && mode !== 'house') { back(); return; }
    if (mode === 'walk' && CODES[e.code]) { keys.add(CODES[e.code]); walk.goal = null; e.preventDefault(); }
  });
  addEventListener('keyup', (e) => keys.delete(CODES[e.code])); addEventListener('blur', () => keys.clear());
  const pad = $('#x-stick'), knob = pad.firstElementChild;
  const steer = (e) => { const b = pad.getBoundingClientRect(), R = b.width / 2; let x = (e.clientX - b.left - R) / R, y = (e.clientY - b.top - R) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } stick.x = x; stick.y = y; knob.style.transform = `translate(${x * R * .55}px,${y * R * .55}px)`; walk.goal = null; dirty = true; };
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
    if (moved > .0004 || Math.abs(walk.gyaw - walk.yaw) + Math.abs(walk.gpitch - walk.pitch) > .0004 || Math.abs(gy - walk.y) > .001) dirty = true;
    const f = walk.y > 2.4 ? 2 : 1, r = ROOMS.find((q) => q.f === f && walk.x > q.rect[0] && walk.x < q.rect[2] && walk.z > q.rect[1] && walk.z < q.rect[3]);
    const out = f === 1 && (walk.z > 12.6 || walk.x < 0 || walk.x > 13 || walk.z < 0);
    if (r && r !== room) setRoom(r); else if (!r && out && room) setRoom(null);
  }
  function swing(dt) { // front door
    const near = mode === 'walk' && walk.y < 2 && Math.hypot(walk.x - 6.6, walk.z - 10.8) < 1.25 ? 1 : 0; let c = false;
    for (const h of villa.leaves) { const to = near * h.userData.sign * 1.5, d = to - h.rotation.y; if (Math.abs(d) > .003) { h.rotation.y += d * (1 - Math.exp(-dt * 4)); c = true; } }
    if (c) { shadows(); dirty = true; } else if (swing.on) shadows(true); swing.on = c;
  }

  /* ---------- loop ---------- */
  let visible = true, last = performance.now(), slow = 0, still = 0, tick = 0;
  function resize() { const w = stage.parentElement.clientWidth, h = stage.parentElement.clientHeight; renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); camera.aspect = w / h; dirty = true; }
  const sharpen = (to) => { if (Math.abs(ratio - to) > .01) { ratio = to; resize(); } };
  new ResizeObserver(resize).observe(stage.parentElement); resize();
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; last = performance.now(); dirty = true; }).observe(root);
  function frame(now) {
    requestAnimationFrame(frame); if (!visible) return;
    const gap = now - last, dt = Math.min(gap / 1000, .05); last = now;
    for (const k of ['roof', 'f2']) if (lift[k] !== liftTo[k]) { const d = dt / (calm ? .01 : 1.3); lift[k] = liftTo[k] > lift[k] ? Math.min(1, lift[k] + d) : Math.max(0, lift[k] - d); applyLift(); dirty = true; }
    if (mode === 'walk') { if (!busy) step(dt); walkPose(); }
    else {
      const a = 1 - Math.exp(-dt * 8); for (const k of ['th', 'ph', 'r']) { const d = orbit['g' + k] - orbit[k]; if (Math.abs(d) > .0002) { orbit[k] += d * a; dirty = true; } }
      orbitPose();
    }
    swing(dt); adapt(dt);
    if (flight) {
      const t = clamp((now - flight.t0) / flight.ms, 0, 1), k = ease(t);
      camera.position.lerpVectors(flight.p, pose.p, k); camera.quaternion.slerpQuaternions(flight.q, pose.q, k); camera.fov = flight.fov + (pose.fov - flight.fov) * k; dirty = true;
      if (t === 1) { const d = flight.done; flight = null; busy = false; d?.(); }
    } else { camera.position.copy(pose.p); camera.quaternion.copy(pose.q); camera.fov = pose.fov; }
    if (!dirty) { if (ratio < best && now - still > 160) sharpen(best); else return; } else { still = now; sharpen(quick); }
    dirty = false;
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(); placeLabels(); renderer.render(scene, camera);
    // step the resolution down on slow devices
    if (ratio === quick && gap > 34 && gap < 400) { if (++slow > 12 && quick > .55) { quick = Math.max(.55, quick * .85); slow = 0; } } else if (slow) slow--;
  }

  /* ---------- controls ---------- */
  $('#x-time').addEventListener('input', (e) => { hour = +e.target.value; applyTime(); });
  $('#x-back').onclick = back;
  $('#x-prompt').onclick = () => { style = (style + 1) % STYLES.length; paint(); };
  const styleBtns = STYLES.map((s, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', `${s.name} interior`); b.title = s.name;
    b.style.background = `linear-gradient(135deg, ${s.wood} 0 50%, ${s.wall} 50%)`; b.onclick = () => { style = i; paint(); }; $('#x-styles').append(b); return b;
  });
  function paint() {
    styleBtns.forEach((b, i) => b.setAttribute('aria-pressed', i === style)); $('#x-style-name').textContent = STYLES[style].name;
    const t0 = performance.now(), go = () => { const t = calm ? 1 : clamp((performance.now() - t0) / 500, 0, 1); villa.setStyle(style, t === 1 ? 1 : .16); dirty = true; if (t < 1) requestAnimationFrame(go); else if (mode === 'walk') reflect(); }; go();
  }

  setMode('house'); paint(); applyTime(); reflect(true); view.now = view.outside; orbitPose(); camera.position.copy(pose.p); camera.quaternion.copy(pose.q);
  await renderer.compileAsync(scene, camera).catch(() => {});
  // Speed test: how long does one picture take here?
  const gl = renderer.getContext(), one = new Uint8Array(4), time = () => { const t = performance.now(); renderer.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one); return performance.now() - t; };
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(); time(); await pause(); const ms = Math.max(.5, Math.min(time(), time()));
  if (ms > 130 && !wantsFull) throw Object.assign(new Error(`Too slow here: ${Math.round(ms)} ms a picture`), { slow: true });
  best = clamp(Math.sqrt(110 / ms), .75, best); quick = clamp(Math.sqrt(10 / ms), .55, best); if (quick > best * .85) quick = best;
  if (quick < best) { sun.shadow.mapSize.set(2048, 2048); sun.shadow.map?.dispose(); sun.shadow.map = null; renderer.shadowMap.needsUpdate = true; }
  dirty = true; requestAnimationFrame(frame); onReady?.();
  return { enter: (id) => enter(ROOMS.find((r) => r.id === id)), toFloor, toHouse, walk, renderer, scene, camera, setHour(h) { hour = h; $('#x-time').value = h; applyTime(); }, setStyle(i) { style = i; paint(); }, get busy() { return busy; }, get mode() { return mode; } };
}
