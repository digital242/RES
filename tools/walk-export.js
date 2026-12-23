// Step 1 for the walk engine: reads the finished villa out of the running 3D tour and photographs the land around it.
// Usage: node walk-export.js <address of the running site> <work folder>
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const [, , site, out, only] = process.argv;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 480, height: 480 }, reducedMotion: 'reduce' }); p.setDefaultTimeout(100000);
await p.addInitScript(() => { sessionStorage.setItem('full3d', '1'); });
await p.goto(site); await p.evaluate(() => document.querySelector('#explore').scrollIntoView({ behavior: 'instant' })); await p.waitForFunction(() => window.tour);
const parts = await p.evaluate(async () => {
  const b64 = (a) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
  const list = []; const { BufferAttribute: Float } = await import('three'); tour.scene.updateMatrixWorld(true);
  tour.scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.material.isShaderMaterial || o.material.isMeshBasicMaterial || o.material.isMeshLambertMaterial) return;
    const door = o.parent?.userData?.sign ? (o.parent.userData.sign > 0 ? 1 : 2) : 0, g = o.geometry.clone();
    for (const n of Object.keys(g.attributes)) { const a = g.attributes[n], f = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) f[i * a.itemSize + k] = a.getComponent(i, k); g.setAttribute(n, new Float(f, a.itemSize)); }
    if (!door) g.applyMatrix4(o.matrixWorld); else { o.updateMatrix(); g.applyMatrix4(o.matrix); }
    const m = o.material, get = (n, k) => { const a = g.attributes[n]; if (!a) return null; const f = new Float32Array(a.count * k); for (let i = 0; i < a.count; i++) { f[i * k] = a.getX(i); f[i * k + 1] = a.getY(i); if (k > 2) f[i * k + 2] = a.getZ(i); } return b64(f); };
    list.push({ name: o.name, door, count: g.attributes.position.count, color: m.color.toArray(), emissive: m.emissive.toArray(), two: m.side === 2, leaf: m.alphaTest > 0, rep: m.map ? m.map.repeat.toArray() : null, metal: m.metalness, pos: get('position', 3), nor: get('normal', 3), uv: get('uv', 2), uv1: get('uv1', 2), idx: g.index ? b64(new Uint32Array(g.index.array)) : null });
  }); return list;
});
writeFileSync(`${out}/parts.json`, JSON.stringify(parts)); console.log(parts.length, 'parts', [...new Set(parts.map((q) => q.name.split('-').slice(1).join('-') || `(${q.leaf ? 'leaf' : q.door ? 'door' : 'lawn'})`))].join(' '));
if (only === 'model') { await b.close(); process.exit(); }
// pictures the page draws itself
for (const [n, f, a] of [['leaves', 'leaves', []], ['art1', 'art', ['#c9633b', '#2f4a52', '#d9b48a']], ['art2', 'art', ['#d9a441', '#6f7f6a', '#2d3336']]]) {
  const url = await p.evaluate(async ([f, a]) => { const m = await import('/js/textures.js'); return m[f](...a).image.toDataURL('image/png'); }, [f, a]); writeFileSync(`${out}/${n}.png`, Buffer.from(url.split(',')[1], 'base64'));
}
// the land and the sky around, without the villa: front, right, back, left, up
await p.evaluate(() => tour.enter('balcony')); await p.waitForTimeout(1500); await p.waitForFunction(() => !tour.busy);
for (const h of [6, 8, 12, 16, 18, 19, 20, 22]) {
  await p.evaluate((n) => tour.setHour(n), h); await p.waitForTimeout(1500);
  const url = await p.evaluate(() => {
    const N = 512, k = document.createElement('canvas'); k.width = N * 5; k.height = N; const g = k.getContext('2d'), { renderer: r, camera: c, scene } = tour, hidden = [];
    scene.traverse((o) => { if (o.isMesh && o.visible && !(o.material.isMeshLambertMaterial || (o.material.isShaderMaterial))) { hidden.push(o); o.visible = false; } });
    r.setPixelRatio(1); r.setSize(N * 2, N * 2, false); c.aspect = 1; c.fov = 2 * Math.atan(264 / 256) * 180 / Math.PI; g.imageSmoothingQuality = 'high';
    [[0, 0], [-1, 0], [2, 0], [1, 0], [0, 1]].forEach(([y, x], i) => { c.position.set(6.5, 3, 6); c.rotation.set(x * Math.PI / 2, y * Math.PI / 2, 0, 'YXZ'); c.updateProjectionMatrix(); c.updateMatrixWorld(); r.shadowMap.autoUpdate = false; r.render(scene, c); g.drawImage(r.domElement, i * N, 0, N, N); });
    hidden.forEach((o) => { o.visible = true; }); return k.toDataURL('image/webp', .8);
  });
  writeFileSync(`${out}/around-${h}.webp`, Buffer.from(url.split(',')[1], 'base64'));
}
await b.close();
