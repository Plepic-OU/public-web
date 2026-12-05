"""Shared constants and binary packers for the /mu/water data pipeline.

Projection: local metric grid, x east and z south in metres from (LAT0, LON0).
The scene uses the same grid in kilometres, with y = height * EXAG / 1000.

Line container (coast, roads, rivers, reef, zones, routes, districts), little-endian:
  magic 'MUL1' | u32 nLines | u32 nDeltaPairs
  counts  u32[nLines]         vertices per line, first vertex included
  firsts  i32[2 * nLines]     first vertex of each line, decimetres (x, z)
  deltas  i16[2 * nDeltaPairs] following vertices as deltas, decimetres

Building container, little-endian, every section padded to 4 bytes:
  magic 'MUB1' | u32 nBuildings | u32 nRings | u32 nDeltaPairs
  ringsPer u8[nBuildings]     outer ring plus holes
  height   u8[nBuildings]     real height in 0.5 m steps, before exaggeration
  counts   u16[nRings]        vertices per ring, closing vertex dropped
  firsts   i32[2 * nRings]
  deltas   i16[2 * nDeltaPairs]

mu/water/decode.js reads both containers.
"""
import math
import os
import struct

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.environ.get('MU_WATER_RAW', os.path.join(HERE, 'raw'))
OUT = os.path.join(HERE, '..', '..', 'mu', 'water', 'data')

EXAG = 2.5
LAT0, LON0 = -20.25, 57.555
KX = 111320.0 * math.cos(math.radians(LAT0))
KZ = 110574.0
W_M, H_M = 55000.0, 64000.0
HM_W, HM_H = 880, 1024
SH_W, SH_H = 1760, 2048
BBOX = (-20.55, 57.28, -19.95, 57.83)
SUN_ALT_DEG, SUN_AZ_DEG = 22.0, 315.0


def lonlat_to_xz(lon, lat):
    return (np.asarray(lon) - LON0) * KX, -(np.asarray(lat) - LAT0) * KZ


def xz_to_lonlat(x, z):
    return np.asarray(x) / KX + LON0, -np.asarray(z) / KZ + LAT0


def _quantise(P, closed):
    Q = np.round(np.asarray(P, dtype=np.float64) * 10).astype(np.int64)
    keep = np.ones(len(Q), bool)
    keep[1:] = np.any(Q[1:] != Q[:-1], axis=1)
    Q = Q[keep]
    if closed and len(Q) > 1 and np.all(Q[0] == Q[-1]):
        Q = Q[:-1]
    out = [Q[0]]
    for a, b in zip(Q[:-1], Q[1:]):
        k = int(np.ceil(np.abs(b - a).max() / 32767))
        for i in range(1, k + 1):
            out.append(a + (b - a) * i // k)
    return np.array(out)


def _pad4(b):
    return b + b'\0' * (-len(b) % 4)


def pack_lines(lines, closed=False):
    """lines: list of (n, 2) arrays in metres. closed=True drops a repeated last vertex."""
    Qs = [_quantise(P, closed) for P in lines if len(P) >= 2]
    Qs = [Q for Q in Qs if len(Q) >= 2]
    counts = np.array([len(Q) for Q in Qs], '<u4')
    firsts = np.array([Q[0] for Q in Qs], '<i4').reshape(-1, 2)
    deltas = np.vstack([np.diff(Q, axis=0) for Q in Qs]).astype('<i2')
    return b'MUL1' + struct.pack('<II', len(Qs), len(deltas)) + counts.tobytes() + firsts.tobytes() + deltas.tobytes()


def unpack_lines(b):
    assert b[:4] == b'MUL1'
    n, nd = struct.unpack('<II', b[4:12])
    o = 12
    counts = np.frombuffer(b, '<u4', n, o); o += 4 * n
    firsts = np.frombuffer(b, '<i4', 2 * n, o).reshape(-1, 2); o += 8 * n
    deltas = np.frombuffer(b, '<i2', 2 * nd, o).reshape(-1, 2)
    out, p = [], 0
    for c, f in zip(counts, firsts):
        d = deltas[p:p + c - 1].astype(np.int64); p += c - 1
        out.append(np.vstack([f, f + np.cumsum(d, axis=0)]) / 10.0)
    return out


def pack_buildings(blds):
    """blds: list of {'rings': [outer, hole, ...] as (n, 2) arrays in metres, 'h': metres}."""
    rings_per, heights, counts, firsts, deltas = [], [], [], [], []
    for b in blds:
        Qs = [_quantise(P, True) for P in b['rings']]
        Qs = [Q for Q in Qs if len(Q) >= 3]
        if not Qs:
            continue
        rings_per.append(len(Qs))
        heights.append(min(255, max(1, round(b['h'] * 2))))
        for Q in Qs:
            counts.append(len(Q)); firsts.append(Q[0]); deltas.append(np.diff(Q, axis=0))
    deltas = np.vstack(deltas).astype('<i2')
    return (b'MUB1' + struct.pack('<III', len(rings_per), len(counts), len(deltas))
            + _pad4(np.array(rings_per, 'u1').tobytes()) + _pad4(np.array(heights, 'u1').tobytes())
            + _pad4(np.array(counts, '<u2').tobytes()) + np.array(firsts, '<i4').tobytes() + deltas.tobytes())
