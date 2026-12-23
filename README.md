# OBE Studio Villa

One-page site with a 3D villa tour. Plain HTML, CSS and JavaScript, no build step.

**Look at it on your computer:** unzip the folder first, then double-click `index.html`. It opens in Google Chrome or another up-to-date browser and needs no internet. Keep all the files together.

**The 3D walk** is drawn by a small engine of its own on the computer's ordinary processor. It needs no graphics card, no WebGL and no change to any browser setting. It lowers the sharpness a little while you move and sharpens the picture when you stop. It needs a browser from 2023 or later (Chrome, Edge, Firefox, Safari 16.4).

**Put it online:** upload everything in this folder to the web host. `js/offline` is only for opening by double-click and can be left out.

In the repository, `js/offline` is not stored: `node tools/offline.js <copy of the site>` makes it for the zip. To work on the site, run `python3 -m http.server 8000` and open `localhost:8000`.

| File | What it holds |
| --- | --- |
| `index.html` | All page text and sections |
| `css/style.css` | Styles |
| `js/site.js` | Header, menu, facade close-ups, picture strip |
| `js/walk.js` | The walk: rooms menu, walking, time of day, interior styles (`STYLES`) |
| `js/walk-worker.js` | Runs in the background workers: unpacks the villa, sets the light, draws |
| `js/walk-engine.js` | The drawing engine, built from `tools/walk/engine.c` with `tools/walk/build.sh` |
| `js/walk-data.js` | The villa: model, surface pictures, light maps and the land around it |
| `js/plan.js`, `js/colliders.js` | Rooms, where you stand in each, and where you can walk |

The logo is `assets/logo.svg`, traced from the OBE Studio business card and also inlined in `index.html`; the contact details are in the footer there.

The house model is made by the scripts in `tools/` (kept in the repository, not in the website zip): `cloth.py`, `house.js`, `bake.py` (Blender), `light.py` (noise removal), `pack.js`, in that order. Each file starts with how to run it. They fill `tools/source`, the full three.js version of the villa (needs a graphics card; serve that folder to see it). From there, `walk-export.js` and then `walk-pack.js` make `js/walk-data.js`. The river, hills and village are in `tools/source/js/surroundings.js`, modelled from a map of Apta; the plot's position is an assumption.

Before going live: confirm you hold the rights to the pictures in `assets/img`.
