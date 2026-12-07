# mu-water data pipeline
Builds the data layers of `plepic.com/mu/water` into `mu/water/data/`. `mu/water/decode.js` reads the binary layers in the browser.
## Run
1. Install the Python packages: `pip install -r scripts/mu-water/requirements.txt`.
2. Run `scripts/mu-water/fetch.sh`. It downloads every raw input into `scripts/mu-water/raw/`, which git ignores. Set `MU_WATER_RAW` to use another folder. The script keeps files that exist, so delete a file to fetch it again.
3. Run `python3 scripts/mu-water/build.py`. It writes `mu/water/data/`.
4. Run `python3 scripts/mu-water/check.py`. It prints checks 1 to 4 of the spec: coastline overlap, peaks, reservoirs and buildings.
5. Run `node scripts/mu-water/smoke.mjs`. It decodes the packed files with `decode.js` and compares them with the `counts` block of `meta.json`.

Each `q_<name>.overpass` query writes `raw/osm_<name>.json`. To add an OpenStreetMap input, add a query file.
## Grid
All layers use one local metric grid: x east and z south, in metres from (`LAT0`, `LON0`) in `common.py`. The extent is 55,000 m x 64,000 m, centred on that point. Row 0 of every raster is the north edge. Cell (i, j) of a raster that is W cells wide and H cells high has its centre at x = (j + 0.5) x 55000 / W - 27500 and z = (i + 0.5) x 64000 / H - 32000.

A ring has positive area when sum(x[i] z[i+1] - x[i+1] z[i]) > 0. On a north-up map, such a ring runs clockwise, and the outward normal of an edge (dx, dz) is (dz, -dx). Angles turn from +x toward +z.
## Files

| File | Size | Content |
|---|---|---|
| `hm.png` | 880 x 1024, 16-bit grey | 0 = sea, else 1 + round(height in m x 10). Real height, before the 2.5x exaggeration. The land mask is the OpenStreetMap coastline. Each reservoir basin is a ramp from the rim down an illustrative 18 m. |
| `hm-s.png` | 440 x 512, 16-bit grey | The same at 125 m cells, sampled from the full-resolution DEM. For phones. |
| `shade.webp` | 1760 x 2048, lossy RGBA | R, G = normal x, z of the exaggerated surface, as n x 0.5 + 0.5, smoothed over 36 m (sigma). B = occlusion x sun shadow, sun 22 degrees above the horizon at azimuth 315. A = land mask, 0 or 255. |
| `lc.webp` | 1760 x 2048, lossless RGB | R = forest and wood, G = farmland, B = residential. Each is 0 or 255, and 0 at sea. |
| `lca.png` | 880 x 1024, 8-bit grey | Farmland hatch angle along each polygon's long axis, round(angle / pi x 255). 0 off farmland. |
| `bd.webp` | 880 x 1024, lossless RGB | R = building contact shadow, G = town density, each in 32 steps of 8.2. B = 0. From true footprint areas. |
| `dist.png` | 880 x 1024, 16-bit grey | Distance to the coast in metres for sea cells, 0 on land, at most 6000. Exact on the 31.25 m land mask, then a 2 x 2 mean. |
| `coast.bin` | MUL1 | Coastline rings, closing vertex dropped, positive area, largest first. The first `n_walls` rings are 0.5 km2 or larger. Douglas-Peucker at 3 m, not densified. |
| `roads_main.bin`, `roads_sec.bin`, `rivers.bin`, `reef.bin` | MUL1 | One line per OpenStreetMap way: motorway, trunk and primary; secondary; rivers; reef edges (a closed reef keeps its closing vertex). Douglas-Peucker at 2.5 m, not densified. |
| `bld.bin` | MUB1 | True footprints, holes included, largest packed area first. Outer rings positive, holes negative. Height: the `height` tag (a value above 127.5 m is a tag error and is skipped), else `building:levels` x 3.2 m, else 4 m under 150 m2, 7 m up to 600 m2, 10 m above. |
| `bld-s.bin` | 7 bytes per building | In `bld.bin` order. u16 x and u16 z of the rectangle centre, as round((x + 27500) / 55000 x 65535) and round((z + 32000) / 64000 x 65535). u8 extent along the angle and u8 extent across it, in 0.5 m steps. u8 angle, round(angle / pi x 255), with the angle in [0, pi/2). |
| `meta.json` | JSON | Grid constants, `n_walls`, `counts`, the seven reservoirs (`res`) and the labels. A reservoir `ring` is in whole metres and repeats its first vertex at the end; `c` is its area centroid; `full` is the rim height, the median DEM height along the ring. Peak labels carry the OpenStreetMap `ele` tag (`e`) and the highest DEM height within 150 m (`dem`). |

`common.py` defines the MUL1 and MUB1 layouts.
## Sources and licences
- Elevation: Copernicus DEM GLO-30 Public, two tiles from the `copernicus-dem-30m` bucket. Its readme says the data is "available on a free basis for the general public" under the Copernicus DEM licence: https://spacedata.copernicus.eu/en/web/guest/collections/copernicus-digital-elevation-model/#Licencing. UNVERIFIED: the exact credit text the licence requires. Copy it from that page.
- Coastline, roads, rivers, reef, reservoirs, buildings, land cover, places and peaks: © OpenStreetMap contributors, Open Database License (ODbL), through the Overpass API.
- District borders (used by `network.py`): HDX COD-AB Mauritius, CC BY-IGO.
## Scene, checks and offline copy
- `node scripts/mu-water/capture.mjs stills <base>` renders the stills beside the page. `frames <base> <dir>` writes one frame for each half second of the tour.
- `node scripts/mu-water/checks.mjs <base> <dir> [--tour]` runs the measurable checks and writes `report.json`.
- `node scripts/mu-water/offline.mjs <out.html>` writes the offline copy. Do not commit it.
## Quality tiers
The scene measures its frame time and steps down one tier when the median stays above budget: full, no haze or dunes, half the particles, half the buildings, then half the heightmap at pixel ratio 1. Depth of field is not built: the design system allows no blur.

Measured cost of one full draw at 2880 x 1504 pixels on an Apple M5 Pro, with the GPU flushed after each draw:

| Draw | ms |
|---|---|
| All layers | 3.6 |
| Without terrain | 2.1 |
| Without buildings | 3.4 |
| Without particles | 3.4 |
| Without routes | 3.5 |
| Without markers or districts | 3.6 |
| Lowest tier | 1.6 |
