// Draws the pictures for js/lite.js from the real 3D tour, without its buttons.
// Pictures already in the folder are kept, so delete those that should be drawn again.
// Usage: node lite-pictures.js <address of the running site> <output folder> <part 0-3>
import { createRequire } from 'node:module';
import { existsSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const [, , site, out, part] = process.argv, P = +part;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 960, height: 640 }, reducedMotion: 'reduce' }); p.setDefaultTimeout(120000);
await p.addInitScript(() => { sessionStorage.setItem('full3d', '1'); const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, o) { return g.call(this, t, t === 'webgl2' ? { ...o, antialias: false } : o); }; });
await p.goto(site); await p.evaluate(() => document.querySelector('#explore').scrollIntoView({ behavior: 'instant' })); await p.waitForFunction(() => window.tour);
const { ROOMS } = await import('../js/plan.js'), idle = async () => { await p.waitForTimeout(400); await p.waitForFunction(() => !tour.busy); await p.waitForTimeout(1500); };
const todo = (name) => !existsSync(`${out}/${name}.webp`);
const save = (name, url) => writeFileSync(`${out}/${name}.webp`, Buffer.from(url.split(',')[1], 'base64'));
// draw at twice the size and shrink, for smooth edges
await p.evaluate(() => {
  window.shot = (w, h, fov, set, ctx, x) => {
    const { renderer: r, camera: c, scene } = tour, s = r.getSize(c.position.clone()), pr = r.getPixelRatio();
    r.setPixelRatio(1); r.setSize(w * 2, h * 2, false); c.aspect = w / h; c.fov = fov; set(c); c.updateProjectionMatrix(); c.updateMatrixWorld(); r.render(scene, c);
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(r.domElement, x, 0, w, h); r.setPixelRatio(pr); r.setSize(s.x, s.y, false);
  };
  window.sheet = (w, h) => { const k = document.createElement('canvas'); k.width = w; k.height = h; return k.getContext('2d'); };
  window.around = (tx, ty, tz, r, th, ph) => (c) => { c.position.set(tx + r * Math.sin(ph) * Math.sin(th), Math.max(.6, ty + r * Math.cos(ph)), tz + r * Math.sin(ph) * Math.cos(th)); c.lookAt(tx, ty, tz); };
});
await idle();
for (let i = P; i < 72; i += 4) if (todo(`house-${i}`)) save(`house-${i}`, await p.evaluate((n) => { const k = sheet(1120, 700); shot(1120, 700, 36, around(6.6, 3.7, 6.6, 26, -.32 + n * Math.PI / 36, 1.4), k, 0); return k.canvas.toDataURL('image/webp', .68); }, i));
if (P < 2 && todo(`floor-${P + 1}`)) {
  const f = P + 1; await p.evaluate((n) => tour.toFloor(n), f); await idle();
  const res = await p.evaluate(([n, rooms]) => {
    const k = sheet(1600, 1000), y = n === 2 ? 4.05 : .45; shot(1600, 1000, 36, around(6.5, y, 6.75, 24, -.12, .46), k, 0); const at = {}, v = tour.camera.position.clone(), c = tour.camera;
    c.aspect = 1.6; c.fov = 36; around(6.5, y, 6.75, 24, -.12, .46)(c); c.updateProjectionMatrix(); c.updateMatrixWorld();
    for (const r of rooms) { v.set((r.rect[0] + r.rect[2]) / 2, y + .6, (r.rect[1] + r.rect[3]) / 2).project(c); at[r.id] = [+((v.x + 1) * 50).toFixed(1), +((1 - v.y) * 50).toFixed(1)]; }
    return { at, url: k.canvas.toDataURL('image/webp', .8) };
  }, [f, ROOMS.filter((r) => r.f === f)]);
  save(`floor-${f}`, res.url); console.log(`SPOTS${JSON.stringify(res.at)}`);
}
for (const r of ROOMS.filter((_, i) => i % 4 === P && todo(_.id))) {
  if (await p.evaluate(() => tour.mode) !== 'house') { await p.evaluate(() => tour.toHouse()); await idle(); }
  await p.evaluate((id) => tour.enter(id), r.id); await idle();
  save(r.id, await p.evaluate(() => {
    const k = sheet(768 * 6, 768), w = tour.walk, y = w.gyaw, q = Math.PI / 2;
    [[y, 0], [y - q, 0], [y + 2 * q, 0], [y + q, 0], [y, q], [y, -q]].forEach(([a, b], i) => shot(768, 768, 90, (c) => { c.position.set(w.x, w.y + 1.6, w.z); c.rotation.set(b, a, 0, 'YXZ'); }, k, i * 768));
    return k.canvas.toDataURL('image/webp', .76);
  }));
}
await b.close();
