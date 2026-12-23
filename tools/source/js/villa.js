// The villa as shown in the browser: baked model, surfaces, interior styles and light.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three/GLTFLoader.js';
import { MeshoptDecoder } from '../vendor/three/meshopt_decoder.module.js';
import { createGarden } from './garden.js';
import { createSurroundings } from './surroundings.js';
import { art } from './textures.js';
import { F1 } from './plan.js';
import { COLLIDERS } from './colliders.js';
import { OFFLINE, script } from './offline-files.js';

const DIR = new URL('../assets/villa/', import.meta.url).href;
const source = (name) => (OFFLINE ? script(name) : Promise.resolve(DIR + name));
const ATLAS = { site: 'low', f1: 'low', f2: 'high', roof: 'high' };
export const DAY_MAX = 1.6, LAMP_MAX = 2.4; // brightest values stored in the light maps, see tools/light.py

export const STYLES = [
  { name: 'Warm oak', wall: '#efe5d6', wood: '#c9935f', floor: '#dcb083', sofa: '#ddd2c2', cloth: '#f3ece1', accent: '#ad5633', rug: '#e8dfd0', stone: '#e4dccf', tile: '#e3dccf' },
  { name: 'Pale ash', wall: '#eef0ef', wood: '#ddd0bb', floor: '#d3cbbd', sofa: '#8b949b', cloth: '#fafafa', accent: '#345468', rug: '#d9dcde', stone: '#c9cdce', tile: '#dfe3e4' },
  { name: 'Dark walnut', wall: '#cfc5b4', wood: '#6b4630', floor: '#835a41', sofa: '#47524b', cloth: '#e4d9c6', accent: '#c48b3a', rug: '#a8977e', stone: '#6b6762', tile: '#b9b2a6' },
];

// Shared by every surface that carries baked light.
export const light = {
  uDay: { value: new THREE.Color(1, 1, 1) }, uLamp: { value: new THREE.Color(1, 1, 1) }, uLawnDay: { value: null }, uLawnLamp: { value: null },
  uBox0: { value: new THREE.Vector3() }, uBox1: { value: new THREE.Vector3() }, uProbe: { value: new THREE.Vector4() }, uSky: { value: 1 },
};
const PARS = `
  uniform vec3 uDay, uLamp, uBox0, uBox1; uniform vec4 uProbe; uniform float uSky;
  vec3 worldPos() { return ((vec4(-vViewPosition, 1.) - viewMatrix[3]) * viewMatrix).xyz; }
  // Reflections are captured from the middle of a room; bend them to its walls.
  vec3 boxed(vec3 r) {
    if (uProbe.w < .5) return r;
    vec3 p = worldPos(), a = (uBox1 - p) / r, b = (uBox0 - p) / r, m = max(a, b);
    vec3 e = max(vec3(0.), max(uBox0 - p, p - uBox1)); if (max(e.x, max(e.y, e.z)) > .3) return r;
    return p + r * max(min(min(m.x, m.y), m.z), .01) - uProbe.xyz;
  }`;
const ENV = THREE.ShaderChunk.envmap_physical_pars_fragment.replace('reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );', 'reflectVec = normalize(boxed(transformDirectionByInverseViewMatrix( reflectVec, viewMatrix )));');
function patch(m, kind, maps) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, light); if (maps) s.uniforms.uLampMap = { value: maps.lamp };
    let f = s.fragmentShader.replace('#include <envmap_physical_pars_fragment>', `${PARS}\n${ENV}\n${maps || kind === 'lawn' ? 'uniform sampler2D uLampMap;' : ''}${kind === 'lawn' ? 'uniform sampler2D uLawnDay, uLawnLamp;' : ''}`);
    const baked = kind === 'lawn' ? `vec3 wp = worldPos(); vec2 q = (wp.xz + vec2(13.5, 14.)) / 40.; vec2 e = smoothstep(vec2(0.), vec2(.06), q) * smoothstep(vec2(0.), vec2(.06), 1. - q);
        vec3 bDay = mix(vec3(.85, .92, 1.), texture2D(uLawnDay, q).rgb * ${DAY_MAX.toFixed(1)}, e.x * e.y); float bLamp = pow(texture2D(uLawnLamp, q).r, 2.2) * ${LAMP_MAX.toFixed(1)} * e.x * e.y;`
      : `vec3 bDay = texture2D(lightMap, vLightMapUv).rgb * ${DAY_MAX.toFixed(1)}; bDay = mix(vec3(dot(bDay, vec3(.3, .55, .15))), bDay, .6); float bLamp = pow(texture2D(uLampMap, vLightMapUv).r, 2.2) * ${LAMP_MAX.toFixed(1)};`;
    if (maps || kind === 'lawn') f = f.replace('#include <lights_fragment_maps>', `${baked}
      vec3 baked = bDay * uDay + bLamp * uLamp;
      ${kind === 'curtain' ? 'baked += uDay * .32;' : ''}
      ${kind === 'cloth' ? 'baked *= .94 + .4 * pow(1. - saturate(dot(geometryNormal, geometryViewDir)), 3.);' : ''}
      irradiance = PI * baked;
      float lit = dot(baked, vec3(.3, .6, .1));
      radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * mix(.3, 1., smoothstep(0., .35, lit / max(.05, dot(uDay, vec3(.2)) + dot(uLamp, vec3(.12)))));`);
    if (maps || kind === 'lawn') f = f.replace('#include <dithering_fragment>', 'gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;');
    if (kind === 'lawn') f = f.replace('#include <map_fragment>', `vec2 g = vMapUv; vec3 g1 = texture2D(map, g).rgb, g2 = texture2D(map, g * .137 + .3).rgb; float far = smoothstep(6., 45., length(vViewPosition));
        diffuseColor.rgb *= mix(g1, vec3(.36, .44, .2), far * .75) * (.55 + 1.35 * g2.g);`);
    if (kind === 'glass') f = f.replace('#include <opaque_fragment>', `float fr = pow(1. - saturate(abs(dot(normalize(vViewPosition), normal))), 5.); vec3 refl = getIBLRadiance(normalize(vViewPosition), normal, .02);
        gl_FragColor = vec4(mix(vec3(.02, .03, .03) * uDay, refl, .35 + .65 * fr), .1 + .75 * fr);`);
    s.fragmentShader = f;
  };
  m.customProgramCacheKey = () => kind + (maps ? 'm' : '');
  return m;
}

/* ---------- surfaces ---------- */
async function loadAll(small, onProgress) {
  let done = 0, total = 0; const tick = (p) => { total++; return p.then((v) => { onProgress(++done / total); return v; }); };
  const loader = new THREE.TextureLoader(), tex = {};
  // Pictures are unpacked away from the main thread, so the page does not stutter while they arrive.
  const picture = async (name, flip) => {
    const url = await source(name);
    try {
      const r = await fetch(url); if (!r.ok) throw new Error(r.status);
      const t = new THREE.Texture(await createImageBitmap(await r.blob(), { imageOrientation: flip ? 'flipY' : 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })); t.flipY = false; t.needsUpdate = true; return t;
    } catch { const t = await loader.loadAsync(url); t.flipY = flip; return t; }
  };
  const get = (name, key, set) => tick(picture(`${name}.webp`, !/^(low|high|lawn)_/.test(name)).then((t) => { set(t); tex[key || name] = t; }));
  const tile = (name, metres, colour) => get(name, name, (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / metres, 1 / metres); t.anisotropy = 8; if (colour) t.colorSpace = THREE.SRGBColorSpace; });
  const SIZE = { floor: 2, wood: 1.2, fabric: .3, rug: .6, stone: 2.4, tiles: 1.8, brick: 1.2, grass: 3, plaster: 1.5, render: 1.5 }, jobs = [];
  for (const n of ['floor', 'wood', 'fabric', 'rug', 'stone', 'tiles', 'brick', 'grass']) jobs.push(tile(n, SIZE[n], true));
  for (const n of ['floor', 'wood', 'fabric', 'rug', 'plaster', 'render', 'tiles', 'brick', 'grass']) jobs.push(tile(`${n}_n`, SIZE[n]));
  for (const n of ['floor', 'wood', 'stone', 'tiles']) jobs.push(tile(`${n}_r`, SIZE[n]));
  const size = small ? '_s' : '';
  for (const a of ['low', 'high', 'lawn']) {
    jobs.push(get(`${a}_day${a === 'lawn' ? '' : size}`, `${a}_day`, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.channel = a === 'lawn' ? 0 : 1; }));
    jobs.push(get(`${a}_lamp${a === 'lawn' ? '' : size}`, `${a}_lamp`, (t) => { t.format = THREE.RedFormat; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.unpackAlignment = 1; }));
  }
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); let model;
  jobs.push(tick((OFFLINE ? script('villa.glb').then((d) => gltf.parseAsync(Uint8Array.from(atob(d), (x) => x.charCodeAt(0)).buffer, '')) : gltf.loadAsync(`${DIR}villa.glb`)).then((g) => { model = g.scene; })));
  await Promise.all(jobs); return { tex, model };
}
function makeMaterials(X) {
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: .85, ...o }), n = (s) => new THREE.Vector2(s, s);
  const surf = (k, s = 1, o = {}) => ({ map: X[k], normalMap: X[`${k}_n`], normalScale: n(s), ...(X[`${k}_r`] ? { roughnessMap: X[`${k}_r`], roughness: 1 } : {}), ...o });
  const cloth = () => std(surf('fabric', .7, { roughness: .95, envMapIntensity: .4 }));
  return {
    stucco: std({ color: '#efebe4', roughness: .92, normalMap: X.render_n, normalScale: n(.7) }), dark: std({ color: '#43474d', roughness: .55, metalness: .1 }), soffit: std({ color: '#57534e', roughness: .75 }),
    paving: std({ color: '#b9b8b4', ...surf('tiles', .8) }), brick: std(surf('brick', 1, { color: '#ffffff', roughness: .9 })), rock: std({ color: '#c3c1bb', roughness: .95, normalMap: X.render_n, normalScale: n(1.4) }), bark: std({ color: '#5c4937', normalMap: X.wood_n }),
    wall: std({ roughness: .88, normalMap: X.plaster_n, normalScale: n(.45) }), wood: std(surf('wood', .6)), floor: std(surf('floor', .7)), sofa: cloth(), cloth: cloth(), accent: cloth(), rug: std(surf('rug', .9, { roughness: 1, envMapIntensity: .3 })),
    stone: std({ map: X.stone, roughnessMap: X.stone_r, roughness: 1 }), tile: std(surf('tiles', .5, { roughness: .8 })), ceil: std({ color: '#fbfaf7', roughness: .95, normalMap: X.plaster_n, normalScale: n(.25) }),
    ceramic: std({ color: '#fbfbf9', roughness: .1 }), metal: std({ color: '#26282b', roughness: .38, metalness: .7 }), brass: std({ color: '#d2a45c', roughness: .24, metalness: 1, side: THREE.DoubleSide }), steel: std({ color: '#c9cdd0', roughness: .24, metalness: 1 }),
    screen: std({ color: '#07080a', roughness: .09 }), pot: std({ color: '#55534f', roughness: .62, normalMap: X.render_n, normalScale: n(.6) }), leafSolid: std({ color: '#4d7040', roughness: .42, side: THREE.DoubleSide }),
    curtain: std({ color: '#fbf6ec', transparent: true, opacity: .9, side: THREE.DoubleSide, normalMap: X.fabric_n, normalScale: n(.4), envMapIntensity: .2 }),
    art1: std({ map: art('#c9633b', '#2f4a52', '#d9b48a') }), art2: std({ map: art('#d9a441', '#6f7f6a', '#2d3336') }),
    // without baked light
    lamp: std({ color: '#fff3dd', emissive: '#ffd9a8', emissiveIntensity: 1 }), shade: std({ color: '#e9dcc4', emissive: '#ffc88c', emissiveIntensity: .5, side: THREE.DoubleSide, roughness: 1 }),
    mirror: std({ color: '#eef2f3', roughness: .015, metalness: 1 }), glass: new THREE.MeshStandardMaterial({ color: '#000000', roughness: .02, transparent: true, depthWrite: false }), doorDark: std({ color: '#43474d', roughness: .55, metalness: .1 }), doorSteel: std({ color: '#c9cdd0', roughness: .24, metalness: 1 }),
  };
}
const PLAIN = new Set(['lamp', 'shade', 'mirror', 'glass']), CLOTH = new Set(['sofa', 'cloth', 'accent', 'rug']);

export async function createVilla(small, sky, onProgress = () => {}) {
  const { tex, model } = await loadAll(small, onProgress), M = makeMaterials(tex), groups = {}, used = {}, meshes = [];
  for (const k of ['mirror', 'glass', 'doorDark', 'doorSteel']) patch(M[k], k === 'glass' ? 'glass' : 'plain');
  for (const g of Object.keys(ATLAS)) groups[g] = new THREE.Group();
  model.updateMatrixWorld(true); model.traverse((o) => o.isMesh && meshes.push(o));
  for (const o of meshes) {
    const [g, mat] = o.name.split('-'), a = ATLAS[g]; let m = M[mat];
    if (!PLAIN.has(mat)) m = used[mat + a] ??= (() => { const c = patch(m.clone(), CLOTH.has(mat) ? 'cloth' : mat === 'curtain' ? 'curtain' : 'baked', { lamp: tex[`${a}_lamp`] }); c.lightMap = tex[`${a}_day`]; c.color = m.color; return c; })();
    o.material = m; o.applyMatrix4(o.parent.matrixWorld); groups[g].add(o);
    o.castShadow = !['glass', 'curtain', 'lamp', 'shade'].includes(mat); o.receiveShadow = !['glass', 'lamp', 'shade'].includes(mat); o.renderOrder = { curtain: 3, glass: 4 }[mat] || 0;
  }
  // lawn and leaves
  light.uLawnDay.value = tex.lawn_day; light.uLawnLamp.value = tex.lawn_lamp;
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(28, 33.2).rotateX(-Math.PI / 2).translate(.5, 0, 3.5), patch(new THREE.MeshStandardMaterial({ map: tex.grass, normalMap: tex.grass_n, normalScale: new THREE.Vector2(.8, .8), roughness: .95, envMapIntensity: .25 }), 'lawn'));
  const uv = lawn.geometry.attributes.uv, ps = lawn.geometry.attributes.position; lawn.position.set(6.5, 0, 6); for (let i = 0; i < uv.count; i++) uv.setXY(i, ps.getX(i), ps.getZ(i));
  lawn.receiveShadow = true; const land = createSurroundings(small, sky, tex.grass); land.group.traverse((o) => { o.renderOrder = 1; }); groups.site.add(lawn, createGarden(), land.group);
  // front door leaves, which open when you come close
  const leaves = [[5.62, 1], [7.58, -1]].map(([x, s]) => {
    const hinge = new THREE.Group(), w = .975; hinge.position.set(x, F1, 10.84);
    const p = (mat, a, h, d, px, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(a, h, d), M[mat]); m.position.set(s * px, y + h / 2, z); m.castShadow = m.receiveShadow = true; hinge.add(m); };
    p('doorDark', w, 2.27, .06, w / 2, .01, 0);
    for (const [y, h] of [[.22, .4], [.8, .8], [1.78, .32]]) p('doorDark', w * .62, h, .075, w * .48, y, 0);
    p('doorSteel', .025, .55, .03, w - .1, .85, .06); p('doorSteel', .025, .55, .03, w - .1, .85, -.06);
    groups.f1.add(hinge); hinge.userData.sign = s; return hinge;
  });
  const setStyle = (i, k = 1) => { for (const [n, c] of Object.entries(STYLES[i])) if (n !== 'name') M[n].color.lerp(new THREE.Color(c), k); };
  setStyle(0);
  return { groups, land, materials: M, colliders: COLLIDERS, leaves, setStyle, textures: Object.values(tex) };
}
