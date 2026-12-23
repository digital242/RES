# OBE Studio Villa

One-page site with a 3D villa tour. Plain HTML, CSS and JavaScript, no build step.

**Look at it on your computer:** unzip the folder first, then double-click `index.html`. It opens in Google Chrome or another up-to-date browser and needs no internet. Keep all the files together.

**If the browser does not use the graphics card** (graphics acceleration off, no WebGL, or a card that is too slow), the tour still opens in 3D in a simpler form: the house turns, and every room can be looked around in 360 degrees. Free walking, interior styles and time of day need WebGL. In Chrome: Settings, System, turn on "Use graphics acceleration when available", Relaunch. The pictures in `assets/lite` are drawn by `tools/lite-pictures.js`; draw them again after changing the villa.

**Put it online:** upload everything in this folder to the web host. `js/offline` is only for opening by double-click and can be left out.

In the repository, `js/offline` is not stored: `node tools/offline.js <copy of the site>` makes it for the zip. To work on the site, run `python3 -m http.server 8000` and open `localhost:8000`.

| File | What it holds |
| --- | --- |
| `index.html` | All page text and sections |
| `css/style.css` | Styles |
| `js/site.js` | Header, menu, facade close-ups, picture strip |
| `js/explorer.js` | Tour: cameras, walking, time of day, interior styles |
| `js/villa.js` | Loads the house model, its surfaces and baked light; `STYLES` colours |
| `js/plan.js`, `js/colliders.js` | Rooms, where you stand in each, and where you can walk |
| `js/garden.js` | Lawn, plants and trees on the plot |
| `js/surroundings.js` | River, wooded hills, village, roads, fields and bridge around the plot, modelled from a map of Apta. The plot's position is an assumption |
| `assets/villa` | House model, surface pictures and light maps |
| `vendor/three` | three.js 0.188 (MIT) |

The logo is `assets/logo.svg`, traced from the OBE Studio business card and also inlined in `index.html`; the contact details are in the footer there.

The house model is made by the scripts in `tools/` (kept in the repository, not in the website zip): `cloth.py`, `house.js`, `bake.py` (Blender), `light.py` (noise removal), `pack.js`, in that order. Each file starts with how to run it.

Before going live: confirm you hold the rights to the pictures in `assets/img`.
