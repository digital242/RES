// The land around the plot, modelled on the lie of the land at Apta: wooded hills to the north and west, the village,
// the fields and railway to the east and the river to the south. All of it is drawn here; one unit of the plan is about a metre.
import * as THREE from 'three';
import { mergeGeometries } from '../vendor/three/BufferGeometryUtils.js';
import { leaves } from './textures.js';

const OX = -898.5, OZ = -459, WATER = -3.4;              // plan point -> metres around the villa
const AREA = { x0: -700, z0: -900, w: 3200, h: 2400 };
const RIVER = [[380, 1500], [420, 1000], [500, 860], [560, 778], [625, 700], [680, 640], [760, 595], [860, 562], [960, 524], [1060, 512], [1200, 530], [1280, 555], [1337, 580], [1700, 680], [2500, 790], [2500, 930], [1700, 790], [1337, 665], [1200, 658], [1000, 652], [900, 655], [820, 692], [740, 742], [690, 790], [640, 870], [590, 1000], [560, 1500]];
const ISLAND = [[1085, 562], [1120, 545], [1190, 552], [1215, 585], [1190, 618], [1120, 622], [1080, 600]];
const OPEN = [[250, 90], [340, 60], [540, 60], [590, 0], [640, 60], [700, 130], [790, 95], [830, 190], [870, 260], [900, 210], [990, 180], [1040, 230], [1110, 200], [1190, 205], [1337, 240], [2500, 120], [2500, 1500], [-300, 1500], [-150, 800], [130, 640], [230, 560], [300, 470], [390, 400], [480, 330], [400, 290], [250, 240]];
const VILLAGE = [
  [150, [[545, 90], [610, 20], [690, 130], [800, 150], [822, 330], [815, 395], [770, 440], [690, 440], [680, 320], [560, 305], [600, 200]]],
  [36, [[255, 130], [400, 130], [480, 250], [400, 290], [250, 220]]],
  [120, [[390, 330], [540, 330], [560, 440], [650, 480], [660, 650], [600, 690], [520, 800], [250, 900], [260, 690], [370, 640], [400, 520]]],
  [20, [[1100, 210], [1190, 230], [1190, 310], [1105, 315]]],
];
const ROADS = [
  [9, '#55534f', [[-700, 900], [250, 760], [370, 640], [420, 540], [520, 518], [660, 497], [770, 440], [835, 393], [920, 376], [1060, 412], [1337, 400], [2500, 330]]],
  [7, '#55534f', [[835, 393], [838, 470], [868, 490.5], [941, 490.5], [1000, 480], [1002, 405]]],
  [5, '#8d7b63', [[835, 393], [910, 345], [1000, 340], [1090, 290], [1180, 280]]], [5, '#8d7b63', [[815, 395], [812, 180], [790, 110]]],
  [5, '#8d7b63', [[700, 330], [560, 310], [480, 330], [500, 440], [530, 516]]], [4, '#8d7b63', [[640, 300], [600, 170], [560, 60]]],
];
const FIELDS = [[998, 440, 46, 58], [1050, 436, 56, 66], [1110, 440, 30, 62], [1144, 428, 24, 72], [1172, 425, 54, 80], [1284, 450, 26, 70], [640, 508, 62, 26], [640, 545, 48, 40], [700, 540, 56, 48]];

let seed = 41; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646, span = (a, b) => a + rnd() * (b - a);
const clamp = (v) => Math.min(1, Math.max(0, v)), step = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, y) { const i = Math.floor(x), j = Math.floor(y), f = step(0, 1, x - i), g = step(0, 1, y - j); return (hash(i, j) * (1 - f) + hash(i + 1, j) * f) * (1 - g) + (hash(i, j + 1) * (1 - f) + hash(i + 1, j + 1) * f) * g; }
// Distance to an outline, negative inside it.
function away(P, x, y) {
  let d = 1e9, inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [ax, ay] = P[i], [bx, by] = P[j], ex = bx - ax, ey = by - ay, t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey));
    d = Math.min(d, Math.hypot(x - ax - ex * t, y - ay - ey * t)); if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside ? -d : d;
}
function height(x, y) {
  const home = step(55, 150, Math.hypot(x - 905, y - 465)), river = Math.max(away(RIVER, x, y), -away(ISLAND, x, y) - 4);
  const north = step(190, -420, y) * (70 + 75 * noise(x / 330 + 5, y / 330)), west = step(330, -350, x) * step(1000, 500, y) * (45 + 50 * noise(x / 260, y / 260 + 9));
  const rim = step(700, 1500, Math.hypot(x - 905, y - 465)) * 70 * noise(x / 420 + 2, y / 420 + 3);
  const land = -.06 + home * (Math.max(north, west) + rim + 2.6 * (noise(x / 60, y / 60) - .5));
  return THREE.MathUtils.lerp(WATER - 3.5, land, step(-14, 26, river));
}
function trace(g, P) { g.beginPath(); P.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); }
function paint() {
  const c = document.createElement('canvas'), W = c.width = 2048, H = c.height = 1536, g = c.getContext('2d');
  g.scale(W / AREA.w, H / AREA.h); g.translate(-AREA.x0, -AREA.z0); g.lineJoin = g.lineCap = 'round';
  g.fillStyle = '#3c4a2a'; g.fillRect(AREA.x0, AREA.z0, AREA.w, AREA.h);
  g.filter = 'blur(6px)'; trace(g, OPEN); g.fillStyle = '#7f7a50'; g.fill(); g.filter = 'none';
  for (let i = 0; i < 5200; i++) { const x = span(AREA.x0, 2500), y = span(AREA.z0, 1500), open = away(OPEN, x, y) < 0; g.globalAlpha = span(.12, .4); g.fillStyle = open ? ['#97845c', '#5e6d3a', '#a08a62', '#6c7a42'][i % 4] : ['#2f3f22', '#4b5a31', '#5d5437'][i % 3]; g.beginPath(); g.ellipse(x, y, span(5, 26), span(4, 16), span(0, 3), 0, 7); g.fill(); }
  g.globalAlpha = 1; g.filter = 'blur(5px)'; g.strokeStyle = '#4c5f33'; g.lineWidth = 34; trace(g, RIVER); g.stroke(); g.strokeStyle = '#7d6d50'; g.lineWidth = 14; g.stroke(); g.filter = 'none';
  g.filter = 'blur(8px)'; g.fillStyle = '#7c8262'; g.beginPath(); g.ellipse(905, 468, 62, 58, 0, 0, 7); g.fill(); g.filter = 'none'; // green around the plot
  g.fillStyle = '#5b5c58'; g.beginPath(); g.ellipse(616, 372, 44, 62, 0, 0, 7); g.fill();
  for (const [x, y, w, h] of FIELDS) { g.fillStyle = '#4c6b35'; g.fillRect(x, y, w, h); g.strokeStyle = '#6f8a48'; g.lineWidth = 1.6; for (let a = 3; a < w; a += 5) { g.beginPath(); g.moveTo(x + a, y); g.lineTo(x + a, y + h); g.stroke(); } }
  for (const [w, color, P] of ROADS) { trace(g, P); g.strokeStyle = '#a08c6b'; g.lineWidth = w + 5; g.stroke(); trace(g, P); g.strokeStyle = color; g.lineWidth = w; g.stroke(); }
  g.strokeStyle = '#6f665a'; g.lineWidth = 9; trace(g, [[1328, 1500], [1328, 380], [1370, -100], [1500, -900]]); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const tint = (geo, f) => { const p = geo.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const v = f(p.getX(i), p.getY(i), p.getZ(i)); c.set([v, v, v], i * 3); } geo.setAttribute('color', new THREE.BufferAttribute(c, 3)); return geo; };
const plain = (geo) => { geo = geo.index ? geo.toNonIndexed() : geo; geo.deleteAttribute('uv'); return geo; };
function crown() { // one tree top: leaf cards around a dark core, both shaded darker underneath
  const core = tint(new THREE.IcosahedronGeometry(.36, 1).translate(0, .5, 0), (x, y) => .1 + .3 * clamp(y)), list = [], n = new THREE.Vector3();
  for (let i = 0; i < 26; i++) {
    n.set(span(-1, 1), span(-.75, 1), span(-1, 1)).normalize(); const r = span(.3, .44), c = new THREE.PlaneGeometry(.46, .46).rotateX(span(-1, 1)).rotateY(span(0, 6.3)).translate(n.x * r, .52 + n.y * r, n.z * r), k = c.attributes.normal;
    for (let j = 0; j < 4; j++) k.setXYZ(j, n.x, n.y * .8 + .5, n.z); list.push(c);
  }
  return [mergeGeometries(list.map((g) => tint(g, (x, y) => .4 + .75 * clamp(y)))), core];
}
function gable() { const g = new THREE.BufferGeometry(), a = [-.56, 0, -.56], b = [.56, 0, -.56], c = [.56, 0, .56], d = [-.56, 0, .56], e = [-.56, 1, 0], f = [.56, 1, 0]; g.setAttribute('position', new THREE.Float32BufferAttribute([d, c, f, d, f, e, b, a, e, b, e, f, a, d, e, c, b, f].flat(), 3)); g.computeVertexNormals(); return g; }

export function createSurroundings(small, sky, grass) {
  const group = new THREE.Group(), at = (x, y) => [x + OX, height(x, y), y + OZ], dummy = new THREE.Object3D(), col = new THREE.Color();
  // ground, finer near the house
  const N = small ? 120 : 190, bend = (u, c, a, b) => { const s = Math.sign(u) * Math.abs(u) ** 1.9; return c + (s > 0 ? (b - c) * s : (c - a) * s); };
  const geo = new THREE.PlaneGeometry(2, 2, N, N).rotateX(-Math.PI / 2), p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) { const x = bend(p.getX(i), 905, AREA.x0, 2500), y = bend(p.getZ(i), 465, AREA.z0, 1500); p.setXYZ(i, ...at(x, y)); uv.setXY(i, (x - AREA.x0) / AREA.w, 1 - (y - AREA.z0) / AREA.h); }
  geo.computeVertexNormals();
  const land = new THREE.MeshLambertMaterial({ map: paint() });
  land.onBeforeCompile = (s) => {
    s.uniforms.uGrass = { value: grass }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGround;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vGround; uniform sampler2D uGrass;').replace('#include <map_fragment>', '#include <map_fragment>\n float d1 = texture2D(uGrass, vGround * .31).g, d2 = texture2D(uGrass, vGround * .023).g; diffuseColor.rgb *= (.45 + 1.5 * d1) * (.6 + 1.1 * d2); diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.3, .6, .1))), diffuseColor.rgb, .62);');
  };
  group.add(new THREE.Mesh(geo, land));
  // river, reflecting the sky
  const water = new THREE.Mesh(new THREE.PlaneGeometry(2300, 1100).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: sky, vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position, 1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: `varying vec3 w; uniform vec3 top, horizon, sunColor, sunDir; uniform float night, gain;
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); } float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x), mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x), f.y); }
      void main(){ vec3 v = normalize(w - cameraPosition); float far = length(w - cameraPosition), a = .05 * exp(-far / 500.); vec2 q = w.xz * vec2(.25, .5);
        vec3 n = normalize(vec3((ns(q) - .5) * a * 2., 1., (ns(q + 40.) - .5) * a * 2.)), r = reflect(v, n); float f = .04 + .96 * pow(1. - max(-dot(v, n), 0.), 5.);
        vec3 s = mix(horizon, top, pow(smoothstep(0., .5, max(r.y, 0.)), .6)), deep = mix(vec3(.035, .075, .08), vec3(.004, .008, .016), night) * (.7 + .5 * ns(w.xz * .03));
        vec3 c = mix(deep, s, clamp(f * 1.05, 0., .85)) + sunColor * pow(max(dot(r, sunDir), 0.), 260.) * .7 * (1. - night);
        gl_FragColor = vec4(mix(c, horizon, 1. - exp(-far / 2600.)) * gain, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
  water.position.set(1350 + OX, WATER, 950 + OZ); group.add(water);
  // trees, in sectors so that those behind the camera are skipped
  const [top, core] = crown(), sectors = Array.from({ length: 8 }, () => []), leafy = new THREE.MeshLambertMaterial({ vertexColors: true, map: leaves(), alphaTest: .32, side: THREE.DoubleSide }), dark = new THREE.MeshLambertMaterial({ vertexColors: true });
  const plant = (x, y, s, tone) => { const [X, Y, Z] = at(x, y); if (Y < WATER + .5) return; sectors[Math.floor((Math.atan2(Z, X) / Math.PI + 1) * 3.999)].push([X, Y, Z, s, tone]); };
  const road = (x, y, m) => ROADS.some(([w, , P]) => P.some((b, i) => i && away([P[i - 1], b], x, y) < w / 2 + m));
  for (let i = 0, n = small ? 2600 : 7200; i < n; i++) {
    const a = span(0, 6.283), r = 95 + 760 * rnd() ** 1.15, x = 905 + Math.cos(a) * r, y = 465 + Math.sin(a) * r, d = away(OPEN, x, y);
    if (d > 4) plant(x, y, span(8, 13) * (1 + r / 1500) * (small ? 1.35 : 1), span(.75, 1.15)); else if (i % 14 === 0 && !road(x, y, 4) && !FIELDS.some(([u, v, w, h]) => x > u - 4 && x < u + w + 4 && y > v - 4 && y < v + h + 4)) plant(x, y, span(5, 9), span(.9, 1.3));
  }
  for (const [x, y] of ISLAND) for (let i = 0; i < 5; i++) plant((x + 1150 * 1.2) / 2.2 + span(-14, 14), (y + 585 * 1.2) / 2.2 + span(-9, 9), span(3, 5), 1.25);
  for (const list of sectors) {
    if (!list.length) continue; const m = new THREE.InstancedMesh(top, leafy, list.length), inner = new THREE.InstancedMesh(core, dark, list.length);
    list.forEach(([x, y, z, s, t], i) => { dummy.position.set(x, y - s * .12, z); dummy.scale.set(s, s * span(.8, 1.1), s); dummy.rotation.set(0, span(0, 6.3), 0); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); inner.setMatrixAt(i, dummy.matrix); m.setColorAt(i, col.setHSL(span(.21, .29), span(.3, .42), .27 * t)); inner.setColorAt(i, col); }); m.computeBoundingSphere(); inner.computeBoundingSphere(); group.add(m, inner);
  }
  // village
  const homes = [];
  for (const [n, P] of VILLAGE) { const xs = P.map((q) => q[0]), ys = P.map((q) => q[1]); for (let i = 0, k = 0; i < n * 14 && k < n; i++) { const x = span(Math.min(...xs), Math.max(...xs)), y = span(Math.min(...ys), Math.max(...ys)); if (away(P, x, y) > 0 || road(x, y, 6) || Math.hypot((x - 616) / 52, (y - 372) / 70) < 1 || homes.some((h) => Math.hypot(h[0] - x, h[1] - y) < 12.5)) continue; homes.push([x, y]); k++; } }
  const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0), new THREE.MeshLambertMaterial(), homes.length), roofs = new THREE.InstancedMesh(gable(), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), homes.length);
  const pane = new THREE.MeshLambertMaterial({ color: '#2b2f33', emissive: '#ffbe78', emissiveIntensity: 0 }), panes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), pane, homes.length * 2);
  homes.forEach(([x, y], i) => {
    const [X, Y, Z] = at(x, y), w = span(7, 11), d = span(6, 9), h = rnd() < .28 ? 6.2 : 3.4, turn = span(-.25, .25) + (rnd() < .4 ? 1.57 : 0), flat = rnd() < .22;
    const put = (m, k, px, py, pz, sx, sy, sz) => { dummy.position.set(X + px * Math.cos(turn) + pz * Math.sin(turn), Y - .5 + py, Z - px * Math.sin(turn) + pz * Math.cos(turn)); dummy.rotation.set(0, turn, 0); dummy.scale.set(sx, sy, sz); dummy.updateMatrix(); m.setMatrixAt(k, dummy.matrix); };
    put(walls, i, 0, 0, 0, w, h + .5, d); walls.setColorAt(i, col.set(['#e6dccb', '#d9c7a8', '#cfd8d6', '#e3cdb6', '#c9bda8', '#dfe0da'][Math.floor(rnd() * 6)]));
    put(roofs, i, 0, h + .5, 0, w, flat ? .35 : span(1.6, 2.4), d); roofs.setColorAt(i, col.set(flat ? '#a9a49a' : ['#8f4f38', '#a35d40', '#7a4837', '#77726c', '#8b8378'][Math.floor(rnd() * 5)]));
    put(panes, i * 2, w * span(-.3, .3), h * .55 + .5, 0, 1.1, 1.2, d + .12); put(panes, i * 2 + 1, 0, h * .55 + .5, d * span(-.25, .25), w + .12, 1.2, 1.1);
  });
  group.add(walls, roofs, panes);
  // railway bridge
  const parts = [], beam = (w, h, d, x, y, z) => parts.push(plain(new THREE.BoxGeometry(w, h, d)).translate(x + OX, y, z + OZ));
  beam(6, 1.4, 190, 1328, 3.4, 612); for (const s of [-3, 3]) beam(.4, 1.1, 190, 1328 + s, 4.6, 612); for (let z = 530; z < 700; z += 21) beam(5, 9, 2.6, 1328, -1.6, z);
  group.add(new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ color: '#8a7f73' })));
  return { group, setTime: (lamp, night) => { pane.emissiveIntensity = night * lamp * 1.6; } };
}
