import { graphics, wantsFull } from './graphics.js';
const $ = (s) => document.querySelector(s), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* header: clear over the hero, white below it, hidden while the 3D tour fills the screen */
const nav = $('#nav'), hero = $('.hero'), text = $('#hero-text'), explore = $('#explore');
let plain = calm, queued = false, lastY = scrollY;
function onScroll() {
  queued = false;
  const y = scrollY, e = explore.getBoundingClientRect();
  nav.classList.toggle('solid', y > hero.offsetHeight - 90);
  const inTour = e.top < innerHeight * .3 && e.bottom > innerHeight * .5;
  nav.classList.toggle('away', inTour || (y > 90 && y >= lastY));
  lastY = y;
  if (!plain && y < hero.offsetHeight) text.style.transform = `translateY(${y * .55}px)`;
}
addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(onScroll); } }, { passive: true });
onScroll();
// Without a graphics card, moving the headline while scrolling is what makes a page feel heavy
(window.requestIdleCallback || setTimeout)(() => { if (graphics() !== 'card') { plain = true; text.style.transform = ''; } });

/* menu */
const menu = $('#menu'), openBtn = $('#menu-open'), shut = () => menu.close();
openBtn.onclick = () => { menu.showModal(); document.body.classList.add('menu-open'); };
$('#menu-close').onclick = shut;
menu.addEventListener('click', (e) => { if (e.target === menu || e.target.closest('a')) shut(); });
menu.addEventListener('close', () => { document.body.classList.remove('menu-open'); openBtn.focus({ preventScroll: true }); });

/* facade details: move around the photograph as each text passes. Views are "centre x, centre y, width" in a 736 x 599 frame */
const look = $('#look'), items = [...document.querySelectorAll('#features li')];
let current = items[0];
function aim() {
  const [cx, cy, w] = current.dataset.view.split(',').map(Number), f = look.parentElement, fw = f.clientWidth, fh = f.clientHeight;
  const k = Math.max(fw / w, fh / 420), u = 736 / fw, s = k * u, x = Math.min(0, Math.max(fw - 736 * k, fw / 2 - cx * k)), y = Math.min(0, Math.max(fh - 599 * k, fh / 2 - cy * k));
  look.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
  items.forEach((i) => i.classList.toggle('on', i === current));
}
const seen = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { current = e.target; aim(); } }, { rootMargin: '-50% 0px -49% 0px' });
items.forEach((i) => seen.observe(i)); new ResizeObserver(aim).observe(look.parentElement);

/* picture strip */
const strip = $('#strip');
const move = (d) => strip.scrollBy({ left: d * strip.firstElementChild.clientWidth, behavior: calm ? 'auto' : 'smooth' });
document.querySelectorAll('[data-move]').forEach((b) => { b.onclick = () => move(+b.dataset.move); });
strip.addEventListener('keydown', (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); move(d); } });

/* load the 3D tour shortly before it is needed */
const note = $('#x-load');
new IntersectionObserver(async ([e], o) => {
  if (!e.isIntersecting) return; o.disconnect();
  try {
    if (graphics() !== 'card' && !wantsFull) throw { kind: graphics() };
    const { startExplorer } = await import('./explorer.js');
    window.tour = await startExplorer(explore, () => note.classList.add('done'), (k) => { note.querySelector('p').textContent = `Building the villa… ${Math.round(k * 100)}%`; });
  } catch (err) {
    // No WebGL (or the model failed): show the 3D pictures, which every browser can turn
    if (!err.kind) console.warn(err);
    const { startLite } = await import('./lite.js');
    window.tour = startLite(explore, err.kind || (err.noWebGL ? 'none' : err.slow ? 'software' : '')); note.classList.add('done');
  }
}, { rootMargin: '120% 0px' }).observe(explore);
