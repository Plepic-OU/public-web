// Smoke test of the packed /mu/water layers: decodes every .bin and the 16-bit PNGs with mu/water/decode.js
// and checks them against the counts block of meta.json. Run: node scripts/mu-water/smoke.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dataDir = path.join(root, 'mu', 'water', 'data');
const decodePath = path.join(root, 'mu', 'water', 'decode.js');
// package.json is "type": "commonjs", so decode.js only loads as an ES module through a data: URL.
const { decodeLines, decodeBuildings, decodePng16 } = await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(decodePath, 'utf8')));
const meta = JSON.parse(fs.readFileSync(path.join(dataDir, 'meta.json'), 'utf8'));
const C = meta.counts;

let failures = 0;
const check = (ok, msg) => {
  console.log((ok ? 'ok    ' : 'FAIL  ') + msg);
  if (!ok) failures++;
};
// Node pools small files into one shared ArrayBuffer, so slice out this file's bytes.
const read = (f) => {
  const b = fs.readFileSync(path.join(dataDir, f));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const magic = (buf) => String.fromCharCode(...new Uint8Array(buf, 0, 4));
const pad4 = (n) => (n + 3) & ~3;
// decode.js returns float32 coordinates, about 1 mm off at 20 km, so near-equal areas may swap by this much.
const after = (prev, a) => a <= prev + 0.25 + prev * 1e-5;
const ringArea = (xz, a, b) => {
  let s = 0;
  for (let i = a; i < b; i++) {
    const j = i + 1 < b ? i + 1 : a;
    s += xz[2 * i] * xz[2 * j + 1] - xz[2 * j] * xz[2 * i + 1];
  }
  return s / 2;
};

for (const layer of ['coast', 'roads_main', 'roads_sec', 'rivers', 'reef']) {
  const buf = read(layer + '.bin');
  const dv = new DataView(buf);
  const n = dv.getUint32(4, true), nd = dv.getUint32(8, true);
  const lines = decodeLines(buf);
  const verts = lines.reduce((s, L) => s + L.length / 2, 0);
  const want = C[layer];
  check(magic(buf) === 'MUL1' && buf.byteLength === 12 + 12 * n + 4 * nd, `${layer}.bin: MUL1, ${buf.byteLength} bytes = header-implied length`);
  check(lines.length === want.lines, `${layer}.bin: ${lines.length} lines, meta ${want.lines}`);
  check(verts === want.vertices, `${layer}.bin: ${verts} vertices, meta ${want.vertices}`);
  check(nd === verts - n && nd === want.vertices - want.lines, `${layer}.bin: ${nd} delta pairs = vertices - lines`);
  check(lines.every((L) => L.length >= 4 && L.every(Number.isFinite)), `${layer}.bin: every line has 2 or more finite vertices`);
  if (layer === 'coast') {
    const areas = lines.map((L) => ringArea(L, 0, L.length / 2));
    check(areas.every((a, i) => a > 0 && (i === 0 || after(areas[i - 1], a))),`coast.bin: ${areas.length} rings positive and sorted by area, largest ${(areas[0] / 1e6).toFixed(1)} km2`);
    const walls = areas.filter((a) => a >= 0.5e6).length;
    check(walls === meta.n_walls && areas.slice(0, walls).every((a) => a >= 0.5e6), `coast.bin: the ${walls} leading rings are 0.5 km2 or larger, meta n_walls ${meta.n_walls}`);
  }
}

{
  const buf = read('bld.bin');
  const dv = new DataView(buf);
  const nD = dv.getUint32(12, true);
  const B = decodeBuildings(buf);
  const verts = B.ringStart[B.nR];
  check(magic(buf) === 'MUB1' && buf.byteLength === 16 + 2 * pad4(B.nB) + pad4(2 * B.nR) + 8 * B.nR + 4 * nD, `bld.bin: MUB1, ${buf.byteLength} bytes = header-implied length`);
  check(B.nB === C.buildings, `bld.bin: ${B.nB} buildings, meta ${C.buildings}`);
  check(B.nR === C.building_rings && B.ringsPer.reduce((s, v) => s + v, 0) === B.nR, `bld.bin: ${B.nR} rings = sum of rings per building, meta ${C.building_rings}`);
  check(verts === C.building_vertices, `bld.bin: ${verts} vertices, meta ${C.building_vertices}`);
  check(nD === verts - B.nR, `bld.bin: ${nD} delta pairs = vertices - rings`);
  let short = 0, badWinding = 0, outOfOrder = 0, prevArea = Infinity, minH = 255;
  const area = new Float64Array(B.nB), cx = new Float64Array(B.nB), cz = new Float64Array(B.nB);
  for (let b = 0, r = 0; b < B.nB; b++) {
    minH = Math.min(minH, B.height[b]);
    for (let k = 0; k < B.ringsPer[b]; k++, r++) {
      const s = B.ringStart[r], e = B.ringStart[r + 1];
      if (e - s < 3) short++;
      const a = ringArea(B.xz, s, e);
      if (k === 0 ? a <= 0 : a >= 0) badWinding++;
      area[b] += a;
      if (k === 0) {
        let sx = 0, sz = 0;
        for (let i = s; i < e; i++) { sx += B.xz[2 * i]; sz += B.xz[2 * i + 1]; }
        cx[b] = sx / (e - s); cz[b] = sz / (e - s);
      }
    }
    if (!after(prevArea, area[b])) outOfOrder++;
    prevArea = area[b];
  }
  check(short === 0, `bld.bin: every ring has 3 or more vertices (${short} short)`);
  check(badWinding === 0, `bld.bin: outer rings positive, holes negative (${badWinding} wrong)`);
  check(outOfOrder === 0, `bld.bin: sorted by footprint area, largest first (${outOfOrder} out of order), largest ${area[0].toFixed(0)} m2`);
  check(minH >= 1, `bld.bin: every height 0.5 m or more`);

  const s = new Uint8Array(read('bld-s.bin'));
  const sv = new DataView(s.buffer);
  check(s.length === 7 * B.nB, `bld-s.bin: ${s.length / 7} rectangles = bld.bin buildings`);
  let off = 0;
  for (let b = 0; b < B.nB; b++) {
    const x = sv.getUint16(7 * b, true) / 65535 * meta.W - meta.W / 2, z = sv.getUint16(7 * b + 2, true) / 65535 * meta.H - meta.H / 2;
    const L = s[7 * b + 4] / 2, Wd = s[7 * b + 5] / 2, a = s[7 * b + 6] / 255 * Math.PI;
    const du = (cx[b] - x) * Math.cos(a) + (cz[b] - z) * Math.sin(a), dv2 = -(cx[b] - x) * Math.sin(a) + (cz[b] - z) * Math.cos(a);
    if ((Math.abs(du) > L / 2 + 1.5 && s[7 * b + 4] < 255) || (Math.abs(dv2) > Wd / 2 + 1.5 && s[7 * b + 5] < 255)) off++;
  }
  check(off === 0, `bld-s.bin: each rectangle holds the vertex centre of the bld.bin footprint at the same index (${off} off)`);
}

for (const [f, w, h, max] of [['hm.png', meta.hmw, meta.hmh, 9000], ['hm-s.png', meta.hmw / 2, meta.hmh / 2, 9000], ['dist.png', meta.hmw, meta.hmh, 6000]]) {
  const img = await decodePng16(new Uint8Array(read(f)));
  let top = 0, nonzero = 0;
  for (const v of img.data) { top = Math.max(top, v); nonzero += v > 0; }
  check(img.w === w && img.h === h && top > 0 && top <= max, `${f}: ${img.w} x ${img.h}, max ${top}, ${nonzero} non-zero cells`);
}

console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
