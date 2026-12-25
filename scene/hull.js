// 車身曲面。所有零件都從同一個曲面推算尺寸，拆開再合起來才會對得上。
// 造型：上下兩片殼在最寬處收成一道刃，中間留一條縫，光從縫裡出來。
// 座標：尖端在原點，車身往 -z 延伸，y 向上，單位公尺。
import * as THREE from 'three';

export const LEN = 38;
export const NOSE = 10.5;
export const SILL = 0.616; // 外殼與底盤的分界（從中線往下的比例）

const HALF_W = 1.34;
const TOP = 1.42;
const BOT = -1.3;
const BLADE = 0.27; // 側刃凸出的寬度
export const GAP = 0.034; // 中縫的半高

const smooth = (x) => x * x * (3 - 2 * x);
const mix = (a, b, t) => a + (b - a) * t;

export function section(z) {
  const s = Math.min(1, Math.max(0, -z / NOSE));
  // 最前緣留著中縫的厚度，光才能連續繞過車頭
  const lip = GAP * 1.02;
  const top = lip + (TOP - lip) * (1 - (1 - s) ** 2.2);
  const bot = -lip + (BOT + lip) * (1 - (1 - s) ** 2.6);
  // 俯視的輪廓比側面更早長到全寬，車頭是一片寬而薄的刃
  const w = Math.min(1, Math.max(0, -z / 8.6));
  const wide = (1 - (1 - w) ** 2.7) ** 0.42;
  return {
    a: Math.max(1e-5, HALF_W * wide),
    top,
    bot,
    n: mix(2, 2.6, smooth(s)),
    blade: BLADE * wide * mix(0.25, 1, smooth(Math.min(1, s * 1.6))),
  };
}

/** 截面上參數 t 的點（0 是右刃，PI/2 是頂端），兩片殼各自從中縫邊緣長起。skin 為 true 時包含側刃 */
export function point(z, t, inset = 0, out = new THREE.Vector3(), skin = false) {
  const { a, top, bot, n, blade } = section(z);
  const c = Math.cos(t);
  const s = Math.sin(t);
  const h = s >= 0 ? top : -bot;
  let x = Math.max(1e-5, a - inset) * Math.abs(c) ** (2 / n);
  const y = Math.max(1e-5, h - GAP - inset) * Math.abs(s) ** (2 / n);
  if (skin) x += blade * Math.exp(-y / (0.02 + h * 0.15)) * Math.sqrt(Math.abs(c));
  return out.set(c < 0 ? -x : x, s < 0 ? -GAP - y : GAP + y, z);
}

/** 高度 y 處的半寬（不含側刃） */
export function halfWidthAt(z, y, inset = 0) {
  const { a, top, bot, n } = section(z);
  const q = Math.max(0, Math.abs(y) - GAP) / Math.max(1e-5, (y >= 0 ? top : -bot) - GAP - inset);
  return q >= 1 ? 0 : Math.max(0, a - inset) * (1 - q ** n) ** (1 / n);
}

/** 從車頭往後找，第一個放得下指定半寬的位置 */
export function firstZ(y, inset, width) {
  let z = 0;
  while (z > -LEN && halfWidthAt(z, y, inset) < width) z -= 0.05;
  return z;
}

/** 右側門檻線的參數（負值） */
export function sillAngle(z, f = SILL) {
  return -Math.asin(f ** (section(z).n / 2));
}

export function noseStations(noseSteps = 130, bodySteps = 26, end = LEN) {
  const zs = [];
  for (let i = 0; i <= noseSteps; i++) zs.push(-NOSE * (i / noseSteps) ** 2);
  for (let i = 1; i <= bodySteps; i++) zs.push(-NOSE - ((end - NOSE) * i) / bodySteps);
  return zs;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _du = new THREE.Vector3();
const _dp = new THREE.Vector3();

function surfaceNormal(z, t, out, skin) {
  const zc = Math.min(z, -2e-3);
  const h = Math.min(0.02, -zc * 0.2);
  // 取樣不能跨過側刃，否則兩片殼的光影會糊在一起
  const half = Math.floor(t / Math.PI) * Math.PI;
  const clamp = (v) => Math.min(half + Math.PI - 1e-4, Math.max(half + 1e-4, v));
  _du.subVectors(point(zc + h, t, 0, _a, skin), point(zc - h, t, 0, _b, skin));
  _dp.subVectors(point(zc, clamp(t + 0.004), 0, _a, skin), point(zc, clamp(t - 0.004), 0, _b, skin));
  out.crossVectors(_dp, _du).normalize();
  point(zc, t, 0, _a, skin);
  if (out.x * _a.x + out.y * _a.y < 0) out.negate();
  return out;
}

/** 沿車身放樣出一片曲面。inner 為 true 時是內襯，不含側刃 */
export function loft({ zs, range, seg = 120, inset = 0, inner = false }) {
  const cols = seg + 1;
  const pos = new Float32Array(zs.length * cols * 3);
  const nor = new Float32Array(zs.length * cols * 3);
  const idx = [];
  const n = new THREE.Vector3();
  const p = new THREE.Vector3();
  zs.forEach((z, i) => {
    const [a, b] = range(z);
    for (let j = 0; j < cols; j++) {
      const u = j / seg;
      // 兩端（側刃附近）曲率最大，取樣加密
      const t = a + (b - a) * (u - (Math.sin(2 * Math.PI * u) / (2 * Math.PI)) * 0.86);
      point(z, t, inset, p, !inner);
      surfaceNormal(z, t, n, !inner);
      const f = inner ? -1 : 1;
      const o = (i * cols + j) * 3;
      pos.set([p.x, p.y, p.z], o);
      nor.set([n.x * f, n.y * f, n.z * f], o);
      if (i && j) {
        const A = (i - 1) * cols + j - 1;
        const B = A + 1;
        const C = i * cols + j - 1;
        const D = C + 1;
        if (inner) idx.push(A, B, C, B, D, C);
        else idx.push(A, C, B, B, C, D);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** 外殼與內襯之間的封邊，讓殼看起來有厚度 */
export function rim({ zs, angle, inset, up = false }) {
  const pos = [];
  const nor = [];
  const idx = [];
  const p = new THREE.Vector3();
  zs.forEach((z, i) => {
    const t = angle(z);
    point(z, t, 0, p, true);
    pos.push(p.x, p.y, p.z);
    point(z, t, inset, p);
    pos.push(p.x, p.y, p.z);
    const s = up ? 1 : -1;
    nor.push(0, s, 0, 0, s, 0);
    if (i) idx.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** 沿側刃輪廓繞過車頭的垂直窄帶。depth 是往內縮的距離 */
export function bladeRibbon({ zs, depth, half }) {
  const edge = (z) => {
    const { a, blade } = section(z);
    return z > -1e-4 ? 0 : a + blade;
  };
  const line = [...zs].reverse().map((z) => [edge(z), z]);
  zs.slice(1).forEach((z) => line.push([-edge(z), z]));
  const pos = [];
  const nor = [];
  const idx = [];
  line.forEach(([x, z], i) => {
    const [x0, z0] = line[Math.max(0, i - 1)];
    const [x1, z1] = line[Math.min(line.length - 1, i + 1)];
    const l = Math.hypot(x1 - x0, z1 - z0) || 1;
    const nx = (z1 - z0) / l;
    const nz = -(x1 - x0) / l;
    const h = half(z);
    const X = x - nx * depth;
    const Z = z - nz * depth;
    pos.push(X, h, Z, X, -h, Z);
    nor.push(nx, 0, nz, nx, 0, nz);
    if (i) idx.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}
