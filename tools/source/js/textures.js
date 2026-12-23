// Small procedural textures, drawn once on canvas. Sizes are in metres.
import * as THREE from 'three';

let seed = 7;
export const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
export const span = (a, b) => a + rand() * (b - a);

function canvas(w, h, draw, metres) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (metres) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / metres, 1 / metres);
  }
  return t;
}
const grey = (v, a = 1) => `rgba(${v | 0},${v | 0},${v | 0},${a})`;

export const leaves = () => canvas(256, 256, (g, w, h) => {
  for (let i = 0; i < 95; i++) {
    const a = rand() * 6.3, r = Math.sqrt(rand()) * 98;
    g.save();
    g.translate(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r); g.rotate(rand() * 6.3);
    g.fillStyle = grey(span(150, 255));
    g.beginPath(); g.ellipse(0, 0, span(12, 20), span(5, 8), 0, 0, 7); g.fill();
    g.restore();
  }
});

export const art = (a, b, c) => canvas(384, 512, (g, w, h) => {
  g.fillStyle = '#efe9de'; g.fillRect(0, 0, w, h);
  g.fillStyle = a; g.beginPath(); g.arc(w * .6, h * .32, 92, 0, 7); g.fill();
  g.fillStyle = b; g.beginPath(); g.moveTo(0, h * .62); g.bezierCurveTo(w * .3, h * .42, w * .55, h * .84, w, h * .54); g.lineTo(w, h); g.lineTo(0, h); g.fill();
  g.fillStyle = c; g.beginPath(); g.moveTo(0, h * .82); g.bezierCurveTo(w * .35, h * .66, w * .7, h * .98, w, h * .78); g.lineTo(w, h); g.lineTo(0, h); g.fill();
});
