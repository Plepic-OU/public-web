// Decoders for the packed layers in mu/water/data/. Layouts: scripts/mu-water/common.py.
// Coordinates come back in metres on the local grid (x east, z south).

export function decodeLines(buf) {
  const dv = new DataView(buf);
  const n = dv.getUint32(4, true), nd = dv.getUint32(8, true);
  const counts = new Uint32Array(buf, 12, n);
  const firsts = new Int32Array(buf, 12 + 4 * n, 2 * n);
  const deltas = new Int16Array(buf.slice(12 + 12 * n, 12 + 12 * n + 4 * nd));
  const out = new Array(n);
  let p = 0;
  for (let i = 0; i < n; i++) {
    const c = counts[i], L = new Float32Array(2 * c);
    let x = firsts[2 * i], z = firsts[2 * i + 1];
    L[0] = x / 10; L[1] = z / 10;
    for (let j = 1; j < c; j++) {
      x += deltas[p++]; z += deltas[p++];
      L[2 * j] = x / 10; L[2 * j + 1] = z / 10;
    }
    out[i] = L;
  }
  return out;
}

const pad4 = (n) => (n + 3) & ~3;

// Returns flat typed arrays; ring r of building b is xz[ringStart[r] * 2 .. ringStart[r + 1] * 2).
export function decodeBuildings(buf) {
  const dv = new DataView(buf);
  const nB = dv.getUint32(4, true), nR = dv.getUint32(8, true), nD = dv.getUint32(12, true);
  let o = 16;
  const ringsPer = new Uint8Array(buf, o, nB); o += pad4(nB);
  const height = new Uint8Array(buf, o, nB); o += pad4(nB);
  const counts = new Uint16Array(buf, o, nR); o += pad4(2 * nR);
  const firsts = new Int32Array(buf, o, 2 * nR); o += 8 * nR;
  const deltas = new Int16Array(buf, o, 2 * nD);
  const ringStart = new Uint32Array(nR + 1);
  for (let r = 0; r < nR; r++) ringStart[r + 1] = ringStart[r] + counts[r];
  const xz = new Float32Array(2 * ringStart[nR]);
  let p = 0, q = 0;
  for (let r = 0; r < nR; r++) {
    let x = firsts[2 * r], z = firsts[2 * r + 1];
    xz[q++] = x / 10; xz[q++] = z / 10;
    for (let j = 1; j < counts[r]; j++) {
      x += deltas[p++]; z += deltas[p++];
      xz[q++] = x / 10; xz[q++] = z / 10;
    }
  }
  return { nB, nR, ringsPer, height, ringStart, xz };
}

// Browsers decode PNG to 8 bits per channel, so the 16-bit heightmap is decoded here.
export async function decodePng16(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const idat = [];
  let p = 8, w = 0, h = 0;
  while (p < bytes.length) {
    const len = dv.getUint32(p);
    const type = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]);
    if (type === 'IHDR') { w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); }
    if (type === 'IDAT') idat.push(bytes.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const raw = new Uint8Array(await new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const stride = w * 2, cur = new Uint8Array(stride), data = new Uint16Array(w * h);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const a = x >= 2 ? cur[x - 2] : 0, b = prev[x], c = x >= 2 ? prev[x - 2] : 0;
      let v = raw[src + x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
      cur[x] = v;
    }
    for (let x = 0; x < w; x++) data[y * w + x] = cur[2 * x] << 8 | cur[2 * x + 1];
    prev.set(cur);
  }
  return { w, h, data };
}
