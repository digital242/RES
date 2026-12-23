// Opened by double-click, a browser may not read files next to the page. The zip then carries each one as a script (tools/offline.js).
export const OFFLINE = location.protocol === 'file:';
export const script = (name) => new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = `js/offline/${name}.js`;
  s.onload = () => { const d = window.OBE_FILES[name]; delete window.OBE_FILES[name]; s.remove(); ok(d); }; s.onerror = () => no(new Error(`${name} is missing`)); document.head.append(s);
});
