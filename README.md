# RES Villa

One-page site with a 3D villa tour. Plain HTML, CSS and JavaScript, no build step.

Run it from any web server (opening the file directly will not work, because the page uses JavaScript modules):

    python3 -m http.server 8000

| File | What it holds |
| --- | --- |
| `index.html` | All page text and sections |
| `css/style.css` | Styles |
| `js/site.js` | Header, menu, facade close-ups, picture strip |
| `js/explorer.js` | Tour: cameras, walking, time of day, interior styles |
| `js/villa.js` | The house in metres: rooms, walls, furniture, garden, `STYLES` colours |
| `js/textures.js` | Drawn textures |
| `vendor/three` | three.js 0.188 (MIT) |

Before going live: replace `hello@example.com` in `index.html`, the `Res` name and logo, and confirm you hold the rights to the pictures in `assets/img`.
