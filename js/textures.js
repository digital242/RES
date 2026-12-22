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

export const planks = () => canvas(1024, 1024, (g, w, h) => {
  const rows = 10, rh = h / rows;
  for (let r = 0; r < rows; r++) {
    for (let x = -span(0, 300); x < w;) {
      const len = span(340, 620), v = span(206, 250);
      g.fillStyle = grey(v); g.fillRect(x, r * rh, len, rh);
      for (let i = 0; i < 26; i++) {
        g.strokeStyle = grey(v - span(8, 34), .35); g.lineWidth = span(.5, 1.8);
        const y = r * rh + rand() * rh, k = span(-4, 4);
        g.beginPath(); g.moveTo(x, y);
        g.bezierCurveTo(x + len * .3, y + k, x + len * .6, y - k, x + len, y); g.stroke();
      }
      g.fillStyle = grey(110, .75); g.fillRect(x, r * rh, 1.6, rh);
      x += len;
    }
    g.fillStyle = grey(110, .75); g.fillRect(0, r * rh, w, 1.6);
  }
}, 2);

export const grain = () => canvas(512, 512, (g, w, h) => {
  g.fillStyle = grey(236); g.fillRect(0, 0, w, h);
  for (let i = 0; i < 240; i++) {
    g.strokeStyle = grey(span(165, 225), .3); g.lineWidth = span(.6, 2.4);
    const x = rand() * w, k = span(-7, 7);
    g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + k, h * .3, x - k, h * .7, x, h); g.stroke();
  }
}, 1.2);

export const tiles = (metres = 1.2, n = 2) => canvas(512, 512, (g, w) => {
  const s = w / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    g.fillStyle = grey(span(232, 248)); g.fillRect(i * s, j * s, s, s);
    for (let k = 0; k < 60; k++) {
      g.fillStyle = grey(span(200, 255), .13);
      g.beginPath(); g.ellipse(i * s + rand() * s, j * s + rand() * s, span(4, 38), span(2, 16), span(0, 3), 0, 7); g.fill();
    }
    g.strokeStyle = grey(168); g.lineWidth = 2.5; g.strokeRect(i * s, j * s, s, s);
  }
}, metres);

export const weave = () => canvas(256, 256, (g, w, h) => {
  g.fillStyle = grey(238); g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
    g.fillStyle = grey(span(204, 255), .55); g.fillRect(x, y, (x + y) % 8 ? 4 : 2, (x + y) % 8 ? 2 : 4);
  }
}, .45);

export const brick = () => canvas(512, 512, (g, w, h) => {
  g.fillStyle = '#8f7a70'; g.fillRect(0, 0, w, h);
  for (let r = 0; r < 16; r++) for (let x = -1; x < 9; x++) {
    const v = span(-16, 16);
    g.fillStyle = `rgb(${182 + v},${122 + v},${102 + v})`;
    g.fillRect(x * 64 + (r % 2) * 32 + 1.5, r * 32 + 1.5, 61, 29);
  }
}, 1.7);

export const grass = () => canvas(512, 512, (g, w, h) => {
  g.fillStyle = '#5f8240'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) {
    g.strokeStyle = `hsla(${span(78, 104)},${span(32, 48)}%,${span(24, 46)}%,.55)`;
    const x = rand() * w, y = rand() * h;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + span(-4, 4), y - span(3, 10)); g.stroke();
  }
}, 3);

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

// Soft square, used as a contact shadow below furniture.
export const blob = () => canvas(128, 128, (g, w) => {
  for (let i = 0; i < 22; i++) { g.fillStyle = 'rgba(0,0,0,.075)'; g.beginPath(); g.roundRect(i * 1.5, i * 1.5, w - i * 3, w - i * 3, 24); g.fill(); }
});

// Darkened edges, laid over floors and ceilings where they meet the walls.
export const edges = () => canvas(256, 256, (g, w) => {
  for (const [x0, y0, x1, y1] of [[0, 0, 40, 0], [w, 0, w - 40, 0], [0, 0, 0, 40], [0, w, 0, w - 40]]) {
    const l = g.createLinearGradient(x0, y0, x1, y1);
    l.addColorStop(0, 'rgba(30,22,14,.38)'); l.addColorStop(.35, 'rgba(30,22,14,.13)'); l.addColorStop(1, 'rgba(30,22,14,0)');
    g.fillStyle = l; g.fillRect(0, 0, w, w);
  }
});

export const art = (a, b, c) => canvas(384, 512, (g, w, h) => {
  g.fillStyle = '#efe9de'; g.fillRect(0, 0, w, h);
  g.fillStyle = a; g.beginPath(); g.arc(w * .6, h * .32, 92, 0, 7); g.fill();
  g.fillStyle = b; g.beginPath(); g.moveTo(0, h * .62); g.bezierCurveTo(w * .3, h * .42, w * .55, h * .84, w, h * .54); g.lineTo(w, h); g.lineTo(0, h); g.fill();
  g.fillStyle = c; g.beginPath(); g.moveTo(0, h * .82); g.bezierCurveTo(w * .35, h * .66, w * .7, h * .98, w, h * .78); g.lineTo(w, h); g.lineTo(0, h); g.fill();
});
