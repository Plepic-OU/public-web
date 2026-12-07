// The 3D relief model of Mauritius for /mu/water/. One clock drives everything:
// camera, reveals and water are functions of simulated time, advanced in fixed steps.
import * as THREE from 'three';
import { decodeLines, decodeBuildings, decodePng16 } from './decode.js';

const stage = document.getElementById('mw-stage');
const canvas = stage.querySelector('.mw-canvas');
const zoneRows = [...document.querySelectorAll('#mw-zones tr[data-zone]')];
const ZONES = zoneRows.map((tr) => ({
  id: tr.dataset.zone, name: tr.dataset.name, row: tr, btn: tr.querySelector('.mw-zone-btn'),
  loss: +tr.dataset.loss / 100, production: +tr.dataset.production,
}));
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const PHONE = matchMedia('(max-width: 1100px)').matches;

let selected = -1;
let onSelect = () => {};
function select(i) {
  selected = i;
  ZONES.forEach((z, k) => { z.row.classList.toggle('is-selected', k === i); z.btn.setAttribute('aria-pressed', k === i); });
  onSelect(i);
}
ZONES.forEach((z, i) => z.btn.addEventListener('click', () => {
  select(selected === i ? -1 : i);
  stage.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'nearest' });
}));

const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
if (gl && !(navigator.connection && navigator.connection.saveData)) boot();
else {
  stage.classList.add('is-static');
  for (const el of stage.querySelectorAll('.mw-still [data-rest]')) el[el.tagName === 'IMG' ? 'src' : 'srcset'] = el.dataset.rest;
}

async function boot() {
  // ---------------------------------------------------------------- data
  const INLINE = window.__MW_DATA;
  const BASE = INLINE ? null : new URL('./data/', import.meta.url);
  async function bytes(name) {
    if (INLINE) return Uint8Array.from(atob(INLINE[name]), (c) => c.charCodeAt(0));
    return new Uint8Array(await (await fetch(new URL(name, BASE))).arrayBuffer());
  }
  const json = async (name) => JSON.parse(new TextDecoder().decode(await bytes(name)));
  const lines = async (name) => decodeLines((await bytes(name)).buffer);
  async function image(name, type) {
    const bmp = await createImageBitmap(new Blob([await bytes(name)], { type }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const t = new THREE.Texture(bmp);
    t.flipY = false; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    return t;
  }

  // ---------------------------------------------------------------- tokens
  const css = getComputedStyle(document.documentElement);
  const cx = document.createElement('canvas').getContext('2d');
  function token(name, el) {
    cx.fillStyle = (el ? getComputedStyle(el) : css).getPropertyValue(name).trim();
    const n = parseInt(cx.fillStyle.slice(1), 16);
    return new THREE.Vector3((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255);
  }
  const COL = {
    bg: token('--bg', stage), bgAlt: token('--bg-alt'), surface: token('--surface', stage), border: token('--border', stage), ink: token('--text'),
    vivid: token('--mw-water-light', stage), brand: token('--mw-water', stage), dark: token('--mw-water-deep', stage), accent: token('--accent', stage),
    sand: token('--mw-sand', stage), low: token('--mw-low', stage), mid: token('--mw-mid', stage), high: token('--mw-high', stage), sea: token('--mw-sea', stage),
  };

  // ---------------------------------------------------------------- renderer
  // Shaders work in display space on the token values, so the ground equals --bg exactly.
  THREE.ColorManagement.enabled = false;
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(new THREE.Color(COL.bg.x, COL.bg.y, COL.bg.z), 1);
  let DPR = Math.min(devicePixelRatio, PHONE ? 1.5 : 2);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, 2, 0.3, 500);
  // The stills are rendered at these aspect ratios; the camera fits like object-fit: contain.
  const STILL_ASPECT = PHONE ? 0.75 : 1.2;
  const FOV0 = PHONE ? 36 : 34;

  const M = await json('meta.json');
  const EX = M.exag, W = M.W / 1000, H = M.H / 1000;
  const yOf = (m) => m * EX / 1000;
  const PLINTH = 0.2;
  const LIFT = yOf(30);

  // ---------------------------------------------------------------- heights
  const hm = await decodePng16(await bytes(PHONE ? 'hm-s.png' : 'hm.png'));
  const HW = hm.w, HH = hm.h, cell = W / HW;
  const hgt = new Float32Array(HW * HH), land = new Uint8Array(HW * HH), drop = new Uint8Array(HW * HH);
  for (let i = 0; i < HW * HH; i++) { const v = hm.data[i]; land[i] = v > 0 ? 1 : 0; hgt[i] = v > 0 ? (v - 1) / 10 : 0; }
  { // islets under 0.5 km2 sit on the paper ground instead of standing on a plinth
    const seen = new Uint8Array(HW * HH), stack = new Int32Array(HW * HH), limit = 0.5 / (cell * cell);
    for (let s = 0; s < HW * HH; s++) {
      if (!land[s] || seen[s]) continue;
      let n = 0, top = 0; stack[top++] = s; seen[s] = 1;
      const members = [];
      while (top) {
        const i = stack[--top]; n++; if (n <= limit) members.push(i);
        const c = i % HW;
        for (const j of [i - HW, i + HW, c > 0 ? i - 1 : -1, c < HW - 1 ? i + 1 : -1]) {
          if (j >= 0 && j < HW * HH && land[j] && !seen[j]) { seen[j] = 1; stack[top++] = j; }
        }
      }
      if (n <= limit) for (const i of members) drop[i] = 1;
    }
  }
  function hAt(x, z) {
    let c = (x + W / 2) / cell - 0.5, r = (z + H / 2) / cell - 0.5;
    c = Math.max(0, Math.min(HW - 1.001, c)); r = Math.max(0, Math.min(HH - 1.001, r));
    const c0 = c | 0, r0 = r | 0, fc = c - c0, fr = r - r0, i = r0 * HW + c0;
    return (hgt[i] * (1 - fc) + hgt[i + 1] * fc) * (1 - fr) + (hgt[i + HW] * (1 - fc) + hgt[i + HW + 1] * fc) * fr;
  }
  function cellAt(x, z) {
    const c = Math.max(0, Math.min(HW - 1, Math.floor((x + W / 2) / cell))), r = Math.max(0, Math.min(HH - 1, Math.floor((z + H / 2) / cell)));
    return r * HW + c;
  }
  const groundY = (x, z) => yOf(hAt(x, z)) - (drop[cellAt(x, z)] ? PLINTH : 0);

  const hData = new Float32Array(HW * HH * 2);
  for (let i = 0; i < HW * HH; i++) { hData[2 * i] = hgt[i]; hData[2 * i + 1] = drop[i]; }
  const hTex = new THREE.DataTexture(hData, HW, HH, THREE.RGFormat, THREE.FloatType);
  hTex.needsUpdate = true;

  const [sTex, distPng, coast] = await Promise.all([image('shade.webp', 'image/webp'), bytes('dist.png').then(decodePng16), lines('coast.bin')]);
  sTex.generateMipmaps = true; sTex.minFilter = THREE.LinearMipmapLinearFilter; sTex.anisotropy = 8;
  const dHalf = new Uint16Array(distPng.w * distPng.h);
  for (let i = 0; i < dHalf.length; i++) dHalf[i] = THREE.DataUtils.toHalfFloat(distPng.data[i] / 1000);
  const dTex = new THREE.DataTexture(dHalf, distPng.w, distPng.h, THREE.RedFormat, THREE.HalfFloatType);
  dTex.minFilter = dTex.magFilter = THREE.LinearFilter; dTex.needsUpdate = true;

  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); blank.needsUpdate = true;
  const sunAlt = M.sun_alt * Math.PI / 180;
  const SUN = new THREE.Vector3(-Math.cos(sunAlt) * Math.SQRT1_2, Math.sin(sunAlt), -Math.cos(sunAlt) * Math.SQRT1_2);
  const v3 = (v) => new THREE.Vector3(v.x, v.y, v.z);
  const U = {
    uSun: { value: SUN }, uNorth: { value: new THREE.Vector3(0, 0.62, -0.78).normalize() },
    uShade: { value: sTex }, uH: { value: hTex }, uDist: { value: dTex }, uLC: { value: blank }, uLCA: { value: blank }, uBD: { value: blank },
    uZA: { value: blank }, uZB: { value: blank },
    uExt: { value: new THREE.Vector2(W, H) }, uEx: { value: EX }, uPlinth: { value: PLINTH }, uTime: { value: 0 }, uSim: { value: 0 },
    uDpr: { value: 1 }, uCamDist: { value: 60 }, uHaze: { value: 0.55 }, uLight: { value: 1 }, uView: { value: new THREE.Vector2(1, 1) },
    uLCOn: { value: 0 }, uBldOn: { value: 0 }, uDunes: { value: 1 },
    uSelA: { value: new THREE.Vector3() }, uSelB: { value: new THREE.Vector3() }, uSelAmt: { value: 0 },
    uTownA: { value: new THREE.Vector3() }, uTownB: { value: new THREE.Vector3() },
    uRes: { value: M.res.map(() => new THREE.Vector4()) }, uResOn: { value: M.res.map(() => 0) },
    cBg: { value: v3(COL.bg) }, cBgAlt: { value: v3(COL.bgAlt) }, cSurf: { value: v3(COL.surface) }, cBorder: { value: v3(COL.border) }, cInk: { value: v3(COL.ink) },
    cVivid: { value: v3(COL.vivid) }, cBrand: { value: v3(COL.brand) }, cDark: { value: v3(COL.dark) }, cAccent: { value: v3(COL.accent) },
    cSand: { value: v3(COL.sand) }, cLow: { value: v3(COL.low) }, cMid: { value: v3(COL.mid) }, cHigh: { value: v3(COL.high) }, cSea: { value: v3(COL.sea) },
  };
  const HAZE = 'float hz = smoothstep(uCamDist*0.9, uCamDist*2.2, length(vW - cameraPosition)) * uHaze; col = mix(col, cBg, hz);';

  // ---------------------------------------------------------------- terrain
  let terrain, terrainIndexFull, terrainIndexHalf;
  {
    const pos = new Float32Array(HW * HH * 3), uv = new Float32Array(HW * HH * 2);
    for (let r = 0; r < HH; r++) for (let c = 0; c < HW; c++) {
      const i = r * HW + c;
      pos[3 * i] = (c + 0.5) * cell - W / 2; pos[3 * i + 2] = (r + 0.5) * cell - H / 2;
      uv[2 * i] = (c + 0.5) / HW; uv[2 * i + 1] = (r + 0.5) / HH;
    }
    const index = (S) => {
      const idx = new Uint32Array(Math.ceil(HW / S) * Math.ceil(HH / S) * 6); let k = 0;
      for (let r = 0; r + S < HH; r += S) for (let c = 0; c + S < HW; c += S) {
        const i = r * HW + c, a = i + S, b = i + S * HW, d = b + S;
        if (!(land[i] | land[a] | land[b] | land[d])) continue;
        idx[k++] = i; idx[k++] = b; idx[k++] = a; idx[k++] = a; idx[k++] = b; idx[k++] = d;
      }
      return new THREE.BufferAttribute(idx.slice(0, k), 1);
    };
    terrainIndexFull = index(1); terrainIndexHalf = index(2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(terrainIndexFull);
    const mat = new THREE.ShaderMaterial({
      uniforms: U,
      vertexShader: `uniform sampler2D uH; uniform float uEx, uPlinth; varying vec3 vW; varying float vh; varying vec2 vUv;
        void main(){ vec2 hd = texture2D(uH, uv).rg; vh = hd.r; vUv = uv; vec3 p = position; p.y = hd.r*uEx/1000.0 - hd.g*uPlinth;
          vW = p; gl_Position = projectionMatrix*viewMatrix*vec4(p,1.0); }`,
      fragmentShader: `uniform sampler2D uShade, uLC, uLCA, uBD, uZA, uZB;
        uniform vec3 uSun, uNorth, cBg, cBgAlt, cSurf, cBorder, cInk, cSand, cLow, cMid, cHigh, uSelA, uSelB, uTownA, uTownB;
        uniform float uCamDist, uHaze, uLight, uLCOn, uSelAmt; uniform vec4 uRes[7]; uniform float uResOn[7];
        varying vec3 vW; varying float vh; varying vec2 vUv;
        float iso(float v, float w){ float f = abs(fract(v-0.5)-0.5)/max(fwidth(v),1e-5); return 1.0-smoothstep(w-0.5, w+0.5, f); }
        void main(){
          vec4 s = texture2D(uShade, vUv); if (s.a < 0.5) discard;
          vec3 n = vec3(s.r*2.0-1.0, 0.0, s.g*2.0-1.0); n.y = sqrt(max(0.0, 1.0-n.x*n.x-n.z*n.z));
          float lamS = max(dot(n, uSun), 0.0), lamN = max(dot(n, uNorth), 0.0);
          float L = clamp(0.30 + 1.05*lamS*s.b + 0.40*lamN*mix(0.55, 1.0, s.b), 0.40, 1.08) * uLight;
          float h = max(vh, 0.0);
          vec3 col = mix(cSand, cLow, smoothstep(4.0, 45.0, h));
          col = mix(col, cMid, smoothstep(140.0, 360.0, h));
          col = mix(col, cHigh, smoothstep(430.0, 720.0, h));
          vec3 lc = texture2D(uLC, vUv).rgb * uLCOn; vec3 bd = texture2D(uBD, vUv).rgb * uLCOn;
          vec3 za = texture2D(uZA, vUv).rgb, zb = texture2D(uZB, vUv).rgb;
          col = mix(col, cSurf, lc.b*0.45);
          float pw = length(fwidth(vW.xz));
          float farT = smoothstep(0.010, 0.035, pw);
          float lit = clamp(dot(za, uTownA) + dot(zb, uTownB), 0.0, 1.0);
          L *= 1.0 - 0.30*bd.r*(1.0 - farT);
          L *= 1.0 - 0.26*bd.g*farT*(1.0 - lit);
          col = mix(col, cSurf, 0.5*bd.g*farT*lit);
          float q = L*4.0; float Lq = mix(L, (floor(q) + smoothstep(0.38, 0.62, fract(q)))/4.0, 0.7);
          col = mix(col*vec3(0.60, 0.47, 0.50), col*1.06, smoothstep(0.40, 1.02, Lq));
          col /= max(1.0, max(col.r, max(col.g, col.b)));
          vec2 sp = vW.xz / 0.028; vec2 sid = floor(sp); vec2 sj = fract(sin(vec2(dot(sid, vec2(127.1, 311.7)), dot(sid, vec2(269.5, 183.3))))*43758.5453);
          float saa = fwidth(sp.x);
          float st = (1.0 - smoothstep(0.16 - saa, 0.16 + saa, length(fract(sp) - 0.5 - (sj - 0.5)*0.5))) * step(0.35, sj.x);
          float ang = texture2D(uLCA, vUv).r*3.14159265; float ht = dot(vW.xz, vec2(-sin(ang), cos(ang))) / 0.038; float haa = fwidth(ht);
          float hl = 1.0 - smoothstep(0.0, haa*1.1, abs(fract(ht + 0.5) - 0.5));
          float sNear = 1.0 - smoothstep(0.10, 0.28, saa), hNear = 1.0 - smoothstep(0.12, 0.32, haa);
          float eng = max(st * lc.r * 0.42 * sNear, hl * smoothstep(0.35, 0.8, lc.g) * 0.2 * hNear) + lc.r*0.085*(1.0 - sNear) + lc.g*0.03*(1.0 - hNear);
          col = mix(col, cInk, eng);
          float far = fwidth(vh/50.0);
          float c50 = iso(vh/50.0, 0.6) * (1.0 - smoothstep(0.18, 0.42, far)) * (1.0 - smoothstep(30.0, 70.0, uCamDist));
          float c250 = iso(vh/250.0, 1.0) * (1.0 - smoothstep(0.12, 0.3, fwidth(vh/250.0)*2.0));
          col = mix(col, cInk, max(c50*0.22, c250*0.42) * step(0.5, vh));
          for (int i=0;i<7;i++){ vec4 r = uRes[i]; if (length(vW.xz - r.xy) < r.z) col = mix(col, cInk, (1.0 - smoothstep(0.4, 1.4, abs(vh - r.w)/max(fwidth(vh),1e-4)))*0.4*uResOn[i]); }
          float inSel = clamp(dot(za, uSelA) + dot(zb, uSelB), 0.0, 1.0);
          col = mix(col, cBg, 0.34*uSelAmt*(1.0 - inSel));
          ${HAZE}
          gl_FragColor = vec4(col, 1.0); }`,
    });
    terrain = new THREE.Mesh(g, mat); terrain.frustumCulled = false; scene.add(terrain);
  }

  // ---------------------------------------------------------------- lines
  // Screen-space quads, so a hairline stays one CSS pixel wide at every zoom and pixel ratio.
  const quad = new THREE.BufferGeometry();
  quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3));
  quad.setIndex([0, 1, 2, 2, 1, 3]);
  function fatLines(seg, { color, opacity, width, fade, extra = '', vextra = '', decl = '', uniforms = {}, order = 2 }) {
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index; g.setAttribute('position', quad.attributes.position);
    g.setAttribute('aA', new THREE.InstancedBufferAttribute(seg.a, 3)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(seg.b, 3));
    g.setAttribute('aD', new THREE.InstancedBufferAttribute(seg.d, 2));
    if (seg.e) g.setAttribute('aE', new THREE.InstancedBufferAttribute(seg.e, 4));
    if (seg.f) g.setAttribute('aF', new THREE.InstancedBufferAttribute(seg.f, 2));
    g.instanceCount = seg.d.length / 2;
    const mat = new THREE.ShaderMaterial({
      uniforms: Object.assign({ uC: { value: v3(color) }, uO: { value: opacity }, uW: { value: width }, uFade: { value: new THREE.Vector2(...(fade || [1e8, 1e9])) } }, uniforms, U),
      transparent: true, depthWrite: false,
      vertexShader: `attribute vec3 aA, aB; attribute vec2 aD; attribute vec4 aE; attribute vec2 aF; uniform vec2 uView; uniform float uW;
        varying float vd, vSide, vHalf; varying vec3 vW; varying vec4 vE; varying vec2 vF; ${vextra.split('//MAIN')[0]}
        void main(){ vec4 a = projectionMatrix*viewMatrix*vec4(aA,1.0), b = projectionMatrix*viewMatrix*vec4(aB,1.0);
          vec2 dir = (b.xy/b.w - a.xy/a.w)*uView; dir = dir/max(length(dir),1e-6); vec2 nrm = vec2(-dir.y, dir.x);
          float wpx = uW; vE = aE; vF = aF; ${vextra.split('//MAIN')[1] || ''}
          vec4 p = mix(a, b, position.x); vHalf = wpx*0.5; vSide = position.y*(vHalf + 1.0);
          p.xy += nrm*vSide/uView*2.0*p.w; p.z -= 0.00012*p.w;
          vd = mix(aD.x, aD.y, position.x); vW = mix(aA, aB, position.x); gl_Position = p; }`,
      fragmentShader: `uniform vec3 uC, cBg, cBrand, cDark, cInk, cSurf; uniform float uO, uCamDist, uHaze, uSim, uTime; uniform vec2 uFade;
        varying float vd, vSide, vHalf; varying vec3 vW; varying vec4 vE; varying vec2 vF; ${decl}
        void main(){ float a = uO * (1.0 - smoothstep(uFade.x, uFade.y, uCamDist)) * (1.0 - smoothstep(vHalf - 0.5, vHalf + 0.5, abs(vSide)));
          vec3 col = uC; ${extra} ${HAZE} gl_FragColor = vec4(col, a); }`,
    });
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = order; scene.add(mesh);
    return mesh;
  }
  // lines: Float32Array xz in metres. Returns per-segment endpoints draped on the terrain.
  function drape(list, { lift = 0, fixedY, maxSeg = 0.06, per }) {
    const A = [], B = [], D = [], E = [], F = [];
    list.forEach((L, li) => {
      let acc = 0, px = L[0] / 1000, pz = L[1] / 1000, py = fixedY ?? groundY(px, pz) + lift;
      const total = per ? per(li).len : 0;
      for (let i = 1; i < L.length / 2; i++) {
        const x1 = L[2 * i] / 1000, z1 = L[2 * i + 1] / 1000, len = Math.hypot(x1 - px, z1 - pz), k = Math.max(1, Math.ceil(len / maxSeg));
        const x0 = px, z0 = pz;
        for (let j = 1; j <= k; j++) {
          const x = x0 + (x1 - x0) * j / k, z = z0 + (z1 - z0) * j / k, y = fixedY ?? groundY(x, z) + lift;
          A.push(px, py, pz); B.push(x, y, z); D.push(acc, acc + len / k);
          if (per) { const q = per(li); E.push(q.t(acc / total), q.t((acc + len / k) / total), q.zone, q.invT); F.push(total, q.index); }
          acc += len / k; px = x; py = y; pz = z;
        }
      }
    });
    return { a: new Float32Array(A), b: new Float32Array(B), d: new Float32Array(D), e: per && new Float32Array(E), f: per && new Float32Array(F) };
  }

  // ---------------------------------------------------------------- coast, plinth, sea
  {
    const P = [], N = [];
    for (const L of coast.slice(0, M.n_walls)) {
      const n = L.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, x0 = L[2 * i] / 1000, z0 = L[2 * i + 1] / 1000, x1 = L[2 * j] / 1000, z1 = L[2 * j + 1] / 1000;
        const t0 = yOf(hAt(x0, z0)) + 0.004, t1 = yOf(hAt(x1, z1)) + 0.004, nx = z1 - z0, nz = -(x1 - x0), l = Math.hypot(nx, nz) || 1;
        P.push(x0, t0, z0, x0, -PLINTH, z0, x1, -PLINTH, z1, x0, t0, z0, x1, -PLINTH, z1, x1, t1, z1);
        for (let q = 0; q < 6; q++) N.push(nx / l, 0, nz / l);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    scene.add(new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: U, side: THREE.DoubleSide,
      vertexShader: 'varying vec3 vW; varying vec3 vN; void main(){ vN = normal; vW = position; gl_Position = projectionMatrix*viewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform vec3 uSun, cBg, cSand, cHigh; uniform float uCamDist, uHaze; varying vec3 vW; varying vec3 vN;
        void main(){ vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n; float lam = max(dot(normalize(vec3(n.x,0.0,n.z)), normalize(vec3(uSun.x,0.0,uSun.z))), 0.0);
          vec3 col = mix(cHigh*0.78, cSand, lam); ${HAZE} gl_FragColor = vec4(col,1.0); }`,
    })));
    const ground = new THREE.PlaneGeometry(900, 900); ground.rotateX(-Math.PI / 2); ground.translate(0, -PLINTH, 0);
    const sea = new THREE.Mesh(ground, new THREE.ShaderMaterial({
      uniforms: U,
      vertexShader: 'varying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix*viewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform sampler2D uDist; uniform vec2 uExt; uniform vec3 cBg, cInk, cSea, cHigh; uniform float uTime, uDunes; varying vec3 vW;
        float dAt(vec2 p){ vec2 uv = (p + uExt*0.5)/uExt; if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 6.0; return texture2D(uDist, uv).r; }
        float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
        // One dune train: a long windward slope and a short slip face. Returns light in x, crest line in y.
        vec2 dunes(vec2 p, float k, float warp){ vec2 w = vec2(0.82, 0.57); float u = dot(p, w), v = dot(p, vec2(-w.y, w.x));
          float ph = u*k + warp*(vn(p*0.05) + 0.45*vn(p*0.13 + 9.1)) + 1.6*vn(vec2(v*0.16, u*0.05));
          float aa = fwidth(ph), s = fract(ph), keep = 1.0 - smoothstep(0.18, 0.5, aa);
          float lee = smoothstep(0.70 - aa, 0.70 + aa, s) * (1.0 - smoothstep(0.93, 1.0, s));
          float crest = 1.0 - smoothstep(0.0, aa*1.2 + 0.02, abs(s - 0.69));
          return vec2(mix(0.7*s*s, -1.0, lee), crest) * keep; }
        void main(){ float d = dAt(vW.xz); vec2 suv = (vW.xz + uExt*0.5)/uExt; vec2 em = min(suv, 1.0 - suv);
          float lag = (1.0 - smoothstep(0.0, 3.2, d)) * smoothstep(0.0, 0.05, min(em.x, em.y));
          // The dune sea is exactly the flat ground beyond 62 km, so the stills can key it out.
          float fall = (1.0 - smoothstep(38.0, 62.0, length(vW.xz))) * smoothstep(2.4, 5.2, d) * uDunes;
          vec3 sand = cBg;
          if (fall > 0.0) {
            float field = smoothstep(0.30, 0.62, vn(vW.xz*0.045 + 3.7));
            vec2 big = dunes(vW.xz, 1.55, 7.0), small = dunes(vW.xz + 13.0, 7.5, 4.0);
            float lightD = big.x*mix(0.25, 1.0, field) + small.x*0.22*(1.0 - field*0.6);
            sand *= 1.0 + 0.15*lightD; sand = mix(sand, cHigh, 0.20*max(-lightD, 0.0));
            sand = mix(sand, vec3(1.0), 0.30*big.y*mix(0.25, 1.0, field));
            // sand carried by the wind, low over the ground
            vec2 w = vec2(0.82, 0.57); float u = dot(vW.xz, w), v = dot(vW.xz, vec2(-w.y, w.x));
            float drift = smoothstep(0.60, 0.92, vn(vec2(u*0.16 - uTime*0.45, v*1.7))) * smoothstep(0.35, 0.7, vn(vW.xz*0.03 + vec2(uTime*0.03, 0.0)));
            sand = mix(sand, vec3(1.0), 0.14*drift);
            // something large moves under the sand, now and then
            float cyc = fract(uTime/150.0), seen = smoothstep(0.50, 0.56, cyc) * (1.0 - smoothstep(0.92, 0.98, cyc));
            if (seen > 0.0) { vec2 q = vW.xz/vec2(37.0, 43.0); float th = atan(q.y, q.x), head = uTime*0.03;
              float back = mod(head - th, 6.2831853)*40.0, r = (length(q) - 1.0)*40.0 + 0.5*sin(back*0.9);
              float wd = 0.35 + back*0.05, f = abs(r)/wd, trail = exp(-back/7.0) * seen;
              float trough = 1.0 - smoothstep(0.0, 0.55, f), rim = smoothstep(0.45, 0.8, f) * (1.0 - smoothstep(0.8, 1.05, f));
              sand *= 1.0 - 0.16*trail*trough; sand = mix(sand, vec3(1.0), 0.20*trail*rim); }
          }
          vec3 col = mix(cBg, sand, fall);
          col = mix(col, cSea, lag*lag*0.8 * step(0.001, d));
          float sh = dAt(vW.xz - vec2(-0.28, -0.28)); col *= 1.0 - 0.06*(1.0 - smoothstep(0.0, 0.9, sh)) * step(0.001, d);
          float ink = 0.0; float fw = fwidth(d);
          for (int i=0;i<5;i++){ float r = 0.22 + float(i)*0.30 + float(i*i)*0.06; float f = abs(d - r)/max(fw,1e-4);
            ink = max(ink, (1.0 - smoothstep(0.3, 1.1, f)) * (0.36 - float(i)*0.06)); }
          ink *= 1.0 - smoothstep(0.05, 0.2, fw);
          col = mix(col, vec3(1.0), min(1.0, ink*2.2)*lag); gl_FragColor = vec4(col, 1.0); }`,
    }));
    sea.frustumCulled = false; sea.renderOrder = -1; scene.add(sea);
    const closed = coast.map((L) => { const R = new Float32Array(L.length + 2); R.set(L); R[L.length] = L[0]; R[L.length + 1] = L[1]; return R; });
    fatLines(drape(closed, { lift: 0.006 }), { color: COL.ink, opacity: 0.8, width: 1.1 });
    fatLines(drape(closed.slice(0, M.n_walls), { fixedY: -PLINTH + 0.002 }), { color: COL.ink, opacity: 0.5, width: 1 });
  }

  // ---------------------------------------------------------------- camera
  const cam = { tx: 0, ty: 0, tz: 0, az: 0, pol: 1, d: 60 };
  function placeCamera() {
    const sp = Math.sin(cam.pol);
    camera.position.set(cam.tx + cam.d * sp * Math.sin(cam.az), cam.ty + cam.d * Math.cos(cam.pol), cam.tz - cam.d * sp * Math.cos(cam.az));
    const floor = groundY(camera.position.x, camera.position.z) + 0.4;
    if (camera.position.y < floor) camera.position.y = floor;
    camera.lookAt(cam.tx, cam.ty, cam.tz);
    U.uCamDist.value = cam.d;
  }
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight, aspect = w / h;
    renderer.setPixelRatio(DPR); renderer.setSize(w, h, false);
    camera.aspect = aspect;
    const half = Math.tan(FOV0 * Math.PI / 360);
    camera.fov = 2 * Math.atan(aspect >= STILL_ASPECT ? half : half * STILL_ASPECT / aspect) * 180 / Math.PI;
    camera.updateProjectionMatrix();
    // Stroke and point sizes are written for a 16 px root font; the page scales that font with the window.
    const ui = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
    U.uView.value.set(w / ui, h / ui); U.uDpr.value = DPR * ui;
  }

  // ---------------------------------------------------------------- springs (critically damped, exact step)
  const springs = [];
  function spring(x, w = 3) { const s = { x, v: 0, target: x, w, x0: x }; springs.push(s); return s; }
  function stepSpring(s, dt) {
    const d = s.x - s.target, e = Math.exp(-s.w * dt), tmp = (s.v + s.w * d) * dt;
    s.x = s.target + (d + tmp) * e; s.v = (s.v - s.w * tmp) * e;
  }
  const S = {
    tx: spring(0, 2.6), ty: spring(0, 2.6), tz: spring(0, 2.6), az: spring(0, 2.6), pol: spring(1, 2.6), d: spring(60, 2.6),
    res: M.res.map(() => spring(0, 2.2)), col: ZONES.map(() => spring(0, 2.4)), town: ZONES.map(() => spring(0, 1.6)),
    lossEast: spring(0, 2.4), counter: spring(0, 1.5), selAmt: spring(0, 3), lcOn: spring(0, 3), bldOn: spring(0, 2.5),
    districts: spring(0, 1.1), routesOn: spring(0, 3),
  };

  // ---------------------------------------------------------------- reservoirs
  const resRows = Object.fromEntries([...document.querySelectorAll('#mw-reservoirs tr[data-res]')].map((tr) => [tr.dataset.res, tr.dataset]));
  const RES = M.res.map((r, i) => {
    const row = resRows[r.id], level = row.level ? +row.level : null, prev = row.prev ? +row.prev : null;
    const pts = r.ring.map((p) => new THREE.Vector2(p[0] / 1000, p[1] / 1000));
    const tris = THREE.ShapeUtils.triangulateShape(pts, []);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap((p) => [p.x, 0, p.y]), 3)); g.setIndex(tris.flat());
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: U, side: THREE.DoubleSide,
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
      fragmentShader: `uniform vec3 cBrand, cBg, uSun; uniform float uTime, uCamDist, uHaze; varying vec3 vW;
        void main(){ float s = sin((vW.x*0.8 + vW.z*0.6)*21.0 + uTime*0.9) * 0.5 + sin((vW.x*-0.5 + vW.z*0.86)*13.0 - uTime*0.6) * 0.5;
          vec3 v = normalize(cameraPosition - vW); vec3 hv = normalize(v + uSun); float spec = pow(max(hv.y,0.0), 60.0);
          vec3 col = cBrand * (1.0 + 0.03*s + 0.3*spec); ${HAZE} gl_FragColor = vec4(col, 1.0); }`,
    }));
    mesh.visible = level !== null; scene.add(mesh);
    const ringLine = new Float32Array([...r.ring.flat(), ...r.ring[0]]);
    fatLines(drape([ringLine], { fixedY: yOf(r.full) + 0.003 }), { color: COL.ink, opacity: 0.6, width: 1 });
    const radius = Math.max(...r.ring.map((p) => Math.hypot(p[0] - r.c[0], p[1] - r.c[1]))) / 1000 * 1.05;
    U.uRes.value[i].set(r.c[0] / 1000, r.c[1] / 1000, radius, prev === null ? -1e4 : r.full - r.bowl * (1 - prev / 100));
    return { ...r, row, level, prev, mesh, pts, yEmpty: yOf(r.full - r.bowl) - 0.002, yLevel: yOf(r.full - r.bowl * (1 - (level ?? 0) / 100)) };
  });

  // ---------------------------------------------------------------- labels
  const LBL = [];
  const lroot = stage.querySelector('.mw-labels');
  function addLabel(cls, html, x, z, prio, group, y) {
    const el = document.createElement('div'); el.className = 'mw-lb mw-lb-' + cls; el.innerHTML = '<span>' + html + '</span>'; lroot.appendChild(el);
    const L = { el, cls, group, p: new THREE.Vector3(x, y ?? groundY(x, z) + 0.01, z), prio, w: 80, h: 40, on: false, o: 0 };
    LBL.push(L); return L;
  }
  for (const l of M.labels) {
    const x = l.x / 1000, z = l.z / 1000;
    if (l.k === 'village') continue;
    if (l.t === 'place') addLabel(l.k, '<b>' + l.n + '</b>', x, z, l.k === 'city' ? 90 : l.k === 'town' ? 70 : 10, 'place').dupe = ZONES.some((zn) => zn.name === l.n);
  }
  RES.forEach((r, i) => {
    const level = r.level === null ? 'level not published' : r.level + '% on ' + r.row.date;
    const prev = r.prev === null ? '' : '<i class="mw-lb-prev">' + r.prev + '%, ' + r.row.prevDate + '</i>';
    r.label = addLabel('res', '<b>' + r.name + '</b><i>' + level + '</i>' + prev, r.c[0] / 1000, r.c[1] / 1000, 100, 'res' + i, yOf(r.full) + 0.01);
  });
  const show = { place: 0, zone: 0 };
  RES.forEach((r, i) => { show['res' + i] = 0; });
  const pv = new THREE.Vector3();
  function placeLabels() {
    const placed = []; let count = 0; const w = canvas.clientWidth, h = canvas.clientHeight;
    for (const L of LBL) {
      let ok = false, sx = 0, sy = 0;
      if (show[L.group] && !L.hide && !(L.dupe && show.zone) && count < 14) {
        pv.copy(L.p).project(camera); sx = (pv.x * 0.5 + 0.5) * w; sy = (-pv.y * 0.5 + 0.5) * h;
        if (pv.z < 1 && sx > 50 && sx < w - 50 && sy > 70 && sy < h - 56) {
          for (const o of L.cls === 'res' || L.cls === 'zone' ? [0, 26, 52] : [0]) {
            const box = [sx - L.w / 2, sy - L.h - 20 - o, sx + L.w / 2, sy - 20 - o];
            const hit = box[1] < 4 || box[0] < 4 || box[2] > w - 4 || placed.some((b) => (box[0] < b[2] + 6 && box[2] > b[0] - 6 && box[1] < b[3] + 4 && box[3] > b[1] - 4)
              || (b[4] > box[0] - 4 && b[4] < box[2] + 4 && b[5] > box[1] && b[1] < box[3])
              || (sx > b[0] - 4 && sx < b[2] + 4 && sy > b[1] && b[3] > box[1]));
            if (!hit) { box.push(sx, sy); placed.push(box); count++; ok = true; if (L.o !== o) { L.o = o; L.el.firstChild.style.setProperty('--lead', (20 + o) + 'px'); } break; }
          }
        }
      }
      if (ok) L.el.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px)';
      if (ok !== L.on) { L.on = ok; L.el.classList.toggle('is-on', ok); }
    }
  }
  function measureLabels() { for (const L of LBL) { const r = L.el.firstChild.getBoundingClientRect(); L.w = r.width; L.h = r.height - 20 - L.o; } }

  // ---------------------------------------------------------------- overlay
  const readout = stage.querySelector('.mw-readout'), readoutNum = stage.querySelector('.mw-readout-num');
  const dial = stage.querySelector('.mw-dial'), dialNote = stage.querySelector('.mw-dial-note'), dialBig = stage.querySelector('.mw-dial-big');
  const captionEl = stage.querySelector('.mw-caption');
  const pipes = document.getElementById('mw-pipes').dataset;
  const YEARS = pipes.years.split(','), YEAR_KM = pipes.km.split(',').map(Number), YEAR_LOSS = pipes.loss.split(',').map(Number);
  const INHOUSE_KM = +pipes.inhouseKm;
  const ISLAND_LOSS = +document.getElementById('mw-facts').dataset.loss;
  const dialItems = YEARS.map((y) => { const li = document.createElement('li'); li.textContent = y; dial.appendChild(li); return li; });
  let bare = false;
  const captions = [...stage.querySelectorAll('.mw-captions li')].map((li) => li.innerHTML);
  const ui = { counter: -1, year: -2, caption: -2, captionWant: -1, readout: false };
  function setText(el, key, value, text) { if (ui[key] !== value) { ui[key] = value; el.textContent = text; } }

  // ---------------------------------------------------------------- first frame
  const KEYS = [
    [0, -8, 11.5, 222, 62.5, 78], [7, -7.5, 10.5, 219, 61, 68], [12, -4, 10.5, 208, 52, 33], [17, -1, 5, 200, 51, 54], [24, -4, 9.5, 204, 57, 80],
    [30, -4, 9.5, 207, 58, 84], [42, -4, 10, 213, 58.5, 84], [52, -3, 9.5, 218, 58, 83], [58, 16.5, -2, 176, 54, 36], [64, 17, -2.5, 182, 56, 33], [68, -6, 10.5, 204, 56, 85], [70, -6, 10.5, 205, 56, 85],
  ];
  const TOUR_END = KEYS[KEYS.length - 1][0];
  function track(col, scale = 1) {
    const keys = KEYS.map((k) => [k[0], k[col] * scale]);
    return (t) => {
      const n = keys.length;
      if (t <= keys[0][0]) return keys[0][1];
      if (t >= keys[n - 1][0]) return keys[n - 1][1];
      let i = 0; while (keys[i + 1][0] < t) i++;
      const [t0, a] = keys[i], [t1, b] = keys[i + 1], hh = t1 - t0, s = (t - t0) / hh;
      const m0 = i > 0 ? (b - keys[i - 1][1]) / (t1 - keys[i - 1][0]) : 0, m1 = i < n - 2 ? (keys[i + 2][1] - a) / (keys[i + 2][0] - t0) : 0;
      const s2 = s * s, s3 = s2 * s;
      return (2 * s3 - 3 * s2 + 1) * a + (s3 - 2 * s2 + s) * hh * m0 + (-2 * s3 + 3 * s2) * b + (s3 - s2) * hh * m1;
    };
  }
  const RAD = Math.PI / 180;
  const path = { tx: track(1), tz: track(2), az: track(3, RAD), pol: track(4, RAD), d: track(5) };
  const REST = { tx: -6, tz: 10.5, az: 205 * RAD, pol: 56 * RAD, d: 85 };
  function snapCamera(pose) {
    for (const k of ['tx', 'tz', 'az', 'pol', 'd']) { S[k].x = S[k].target = pose[k]; S[k].v = 0; }
    S.ty.x = S.ty.target = 0; S.ty.v = 0;
  }
  function applyCamera() { cam.tx = S.tx.x; cam.ty = S.ty.x; cam.tz = S.tz.x; cam.az = S.az.x; cam.pol = S.pol.x; cam.d = S.d.x; placeCamera(); }
  const pose0 = { tx: path.tx(0), tz: path.tz(0), az: path.az(0), pol: path.pol(0), d: path.d(0) };
  snapCamera(REDUCED ? REST : pose0);
  resize(); applyCamera();
  renderer.render(scene, camera);
  const tFirst = performance.now();

  // ---------------------------------------------------------------- land cover, roads, rivers
  const [lcTex, lcaTex, bdTex, roadsMain, rivers, reef, NET, zoneRings, routeLines] = await Promise.all([
    image('lc.webp', 'image/webp'), image('lca.png', 'image/png'), image('bd.webp', 'image/webp'),
    lines('roads_main.bin'), lines('rivers.bin'), lines('reef.bin'), json('network.json'), lines('zones.bin'), lines('routes.bin'),
  ]);
  lcaTex.minFilter = lcaTex.magFilter = THREE.NearestFilter;
  U.uLC.value = lcTex; U.uLCA.value = lcaTex; U.uBD.value = bdTex;
  fatLines(drape(reef, { fixedY: -PLINTH + 0.003, maxSeg: 0.2 }), { color: COL.ink, opacity: 0.45, width: 1.2, extra: 'if (fract(vd*8.0) > 0.35) discard;' });
  fatLines(drape(rivers, { lift: 0.008 }), { color: COL.dark, opacity: 0.4, width: 1 });
  fatLines(drape(roadsMain, { lift: 0.010 }), { color: COL.ink, opacity: 0.62, width: 1 });

  // ---------------------------------------------------------------- zones
  const zoneOf = Object.fromEntries(ZONES.map((z, i) => [z.id, i]));
  NET.zones.forEach((nz) => { Object.assign(ZONES[zoneOf[nz.id]], { rings: nz.rings.map((k) => zoneRings[k]), centre: nz.centre.map((v) => v / 1000), labelAt: nz.label.map((v) => v / 1000), parts: nz.parts }); });
  {
    const mask = (ids) => {
      const c = document.createElement('canvas'); c.width = 1100; c.height = 1280;
      const g = c.getContext('2d'); g.fillStyle = 'rgb(0,0,0)'; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'lighter';
      ids.forEach((zi, ch) => {
        g.fillStyle = ['rgb(255,0,0)', 'rgb(0,255,0)', 'rgb(0,0,255)'][ch]; g.beginPath();
        for (const R of ZONES[zi].rings) { for (let i = 0; i < R.length / 2; i++) g[i ? 'lineTo' : 'moveTo']((R[2 * i] / 1000 + W / 2) / W * c.width, (R[2 * i + 1] / 1000 + H / 2) / H * c.height); g.closePath(); }
        g.fill('evenodd');
      });
      const t = new THREE.CanvasTexture(c); t.flipY = false; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; return t;
    };
    U.uZA.value = mask([0, 1, 2]); U.uZB.value = mask([3, 4, 5]);
    const closedRings = ZONES.flatMap((z) => z.rings.map((R) => { const C = new Float32Array(R.length + 2); C.set(R); C[R.length] = R[0]; C[R.length + 1] = R[1]; return C; }));
    fatLines(drape(closedRings, { lift: 0.012 }), { color: COL.ink, opacity: 0.34, width: 1 });
    const parts = document.getElementById('mw-zone-parts');
    parts.insertAdjacentHTML('beforeend', '<dl>' + ZONES.map((z) => '<dt>' + z.name + '</dt><dd>' + z.parts.join('; ') + '</dd>').join('') + '</dl>');
  }
  function inRing(R, x, z) {
    let inside = false;
    for (let i = 0, n = R.length / 2, j = n - 1; i < n; j = i++) {
      const xi = R[2 * i], zi = R[2 * i + 1], xj = R[2 * j], zj = R[2 * j + 1];
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
  }
  const zoneAt = (x, z) => ZONES.findIndex((zn) => zn.rings.reduce((acc, R) => acc !== inRing(R, x * 1000, z * 1000), false));

  // ---------------------------------------------------------------- trunk routes and the water
  const SAMPLES = 256, SPEED = 1.15;
  const routes = NET.routes.map((r, index) => {
    const L = routeLines[r.line], n = L.length / 2, pts = [];
    for (let i = 0; i < n; i++) pts.push([L[2 * i] / 1000, L[2 * i + 1] / 1000]);
    // resample finely, then integrate travel time with speed following the slope
    const fine = [pts[0]];
    for (let i = 1; i < n; i++) { const [x0, z0] = pts[i - 1], [x1, z1] = pts[i], k = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.05)); for (let j = 1; j <= k; j++) fine.push([x0 + (x1 - x0) * j / k, z0 + (z1 - z0) * j / k]); }
    const dist = [0], time = [0], ys = fine.map(([x, z]) => groundY(x, z) + LIFT);
    for (let i = 1; i < fine.length; i++) {
      const ds = Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]), slope = (ys[i] - ys[i - 1]) / Math.max(ds, 1e-6);
      dist.push(dist[i - 1] + ds); time.push(time[i - 1] + ds / (SPEED * Math.max(0.55, Math.min(1.7, 1 - 2.2 * slope))));
    }
    const len = dist[dist.length - 1], T = time[time.length - 1];
    const lookup = (xs, vs) => (q) => { let lo = 0, hi = xs.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= q) lo = m; else hi = m; } const f = (q - xs[lo]) / Math.max(xs[hi] - xs[lo], 1e-9); return vs.map((v) => v[lo] + (v[hi] - v[lo]) * f); };
    const posAtTime = lookup(time, [fine.map((p) => p[0]), ys, fine.map((p) => p[1])]);
    const timeAtDist = lookup(dist, [time]);
    return { ...r, index, L, len, T, zone: zoneOf[r.zone], posAtTime, tOfD: (f) => timeAtDist(f * len)[0] / T, end: fine[fine.length - 1], start: fine[0] };
  });
  const R = routes.length;
  const routeTex = new THREE.DataTexture(new Float32Array(SAMPLES * 2 * R * 4), SAMPLES, 2 * R, THREE.RGBAFormat, THREE.FloatType);
  routes.forEach((r, k) => {
    for (let i = 0; i < SAMPLES; i++) {
      const f = i / (SAMPLES - 1), p = r.posAtTime(f * r.T);
      routeTex.image.data.set([p[0], p[1], p[2], 0], (2 * k * SAMPLES + i) * 4);
      routeTex.image.data.set([r.tOfD(f), 0, 0, 0], ((2 * k + 1) * SAMPLES + i) * 4);
    }
  });
  routeTex.needsUpdate = true;
  const routeState = new THREE.DataTexture(new Float32Array(R * 4), R, 1, THREE.RGBAFormat, THREE.FloatType); routeState.needsUpdate = true;
  const totalRouteKm = routes.reduce((a, r) => a + r.len, 0);
  const W_U = {
    uRT: { value: routeTex }, uRS: { value: routeState }, uRel: { value: ZONES.map(() => 1e9) }, uLeakRel: { value: 1e9 },
    uLoss: { value: ZONES.map((z) => z.loss) }, uPulseA: { value: -1 }, uPulseB: { value: new THREE.Vector2(-1, 0) }, uRoutesOn: { value: 0 }, uPx: { value: 1 },
    uParticles: { value: 1 },
  };
  const routeMesh = fatLines(drape(routes.map((r) => r.L), { lift: LIFT, per: (li) => ({ len: routes[li].len, t: routes[li].tOfD, zone: routes[li].zone, invT: 1 / routes[li].T, index: li }) }), {
    color: COL.dark, opacity: 0.8, width: 1.5, uniforms: W_U, order: 3,
    vextra: `uniform sampler2D uRS; uniform float uPulseA; uniform vec2 uPulseB; varying float vPulse;
      float inPulse(float d0, float d1, float len, float pos, float km){ float c = pos*(len + km) - km*0.5; float m = (d0 + d1)*0.5; return step(abs(m - c), km*0.5)*step(0.001, km); }
      //MAIN float pk = texelFetch(uRS, ivec2(int(aF.y), 0), 0).r;
      vPulse = max(inPulse(aD.x, aD.y, aF.x, uPulseA, pk), 0.6*inPulse(aD.x, aD.y, aF.x, uPulseB.x, uPulseB.y*aF.x)); wpx = uW + 2.6*step(0.5, vPulse);`,
    decl: 'uniform float uRel[6]; uniform float uRoutesOn; varying float vPulse;',
    extra: `int zi = int(vE.z + 0.5); float front = (uSim - uRel[zi]) * vE.w;
      if ((vE.x + vE.y)*0.5 > front) discard; if (vPulse < 0.5 && fract(vd/0.42) > 0.56) discard;
      a *= uRoutesOn * mix(1.0, 1.25, step(0.5, vPulse)); col = mix(uC, cInk, step(0.8, vPulse));`,
  });

  // slots: flux times travel time gives the number of particles in transit on a route
  const N_SLOTS = PHONE ? 4500 : 18000, GOLD = 0.6180339887;
  const prodTotal = ZONES.reduce((a, z) => a + z.production, 0);
  const want = routes.map((r) => ZONES[r.zone].production / prodTotal * r.w * r.T);
  const wantSum = want.reduce((a, b) => a + b, 0);
  const perRoute = want.map((w) => Math.max(1, Math.round(w / wantSum * N_SLOTS)));
  // Rounding favours short routes. Each zone's emission rate is trued up on its longest routes, where one slot is the smallest step.
  ZONES.forEach((z, zi) => {
    const mine = routes.map((r, k) => k).filter((k) => routes[k].zone === zi).sort((a, b) => routes[b].T - routes[a].T);
    const rate = z.production / prodTotal * N_SLOTS / wantSum;
    for (const k of mine) {
      const err = rate - mine.reduce((a, j) => a + perRoute[j] / routes[j].T, 0);
      perRoute[k] = Math.max(1, perRoute[k] + Math.round(err * routes[k].T));
    }
  });
  const N = perRoute.reduce((a, b) => a + b, 0);
  let seed = 20261205;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const slots = [];
  routes.forEach((r, k) => {
    const n = perRoute[k], perm = [...Array(n).keys()];
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    for (let j = 0; j < n; j++) slots.push({ route: k, T: r.T, zone: r.zone, phase: (j + rnd()) / n, u0: (perm[j] + 0.5) / n, seed: rnd() });
  });
  for (let i = N - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [slots[i], slots[j]] = [slots[j], slots[i]]; }
  const slotArr = { route: new Float32Array(N), T: new Float32Array(N), zone: new Uint8Array(N), phase: new Float32Array(N), u0: new Float32Array(N), seed: new Float32Array(N) };
  slots.forEach((s, i) => { for (const k in slotArr) slotArr[k][i] = s[k]; });
  let particles;
  {
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index; g.setAttribute('position', quad.attributes.position);
    const aP = new Float32Array(N * 4), aQ = new Float32Array(N * 2);
    slots.forEach((s, i) => { aP.set([s.route, s.T, s.phase, s.u0], 4 * i); aQ.set([s.zone, s.seed], 2 * i); });
    g.setAttribute('aP', new THREE.InstancedBufferAttribute(aP, 4)); g.setAttribute('aQ', new THREE.InstancedBufferAttribute(aQ, 2));
    g.instanceCount = N;
    particles = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: Object.assign({}, W_U, U), transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 aP; attribute vec2 aQ; uniform sampler2D uRT; uniform float uSim, uLeakRel, uPx, uCamDist, uParticles; uniform float uRel[6]; uniform float uLoss[6]; uniform vec2 uView;
        varying vec2 vQ; varying float vLen, vR, vEmber, vA;
        vec4 row(float r, float f){ float x = clamp(f, 0.0, 1.0)*${SAMPLES - 1}.0; int i = int(floor(x)); int j = min(i + 1, ${SAMPLES - 1}); return mix(texelFetch(uRT, ivec2(i, int(r)), 0), texelFetch(uRT, ivec2(j, int(r)), 0), x - float(i)); }
        float hash(float n){ return fract(sin(n*91.3458)*47453.5453); }
        void main(){
          float T = aP.y, cyc = uSim/T + aP.z, c = floor(cyc), f = cyc - c, tStart = (c - aP.z)*T; int zi = int(aQ.x + 0.5);
          float u = fract(aP.w + c*${GOLD}), fl = row(aP.x*2.0 + 1.0, 0.03 + 0.94*hash(aQ.y + c*0.173)).x, tLeak = tStart + fl*T;
          bool leak = u < uLoss[zi] && tLeak >= uLeakRel && f >= fl;
          float age = uSim - tLeak, dt = 0.07/T;
          vec3 p1, p0; float alpha = 0.92, rad = uPx; vEmber = 0.0;
          if (leak) {
            vec3 base = row(aP.x*2.0, fl).xyz; float an = hash(aQ.y*7.1 + c)*6.2831853, reach = 0.3 + 0.016*uCamDist;
            vec3 dir = vec3(cos(an), 0.35, sin(an)); float e = 1.0 - exp(-1.5*age);
            p1 = base + dir*reach*e; p0 = base + dir*reach*(1.0 - exp(-1.5*max(age - 0.12, 0.0)));
            alpha = 0.95*(1.0 - smoothstep(1.5, 2.7, age)); rad = uPx*1.5; vEmber = 1.0;
          } else {
            p1 = row(aP.x*2.0, f).xyz; p0 = row(aP.x*2.0, max(f - dt, 0.0)).xyz;
            float arrive = smoothstep(1.0 - 0.4/T, 1.0, f); rad = uPx*(1.0 + 0.9*arrive); alpha *= smoothstep(0.0, 0.25/T, f)*mix(0.16, 1.0, pow(hash(aQ.y*3.7 + 0.31), 3.0));
          }
          alpha *= uParticles;
          if (tStart < uRel[zi] || alpha <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec4 a = projectionMatrix*viewMatrix*vec4(p0, 1.0), b = projectionMatrix*viewMatrix*vec4(p1, 1.0);
          vec2 sa = a.xy/a.w*uView*0.5, sb = b.xy/b.w*uView*0.5; float len = length(sb - sa); vec2 dir2 = len > 1e-4 ? (sb - sa)/len : vec2(1.0, 0.0), nrm = vec2(-dir2.y, dir2.x);
          float along = mix(-rad - 1.0, len + rad + 1.0, position.x), side = position.y*(rad + 1.0);
          vec4 p = mix(a, b, position.x); vec2 s = sa + dir2*along + nrm*side;
          gl_Position = vec4(s/(uView*0.5)*p.w, p.z - 0.0002*p.w, p.w);
          vQ = vec2(along, side); vLen = len; vR = rad; vA = alpha; }`,
      fragmentShader: `uniform vec3 cVivid, cAccent; varying vec2 vQ; varying float vLen, vR, vEmber, vA;
        void main(){ float d = length(vec2(vQ.x - clamp(vQ.x, 0.0, vLen), vQ.y)); float a = vA*(1.0 - smoothstep(vR - 1.0, vR + 0.6, d))*mix(0.55, 1.0, smoothstep(0.0, vLen + 0.001, vQ.x));
          gl_FragColor = vec4(mix(cVivid, cAccent, vEmber), a); }`,
    }));
    particles.frustumCulled = false; particles.renderOrder = 6; scene.add(particles);
  }

  // The same draw as the shader, counted on the CPU. Every event in the window counts,
  // so the leaked share is the stationary rate, not a function of the window length.
  const stats = ZONES.map(() => ({ emitted: 0, arrived: 0, leaked: 0 }));
  const lossNow = ZONES.map((z) => z.loss);
  const frac = (x) => x - Math.floor(x);
  function countWater(t0, t1) {
    for (let i = 0; i < N; i++) {
      const T = slotArr.T[i], ph = slotArr.phase[i], z = slotArr.zone[i], st = stats[z];
      const c0 = Math.floor(t0 / T + ph), c1 = Math.floor(t1 / T + ph);
      st.emitted += c1 - c0;
      for (let c = c0; c <= c1; c++) {
        const ts = (c - ph) * T;
        if (frac(slotArr.u0[i] + c * GOLD) < lossNow[z]) { const tl = ts + (0.03 + 0.94 * frac(Math.sin((slotArr.seed[i] + c * 0.173) * 91.3458) * 47453.5453)) * T; if (tl > t0 && tl <= t1) st.leaked++; }
        else { const ta = ts + T; if (ta > t0 && ta <= t1) st.arrived++; }
      }
    }
  }

  // ---------------------------------------------------------------- wells, loggers
  const wellRoutes = routes.filter((r) => r.kind === 'well');
  const [districtLines] = await Promise.all([lines('districts.bin')]);
  let markers;
  {
    const pts = [...wellRoutes.map((r) => [r.start[0], r.start[1], 0, 0]), ...NET.districts.map((d, i) => [d.logger[0] / 1000, d.logger[1] / 1000, 1, i])];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap((p) => [p[0], groundY(p[0], p[1]) + LIFT, p[1]]), 3));
    g.setAttribute('aK', new THREE.Float32BufferAttribute(pts.flatMap((p) => [p[2], p[3]]), 2));
    markers = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: Object.assign({ uLoggers: { value: 0 }, uWells: { value: 0 } }, W_U, U), transparent: true, depthWrite: false,
      vertexShader: `attribute vec2 aK; uniform float uPx, uDpr, uCamDist, uLoggers, uWells; varying vec2 vK; varying float vOn;
        void main(){ vK = aK; vOn = aK.x < 0.5 ? uWells*(1.0 - smoothstep(34.0, 52.0, uCamDist)) : clamp(uLoggers - aK.y, 0.0, 1.0);
          gl_PointSize = uPx*uDpr*(aK.x < 0.5 ? 4.6 : 9.0); gl_Position = projectionMatrix*viewMatrix*vec4(position, 1.0); gl_Position.z -= 0.0003*gl_Position.w; }`,
      fragmentShader: `uniform vec3 cDark, cInk, cSurf, cBrand; varying vec2 vK; varying float vOn;
        void main(){ float d = length(gl_PointCoord - 0.5)*2.0; if (d > 1.0 || vOn <= 0.0) discard;
          float ring = smoothstep(0.52, 0.66, d); vec3 col = vK.x < 0.5 ? mix(cSurf, cDark, ring) : mix(cSurf, cInk, max(ring, 1.0 - smoothstep(0.2, 0.34, d)));
          gl_FragColor = vec4(col, vOn*(1.0 - smoothstep(0.86, 1.0, d))); }`,
    }));
    markers.frustumCulled = false; markers.renderOrder = 5; scene.add(markers);
  }
  const closedCells = NET.districts.map((d) => { const L = districtLines[d.line], C = new Float32Array(L.length + 2); C.set(L); C[L.length] = L[0]; C[L.length + 1] = L[1]; return C; });
  const districtMesh = fatLines(drape(closedCells, { lift: 0.02, per: (li) => ({ len: 1, t: (f) => f, zone: 0, invT: 0, index: li }) }), {
    color: COL.ink, opacity: 0.7, width: 1.3, uniforms: { uCells: { value: 0 } }, order: 4, decl: 'uniform float uCells;',
    extra: 'if (vF.y + (vE.x + vE.y)*0.5 > uCells) discard; if (fract(vd/0.14) > 0.55) discard;',
  });

  // ---------------------------------------------------------------- ledger columns
  const COL_H = 4.4 / Math.max(...ZONES.map((z) => z.production)), COL_W = PHONE ? 0.8 : 0.5;
  const columns = ZONES.map((z, i) => {
    const base = groundY(z.centre[0], z.centre[1]);
    const part = (color) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(COL_W*0.62, COL_W*0.62, 1, 20).translate(0, 0.5, 0), new THREE.ShaderMaterial({
        uniforms: Object.assign({ uC: { value: v3(color) } }, U),
        vertexShader: 'varying vec3 vN; varying vec3 vW; void main(){ vN = mat3(modelMatrix)*normal; vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
        fragmentShader: `uniform vec3 uC, uSun, cBg; uniform float uCamDist, uHaze; varying vec3 vN; varying vec3 vW;
          void main(){ float k = vN.y > 0.5 ? 1.0 : 0.80 + 0.2*max(dot(normalize(vN), normalize(vec3(uSun.x, 0.0, uSun.z))), 0.0); vec3 col = uC*k; ${HAZE} gl_FragColor = vec4(col, 1.0); }`,
      }));
      m.position.set(z.centre[0], base, z.centre[1]); m.rotation.y = Math.PI / 4; m.visible = false; scene.add(m); return m;
    };
    const label = addLabel('zone', '<b>' + z.name + '</b><i>' + Math.round(z.loss * 100) + '% not billed</i>', z.centre[0], z.centre[1], 130, 'zone', base);
    return { base, full: z.production * COL_H, green: part(COL.brand), ember: part(COL.accent), label };
  });
  LBL.sort((a, b) => b.prio - a.prio);

  // ---------------------------------------------------------------- what-if
  const whatif = [...document.querySelectorAll('#mw-whatif input')], whatifOut = document.getElementById('mw-whatif-out');
  const EAST = zoneOf.east;
  let scenario = 0;
  function setScenario(points) {
    scenario = points; S.lossEast.target = points / 100;
    whatif.forEach((r) => { r.checked = +r.value === points; });
    columns[EAST].label.el.querySelector('i').textContent = Math.round(ZONES[EAST].loss * 100 - points) + (points ? '% if the loss falls ' + points + ' points' : '% not billed');
    const prod = ZONES[EAST].production.toLocaleString('en-GB');
    whatifOut.textContent = points ? `Returned: about ${(Math.round(ZONES[EAST].production * points / 1000) * 10).toLocaleString('en-GB')} m³ a day (${prod} m³ × ${points} points)` : 'Today: the East zone at its 2024 loss rate';
  }
  whatif.forEach((r) => r.addEventListener('change', () => { endTour(); setScenario(+r.value); }));

  // ---------------------------------------------------------------- director
  const RES_ORDER = ['mare-aux-vacoas', 'mare-longue', 'la-ferme', 'bagatelle-dam', 'piton-du-milieu', 'midlands-dam', 'la-nicoliere'].map((id) => M.res.findIndex((r) => r.id === id));
  const REL_ORDER = ['mavupper', 'mavlower', 'south', 'portlouis', 'east', 'north'].map((id) => zoneOf[id]);
  const T_RES = 8, T_FLOW = 17.5, T_LOSS = 30, T_PIPES = 42, T_EAST = 52, T_REST = 64;
  let mode = REDUCED ? 'still' : 'tour', simT = 0, tourT = 0, tour0 = 0, statT = 0, year = -1;
  const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
  function setYear(y) {
    year = y;
    const data = routeState.image.data; data.fill(0);
    if (y >= 0 && YEAR_KM[y] > 0) {
      const surface = routes.filter((r) => r.kind === 'surface' && r.len > 4), k = Math.min(surface.length, Math.ceil(YEAR_KM[y] / 2.5));
      for (let j = 0; j < k; j++) data[surface[(j * 7 + y * 3) % surface.length].index * 4] = YEAR_KM[y] / k;
    }
    routeState.needsUpdate = true;
  }
  function direct(t) {
    for (const k of ['tx', 'tz', 'az', 'pol', 'd']) S[k].target = path[k](t);
    RES_ORDER.forEach((ri, j) => { const on = t >= T_RES + j * 1.15; S.res[ri].target = on ? 1 : 0; show['res' + ri] = on && t < T_LOSS + 1 ? 1 : t >= T_REST + 2 ? 1 : 0; });
    REL_ORDER.forEach((zi, j) => { const tr = T_FLOW + j * 1.6; W_U.uRel.value[zi] = tour0 + tr; S.town[zi].target = t > tr + 5 ? 1 : 0; });
    S.routesOn.target = t >= T_FLOW ? 1 : 0;
    W_U.uLeakRel.value = tour0 + T_LOSS;
    ZONES.forEach((z, i) => { S.col[i].target = t >= T_LOSS + 1.2 + i * 0.5 && !(i !== EAST && t >= T_EAST + 1.5 && t < T_REST) ? 1 : 0; });
    show.zone = t >= T_LOSS + 2 ? 1 : 0;
    show.place = t >= T_FLOW + 4 && t < T_LOSS + 1 ? 1 : 0;
    const y = t >= T_PIPES && t < T_EAST ? Math.min(4, Math.floor((t - T_PIPES) / 2)) : -1;
    if (y !== year) setYear(y);
    S.counter.target = t < T_LOSS + 0.6 ? 0 : y >= 0 ? YEAR_LOSS[y] : ISLAND_LOSS;
    W_U.uParticles.value = 1 - 0.72 * smooth((t - T_PIPES) / 1.2) * (1 - smooth((t - T_EAST + 0.6) / 1.2));
    W_U.uPulseA.value = y >= 0 ? smooth((t - T_PIPES - 2 * y - 0.15) / 1.7) : -1;
    W_U.uPulseB.value.set(t >= T_PIPES + 6 && t < T_EAST ? smooth((t - T_PIPES - 6.2) / 3.6) : -1, INHOUSE_KM / totalRouteKm);
    const east = t >= T_EAST + 1.5 && t < T_REST;
    if ((selected === EAST) !== east) select(east ? EAST : -1);
    S.districts.target = t >= T_EAST + 4 && t < T_REST + 1 ? 1 : 0;
    if (scenario) setScenario(0);
    ui.readout = t >= T_LOSS + 0.6 && t < T_EAST;
    ui.captionWant = t < 7 ? -1 : t < 17 ? 0 : t < 30 ? 1 : t < 42 ? 2 : t < 52 ? 3 : t < 58 ? 4 : t < 64 ? 5 : 6;
  }
  function settle() { // the state the tour ends in; also where an interrupted tour goes
    S.res.forEach((s) => { s.target = 1; }); S.col.forEach((s) => { s.target = 1; }); S.town.forEach((s) => { s.target = 1; });
    S.routesOn.target = 1; S.counter.target = ISLAND_LOSS; S.districts.target = selected === EAST ? 1 : 0;
    for (let i = 0; i < ZONES.length; i++) W_U.uRel.value[i] = Math.min(W_U.uRel.value[i], simT);
    W_U.uLeakRel.value = Math.min(W_U.uLeakRel.value, simT);
    W_U.uPulseA.value = -1; W_U.uPulseB.value.x = -1; if (year !== -1) setYear(-1);
    if (W_U.uParticles.value > 0) W_U.uParticles.value = 1;
    for (const k in show) show[k] = k === 'zone' ? 1 : 0;
    ui.readout = false; ui.captionWant = -1;
  }
  function endTour() {
    if (mode !== 'tour') return;
    mode = 'free'; settle(); stage.classList.add('is-free');
    if (scenario && selected !== EAST) setScenario(0);
  }
  function startTour() {
    mode = 'tour'; tourT = 0; tour0 = simT; stage.classList.remove('is-free');
    if (selected !== -1) select(-1);
    setScenario(0);
    for (const s of [...S.res, ...S.col, ...S.town, S.counter, S.districts, S.routesOn]) { s.x = s.target = 0; s.v = 0; }
    snapCamera(pose0); direct(0);
  }

  // ---------------------------------------------------------------- simulation step
  const DT = 1 / 120;
  function step(dt) {
    simT += dt;
    if (mode === 'tour') { tourT += dt; direct(tourT); if (tourT >= TOUR_END) { mode = 'free'; settle(); stage.classList.add('is-free'); } }
    else if (mode === 'free' && idle) S.az.target = idleAz + Math.sin((simT - idleT) * 0.16) * RAD;
    for (const s of springs) stepSpring(s, dt);
    lossNow[EAST] = ZONES[EAST].loss - S.lossEast.x;
  }
  function advance(seconds) {
    const n = Math.round(seconds / DT);
    for (let i = 0; i < n; i++) { step(DT); if ((i + 1) % 30 === 0 || i === n - 1) { countWater(statT, simT); statT = simT; } }
  }

  // ---------------------------------------------------------------- frame
  let loggersLit = 0;
  function applyState() {
    applyCamera();
    U.uSim.value = simT; U.uTime.value = simT; U.uLCOn.value = S.lcOn.x; U.uBldOn.value = S.bldOn.x;
    U.uLight.value = 1 + 0.018 * Math.sin(simT * 0.11);
    RES.forEach((r, i) => { r.mesh.position.y = r.yEmpty + (r.yLevel - r.yEmpty) * S.res[i].x; r.mesh.visible = !bare && r.level !== null && S.res[i].x > 0.004; U.uResOn.value[i] = S.res[i].x; });
    const tA = U.uTownA.value, tB = U.uTownB.value;
    tA.set(S.town[0].x, S.town[1].x, S.town[2].x); tB.set(S.town[3].x, S.town[4].x, S.town[5].x);
    U.uSelA.value.set(+(selected === 0), +(selected === 1), +(selected === 2)); U.uSelB.value.set(+(selected === 3), +(selected === 4), +(selected === 5));
    S.selAmt.target = selected >= 0 ? 1 : 0; U.uSelAmt.value = S.selAmt.x;
    W_U.uLoss.value[EAST] = lossNow[EAST]; W_U.uRoutesOn.value = S.routesOn.x; W_U.uPx.value = PHONE ? 1.0 : Math.max(0.8, Math.min(1.7, 1.7 - 0.02 * (S.d.x - 22)));
    columns.forEach((c, i) => {
      const rise = S.col[i].x, loss = i === EAST ? lossNow[EAST] : ZONES[i].loss, hG = c.full * (1 - loss) * rise, hE = c.full * loss * rise;
      c.green.visible = c.ember.visible = !bare && rise > 0.002;
      c.green.scale.y = Math.max(hG, 1e-4); c.ember.scale.y = Math.max(hE, 1e-4); c.ember.position.y = c.base + hG;
      c.label.p.y = c.base + hG + hE + 0.05; c.label.hide = rise < 0.5;
    });
    markers.material.uniforms.uWells.value = S.routesOn.x; markers.material.uniforms.uLoggers.value = Math.max(0, (S.districts.x - 0.45) / 0.5) * NET.districts.length;
    districtMesh.material.uniforms.uCells.value = S.districts.x / 0.6 * NET.districts.length;
    const n = year >= 0 ? YEAR_LOSS[year] : Math.round(S.counter.x);
    setText(readoutNum, 'counter', n, n + '%');
    readout.classList.toggle('is-on', ui.readout);
    if (ui.year !== year) { ui.year = year; dial.classList.toggle('is-on', year >= 0); dialItems.forEach((li, k) => li.classList.toggle('is-on', k === year)); dialNote.textContent = year >= 0 ? YEAR_KM[year] + ' km of pipe renewed through major contractors' : ''; dialBig.classList.toggle('is-on', year >= 3); }
    if (ui.caption !== ui.captionWant) { ui.caption = ui.captionWant; const next = ui.caption === 6; if (!next) captionEl.innerHTML = captions[ui.caption] || ''; captionEl.classList.toggle('is-on', ui.caption >= 0 && !next); stage.classList.toggle('is-next', next); }
  }
  const frameTimes = [];
  let last = 0, visible = true, manual = false, acc = 0, running = false, quality = 0, slow = 0;
  function draw() { applyState(); renderer.render(scene, camera); placeLabels(); }
  function frame(now) {
    if (!visible || manual || document.hidden) { running = false; return; }
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    frameTimes.push(dt * 1000); if (frameTimes.length > 6000) frameTimes.shift();
    if (mode !== 'still') { acc += dt; let n = 0; while (acc >= DT && n < 16) { step(DT); acc -= DT; n++; } if (n === 16) acc = 0; countWater(statT, simT); statT = simT; }
    else for (const s of springs) stepSpring(s, dt);
    draw();
    slow = dt > 0.024 ? slow + 1 : Math.max(0, slow - 0.25);
    if (slow > 45) { slow = 0; setQuality(quality + 1); }
    requestAnimationFrame(frame);
  }
  function wake() { if (!running && visible && !manual && !document.hidden) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; wake(); setSound(); }).observe(stage);
  document.addEventListener('visibilitychange', () => { wake(); if (actx) actx[document.hidden ? 'suspend' : 'resume'](); });
  new ResizeObserver(() => { resize(); measureLabels(); if (!running) draw(); }).observe(stage);

  // Adaptive quality, in the order the page can best afford to lose things.
  const TIERS = ['full', 'no haze or dunes', 'half the particles', 'half the buildings', 'half the heightmap, pixel ratio 1'];
  let buildings = null;
  function setQuality(q) {
    quality = Math.min(q, TIERS.length - 1);
    U.uHaze.value = quality >= 1 ? 0 : 0.55; U.uDunes.value = quality >= 1 ? 0 : 1;
    particles.geometry.instanceCount = quality >= 2 ? N >> 1 : N;
    if (buildings) buildings.geometry.setDrawRange(0, quality >= 3 ? buildings.half : Infinity);
    terrain.geometry.setIndex(quality >= 4 ? terrainIndexHalf : terrainIndexFull);
    if (quality >= 4 && DPR > 1) { DPR = 1; resize(); }
  }

  // ---------------------------------------------------------------- controls
  let idle = false, idleAz = 0, idleT = 0, idleTimer = 0;
  const BOUND = { x: 24, z: 31, dMin: 3.5, dMax: 96, polMin: 15 * RAD, polMax: 78 * RAD };
  function take() {
    endTour(); idle = false; clearTimeout(idleTimer);
    if (!REDUCED) idleTimer = setTimeout(() => { idle = true; idleAz = S.az.target; idleT = simT; }, 6000);
    for (const k of ['tx', 'ty', 'tz', 'az', 'pol', 'd']) S[k].w = 7;
    if (mode === 'still') wake();
  }
  function clampCam() {
    S.pol.target = Math.max(BOUND.polMin, Math.min(BOUND.polMax, S.pol.target)); S.d.target = Math.max(BOUND.dMin, Math.min(BOUND.dMax, S.d.target));
    S.tx.target = Math.max(-BOUND.x, Math.min(BOUND.x, S.tx.target)); S.tz.target = Math.max(-BOUND.z, Math.min(BOUND.z, S.tz.target));
    S.ty.target = 0;
  }
  const rotate = (dx, dy) => { S.az.target -= dx * 0.005; S.pol.target -= dy * 0.004; clampCam(); };
  const zoom = (k) => { S.d.target *= k; clampCam(); };
  function pan(dx, dy) {
    const k = S.d.x / canvas.clientHeight * 0.9, c = Math.cos(S.az.x), s = Math.sin(S.az.x);
    S.tx.target += (-dx * c + dy * s) * k; S.tz.target += (-dx * s - dy * c) * k; clampCam();
  }
  const pointers = new Map(); let pinch = 0, moved = 0;
  canvas.addEventListener('pointerdown', (e) => { take(); pointers.set(e.pointerId, [e.clientX, e.clientY]); canvas.setPointerCapture(e.pointerId); moved = 0; pinch = 0; });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) { hover(e); return; }
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
    if (pointers.size === 1) { if (e.shiftKey || e.buttons === 2) pan(dx, dy); else rotate(dx, e.pointerType === 'touch' ? 0 : dy); }
    else {
      const [a, b] = [...pointers.values()], dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoom(pinch / dist); pinch = dist; S.pol.target -= dy * 0.002; clampCam();
    }
  });
  const release = (e) => { pointers.delete(e.pointerId); pinch = 0; };
  canvas.addEventListener('pointerup', (e) => { if (pointers.has(e.pointerId) && moved < 6) click(e); release(e); });
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // Only a pinch or ctrl+wheel zooms; a plain wheel scrolls the page.
  canvas.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); take(); zoom(Math.exp(e.deltaY * 0.01)); }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: () => rotate(40, 0), ArrowRight: () => rotate(-40, 0), ArrowUp: () => rotate(0, 30), ArrowDown: () => rotate(0, -30), '+': () => zoom(0.8), '=': () => zoom(0.8), '-': () => zoom(1.25) }[e.key];
    if (k) { e.preventDefault(); take(); k(); }
  });
  stage.querySelector('.mw-zoom-in').addEventListener('click', () => { take(); zoom(0.72); });
  stage.querySelector('.mw-zoom-out').addEventListener('click', () => { take(); zoom(1.38); });
  stage.querySelector('.mw-replay').addEventListener('click', () => { if (REDUCED) return; idle = false; clearTimeout(idleTimer); for (const k of ['tx', 'ty', 'tz', 'az', 'pol', 'd']) S[k].w = 2.6; startTour(); wake(); });
  document.getElementById('mw-show-east').addEventListener('click', () => { take(); select(EAST); stage.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'nearest' }); });

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function groundPoint(e) {
    const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    for (let t = 0; t < 400; t += 0.12) { const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t; if (y < -PLINTH) return null; if (Math.abs(x) < W / 2 && Math.abs(z) < H / 2 && y <= groundY(x, z)) return [x, z]; }
    return null;
  }
  function click(e) { const p = groundPoint(e); if (!p) return; const z = zoneAt(p[0], p[1]); if (z >= 0) select(selected === z ? -1 : z); }
  let hot = null;
  function hover(e) {
    const p = groundPoint(e);
    const r = p && RES.find((q) => inRing(q.ring.flat(), p[0] * 1000, p[1] * 1000));
    if (r !== hot) { if (hot) hot.label.el.classList.remove('is-hot'); hot = r || null; if (hot) hot.label.el.classList.add('is-hot'); }
    canvas.style.cursor = p && zoneAt(p[0], p[1]) >= 0 ? 'pointer' : '';
  }
  onSelect = (i) => {
    if (mode === 'tour') return;
    if (mode === 'still') wake();
    S.districts.target = i === EAST ? 1 : 0;
    if (i !== EAST && scenario) setScenario(0);
    if (i < 0) { S.tx.target = REST.tx; S.tz.target = REST.tz; S.d.target = REST.d; S.pol.target = REST.pol; return; }
    const z = ZONES[i]; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const Rg of z.rings) for (let k = 0; k < Rg.length / 2; k++) { x0 = Math.min(x0, Rg[2 * k]); x1 = Math.max(x1, Rg[2 * k]); z0 = Math.min(z0, Rg[2 * k + 1]); z1 = Math.max(z1, Rg[2 * k + 1]); }
    S.tx.target = (x0 + x1) / 2000; S.tz.target = (z0 + z1) / 2000; S.pol.target = 54 * RAD;
    S.d.target = Math.max(16, Math.hypot(x1 - x0, z1 - z0) / 1000 * (PHONE ? 3.2 : 1.7));
    for (const k of ['tx', 'ty', 'tz', 'az', 'pol', 'd']) S[k].w = 3;
  };

  // ---------------------------------------------------------------- sound
  // An original piece, synthesised here: a low drone, slow voices and wind. No recording is played.
  // A browser lets sound start only inside a click, a tap or a key press, so the first one starts it.
  const LEVEL = 0.2;
  function buildSound(ctx) {
    const out = ctx.createGain(), bus = ctx.createGain(), rate = ctx.sampleRate;
    out.gain.value = 0;
    let seedS = 20261207;
    const rs = () => { seedS = (seedS * 1664525 + 1013904223) >>> 0; return seedS / 4294967296; };
    const noise = (seconds, shape) => {
      const b = ctx.createBuffer(2, rate * seconds, rate);
      for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (rs() * 2 - 1) * shape(i / d.length); }
      return b;
    };
    const lfo = (hz, depth, param) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = hz; g.gain.value = depth; o.connect(g).connect(param); o.start(); };
    const verb = ctx.createConvolver(), wet = ctx.createGain(), dry = ctx.createGain();
    verb.buffer = noise(6, (f) => Math.pow(1 - f, 3)); wet.gain.value = 0.7; dry.gain.value = 0.5;
    bus.connect(dry).connect(out); bus.connect(verb).connect(wet).connect(out);
    // drone on D, with its fifth
    const low = ctx.createBiquadFilter(), droneGain = ctx.createGain();
    low.type = 'lowpass'; low.frequency.value = 420; low.Q.value = 0.7; droneGain.gain.value = 0.2;
    for (const [type, hz, cents, gain] of [['sawtooth', 73.42, -7, 0.5], ['sawtooth', 73.42, 6, 0.5], ['sine', 36.71, 0, 0.12], ['triangle', 110, 3, 0.3], ['triangle', 146.83, -3, 0.35]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = hz; o.detune.value = cents; g.gain.value = gain; o.connect(g).connect(low); o.start();
    }
    low.connect(droneGain).connect(bus); lfo(0.021, 160, low.frequency); lfo(0.013, 0.07, droneGain.gain);
    // wind
    const src = ctx.createBufferSource(), band = ctx.createBiquadFilter(), windGain = ctx.createGain();
    src.buffer = noise(7, () => 1); src.loop = true; band.type = 'bandpass'; band.frequency.value = 480; band.Q.value = 0.8; windGain.gain.value = 0.08;
    src.connect(band).connect(windGain).connect(bus); src.start(); lfo(0.047, 230, band.frequency); lfo(0.029, 0.05, windGain.gain);
    // slow voices: D, A, C, D, E flat, G, A
    const NOTES = [146.83, 220, 261.63, 293.66, 311.13, 392, 440, 293.66, 220];
    let next = 3;
    function schedule(until) {
      while (next < until) {
        const hz = NOTES[Math.floor(rs() * NOTES.length)], peak = 0.16 + 0.1 * rs(), g = ctx.createGain(), pan = ctx.createStereoPanner();
        pan.pan.value = rs() * 1.2 - 0.6; g.gain.value = 0;
        g.gain.setTargetAtTime(peak, next, 2.2); g.gain.setTargetAtTime(0, next + 6, 3.2);
        for (const [mult, cents, gain] of [[1, -4, 1], [1, 5, 1], [2, 0, 0.12]]) {
          const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.value = hz * mult; o.detune.value = cents; og.gain.value = gain;
          o.connect(og).connect(g); o.start(next); o.stop(next + 24);
        }
        g.connect(pan).connect(bus);
        next += 6 + 7 * rs();
      }
    }
    return { out, schedule };
  }
  const soundBtn = stage.querySelector('.mw-sound');
  let actx = null, sound = null, soundOn = localStorage.getItem('mw-sound') !== 'off';
  function setSound() {
    soundBtn.textContent = soundOn ? 'Mute sound' : 'Play sound';
    if (sound) sound.out.gain.setTargetAtTime(soundOn && visible ? LEVEL : 0, actx.currentTime, soundOn && visible ? 2.5 : 0.6);
  }
  function startSound(e) {
    if (!soundOn || (e && e.target === soundBtn)) return;
    if (actx) { if (actx.state === 'suspended' && !document.hidden) actx.resume(); return; }
    actx = new AudioContext(); sound = buildSound(actx); sound.out.connect(actx.destination);
    sound.schedule(actx.currentTime + 14); setInterval(() => sound.schedule(actx.currentTime + 14), 4000);
    setSound();
  }
  for (const type of ['pointerup', 'click', 'keydown']) document.addEventListener(type, startSound);
  soundBtn.addEventListener('click', () => { soundOn = !soundOn; localStorage.setItem('mw-sound', soundOn ? 'on' : 'off'); startSound(); setSound(); });
  setSound();
  window.__sound = { build: buildSound, level: LEVEL };

  // ---------------------------------------------------------------- go live
  await document.fonts.ready;
  measureLabels();
  if (REDUCED) { mode = 'still'; settle(); for (const s of springs) { s.x = s.target; s.v = 0; } W_U.uParticles.value = 0; stage.classList.add('is-free'); }
  else direct(0);
  S.lcOn.target = 1;
  draw();
  stage.classList.add('is-live');
  wake();

  // ---------------------------------------------------------------- late layers
  const roadsSec = await lines('roads_sec.bin');
  fatLines(drape(roadsSec, { lift: 0.010 }), { color: COL.ink, opacity: 0.5, width: 1, fade: [16, 28] });
  buildings = await (PHONE ? rectBuildings() : footprintBuildings());
  S.bldOn.target = 1; setQuality(quality);
  if (!running) { for (const s of springs) { s.x = s.target; s.v = 0; } draw(); }

  function bldMaterial() { return new THREE.ShaderMaterial({
    uniforms: U, alphaToCoverage: true,
    vertexShader: `attribute vec3 aC; varying vec3 vC; varying vec3 vW;
      void main(){ vC = aC; vW = position; gl_Position = projectionMatrix*viewMatrix*vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 cBg; uniform float uCamDist, uHaze, uBldOn; varying vec3 vC; varying vec3 vW;
      void main(){ vec3 col = vC; ${HAZE} float pw = length(fwidth(vW.xz)); gl_FragColor = vec4(col, uBldOn*(1.0 - smoothstep(0.012, 0.034, pw))); }`,
  }); }
  // True footprints: walls from the terrain to the roof, roofs triangulated with their holes.
  async function footprintBuildings() {
    const B = decodeBuildings((await bytes('bld.bin')).buffer);
    let verts = 0;
    for (let b = 0, r = 0; b < B.nB; b++) { let n = 0; for (let k = 0; k < B.ringsPer[b]; k++, r++) n += B.ringStart[r + 1] - B.ringStart[r]; verts += n * 6 + (n + 2 * (B.ringsPer[b] - 1) - 2) * 3; }
    const pos = new Float32Array(verts * 3), col = new Uint8Array(verts * 3), nor = new Int8Array(verts * 3);
    const g = new THREE.BufferGeometry();
    const aPos = new THREE.BufferAttribute(pos, 3), aCol = new THREE.BufferAttribute(col, 3, true), aNor = new THREE.BufferAttribute(nor, 3, true);
    g.setAttribute('position', aPos); g.setAttribute('aC', aCol); g.setAttribute('normal', aNor); g.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(g, bldMaterial()); mesh.frustumCulled = false; scene.add(mesh);
    const shade = await shadowSampler();
    const sx = SUN.x / Math.hypot(SUN.x, SUN.z), sz = SUN.z / Math.hypot(SUN.x, SUN.z), surf = COL.surface;
    let v = 0, b = 0, r = 0, half = 0;
    const put = (x, y, z, k, nx, ny, nz) => { pos[3 * v] = x; pos[3 * v + 1] = y; pos[3 * v + 2] = z; col[3 * v] = surf.x * k * 255; col[3 * v + 1] = surf.y * k * 255; col[3 * v + 2] = surf.z * k * 255; nor[3 * v] = nx * 127; nor[3 * v + 1] = ny * 127; nor[3 * v + 2] = nz * 127; v++; };
    while (b < B.nB) {
      const until = performance.now() + 5, v0 = v;
      while (b < B.nB && performance.now() < until) {
        const rings = [];
        for (let k = 0; k < B.ringsPer[b]; k++, r++) { const pts = []; for (let i = B.ringStart[r]; i < B.ringStart[r + 1]; i++) pts.push(new THREE.Vector2(B.xz[2 * i] / 1000, B.xz[2 * i + 1] / 1000)); rings.push(pts); }
        const c = rings[0][0], base = groundY(c.x, c.y) - 0.003, top = base + yOf(B.height[b] / 2) + 0.003, sh = shade(c.x, c.y);
        for (const pts of rings) for (let i = 0, n = pts.length; i < n; i++) {
          const p = pts[i], q = pts[(i + 1) % n], nx = q.y - p.y, nz = -(q.x - p.x), l = Math.hypot(nx, nz) || 1;
          const k = (0.42 + 0.58 * Math.max(0, Math.abs(nx / l * sx + nz / l * sz))) * sh * 0.94;
          put(p.x, top, p.y, k, nx / l, 0, nz / l); put(p.x, base, p.y, k * 0.86, nx / l, 0, nz / l); put(q.x, base, q.y, k * 0.86, nx / l, 0, nz / l);
          put(p.x, top, p.y, k, nx / l, 0, nz / l); put(q.x, base, q.y, k * 0.86, nx / l, 0, nz / l); put(q.x, top, q.y, k, nx / l, 0, nz / l);
        }
        const all = rings.flat();
        for (const t of THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1))) for (const i of t) put(all[i].x, top, all[i].y, sh, 0, 1, 0);
        b++; if (b === B.nB >> 1) half = v;
      }
      for (const a of [aPos, aCol, aNor]) { a.addUpdateRange(v0 * 3, (v - v0) * 3); a.needsUpdate = true; }
      g.setDrawRange(0, v); mesh.half = half || v;
      await new Promise((res) => (running ? requestAnimationFrame(res) : setTimeout(res, 0)));
    }
    mesh.count = B.nB; mesh.half = half; return mesh;
  }
  // Wall shading needs the baked sun shadow at each footprint.
  async function shadowSampler() {
    const bmp = sTex.image, w = bmp.width >> 1, h = bmp.height >> 1, c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data;
    return (x, z) => { const i = Math.max(0, Math.min(w - 1, Math.floor((x + W / 2) / W * w))), j = Math.max(0, Math.min(h - 1, Math.floor((z + H / 2) / H * h))); return 0.62 + 0.38 * px[(j * w + i) * 4 + 2] / 255; };
  }
  async function rectBuildings() {
    const raw = await bytes('bld-s.bin'), n = raw.length / 7, dv = new DataView(raw.buffer, raw.byteOffset);
    const pos = new Float32Array(n * 36 * 3), col = new Uint8Array(n * 36 * 3), surf = COL.surface;
    const shade = await shadowSampler(), sx = SUN.x / Math.hypot(SUN.x, SUN.z), sz = SUN.z / Math.hypot(SUN.x, SUN.z);
    let v = 0;
    const put = (x, y, z, k) => { pos[3 * v] = x; pos[3 * v + 1] = y; pos[3 * v + 2] = z; col[3 * v] = surf.x * k * 255; col[3 * v + 1] = surf.y * k * 255; col[3 * v + 2] = surf.z * k * 255; v++; };
    for (let i = 0; i < n; i++) {
      const x = dv.getUint16(i * 7, true) / 65535 * W - W / 2, z = dv.getUint16(i * 7 + 2, true) / 65535 * H - H / 2;
      const L = Math.max(raw[i * 7 + 4] / 2, 3) / 2000, Wd = Math.max(raw[i * 7 + 5] / 2, 3) / 2000, a = raw[i * 7 + 6] / 255 * Math.PI, area = L * Wd * 4e6;
      const base = groundY(x, z) - 0.003, top = base + yOf(area < 150 ? 4 : area < 600 ? 7 : 10), ca = Math.cos(a), sa = Math.sin(a), sh = shade(x, z);
      const corner = [[-L, -Wd], [L, -Wd], [L, Wd], [-L, Wd]].map(([u, w2]) => [x + u * ca - w2 * sa, z + u * sa + w2 * ca]);
      for (let e = 0; e < 4; e++) {
        const p = corner[e], q = corner[(e + 1) % 4], nx = q[1] - p[1], nz = -(q[0] - p[0]), l = Math.hypot(nx, nz), k = (0.42 + 0.58 * Math.abs(nx / l * sx + nz / l * sz)) * sh * 0.94;
        put(p[0], top, p[1], k); put(p[0], base, p[1], k * 0.86); put(q[0], base, q[1], k * 0.86); put(p[0], top, p[1], k); put(q[0], base, q[1], k * 0.86); put(q[0], top, q[1], k);
      }
      for (const e of [0, 1, 2, 0, 2, 3]) put(corner[e][0], top, corner[e][1], sh);
      for (let e = 0; e < 6; e++) put(x, base, z, 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aC', new THREE.BufferAttribute(col, 3, true));
    const mesh = new THREE.Mesh(g, bldMaterial()); mesh.frustumCulled = false; mesh.count = n; mesh.half = (n >> 1) * 36; scene.add(mesh);
    return mesh;
  }

  // ---------------------------------------------------------------- hooks for the checks
  function reset() {
    simT = 0; tourT = 0; tour0 = 0; statT = 0; acc = 0; idle = false;
    stats.forEach((s) => { s.emitted = s.arrived = s.leaked = 0; });
    for (const s of springs) { s.x = s.target = s.x0; s.v = 0; }
    S.lcOn.x = S.lcOn.target = 1; S.bldOn.x = S.bldOn.target = 1;
    for (const k of ['tx', 'ty', 'tz', 'az', 'pol', 'd']) S[k].w = 2.6;
    for (const k in show) show[k] = 0;
    mode = 'tour'; stage.classList.remove('is-free'); if (selected !== -1) select(-1); setScenario(0); setYear(-1); year = -1;
    snapCamera(pose0); direct(0);
  }
  let seekT = -1;
  window.__tour = {
    ready: true, duration: TOUR_END,
    seek(t) {
      manual = true; stage.classList.add('is-seek'); W_U.uParticles.value = 1;
      if (t < seekT || seekT < 0) { reset(); seekT = 0; }
      advance(t - seekT); seekT = t;
      draw(); draw();
      return { t, mode, counter: readoutNum.textContent, year: year >= 0 ? YEARS[year] : null, note: dialNote.textContent };
    },
    rest() { manual = true; seekT = -1; stage.classList.add('is-seek'); reset(); stage.classList.add('is-free'); mode = 'still'; settle(); for (const s of springs) { s.x = s.target; s.v = 0; } snapCamera(REST); W_U.uParticles.value = 0; draw(); draw(); },
    play() { seekT = -1; reset(); frameTimes.length = 0; manual = false; stage.classList.remove('is-seek'); wake(); },
  };
  window.__water = {
    stats: () => Object.fromEntries(ZONES.map((z, i) => [z.id, { ...stats[i] }])),
    run(seconds) { manual = true; if (mode === 'tour') { mode = 'free'; settle(); } advance(seconds); return this.stats(); },
    slots: N, particles: (on) => { W_U.uParticles.value = on ? 1 : 0; draw(); },
  };
  window.__mw = {
    frameTimes, firstFrameMs: tFirst, quality: () => TIERS[quality], setQuality, tiers: TIERS,
    gl: gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
    counts: () => ({ buildings: buildings.count, routes: R, slots: N, labels: LBL.length, reservoirs: RES.map((r) => ({ id: r.id, level: r.level, x: r.c[0], z: r.c[1] })) }),
    layer(name, on) { ({ terrain, particles, routes: routeMesh, buildings, markers, districts: districtMesh })[name].visible = on; draw(); },
    terrainOnly(on) { bare = on; scene.children.forEach((c) => { c.visible = !on || c === terrain; }); stage.classList.toggle('is-bare', on); draw(); },
    select, zoneAt, draw, dunes(on) { U.uDunes.value = +on; draw(); },
  };
}
