// Which kind of drawing this browser offers: 'card', 'software' (the processor does it, far too slowly for the full tour) or 'none'.
let known;
export function graphics() {
  if (known) return known;
  const gl = document.createElement('canvas').getContext('webgl2'); if (!gl) return (known = 'none');
  const x = gl.getExtension('WEBGL_debug_renderer_info'), name = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return (known = /swiftshader|llvmpipe|softpipe|basic render|software/i.test(name) ? 'software' : 'card');
}
// The visitor asked for the full tour although it is slow here. Holds for one page load.
let forced = false;
try { forced = sessionStorage.getItem('full3d') === '1'; sessionStorage.removeItem('full3d'); } catch { /* storage blocked */ }
export const wantsFull = forced;
export function askFull() { try { sessionStorage.setItem('full3d', '1'); } catch { /* storage blocked */ } location.reload(); }
