"""Water-network geometry for /mu/water: approximate supply zones, their sources, illustrative trunk and
well routes, and illustrative metered districts in the East zone.

Reads from RAW: osm_base.json, osm_misc.json, osm_lc.json, osm_admin.json, osm_netroads.json,
osm_suburbs.json, osm_works.json, mus_adm.zip, dem_S20.tif, dem_S21.tif.
Writes to OUT: zones.bin, routes.bin, districts.bin (MUL1, see common.py) and network.json.
Source A = National Audit Office water report (Dec 2025); Source B = CWA Annual Report 2024-2025.
"""
import heapq
import json
import math
import os
import random

import numpy as np
import shapefile
import shapely
import tifffile
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import nearest_points, polygonize, polylabel

from common import OUT, RAW, lonlat_to_xz, pack_lines, unpack_lines, xz_to_lonlat

ZONES = [('portlouis', 'Port Louis'), ('north', 'North'), ('mavupper', 'Upper Mare aux Vacoas'),
         ('mavlower', 'Lower Mare aux Vacoas'), ('east', 'East'), ('south', 'South')]
SOURCE_B_AREA = {'portlouis': 100, 'north': 340, 'mavupper': 220, 'mavlower': 200, 'east': 230, 'south': 235}
BOREHOLES = {'portlouis': 17, 'north': 59, 'mavupper': 20, 'mavlower': 44, 'east': 27, 'south': 23}
WELL_SCALE = 1.0

# Source B pp.54-59: each zone page's locator map highlights whole districts.
DISTRICT_ZONE = {'Port Louis': 'portlouis', 'Pamplemousses': 'north', 'Riviere du Rempart': 'north',
                 'Plaine Wilhems': 'mavupper', 'Moka': 'mavupper', 'Black River': 'mavlower',
                 'Flacq': 'east', 'Grand Port': 'south', 'Savanne': 'south'}
DISTRICT_NAME = {'Riviere du Rempart': 'Rivière du Rempart', 'Plaine Wilhems': 'Plaines Wilhems'}
DISTRICT_ORDER = ['Port Louis', 'Pamplemousses', 'Riviere du Rempart', 'Plaine Wilhems', 'Moka', 'Black River',
                  'Flacq', 'Grand Port', 'Savanne']
# OSM village council areas (admin level 8) that Source B's own lists place in another zone than their district.
MOVES = [
    ('portlouis', ['Albion VCA'], 'Source B p.65 lists works at Albion under Port Louis'),
    ('mavlower', ['Beau Bassin / Rose Hill'],
     'Source B p.66 lists Coromandel, which OSM places in Beau Bassin-Rose Hill, under MAV-Lower'),
    ('mavupper', ['St. Julien d’Hotman VCA', 'St. Julien d’Hotman VCA, East', 'St. Julien d’Hotman VCA, West'],
     "Source B p.68 lists St Julien d'Hotman under MAV (Upper)"),
    ('east', ['Quartier Militaire VCA', 'Providence VCA', 'Melrose VCA', 'Médine Camp de Masque VCA, West',
              'Montagne Blanche VCA, West', 'St. Julien VCA, West', 'Lalmatie VCA, West'],
     'Source B p.66 lists Bonne Veine under East, and OSM places Camp Bonne Veine Road in Quartier Militaire; village '
     'areas split by the district line go with their Flacq half; Providence and Melrose join them to Quartier Militaire'),
]
# Land that OSM gives no village council area, by district.
GAP_ZONE = dict(DISTRICT_ZONE, **{'Black River': 'portlouis', 'Moka': 'mavlower'})
GAP_PART = {'Black River': ('the Pointe aux Sables coast', 'no village council area; it adjoins the city'),
            'Moka': ('Pailles', 'no village council area; Source B p.66 lists Pailles under MAV-Lower')}

SETTLED_M = 600
CLOSE_M = 250
MIN_RING_M2 = 1e6
ZONE_SIMPLIFY_M = 20
ROUTE_SIMPLIFY_M = 5
CELL_SIMPLIFY_M = 30

# Seven main reservoirs: OSM way ids, as in the seed pipeline.
RESERVOIRS = {'Mare aux Vacoas': 22882588, 'Midlands Dam': 422499557, 'La Ferme': 158605915, 'La Nicolière': 22907630,
              'Piton du Milieu': 422876973, 'Mare Longue': 461155021, 'Bagatelle Dam': 507755283}
# zone, name, kind, where it is placed, basis
SOURCES = [
    ('portlouis', 'Bagatelle WTP', 'works', ('reservoir', 'Bagatelle Dam'),
     'Source B p.53 names Bagatelle WTP (40,000 m3/day) without a zone; Source A p.32 gives Bagatelle Dam the '
     'coverage "Plaine Wilhems/Port Louis". Not in OSM: placed at Bagatelle Dam, outside the Port Louis zone.'),
    ('north', 'La Nicolière WTP', 'works', ('reservoir', 'La Nicolière'),
     'Source B p.53 (100,000 m3/day) and p.68 (zone North). Not in OSM: placed at La Nicolière reservoir, '
     'whose coverage Source A p.32 gives as North.'),
    ('mavupper', 'La Marie WTP', 'works', ('works', 'La Marie Water Treatment Plant'),
     'Source B p.53 (130,000 m3/day) and p.68 (zone MAV Upper). OSM polygon by name.'),
    ('mavlower', 'Pailles WTP', 'works', ('place', 'Pailles'),
     'Source B p.53 names Pailles WTP (80,000 m3/day) without a zone; p.66 lists Pailles under MAV-Lower. '
     'Not in OSM: placed at the Pailles locality node.'),
    ('mavlower', 'La Ferme', 'reservoir', ('reservoir', 'La Ferme'),
     'Source A p.32 gives La Ferme the coverage "West". Source B names no works for this zone.'),
    ('east', 'Piton du Milieu WTP', 'works', ('reservoir', 'Piton du Milieu'),
     'Source B p.53 (33,000 m3/day). Source A p.32 gives Piton du Milieu the coverage "East"; Source B p.68 files '
     'its plant upgrade under South with Mont Blanc. Source A followed. Not in OSM: placed at the reservoir, '
     'which lies just outside the East zone.'),
    ('south', 'Mont Blanc WTP', 'works', ('place', 'Mont Blanc'),
     'Source B p.53 (11,000 m3/day) and p.68 (zone South). Not in OSM: placed at the Mont Blanc locality node.'),
    ('south', 'Rivière du Poste WTP', 'works', ('place', 'Rivière du Poste'),
     'Source B p.53 (21,000 m3/day) without a zone; p.66 lists Rivière du Poste under South. Not in OSM: placed '
     'at the Rivière du Poste locality node.'),
    ('south', 'Bois Chéri WTP', 'works', ('place', 'Bois Chéri'),
     'Source B p.53 (3,500 m3/day) without a zone; p.67 lists Bois Chéri under East, but it lies in Savanne, '
     'South on the locator map. Not in OSM: placed at the Bois Chéri locality node.'),
]

ROUTE_CLASS_COST = {'motorway': 1.0, 'motorway_link': 1.0, 'trunk': 1.0, 'trunk_link': 1.0, 'primary': 1.0,
                    'primary_link': 1.0, 'secondary': 1.0, 'secondary_link': 1.0, 'tertiary': 1.15,
                    'tertiary_link': 1.15, 'unclassified': 1.3, 'residential': 1.5, 'living_street': 1.5}
SETTLED_CLASSES = {'residential', 'living_street', 'unclassified'}
CELL_CLASSES = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified'}
MAX_ROUTES, MIN_ROUTES, TOP_ROUTES = 9, 5, 3
SURFACE_SHARE, WELL_SHARE = 0.45, 0.55
WELL_MIN_M, WELL_MAX_M, WELL_GAP_M = 800, 4000, 300
WEIGHT_RADIUS_M = 1500
N_CELLS = 14
FACE_SPLIT_M2 = 2e6
SEED = 7


def xz_of(geometry):
    return np.stack(lonlat_to_xz([p['lon'] for p in geometry], [p['lat'] for p in geometry]), 1)


def polys_of(g):
    return [p for p in getattr(g, 'geoms', [g]) if p.geom_type == 'Polygon' and not p.is_empty]


def ring_area(P):
    return abs(np.sum(P[:, 0] * np.roll(P[:, 1], -1) - np.roll(P[:, 0], -1) * P[:, 1])) / 2


def ipt(x, z):
    return [int(round(x)), int(round(z))]


# ---- land, districts, village council areas
base = json.load(open(os.path.join(RAW, 'osm_base.json')))['elements']
misc = json.load(open(os.path.join(RAW, 'osm_misc.json')))['elements']
coast = [LineString(xz_of(e['geometry'])) for e in base if e.get('tags', {}).get('natural') == 'coastline']
land = max(polygonize(shapely.union_all(coast)), key=lambda p: p.area)

districts = {}
for sr in shapefile.Reader(os.path.join(RAW, 'mus_adm.zip/mus_admbnda_adm1_2020_v2.shp')).iterShapeRecords():
    if sr.record['ADM1_EN'] not in DISTRICT_ZONE:
        continue
    pts = np.array(sr.shape.points)
    cut = list(sr.shape.parts) + [len(pts)]
    districts[sr.record['ADM1_EN']] = shapely.union_all(
        [Polygon(np.stack(lonlat_to_xz(pts[a:b, 0], pts[a:b, 1]), 1)).buffer(0) for a, b in zip(cut[:-1], cut[1:])])

units = []
for e in json.load(open(os.path.join(RAW, 'osm_admin.json')))['elements']:
    outer = [LineString(xz_of(m['geometry'])) for m in e['members'] if m['type'] == 'way' and m['role'] in ('outer', '')]
    units.append({'name': e['tags']['name'], 'g': shapely.union_all(list(polygonize(shapely.union_all(outer))))})
# Some OSM areas repeat a smaller area inside them (a village and its east half): the smaller one wins.
units.sort(key=lambda u: u['g'].area)
taken = Polygon()
for u in units:
    u['g'] = u['g'].difference(taken).intersection(land)
    taken = taken.union(u['g'])
    u['district'] = max(districts, key=lambda d: districts[d].intersection(u['g']).area)
move_of = {n: (z, why) for z, names, why in MOVES for n in names}
assert set(move_of) <= {u['name'] for u in units}
units = [u for u in units if u['g'].area > 0]
gap = land.difference(taken)

for u in units:
    u['zone'] = move_of[u['name']][0] if u['name'] in move_of else DISTRICT_ZONE[u['district']]
pieces = units + [{'name': None, 'district': d, 'zone': GAP_ZONE[d], 'g': gap.intersection(g)} for d, g in districts.items()]
territory = {z: shapely.union_all([p['g'] for p in pieces if p['zone'] == z]) for z, _ in ZONES}


def unit_label(name):
    head, _, side = name.replace(' VCA', '').partition(', ')
    head = head.replace('St. ', 'St ').replace('’', "'").replace(' / ', '-')
    return head + (f' ({side.lower()} part)' if side and side != 'Part' else '')


def names_of(ps):
    """Labels of pieces; when a village area appears whole or in several parts, only its name."""
    heads = {}
    for label in sorted({GAP_PART[p['district']][0] if p['name'] is None else unit_label(p['name']) for p in ps}):
        heads.setdefault(label.split(' (')[0], []).append(label)
    return [h if len(v) > 1 or v[0] == h else v[0] for h, v in heads.items()]


def zone_parts(z):
    home, added = [], []
    for d in DISTRICT_ORDER:
        mine = [p for p in pieces if p['district'] == d and p['g'].area > 1e5]
        inside = [p for p in mine if p['zone'] == z]
        dname = DISTRICT_NAME.get(d, d)
        if not inside:
            continue
        if len(inside) == len(mine):
            home.append(f'{dname} (whole district)')
        elif DISTRICT_ZONE[d] == z:
            home.append(f'{dname} except {", ".join(names_of([p for p in mine if p["zone"] != z]))}')
        else:
            groups = {}
            for p in inside:
                groups.setdefault(GAP_PART[d][1] if p['name'] is None else move_of[p['name']][1], []).append(p)
            added.append(f'{dname}: ' + ' and '.join(f'{", ".join(names_of(ps))} ({why})' for why, ps in groups.items()))
    return home + added


# ---- settled land: near residential roads, not forest
roads = [e for e in json.load(open(os.path.join(RAW, 'osm_netroads.json')))['elements']
         if e['tags']['highway'] in ROUTE_CLASS_COST]
settled_lines = shapely.line_merge(shapely.union_all([LineString(xz_of(e['geometry'])) for e in roads
                                                     if e['tags']['highway'] in SETTLED_CLASSES]))
forest = []
for e in json.load(open(os.path.join(RAW, 'osm_lc.json')))['elements']:
    t = e['tags']
    if not (t.get('landuse') == 'forest' or t.get('natural') == 'wood'):
        continue
    if e['type'] == 'way':
        forest.append(Polygon(xz_of(e['geometry'])).buffer(0))
    else:
        outer = [LineString(xz_of(m['geometry'])) for m in e['members'] if m.get('geometry') and m['role'] == 'outer']
        forest += list(polygonize(shapely.union_all(outer)))
forest = shapely.union_all(forest).simplify(25)
# One buffer per road and a cascaded union: buffering the merged network as one geometry takes minutes.
near = shapely.union_all(shapely.buffer(np.array(shapely.simplify(settled_lines, 25).geoms), SETTLED_M, quad_segs=3))
settled = near.difference(forest).intersection(land)

zone_polys = {}
for z, _ in ZONES:
    k = territory[z].intersection(settled).buffer(CLOSE_M, quad_segs=4).buffer(-CLOSE_M, quad_segs=4)
    k = k.intersection(territory[z]).buffer(-100, quad_segs=4).buffer(100, quad_segs=4)
    zone_polys[z] = [Polygon(p.exterior).simplify(ZONE_SIMPLIFY_M) for p in polys_of(k) if p.area > MIN_RING_M2]
# Zones that touch along a district line can overlap by a few metres after simplifying: earlier zones keep it.
done = Polygon()
for z, _ in ZONES:
    kept = []
    for p in zone_polys[z]:
        kept += [Polygon(q.exterior) for q in polys_of(p.difference(done)) if q.area > MIN_RING_M2]
    zone_polys[z] = sorted(kept, key=lambda p: -p.area)
    done = done.union(shapely.union_all(kept))
assert len(zone_polys['east']) == 1, 'the East zone must be one ring for its districts'

# ---- places and weights
places = [e for e in misc if e['type'] == 'node' and e.get('tags', {}).get('place') in ('city', 'town', 'village')]
places += json.load(open(os.path.join(RAW, 'osm_suburbs.json')))['elements']
res_mid, res_len = [], []
for e in roads:
    if e['tags']['highway'] in ('residential', 'living_street'):
        P = xz_of(e['geometry'])
        res_mid.append((P[:-1] + P[1:]) / 2)
        res_len.append(np.hypot(*(P[1:] - P[:-1]).T))
res_mid, res_len = np.vstack(res_mid), np.concatenate(res_len)
settlements = []
for e in places:
    x, z = lonlat_to_xz(e['lon'], e['lat'])
    km = res_len[np.hypot(res_mid[:, 0] - x, res_mid[:, 1] - z) < WEIGHT_RADIUS_M].sum() / 1000
    pop = e['tags'].get('population')
    settlements.append({'name': e['tags']['name'], 'place': e['tags']['place'], 'x': float(x), 'z': float(z),
                        'km': km, 'pop': int(pop.replace(',', '')) if pop else None})
tagged = [s for s in settlements if s['pop']]
PEOPLE_PER_KM = float(np.median([s['pop'] / s['km'] for s in tagged]))
for s in settlements:
    s['weight'] = s['pop'] if s['pop'] else round(s['km'] * PEOPLE_PER_KM)
for z, _ in ZONES:
    poly = zone_polys[z]
    for s in settlements:
        if any(p.contains(Point(s['x'], s['z'])) for p in poly):
            s['zone'] = z

# ---- road graph
node_ix, XY, adj = {}, [], []
for e in roads:
    f = ROUTE_CLASS_COST[e['tags']['highway']]
    P = xz_of(e['geometry'])
    ix = []
    for nid, (x, z) in zip(e['nodes'], P):
        if nid not in node_ix:
            node_ix[nid] = len(XY)
            XY.append((x, z))
            adj.append([])
        ix.append(node_ix[nid])
    for a, b in zip(ix[:-1], ix[1:]):
        L = math.hypot(XY[a][0] - XY[b][0], XY[a][1] - XY[b][1])
        adj[a].append((b, L, L * f))
        adj[b].append((a, L, L * f))
XY = np.array(XY)
seen = np.zeros(len(XY), bool)
best = []
for s0 in range(len(XY)):
    if seen[s0]:
        continue
    comp, stack = [s0], [s0]
    seen[s0] = True
    while stack:
        for v, _, _ in adj[stack.pop()]:
            if not seen[v]:
                seen[v] = True
                comp.append(v)
                stack.append(v)
    if len(comp) > len(best):
        best = comp
main = np.zeros(len(XY), bool)
main[best] = True
MAIN_IX = np.flatnonzero(main)


def nearest_node(x, z):
    return int(MAIN_IX[np.argmin(np.hypot(XY[MAIN_IX, 0] - x, XY[MAIN_IX, 1] - z))])


def dijkstra(starts, metric, limit=math.inf):
    """starts: {node: label}; metric 1 = length, 2 = cost. Returns dist, prev, label."""
    dist = {s: 0.0 for s in starts}
    prev = {s: -1 for s in starts}
    label = dict(starts)
    heap = [(0.0, s) for s in starts]
    while heap:
        d, u = heapq.heappop(heap)
        if d > dist[u] or d > limit:
            continue
        for edge in adj[u]:
            v, nd = edge[0], d + edge[metric]
            if nd < dist.get(v, math.inf):
                dist[v], prev[v], label[v] = nd, u, label[u]
                heapq.heappush(heap, (nd, v))
    return dist, prev, label


def walk(prev, node):
    out = [node]
    while prev[out[-1]] != -1:
        out.append(prev[out[-1]])
    return out


def line_of(nodes, head=None):
    P = XY[nodes]
    if head is not None:
        P = np.vstack([head, P])
    return np.array(LineString(P).simplify(ROUTE_SIMPLIFY_M).coords)


for s in settlements:
    if 'zone' in s:
        s['node'] = nearest_node(s['x'], s['z'])

# ---- sources
res_geom = {}
for name, oid in RESERVOIRS.items():
    e = next(e for e in base + misc if e['type'] == 'way' and e['id'] == oid)
    res_geom[name] = Polygon(xz_of(e['geometry']))
located = {s['name']: np.array([s['x'], s['z']]) for s in settlements}
for e in json.load(open(os.path.join(RAW, 'osm_works.json')))['elements']:
    c = e.get('center', e)
    located[e['tags']['name']] = np.array(lonlat_to_xz(c['lon'], c['lat']))
sources = []
for z, name, kind, (where, ref), basis in SOURCES:
    if where == 'reservoir':
        rim = res_geom[ref].exterior
        node = int(MAIN_IX[np.argmin(shapely.distance(shapely.points(XY[MAIN_IX]), rim))])
        q = nearest_points(rim, Point(XY[node]))[0]
        p = np.array([q.x, q.y])
    else:
        p = located[ref]
        node = nearest_node(*p)
    sources.append({'zone': z, 'name': name, 'kind': kind, 'p': p, 'node': node, 'basis': basis,
                    'stub': float(np.hypot(*(XY[node] - p)))})
source_tree = {s['name']: dijkstra({s['node']: s['name']}, 2) for s in sources}

# ---- surface routes: the zone's largest settlements first, then each time the settlement that adds most reach,
# scored sqrt(weight) x distance to the routes drawn so far; each from the cheapest source of the zone
routes, route_lines = [], []
for z, _ in ZONES:
    cand = sorted((s for s in settlements if s.get('zone') == z), key=lambda s: -s['weight'])
    zsrc = [s for s in sources if s['zone'] == z]
    sep = 0.5 * math.sqrt(sum(p.area for p in zone_polys[z]) / MAX_ROUTES)
    top = []
    for s in cand:
        if len(top) < TOP_ROUTES and all(math.hypot(s['x'] - c['x'], s['z'] - c['z']) >= sep for c in top):
            top.append(s)
    chosen, drawn = [], []
    while len(chosen) < min(MAX_ROUTES, len(cand)):
        s = top[len(chosen)] if len(chosen) < len(top) else max(
            (s for s in cand if s not in chosen),
            key=lambda s: math.sqrt(s['weight']) * min(L.distance(Point(s['x'], s['z'])) for L in drawn))
        src = min(zsrc, key=lambda q: source_tree[q['name']][0][s['node']])
        P = line_of(walk(source_tree[src['name']][1], s['node'])[::-1], head=src['p'])
        chosen.append(s)
        drawn.append(LineString(P))
        s['used'] = True
        routes.append({'line': len(route_lines), 'zone': z, 'kind': 'surface', 'from': src['name'], 'to': s['name'],
                       'len_m': round(LineString(P).length), 'w': s['weight']})
        route_lines.append(P)
    assert len(chosen) >= MIN_ROUTES, (z, len(chosen))
    zone_routes = routes[-len(chosen):]
    for q in zsrc:
        if not any(r['from'] == q['name'] for r in zone_routes):
            # A source that feeds no route takes the chosen settlement it reaches most cheaply.
            r, s = min(zip(zone_routes, chosen), key=lambda rs: source_tree[q['name']][0][rs[1]['node']])
            P = line_of(walk(source_tree[q['name']][1], s['node'])[::-1], head=q['p'])
            route_lines[r['line']] = P
            r['from'], r['len_m'] = q['name'], round(LineString(P).length)
    assert all(any(r['from'] == q['name'] for r in zone_routes) for q in zsrc)
    total = sum(s['weight'] for s in chosen)
    for r in zone_routes:
        r['w'] = SURFACE_SHARE * r['w'] / total

# ---- well routes: illustrative points along roads near each zone's settlements
rng = random.Random(SEED)
wells = []
for z, _ in ZONES:
    n = round(BOREHOLES[z] * WELL_SCALE)
    zs = sorted((s for s in settlements if s.get('zone') == z), key=lambda s: -s['weight'])
    total = sum(s['weight'] for s in zs)
    share = [n * s['weight'] / total for s in zs]
    count = [int(q) for q in share]
    for i in sorted(range(len(zs)), key=lambda i: count[i] - share[i])[:n - sum(count)]:
        count[i] += 1
    placed = 0
    for s, k in zip(zs, count):
        if not k:
            continue
        dist, prev, _ = dijkstra({s['node']: 0}, 1, WELL_MAX_M)
        cand = [v for v, d in dist.items() if WELL_MIN_M <= d <= WELL_MAX_M]
        inside = shapely.contains_xy(shapely.union_all(zone_polys[z]), XY[cand, 0], XY[cand, 1])
        cand = sorted(c for c, ok in zip(cand, inside) if ok)
        rng.shuffle(cand)
        got = 0
        for v in cand:
            if got == k:
                break
            if all(math.hypot(XY[v, 0] - w[0], XY[v, 1] - w[1]) >= WELL_GAP_M for w in wells):
                wells.append(XY[v])
                P = line_of(walk(prev, v))
                s['used'] = True
                routes.append({'line': len(route_lines), 'zone': z, 'kind': 'well', 'from': 'well', 'to': s['name'],
                               'len_m': round(LineString(P).length), 'w': 0.0})
                route_lines.append(P)
                got += 1
        placed += got
    for r in routes:
        if r['zone'] == z and r['kind'] == 'well':
            r['w'] = WELL_SHARE / placed
    print(f'wells {z}: {placed} of {n}')

# ---- East-zone districts: road faces grouped by road distance to seed settlements
east = zone_polys['east'][0]
east_routes = [LineString(route_lines[r['line']]) for r in routes if r['zone'] == 'east' and r['kind'] == 'surface']
# Seeds spread like a farthest-point sample, nudged toward larger places.
cand = [s for s in settlements if s.get('zone') == 'east']
seeds = [max(cand, key=lambda s: s['weight'])]
while len(seeds) < N_CELLS:
    seeds.append(max((s for s in cand if s not in seeds), key=lambda s: s['weight'] ** 0.25 * min(
        math.hypot(s['x'] - c['x'], s['z'] - c['z']) for c in seeds)))
_, _, owner = dijkstra({s['node']: i for i, s in enumerate(seeds)}, 1)
cell_roads = shapely.union_all([LineString(xz_of(e['geometry'])) for e in roads
                               if e['tags']['highway'] in CELL_CLASSES]).intersection(east)
faces = [f for f in polygonize(shapely.union_all([east.exterior, cell_roads])) if f.area > 1]
reached = np.array(list(owner))
east_nodes = reached[shapely.contains_xy(east, XY[reached, 0], XY[reached, 1])]
node_owner = np.array([owner[int(v)] for v in east_nodes])
# Where roads are sparse a face is too big for one cell: it splits where its nearest road node changes owner.
voronoi = shapely.voronoi_polygons(shapely.multipoints(XY[east_nodes]), extend_to=east, ordered=True).geoms
nearest_area = {i: shapely.union_all([v for v, o in zip(voronoi, node_owner) if o == i]) for i in set(node_owner)}
pieces_by = {}
for f in faces:
    if f.area > FACE_SPLIT_M2:
        for i, g in nearest_area.items():
            pieces_by.setdefault(i, []).append(f.intersection(g))
    else:
        c = f.representative_point()
        pieces_by.setdefault(owner[int(east_nodes[np.argmin(np.hypot(XY[east_nodes, 0] - c.x, XY[east_nodes, 1] - c.y))])], []).append(f)
cells = {i: shapely.union_all(v) for i, v in pieces_by.items()}
cells = {i: g for i, g in cells.items() if g.area > 0}
# A cell must be one ring: a stray piece joins the neighbour it shares the longest border with,
# and a cell enclosed by another joins it.
changed = True
while changed:
    changed = False
    for i in list(cells):
        if i not in cells:
            continue
        parts = sorted(polys_of(cells[i]), key=lambda p: -p.area)
        for piece in parts[1:]:
            shared = {j: piece.boundary.intersection(cells[j].boundary).length for j in cells if j != i}
            j = max(shared, key=shared.get)
            assert shared[j] > 0
            cells[j] = cells[j].union(piece)
            changed = True
        cells[i] = parts[0]
        outer = Polygon(parts[0].exterior).buffer(1)
        for j in [j for j in cells if j != i and cells[j].within(outer)]:
            cells[i] = cells[i].union(cells.pop(j))
            changed = True
ids = sorted(cells, key=lambda i: (cells[i].centroid.y, cells[i].centroid.x))
cell_geoms = shapely.coverage_simplify([cells[i] for i in ids], CELL_SIMPLIFY_M, simplify_boundary=False)
# The containers store decimetres; snapping first removes zero-width spikes that rounding would turn into crossings.
cell_geoms = [shapely.set_precision(g, 0.1) for g in cell_geoms]
assert all(g.geom_type == 'Polygon' and not g.interiors for g in cell_geoms)
assert N_CELLS - 2 <= len(cell_geoms) <= N_CELLS + 2, len(cell_geoms)

districts_out, district_lines = [], []
fed_by_road = 0
for k, cell in enumerate(cell_geoms):
    entry = None
    for L in east_routes:
        inside = L.intersection(cell)
        for part in getattr(inside, 'geoms', [inside]):
            if part.is_empty or part.geom_type != 'LineString':
                continue
            d = L.project(Point(part.coords[0]))
            if entry is None or d < entry[0]:
                entry = (d, part.coords[0])
    if entry is None:
        # No trunk route crosses this cell: its inlet is where a road crosses into it nearest a trunk route.
        on_road = cell.exterior.intersection(cell_roads)
        cross = shapely.get_coordinates(on_road)
        trunk = shapely.union_all(east_routes)
        entry = (None, tuple(min(cross, key=lambda c: trunk.distance(Point(c)))))
        fed_by_road += 1
    districts_out.append({'line': k, 'id': f'E{k + 1:02d}', 'logger': ipt(*entry[1])})
    district_lines.append(np.array(cell.exterior.coords))

# ---- ledger column and label positions
dem = []
for f in ('dem_S20.tif', 'dem_S21.tif'):
    with tifffile.TiffFile(os.path.join(RAW, f)) as t:
        pg = t.pages[0]
        dem.append((pg.asarray().astype(np.float32), pg.tags['ModelTiepointTag'].value, pg.tags['ModelPixelScaleTag'].value))
DEM = np.vstack([dem[0][0], dem[1][0]])
D_LON0, D_LAT0 = dem[0][1][3], dem[0][1][4]
D_SX, D_SY = dem[0][2][0], dem[0][2][1]


def height(x, z):
    lon, lat = xz_to_lonlat(x, z)
    return DEM[np.floor((D_LAT0 - lat) / D_SY).astype(int), np.floor((lon - D_LON0) / D_SX).astype(int)]


reservoirs_all = shapely.union_all(list(res_geom.values()))
towns = shapely.points([(s['x'], s['z']) for s in settlements if s['place'] in ('city', 'town', 'suburb')])
columns, labels = [], {}
for z, _ in ZONES:
    poly = zone_polys[z][0]
    lp = polylabel(poly, 50)
    labels[z] = ipt(lp.x, lp.y)
    x0, z0, x1, z1 = poly.bounds
    gx, gz = np.meshgrid(np.arange(x0, x1, 200.0), np.arange(z0, z1, 200.0))
    gx, gz = gx.ravel(), gz.ravel()
    keep = shapely.contains_xy(poly, gx, gz)
    gx, gz = gx[keep], gz[keep]
    pts = shapely.points(np.stack([gx, gz], 1))
    inner = shapely.distance(pts, poly.exterior)
    slope = np.degrees(np.arctan(np.hypot(height(gx + 60, gz) - height(gx - 60, gz),
                                          height(gx, gz + 60) - height(gx, gz - 60)) / 120))
    apart = np.full(len(gx), np.inf)
    for c in columns:
        apart = np.minimum(apart, np.hypot(gx - c[0], gz - c[1]))
    ok = ((shapely.distance(pts, reservoirs_all) >= 2000) & (apart >= 2000) & (slope < 5)
          & (np.hypot(gx - lp.x, gz - lp.y) >= 2000))
    calm = ok & (shapely.distance(pts, shapely.multipoints(towns)) >= 1000)
    pick = calm if calm.any() else ok
    assert pick.any(), z
    score = np.where(pick, np.minimum(inner, 2500) - 100 * slope, -np.inf)
    i = int(np.argmax(score))
    columns.append((gx[i], gz[i]))

# ---- write
os.makedirs(OUT, exist_ok=True)
zone_rings, zone_index = [], {}
for z, _ in ZONES:
    zone_index[z] = list(range(len(zone_rings), len(zone_rings) + len(zone_polys[z])))
    zone_rings += [np.array(p.exterior.coords) for p in zone_polys[z]]
blobs = {'zones.bin': pack_lines(zone_rings, closed=True), 'routes.bin': pack_lines(route_lines),
         'districts.bin': pack_lines(district_lines, closed=True)}
for f, b in blobs.items():
    open(os.path.join(OUT, f), 'wb').write(b)
assert all(Polygon(r).is_valid for f in ('zones.bin', 'districts.bin') for r in unpack_lines(blobs[f]))
back = unpack_lines(blobs['zones.bin'])
area = {z: sum(ring_area(back[i]) for i in zone_index[z]) / 1e6 for z, _ in ZONES}
assert sorted(area, key=area.get) == sorted(SOURCE_B_AREA, key=SOURCE_B_AREA.get), area

zones_out = [{'id': z, 'name': name, 'rings': zone_index[z], 'area_km2': round(area[z], 1),
              'centre': ipt(*columns[k]), 'label': labels[z], 'parts': zone_parts(z)} for k, (z, name) in enumerate(ZONES)]
sources_out = [{'zone': s['zone'], 'name': s['name'], 'kind': s['kind'], 'p': ipt(*s['p']), 'basis': s['basis']}
               for s in sources]
settlements_out = [{'zone': s['zone'], 'name': s['name'], 'p': ipt(*XY[s['node']]), 'weight': int(s['weight'])}
                   for s in settlements if s.get('used')]
assert len({s['name'] for s in settlements_out}) == len(settlements_out)
for r in routes:
    r['w'] = round(r['w'], 6)
notes = {
    'layer': "Illustrative: CWA's network map is not published as open data.",
    'zones': ('Approximate. Source B pp.54-59 shows each zone on a locator map that highlights whole districts. '
              'Districts are split into OpenStreetMap village council areas (admin level 8) where Source B pp.65-69 '
              f'place a locality in another zone. Each zone is then cut to settled land: within {SETTLED_M} m of an '
              'OpenStreetMap residential, unclassified or living-street road, minus OpenStreetMap forest and wood, '
              f'closed by {CLOSE_M} m, holes filled, pieces under 1 km2 dropped, simplified to {ZONE_SIMPLIFY_M} m. '
              f'The {SETTLED_M} m is a round value at which the computed areas fall in the same order as Source B\'s.'),
    'zone_areas_km2': {z: {'computed': round(area[z], 1), 'source_b': SOURCE_B_AREA[z]} for z, _ in ZONES},
    'zone_conflicts': [
        "Source B p.65 lists works at Piton and Poudre d'Or under Port Louis. Both lie in Rivière du Rempart and stay in North.",
        "Source B p.67 lists works at Bois Chéri, Mare d'Albert and Batimarais under East. All three lie in Savanne or "
        'Grand Port and stay in South.',
        'Source B p.69 has a Port Louis borehole supplying Coromandel, which p.66 lists under MAV-Lower. Coromandel stays in Lower.'],
    'sources': ("Source B's zone pages name no facility. Each source's zone comes from Source B p.53 (treatment plants "
                'and output), p.68 (zone of four plants), its locality lists pp.65-67, or Source A p.32 (coverage of '
                'each dam). Only La Marie WTP is in OpenStreetMap by name; the others stand at their reservoir or locality.'),
    'not_route_sources': ('Midlands Dam, Mare aux Vacoas and Mare Longue start no route: no source ties them to one zone '
                          '(Source A p.32: "MAV System"; p.35: interconnections Midlands - Piton du Milieu - La Nicolière '
                          'and Mare aux Vacoas - Arnaud - Mare Longue - Rivière du Poste).'),
    'routes': ('Shortest paths on the OpenStreetMap road graph, motorway to living street; service roads and tracks are '
               'not in the graph. Cost is length times a class factor: ' +
               ', '.join(f'{k} {v}' for k, v in ROUTE_CLASS_COST.items() if not k.endswith('_link')) +
               f'. Each route runs from the cheapest source of its zone to one of up to {MAX_ROUTES} settlements: the '
               f'{TOP_ROUTES} heaviest first (at least half of sqrt(zone area / {MAX_ROUTES}) apart), then each time '
               'the settlement with the largest sqrt(weight) x distance to the routes already drawn. A source that '
               'would feed no route takes the chosen settlement it reaches most cheaply. Simplified to '
               f'{ROUTE_SIMPLIFY_M} m.'),
    'wells': ('Illustrative well points: borehole positions are not published. Counts per zone from Source B pp.54-59: '
              + ', '.join(str(BOREHOLES[z]) for z, _ in ZONES) + f' = {sum(BOREHOLES.values())}. Source B p.53 has a '
              'different table: 17, 59, 20, 70, 29, 36 = 231. Not reconciled. Points are seeded at random along roads, '
              f'{WELL_MIN_M} to {WELL_MAX_M} m by road from the settlement each serves, at least {WELL_GAP_M} m apart, '
              'allocated in proportion to settlement weight.'),
    'well_scale': WELL_SCALE,
    'weights': ('The 55% is Source B\'s island figure (p.53); the per-zone split is not published. Within each zone the '
                f'surface routes share {SURFACE_SHARE} in proportion to settlement weight and the well routes share '
                f'{WELL_SHARE} equally.'),
    'settlement_weight': ('OpenStreetMap population tag where present; otherwise residential road length within '
                          f'{WEIGHT_RADIUS_M} m times the median people per road km of the tagged places '
                          f'({round(PEOPLE_PER_KM)}). Settlements are OpenStreetMap city, town, village and suburb '
                          'nodes; a suburb counts apart from its town. Building counts are not used: OpenStreetMap '
                          'building coverage is uneven (Triolet: 24 buildings within 1.5 km for 23,386 people).'),
    'districts': ('Illustrative: how metered districts could divide the East zone. Cells grow by road distance from '
                  f'{len(seeds)} seed settlements spread across the zone, and follow OpenStreetMap roads (unclassified '
                  'and above). A logger sits where a trunk route first enters its cell; in a cell no trunk route '
                  f'crosses ({fed_by_road} of {len(districts_out)}), where a road crosses into it nearest a trunk route.'),
    'credits': ['OpenStreetMap contributors (ODbL): roads, places, reservoirs, forest, village council areas',
                'HDX COD-AB Mauritius, Statistics Mauritius (CC BY-IGO): districts'],
}
json.dump({'zones': zones_out, 'sources': sources_out, 'settlements': settlements_out, 'routes': routes,
           'districts': districts_out, 'notes': notes},
          open(os.path.join(OUT, 'network.json'), 'w'), ensure_ascii=False, indent=1)

for z, name in ZONES:
    rs = [r for r in routes if r['zone'] == z]
    sf = [r for r in rs if r['kind'] == 'surface']
    wl = [r for r in rs if r['kind'] == 'well']
    print(f'{z:10s} area {area[z]:6.1f} (B {SOURCE_B_AREA[z]}) rings {len(zone_index[z])} surface {len(sf)} '
          f'{sum(r["len_m"] for r in sf) / 1000:.1f} km wells {len(wl)} {sum(r["len_m"] for r in wl) / 1000:.1f} km '
          f'w {sum(r["w"] for r in rs):.4f}')
for s in sources:
    print(f'source {s["name"]}: stub {s["stub"]:.0f} m')
print('districts', len(districts_out), 'seeds', len(seeds), 'fed by road', fed_by_road, 'cell km2',
      sorted(round(c.area / 1e6, 1) for c in cell_geoms))
for f in list(blobs) + ['network.json']:
    print('BYTES', f, os.path.getsize(os.path.join(OUT, f)))
