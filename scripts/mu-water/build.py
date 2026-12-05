"""Builds the /mu/water data layers in mu/water/data/ from the raw downloads of fetch.sh. README.md lists the files."""
import json
import math
import os
import re

import imagecodecs
import numpy as np
import tifffile

import common as C
from common import EXAG, H_M, HM_H, HM_W, SH_H, SH_W, W_M

PNG = imagecodecs.PNG
RES = [
    ('mare-aux-vacoas', 'Mare aux Vacoas', 22882588),
    ('midlands-dam', 'Midlands Dam', 422499557),
    ('la-ferme', 'La Ferme', 158605915),
    ('la-nicoliere', 'La Nicolière', 22907630),
    ('piton-du-milieu', 'Piton du Milieu', 422876973),
    ('mare-longue', 'Mare Longue', 461155021),
    ('bagatelle-dam', 'Bagatelle Dam', 507755283),
]
BOWL = 18.0  # metres; no bathymetry is public, so the basin depth is a display constant
COAST_TOL, LINE_TOL = 3.0, 2.5
PEAK_R = 150.0
DIST_MAX = 6000.0


def osm(name):
    return json.load(open(os.path.join(C.RAW, f'osm_{name}.json')))['elements']


def lonlat(geometry):
    return np.array([[g['lon'], g['lat']] for g in geometry])


def xz(g):
    return np.stack(C.lonlat_to_xz(g[:, 0], g[:, 1]), 1)


def load_dem():
    tiles = []
    for f in ('dem_S20.tif', 'dem_S21.tif'):
        with tifffile.TiffFile(os.path.join(C.RAW, f)) as t:
            assert int(t.geotiff_metadata['GTRasterTypeGeoKey']) == 2  # PixelIsPoint: the tie point is the centre of pixel (0, 0)
            p = t.pages[0]
            tiles.append((p.asarray(), p.tags['ModelTiepointTag'].value[3:5], p.tags['ModelPixelScaleTag'].value[:2]))
    (a, (lon0, lat0), (sx, sy)), (b, (lon1, lat1), _) = tiles
    assert lon0 == lon1 and abs(lat1 - (lat0 - a.shape[0] * sy)) < 1e-9
    return {'z': np.vstack([a, b]).astype(np.float32), 'lon0': lon0, 'lat0': lat0, 'sx': sx, 'sy': sy}


def dem_sample(D, lon, lat):
    c = (np.asarray(lon) - D['lon0']) / D['sx']
    r = (D['lat0'] - np.asarray(lat)) / D['sy']
    c0, r0 = np.floor(c).astype(int), np.floor(r).astype(int)
    fc, fr = c - c0, r - r0
    Z = D['z']
    return ((Z[r0, c0] * (1 - fc) + Z[r0, c0 + 1] * fc) * (1 - fr)
            + (Z[r0 + 1, c0] * (1 - fc) + Z[r0 + 1, c0 + 1] * fc) * fr)


def dem_max(D, x, z, r):
    """Highest DEM posting within r metres of (x, z)."""
    return max_within(D['z'], (D['lon0'] - C.LON0) * C.KX, (C.LAT0 - D['lat0']) * C.KZ,
                      D['sx'] * C.KX, D['sy'] * C.KZ, x, z, r)


def max_within(A, x0, z0, cx, cz, x, z, r):
    """Max of grid A, whose cell (i, j) is centred at (x0 + j * cx, z0 + i * cz), over the cells centred within r of (x, z)."""
    j = np.arange(math.floor((x - r - x0) / cx), math.ceil((x + r - x0) / cx) + 1)
    i = np.arange(math.floor((z - r - z0) / cz), math.ceil((z + r - z0) / cz) + 1)
    m = (x0 + j * cx - x)[None, :] ** 2 + (z0 + i * cz - z)[:, None] ** 2 <= r * r
    return float(A[np.ix_(i, j)][m].max())


def grid_lonlat(w, h):
    cell = W_M / w
    X, Z = np.meshgrid((np.arange(w) + 0.5) * cell - W_M / 2, (np.arange(h) + 0.5) * cell - H_M / 2)
    return C.xz_to_lonlat(X, Z)


def stitch(pieces):
    """Joins ways that share end nodes into rings; returns the closed rings only."""
    def key(p):
        return round(p[0], 7), round(p[1], 7)
    out, pool = [], list(pieces)
    while pool:
        cur = pool.pop()
        while key(cur[0]) != key(cur[-1]):
            k = key(cur[-1])
            for i, s in enumerate(pool):
                if key(s[0]) == k:
                    cur = np.vstack([cur, s[1:]]); pool.pop(i); break
                if key(s[-1]) == k:
                    cur = np.vstack([cur, s[::-1][1:]]); pool.pop(i); break
            else:
                break
        if key(cur[0]) == key(cur[-1]):
            out.append(cur)
    return out


def coast_rings(base):
    """Closed coastline rings in metres, positive area, without the islets that lie wholly outside the extent."""
    rings = [xz(g) for g in stitch(lonlat(e['geometry']) for e in base if e.get('tags', {}).get('natural') == 'coastline')]
    rings = [P for P in rings if ((np.abs(P[:, 0]) < W_M / 2) & (np.abs(P[:, 1]) < H_M / 2)).any()]
    return [P if ring_area(P) > 0 else P[::-1] for P in rings]


def ring_area(P):
    """Signed area in m2: positive when sum(x[i] * z[i+1] - x[i+1] * z[i]) > 0."""
    return 0.5 * float(np.sum(P[:, 0] * np.roll(P[:, 1], -1) - np.roll(P[:, 0], -1) * P[:, 1]))


def packed_area(P):
    """Signed area of the ring as packed, after rounding to decimetres."""
    return ring_area(C._quantise(P, True) / 10.0)


def centroid(P):
    x, z, x1, z1 = P[:, 0], P[:, 1], np.roll(P[:, 0], -1), np.roll(P[:, 1], -1)
    cr = x * z1 - x1 * z
    return np.array([np.sum((x + x1) * cr), np.sum((z + z1) * cr)]) / (3 * np.sum(cr))


def inside(p, P):
    """Even-odd point-in-polygon test."""
    x, z, x1, z1 = P[:, 0], P[:, 1], np.roll(P[:, 0], -1), np.roll(P[:, 1], -1)
    cross = (z > p[1]) != (z1 > p[1])
    xs = x + (p[1] - z) * (x1 - x) / np.where(cross, z1 - z, 1)
    return bool(np.sum(cross & (p[0] < xs)) % 2)


def win(polys, cell):
    """Grid window (r0, c0, h, w) that covers the polygons, clipped to the extent."""
    allp = np.vstack(polys)
    c0 = max(math.floor((allp[:, 0].min() + W_M / 2) / cell) - 1, 0)
    r0 = max(math.floor((allp[:, 1].min() + H_M / 2) / cell) - 1, 0)
    c1 = min(math.ceil((allp[:, 0].max() + W_M / 2) / cell) + 2, round(W_M / cell))
    r1 = min(math.ceil((allp[:, 1].max() + H_M / 2) / cell) + 2, round(H_M / cell))
    return r0, c0, r1 - r0, c1 - c0


def raster(polys, cell, window=None):
    """Even-odd scanline fill of metre polygons, sampled at cell centres of the extent grid or of a window of it."""
    r0, c0, h, w = window or (0, 0, round(H_M / cell), round(W_M / cell))
    acc = np.zeros((h, w + 1), np.int32)
    for P in polys:
        P = np.vstack([P, P[:1]])
        c = (P[:, 0] + W_M / 2) / cell - 0.5 - c0
        r = (P[:, 1] + H_M / 2) / cell - 0.5 - r0
        x0, y0, x1, y1 = c[:-1], r[:-1], c[1:], r[1:]
        lo = np.ceil(np.minimum(y0, y1)).astype(int)
        n = np.ceil(np.maximum(y0, y1)).astype(int) - lo
        m = n > 0
        x0, y0, x1, y1, lo, n = x0[m], y0[m], x1[m], y1[m], lo[m], n[m]
        idx = np.repeat(np.arange(len(n)), n)
        rows = lo[idx] + (np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n))
        xs = x0[idx] + (rows - y0[idx]) / (y1[idx] - y0[idx]) * (x1[idx] - x0[idx])
        col = np.clip(np.ceil(xs).astype(int), 0, w)
        ok = (rows >= 0) & (rows < h)
        np.add.at(acc, (rows[ok], col[ok]), 1)
    return (np.cumsum(acc, axis=1)[:, :w] % 2).astype(bool)


def edt(target, maxc):
    """Euclidean distance in cells to the nearest True cell, exact up to maxc cells."""
    i = np.arange(target.shape[0], dtype=np.float64)[:, None]
    up = np.maximum.accumulate(np.where(target, i, -np.inf), axis=0)
    dn = np.minimum.accumulate(np.where(target, i, np.inf)[::-1], axis=0)[::-1]
    g2 = np.minimum(i - up, dn - i) ** 2
    d2 = g2.copy()
    for s in range(1, maxc + 1):
        d2[:, s:] = np.minimum(d2[:, s:], g2[:, :-s] + s * s)
        d2[:, :-s] = np.minimum(d2[:, :-s], g2[:, s:] + s * s)
    return np.sqrt(d2)


def boxblur(a, r):
    p = np.pad(a, r, mode='edge')
    c = np.pad(p.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    k = 2 * r + 1
    return (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)


def simplify(P, tol):
    """Douglas-Peucker; keeps both ends, so a closed ring stays closed."""
    keep = np.zeros(len(P), bool)
    keep[[0, -1]] = True
    stack = [(0, len(P) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        s, Q = P[b] - P[a], P[a + 1:b] - P[a]
        L = math.hypot(*s)
        d = np.abs(Q[:, 0] * s[1] - Q[:, 1] * s[0]) / L if L > 0 else np.hypot(Q[:, 0], Q[:, 1])
        k = int(np.argmax(d))
        if d[k] > tol:
            keep[a + 1 + k] = True
            stack += [(a, a + 1 + k), (a + 1 + k, b)]
    return P[keep]


def min_rect(P):
    """Minimum-area rectangle over the ring's edge directions: centre x, z, extent along th, extent across, th in [0, pi/2)."""
    E = np.roll(P, -1, axis=0) - P
    th = np.arctan2(E[:, 1], E[:, 0]) % (math.pi / 2)
    cs, sn = np.cos(th), np.sin(th)
    U = P[:, 0][None] * cs[:, None] + P[:, 1][None] * sn[:, None]
    V = -P[:, 0][None] * sn[:, None] + P[:, 1][None] * cs[:, None]
    du, dv = U.max(1) - U.min(1), V.max(1) - V.min(1)
    k = int(np.argmin(du * dv))
    uc, vc = (U[k].max() + U[k].min()) / 2, (V[k].max() + V[k].min()) / 2
    return uc * cs[k] - vc * sn[k], uc * sn[k] + vc * cs[k], du[k], dv[k], th[k]


def first_number(v):
    m = re.match(r'\s*([0-9]+(?:\.[0-9]+)?)', v)
    return float(m.group(1)) if m else None


def height(tags, area):
    """Height in metres and whether a tag gave it."""
    h = first_number(tags.get('height', ''))
    # A height beyond the u8 range (127.5 m) is a tag error: the tallest tagged tower is 98 m.
    if h is not None and h <= 127.5:
        return h, True
    lv = first_number(tags.get('building:levels', ''))
    if lv is not None:
        return lv * 3.2, True
    return (4.0 if area < 150 else 7.0 if area <= 600 else 10.0), False


def q16(P):
    return np.clip(np.round((P + [W_M / 2, H_M / 2]) / [W_M, H_M] * 65535), 0, 65535).astype('<u2')


def write(name, data):
    with open(os.path.join(C.OUT, name), 'wb') as f:
        f.write(data)


def line_layer(name, lines, closed=False):
    lines = [P for P in lines if len(C._quantise(P, closed)) >= 2]
    write(name + '.bin', C.pack_lines(lines, closed))
    return {'lines': len(lines), 'vertices': sum(len(C._quantise(P, closed)) for P in lines)}


def main():
    os.makedirs(C.OUT, exist_ok=True)
    D = load_dem()
    base, misc = osm('base'), osm('misc')
    tags = lambda e: e.get('tags', {})
    counts = {}

    # ---- land masks and heights on the three grids
    rings = coast_rings(base)
    grids = {'sh': (SH_W, SH_H), 'hm': (HM_W, HM_H), 'hs': (HM_W // 2, HM_H // 2)}
    land = {k: raster(rings, W_M / w) for k, (w, h) in grids.items()}
    H = {k: np.maximum(dem_sample(D, *grid_lonlat(w, h)), 0) for k, (w, h) in grids.items()}

    # ---- reservoirs: real polygon, illustrative bowl carved into every grid
    byid = {e['id']: e for e in base + misc if e['type'] == 'way'}
    res = []
    for rid, name, oid in RES:
        g = lonlat(byid[oid]['geometry'])
        P = xz(g)
        full = float(np.median(dem_sample(D, g[:, 0], g[:, 1])))
        for k, A in H.items():
            cell = W_M / A.shape[1]
            r0, c0, h, w = win([P], cell)
            m = raster([P], cell, (r0, c0, h, w))
            d = edt(~m, max(h, w)) * cell
            ramp = min(300.0, 0.8 * d[m].max())
            sub = A[r0:r0 + h, c0:c0 + w]
            sub[m] = np.minimum(sub[m], full) - BOWL * np.minimum(1, d[m] / ramp)
        c = centroid(P[:-1])
        res.append({'id': rid, 'name': name, 'osm_id': oid, 'ring': np.round(simplify(P, LINE_TOL)).astype(int).tolist(),
                    'c': [round(float(c[0])), round(float(c[1]))], 'full': round(full, 1), 'bowl': BOWL})
        print('reservoir', rid, 'vertices', len(P), 'rim', round(full, 1))

    # ---- heightmaps: 0 = sea, else 1 + height in 0.1 m
    for k, f in (('hm', 'hm.png'), ('hs', 'hm-s.png')):
        write(f, imagecodecs.png_encode(np.where(land[k], 1 + np.round(H[k] * 10), 0).astype(np.uint16), level=9,
                                        filter=PNG.FILTER.PAETH, strategy=PNG.STRATEGY.RLE))

    # ---- shading: normals smoothed over ~36 m (sigma), occlusion, sun shadow; alpha = land
    cell = W_M / SH_W
    He = boxblur(boxblur(H['sh'], 1), 1) * EXAG
    gx, gz = np.gradient(He, axis=1) / cell, np.gradient(He, axis=0) / cell
    n = np.stack([-gx, np.ones_like(gx), -gz], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    ao = np.ones_like(He)
    for r, s in ((4, 0.006), (16, 0.003), (48, 0.0012)):
        ao -= np.clip((boxblur(He, r) - He) * s, 0, 0.35)
    ao = np.clip(ao, 0.6, 1)
    assert C.SUN_AZ_DEG == 315  # the shadow trace steps along the grid diagonal toward the north-west
    step, tan_alt = cell * math.sqrt(2), math.tan(math.radians(C.SUN_ALT_DEG))
    excess = np.zeros_like(He)
    for k in range(1, 200):
        sh = np.full_like(He, -1e9)
        sh[k:, k:] = He[:-k, :-k]
        excess = np.maximum(excess, (sh - He - k * step * tan_alt) / (k * step))
    shadow = 1 - 0.6 * np.clip(excess / 0.2, 0, 1) ** 0.8
    rgba = np.stack([(n[..., 0] * 0.5 + 0.5) * 255, (n[..., 2] * 0.5 + 0.5) * 255, np.clip(ao * shadow, 0, 1) * 255,
                     land['sh'] * 255.0], -1).round().astype(np.uint8)
    write('shade.webp', imagecodecs.webp_encode(rgba, level=95))

    # ---- distance to the coast for the waterlines: exact on the 31.25 m mask, then 2 x 2 mean
    d = np.minimum(edt(land['sh'], math.ceil(DIST_MAX / cell)) * cell, DIST_MAX)
    write('dist.png', imagecodecs.png_encode(d.reshape(HM_H, 2, HM_W, 2).mean((1, 3)).round().astype(np.uint16), level=9,
                                             filter=PNG.FILTER.UP, strategy=PNG.STRATEGY.FILTERED))

    # ---- line layers
    coast = []
    for P in rings:
        S = simplify(P, COAST_TOL)
        # Simplifying an islet a few metres wide leaves fewer than three vertices, so such an islet keeps its surveyed ring.
        coast.append(S if len(C._quantise(S, True)) >= 3 else P)
    coast.sort(key=lambda P: -packed_area(P))
    n_walls = sum(packed_area(P) >= 0.5e6 for P in coast)
    counts['coast'] = line_layer('coast', coast, closed=True)
    hw = lambda *k: [simplify(xz(lonlat(e['geometry'])), LINE_TOL) for e in base if tags(e).get('highway') in k]
    counts['roads_main'] = line_layer('roads_main', hw('motorway', 'trunk', 'primary'))
    counts['roads_sec'] = line_layer('roads_sec', hw('secondary'))
    counts['rivers'] = line_layer('rivers', [simplify(xz(lonlat(e['geometry'])), LINE_TOL)
                                             for e in misc if tags(e).get('waterway') == 'river'])
    reef_ways = [e for e in misc if tags(e).get('natural') == 'reef' and e['type'] == 'way']
    skip = {e['id'] for e in reef_ways} | {e['id'] for e in base if tags(e).get('natural') == 'coastline'}
    reef = [lonlat(e['geometry']) for e in reef_ways]
    reef += [lonlat(m['geometry']) for e in misc if tags(e).get('natural') == 'reef' and e['type'] == 'relation'
             for m in e['members'] if m['type'] == 'way' and m['ref'] not in skip]
    counts['reef'] = line_layer('reef', [simplify(xz(g), LINE_TOL) for g in reef])

    # ---- buildings: true footprints, largest first
    ways, rels = osm('bld'), osm('bldrel')
    btags = {e['id']: e['tags'] for e in osm('bldtags')}
    drop = {'degenerate': 0, 'outside_extent': 0, 'off_land': 0}
    items = [(('w', e['id'], 0), xz(lonlat(e['geometry']))[:-1], [], btags.get(e['id'], {})) for e in ways]
    for r in rels:
        pieces = lambda role: [xz(g)[:-1] for g in stitch(lonlat(m['geometry']) for m in r['members'] if m['role'] == role)]
        inners = pieces('inner')
        for k, O in enumerate(pieces('outer')):
            items.append((('r', r['id'], k), O, [I for I in inners if inside(I[0], O)], r['tags']))
    blds = []
    for key, O, holes, t in items:
        holes = [I for I in holes if len(C._quantise(I, True)) >= 3]
        cx, cz = centroid(O)
        # pack_buildings skips a ring that rounds to fewer than three points, which would shift bld-s.bin against bld.bin.
        if len(C._quantise(O, True)) < 3:
            drop['degenerate'] += 1
        elif abs(cx) >= W_M / 2 or abs(cz) >= H_M / 2:
            drop['outside_extent'] += 1
        elif not land['sh'][int((cz + H_M / 2) / cell), int((cx + W_M / 2) / cell)]:
            drop['off_land'] += 1
        else:
            area = abs(ring_area(O)) - sum(abs(ring_area(I)) for I in holes)
            h, tagged = height(t, area)
            O = O if ring_area(O) > 0 else O[::-1]
            holes = [I if ring_area(I) < 0 else I[::-1] for I in holes]
            blds.append({'key': key, 'rings': [O] + holes, 'h': h, 'tagged': tagged, 'area': area, 'c': (cx, cz),
                         'packed_area': sum(packed_area(R) for R in [O] + holes)})
    blds.sort(key=lambda b: (-b['packed_area'], b['key']))
    write('bld.bin', C.pack_buildings(blds))
    rect = np.array([min_rect(b['rings'][0]) for b in blds])
    pk = np.zeros((len(blds), 7), np.uint8)
    pk[:, 0:4] = q16(rect[:, :2]).view(np.uint8).reshape(-1, 4)
    pk[:, 4] = np.clip(np.round(rect[:, 2] * 2), 1, 255)
    pk[:, 5] = np.clip(np.round(rect[:, 3] * 2), 1, 255)
    pk[:, 6] = np.round(rect[:, 4] / math.pi * 255) % 256
    write('bld-s.bin', pk.tobytes())
    counts.update(buildings=len(blds), buildings_downloaded=len(ways) + len(rels),
                  building_rings=sum(len(b['rings']) for b in blds),
                  building_vertices=sum(len(C._quantise(R, True)) for b in blds for R in b['rings']),
                  tagged_heights=sum(b['tagged'] for b in blds), buildings_dropped=drop)
    print('buildings', counts['buildings'], 'of', counts['buildings_downloaded'], drop)

    # ---- land cover at 31.25 m: forest and wood, farmland with its hatch angle, residential
    F, FA, FR = (np.zeros((SH_H, SH_W), bool) for _ in range(3))
    ANG = np.zeros((SH_H, SH_W), np.uint8)
    lc_n = {'forest': 0, 'farmland': 0, 'residential': 0}
    for e in osm('lc'):
        t = tags(e)
        cls = 'forest' if t.get('landuse') == 'forest' or t.get('natural') == 'wood' else t.get('landuse')
        if cls not in lc_n:
            continue
        geo = [lonlat(e['geometry'])] if e['type'] == 'way' else stitch(lonlat(m['geometry']) for m in e['members'] if m['type'] == 'way')
        polys = [xz(g) for g in geo if len(g) >= 4]
        if not polys:
            continue
        r0, c0, h, w = win(polys, cell)
        if h <= 0 or w <= 0:
            continue
        m = raster(polys, cell, (r0, c0, h, w))
        sl = (slice(r0, r0 + h), slice(c0, c0 + w))
        lc_n[cls] += 1
        if cls == 'forest':
            F[sl] |= m
        elif cls == 'residential':
            FR[sl] |= m
        else:
            _, _, du, dv, th = min_rect(max(polys, key=len)[:-1])
            ang = th if du >= dv else th + math.pi / 2
            FA[sl] |= m
            ANG[sl][m] = round((ang % math.pi) / math.pi * 255) % 256
    counts.update(lc_n)
    lc = (np.stack([F, FA, FR], -1) & land['sh'][..., None]).astype(np.uint8) * 255
    b = imagecodecs.webp_encode(lc, level=100, lossless=True, method=6)
    assert (imagecodecs.webp_decode(b) == lc).all()
    write('lc.webp', b)
    blocks = lambda a: a.reshape(HM_H, 2, HM_W, 2).transpose(0, 2, 1, 3).reshape(HM_H, HM_W, 4)
    first = np.argmax(blocks(FA), axis=2)[..., None]
    write('lca.png', imagecodecs.png_encode(np.take_along_axis(blocks(ANG), first, 2)[..., 0], level=9, filter=PNG.FILTER.NONE))

    # ---- building contact shadow and town density from true footprint areas
    cov = np.zeros((SH_H, SH_W), np.float64)
    bc = np.array([b['c'] for b in blds])
    np.add.at(cov, (((bc[:, 1] + H_M / 2) / cell).astype(int), ((bc[:, 0] + W_M / 2) / cell).astype(int)),
              np.array([b['area'] for b in blds]) / cell ** 2)
    contact = np.clip(boxblur(cov, 1) * 2.2, 0, 1)
    town = np.clip(boxblur(boxblur(cov, 4), 4) * 4.0, 0, 1)
    half = lambda a: a.reshape(HM_H, 2, HM_W, 2).mean((1, 3))
    bd = (np.round(np.stack([half(contact), half(town), np.zeros((HM_H, HM_W))], -1) * 31) * 8.2).clip(0, 255).astype(np.uint8)
    b = imagecodecs.webp_encode(bd, level=100, lossless=True, method=6)
    assert (imagecodecs.webp_decode(b) == bd).all()
    write('bd.webp', b)

    # ---- labels: places and named peaks with an elevation tag
    labels = []
    for e in misc:
        t = tags(e)
        if e['type'] != 'node' or 'name' not in t:
            continue
        x, z = (float(v) for v in C.lonlat_to_xz(e['lon'], e['lat']))
        if abs(x) >= W_M / 2 or abs(z) >= H_M / 2:
            continue
        if t.get('place') in ('city', 'town', 'village'):
            lb = {'t': 'place', 'k': t['place'], 'n': t['name'], 'x': round(x), 'z': round(z)}
            if 'population' in t:
                lb['pop'] = int(t['population'].replace(',', ''))
            labels.append(lb)
        elif t.get('natural') == 'peak' and 'ele' in t:
            labels.append({'t': 'peak', 'n': t['name'], 'e': first_number(t['ele']), 'dem': round(dem_max(D, x, z, PEAK_R), 1),
                           'x': round(x), 'z': round(z)})
    counts['peaks'] = sum(lb['t'] == 'peak' for lb in labels)
    counts['places'] = sum(lb['t'] == 'place' for lb in labels)

    meta = {'W': W_M, 'H': H_M, 'hmw': HM_W, 'hmh': HM_H, 'exag': EXAG, 'lat0': C.LAT0, 'lon0': C.LON0, 'kx': C.KX, 'kz': C.KZ,
            'sun_alt': C.SUN_ALT_DEG, 'sun_az': C.SUN_AZ_DEG, 'n_walls': int(n_walls), 'counts': counts, 'res': res, 'labels': labels}
    with open(os.path.join(C.OUT, 'meta.json'), 'w') as f:
        json.dump(meta, f, ensure_ascii=False, separators=(',', ':'))
    print('counts', json.dumps(counts))
    for f in sorted(os.listdir(C.OUT)):
        print('BYTES', f, os.path.getsize(os.path.join(C.OUT, f)))


if __name__ == '__main__':
    main()
