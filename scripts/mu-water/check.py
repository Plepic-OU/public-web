"""Prints checks 1 to 4 of the /mu/water spec (section 13) from the raw downloads and the shipped files in mu/water/data/."""
import json
import os

import imagecodecs
import numpy as np

import build as B
import common as C
from common import H_M, HM_W, SH_H, SH_W, W_M


def read(name):
    return open(os.path.join(C.OUT, name), 'rb').read()


def iou(a, b):
    return float((a & b).sum() / (a | b).sum())


def main():
    meta = json.load(open(os.path.join(C.OUT, 'meta.json')))
    D = B.load_dem()
    base, misc = B.osm('base'), B.osm('misc')
    cell = W_M / SH_W

    print('CHECK 1  coastline, intersection over union on the 31.25 m grid, pass >= 0.97')
    osm_land = B.raster(B.coast_rings(base), cell)
    hm = imagecodecs.png_decode(read('hm.png'))
    rows = [
        ('DEM > 0.5 m', B.dem_sample(D, *B.grid_lonlat(SH_W, SH_H)) > 0.5),
        ('shipped mask, shade.webp alpha', imagecodecs.webp_decode(read('shade.webp'))[..., 3] > 127),
        ('shipped mask, hm.png > 0 at 62.5 m', np.repeat(np.repeat(hm > 0, 2, 0), 2, 1)),
        ('coast.bin rings, rasterised', B.raster(C.unpack_lines(read('coast.bin')), cell)),
    ]
    for name, mask in rows:
        v = iou(mask, osm_land)
        print(f'  {name:36s} vs OSM coastline raster  IoU {v:.4f}  {"pass" if v >= 0.97 else "FAIL"}')

    print(f'\nCHECK 2  peaks: OSM ele tag vs highest elevation within {B.PEAK_R:.0f} m, before exaggeration')
    cellh = W_M / HM_W
    mesh = np.where(hm > 0, (hm.astype(np.float64) - 1) / 10, -np.inf)
    print(f'  {"peak":34s} {"tag":>6s} {"full":>7s} {"tag-full":>8s} {"hm.png":>7s} {"hm-full":>8s}')
    near_tag = near_mesh = n = 0
    for e in misc:
        t = e.get('tags', {})
        if e['type'] != 'node' or t.get('natural') != 'peak' or 'name' not in t or 'ele' not in t:
            continue
        x, z = (float(v) for v in C.lonlat_to_xz(e['lon'], e['lat']))
        if abs(x) >= W_M / 2 or abs(z) >= H_M / 2:
            continue
        tag = B.first_number(t['ele'])
        full = B.dem_max(D, x, z, B.PEAK_R)
        red = B.max_within(mesh, cellh / 2 - W_M / 2, cellh / 2 - H_M / 2, cellh, cellh, x, z, B.PEAK_R)
        n += 1
        near_tag += abs(tag - full) <= 40
        near_mesh += abs(red - full) <= 80
        print(f'  {t["name"][:34]:34s} {tag:6.0f} {full:7.1f} {tag - full:8.1f} {red:7.1f} {red - full:8.1f}'
              f'{"" if abs(red - full) <= 80 else "  mesh miss"}')
    print(f'  tag within 40 m of full resolution: {near_tag} of {n}')
    print(f'  hm.png within 80 m of full resolution: {near_mesh} of {n}  {"pass" if near_mesh >= 45 else "FAIL"} (needs 45)')

    print('\nCHECK 3  reservoirs')
    ways = {e['id']: e for e in base + misc if e['type'] == 'way'}
    for r in meta['res']:
        lon, lat = C.xz_to_lonlat(*r['c'])
        print(f'  {r["id"]:16s} osm way {r["osm_id"]:<10d} "{ways[r["osm_id"]]["tags"]["name"]}"  '
              f'centroid {float(lon):.5f} E {float(lat):.5f} N  rim {r["full"]} m  ring {len(r["ring"])} pts')
    ids = [r['id'] for r in meta['res']]
    print(f'  {len(ids)} of 7 present: {"pass" if ids == [k for k, _, _ in B.RES] else "FAIL"}')

    print('\nCHECK 4  buildings, pass within 2% of the footprints downloaded for the main island')
    downloaded = len(B.osm('bld')) + len(B.osm('bldrel'))
    bld = read('bld.bin')
    for name, n in (('bld.bin footprints', int.from_bytes(bld[4:8], 'little')), ('bld-s.bin rectangles', len(read('bld-s.bin')) // 7)):
        d = (n - downloaded) / downloaded * 100
        print(f'  {name:22s} {n} of {downloaded} downloaded  {d:+.2f}%  {"pass" if abs(d) <= 2 else "FAIL"}')
    print(f'  dropped: {meta["counts"]["buildings_dropped"]}')


if __name__ == '__main__':
    main()
