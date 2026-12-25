// 海峽線和東線：同一片海，從淺水一路潛到深水。
// 列車不動，海床、玄武岩、鯨魚從旁邊經過。座標和列車相同，水面在上方。
import * as THREE from 'three';
import { bakeWeb, later } from './bake.js';
import { buildGlass } from './glass.js';
import { buildWhale } from './whale.js';
import { hullUniforms } from './materials.js';

const SPAN = 150;      // 地形每隔多長重複一次，公尺
const BACK = 0.76;     // 其中多少落在車後
const FLOOR = -5.2;
const SURFACE = 12.5;

// 淺海和深海的光。依序是往上看、平視、往下看、陽光
const SHALLOW = { up: [0.18, 0.56, 0.63], mid: [0.020, 0.135, 0.168], low: [0.004, 0.030, 0.042], sun: [1.0, 1.08, 1.0], dense: 0.019 };
const DEEP = { up: [0.0095, 0.062, 0.112], mid: [0.0018, 0.0110, 0.0240], low: [0.0002, 0.0012, 0.0030], sun: [0.02, 0.07, 0.10], dense: 0.016 };

export const WATER = /* glsl */ `
  uniform vec3 uUpC, uMidC, uLowC, uSunC, uSunD;
  uniform float uDense, uDay, uHaze;
  vec3 water(vec3 d) {
    vec3 c = d.y > 0.0 ? mix(uMidC, uUpC, pow(d.y, 1.35)) : mix(uMidC, uLowC, 1.0 - exp(d.y * 3.2));
    float s = max(dot(d, uSunD), 0.0);
    c += uUpC * (pow(s, 7.0) * 0.42 + pow(s, 40.0) * 0.5);
    return mix(c, uMidC * 2.0, uHaze) * uDay; // 起霧時四面八方變成同一個顏色
  }
  vec3 veil(vec3 c, vec3 d, float dist) { return mix(water(d), c, exp(-dist * uDense)); }`;

const LIGHT = /* glsl */ `
  uniform sampler2D uWeb;
  uniform float uRun, uTide, uShaft;
  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
  vec2 under(vec3 p) { return p.xz + vec2(0.0, uRun) - uSunD.xz / uSunD.y * p.y; }
  float web(vec3 p) {
    vec2 q = under(p) * 0.085;
    return min(texture2D(uWeb, q + uTide * vec2(0.021, 0.013)).r, texture2D(uWeb, q * 1.31 - uTide * vec2(0.015, 0.019) + 0.37).r);
  }
  // 光柱：沿視線取幾個點，看水面的亮紋有沒有照到那裡
  float shafts(vec3 rd, float dist) {
    if (uShaft < 0.004) return 0.0;
    float far = min(dist, 46.0);
    float j = ign(gl_FragCoord.xy);
    float sum = 0.0;
    for (int i = 0; i < 6; i++) {
      float t = far * (float(i) + j) / 6.0;
      vec3 p = cameraPosition + rd * t;
      vec2 q = under(p) * 0.030;
      float s = textureLod(uWeb, q + uTide * 0.006, 3.6).r * 0.7 + textureLod(uWeb, q * 0.41 + 0.2, 3.0).r * 0.6;
      sum += s * s * exp(-t * uDense * 1.2) * smoothstep(-9.0, 10.0, p.y);
    }
    return sum / 6.0 * far * uShaft;
  }`;

const N2 = /* glsl */ `
  float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float vn(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.0), f.x), f.y);
  }
  vec2 slope(vec2 p) { float e = 0.3, a = vn(p); return vec2(vn(p + vec2(e, 0.0)) - a, vn(p + vec2(0.0, e)) - a) / e; }`;

// ── 玄武岩柱 ─────────────────────────────────────────
const rng = (seed) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const TAU = Math.PI * 2;
/** 在 z 方向可以接續的起伏 */
const roll = (z, k, p) => Math.sin((z / SPAN) * TAU * k + p);

/** 每根柱子的高度。回傳 null 代表這裡沒有柱子 */
function columnTop(x, z, r) {
  if (x < 0) {
    const d = -x - 6.6 + 2.6 * roll(z, 3, 0.4) + 1.7 * roll(z, 7, 2.1);
    if (d < 0) return r() < 0.10 && d > -1.6 ? FLOOR + 0.3 + r() * 0.5 : null;
    const foot = smooth(0, 4, d) * 1.5 + r() * r() * 1.8;
    const face = 4.6 + 1.5 * roll(z, 5, 4.0) + 0.7 * roll(z, 17, 1.0);
    const wall = smooth(face, face + 1.4, d) * (8.2 + 3.4 * roll(z, 2, 1.0) + 1.5 * roll(z, 7, 0.6));
    const ledge = smooth(face + 6, face + 7.6, d) * (3.2 + 1.6 * roll(z, 3, 2.2));
    return FLOOR + 0.3 + foot + wall + ledge + (wall > 1 ? (r() < 0.16 ? -r() * 3.4 : r() * 0.7) : 0);
  }
  // 鏡頭這一側：腳下的矮柱，以及偶爾從鏡頭前經過的一叢
  const tall = [[0.17, 5.6], [0.60, 5.3]].some(([f, cx]) => Math.hypot((z - f * SPAN) * 0.8, x - cx) < 1.35);
  if (tall) return 5.5 + r() * 3.4;
  const near = x - 6.4 + 1.8 * roll(z, 4, 1.2) + 1.2 * roll(z, 9, 0.3);
  if (near < 0) return null;
  return FLOOR + 0.25 + Math.round((smooth(0, 9, near) * 2.2 + r() * 0.7) / 0.5) * 0.5 + r() * 0.12;
}

/** 不規則的多邊形柱：先撒點，再切出每根柱子的地盤 */
function columns(x0, x1, pitch, seed) {
  const r = rng(seed);
  const nx = Math.round((x1 - x0) / pitch);
  const nz = Math.round(SPAN / (pitch * 0.87));
  const dz = SPAN / nz;
  const cell = (i, j) => {
    const jj = ((j % nz) + nz) % nz;
    const k = rng((i + 40) * 7919 + jj * 104729 + seed);
    k();
    return [x0 + (i + 0.5 + (jj % 2) * 0.5 + (k() - 0.5) * 0.5) * pitch, (j + 0.5 + (k() - 0.5) * 0.5) * dz];
  };
  const tops = new Map();
  const topOf = (i, j) => {
    const jj = ((j % nz) + nz) % nz;
    const key = i * 10000 + jj;
    if (!tops.has(key)) {
      const [x, z] = cell(i, jj);
      const k = rng((i + 3) * 15485863 + jj * 32452843 + seed);
      k();
      tops.set(key, i < 0 || i >= nx ? null : columnTop(x, z, k));
    }
    return tops.get(key);
  };
  const pos = [];
  const nor = [];
  const info = []; // 柱心 z、亂數、離鄰柱頂多高
  const idx = [];
  const quad = (a, b, c, d, n, iz, id, h0, h1) => {
    const o = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    for (let k = 0; k < 4; k++) nor.push(...n);
    info.push(iz, id, h0, iz, id, h0, iz, id, h1, iz, id, h1);
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const top = topOf(i, j);
      if (top === null) continue;
      const [cx, cz] = cell(i, j);
      let poly = [[-3, -3], [3, -3], [3, 3], [-3, 3]].map(([x, z]) => [x, z, null]);
      for (let di = -2; di <= 2; di++) {
        for (let dj = -2; dj <= 2; dj++) {
          if (!di && !dj) continue;
          const [ox, oz] = cell(i + di, j + dj);
          const X = ox - cx;
          const Z = oz - cz;
          const l = Math.hypot(X, Z);
          const m = l / 2;
          const nxx = X / l;
          const nzz = Z / l;
          const out = [];
          for (let k = 0; k < poly.length; k++) {
            const p = poly[k];
            const q = poly[(k + 1) % poly.length];
            const dp = p[0] * nxx + p[1] * nzz - m;
            const dq = q[0] * nxx + q[1] * nzz - m;
            if (dp <= 0) out.push(p);
            if ((dp <= 0) !== (dq <= 0)) {
              const f = dp / (dp - dq);
              const hit = [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
              // 第三個值記住這條邊隔壁是哪一根
              out.push(dp <= 0 ? [...hit, [i + di, j + dj]] : [...hit, p[2]]);
            }
          }
          poly = out;
        }
      }
      const id = r();
      const tx = (r() - 0.5) * 0.09;
      const tz = (r() - 0.5) * 0.09;
      const Y = (x, z) => top + x * tx + z * tz;
      const bevel = 0.03;
      const inner = poly.map(([x, z]) => {
        const l = Math.hypot(x, z) || 1;
        return [x - (x / l) * bevel, z - (z / l) * bevel];
      });
      const nTop = new THREE.Vector3(-tx, 1, -tz).normalize().toArray();
      const o = pos.length / 3;
      pos.push(cx, Y(0, 0), 0);
      nor.push(...nTop);
      info.push(cz, id, 9);
      inner.forEach(([x, z]) => {
        pos.push(cx + x, Y(x, z), z);
        nor.push(...nTop);
        info.push(cz, id, 9);
      });
      inner.forEach((_, k) => idx.push(o, o + 1 + ((k + 1) % inner.length), o + 1 + k));
      poly.forEach((p, k) => {
        const q = poly[(k + 1) % poly.length];
        const [x, z] = p;
        const [x2, z2] = q;
        const l = Math.hypot(x2 - x, z2 - z);
        if (l < 0.02) return;
        const n = [(z2 - z) / l, 0, -(x2 - x) / l];
        const a = inner[k];
        const b = inner[(k + 1) % inner.length];
        const y1 = Y(x, z) - bevel;
        const y2 = Y(x2, z2) - bevel;
        const nb = [n[0] * 0.7, 0.71, n[2] * 0.7];
        quad([cx + x, y1, z], [cx + x2, y2, z2], [cx + b[0], Y(...b), b[1]], [cx + a[0], Y(...a), a[1]], nb, cz, id, 5, 9);
        const side = p[2] ? topOf(...p[2]) : null;
        const base = side === null ? FLOOR - 0.3 : side - 0.12;
        if (base < Math.min(y1, y2)) quad([cx + x, base, z], [cx + x2, base, z2], [cx + x2, y2, z2], [cx + x, y1, z], n, cz, id, 0, y1 - base);
      });
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 3));
  g.setIndex(idx);
  return g;
}

export function buildSea(renderer, { phone, room }) {
  const scene = new THREE.Scene();
  const web = bakeWeb(renderer);
  scene.fog = new THREE.FogExp2(0x000000, 0); // 車上的小零件跟著車身一起進霧裡
  const V3 = () => ({ value: new THREE.Vector3() });
  const U = {
    uUpC: V3(), uMidC: V3(), uLowC: V3(), uSunC: V3(),
    uSunD: { value: new THREE.Vector3(0.36, 0.86, 0.36).normalize() },
    uDense: { value: 0.02 }, uDay: { value: 1 }, uHaze: { value: 0 },
    uWeb: { value: web }, uRun: { value: 0 }, uTide: { value: 0 }, uShaft: { value: 1 },
  };
  hullUniforms.uWeb.value = web;

  // 遠處的海水
  const inv = { value: new THREE.Matrix4() };
  const dome = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { ...U, uInv: inv },
    depthWrite: false,
    vertexShader: 'uniform mat4 uInv; varying vec3 vD; void main(){ vec4 a = uInv * vec4(position.xy, 1.0, 1.0); vD = a.xyz / a.w; gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: `varying vec3 vD;\n${WATER}\n${LIGHT}\nvoid main(){ vec3 d = normalize(vD); gl_FragColor = vec4(water(d) + vec3(0.60, 1.0, 0.98) * uDay * shafts(d, 60.0) * 0.048, 1.0); }`,
  }));
  dome.frustumCulled = false;
  dome.renderOrder = 3; // 只補沒有東西擋住的地方
  scene.add(dome);

  const shallow = new THREE.Group();
  scene.add(shallow);
  const wrapZ = `float z0 = mod(aInfo.x - uRun, ${SPAN.toFixed(1)}) - ${(SPAN * BACK).toFixed(1)};`;
  const stone = new THREE.ShaderMaterial({
    uniforms: U,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aInfo;
      uniform float uRun;
      varying vec3 vP, vN, vI;
      void main() {
        ${wrapZ}
        vP = position + vec3(0.0, 0.0, z0);
        vN = normal;
        vI = vec3(aInfo.yz, position.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP, vN, vI;
      ${WATER}
      ${LIGHT}
      ${N2}
      void main() {
        vec3 to = vP - cameraPosition;
        float dist = length(to);
        vec3 d = to / dist;
        vec3 n = normalize(vN);
        float top = smoothstep(0.78, 0.95, n.y);
        vec3 w = vP + vec3(0.0, 0.0, uRun);
        // 柱身的橫向裂縫，每根的位置都不同
        float len = 0.75 + vI.x * 0.9;
        float y = vI.z / len + vI.x * 13.0 + (vn(vec2(w.x + w.z, vI.z) * 1.7) - 0.5) * 0.08;
        float jd = min(fract(y), 1.0 - fract(y)) * len;
        float aw = max(fwidth(vI.z), 1e-3);
        float seg = fract(sin(floor(y + 0.5) * 12.99 + vI.x * 78.2) * 43758.5);
        float joint = (1.0 - smoothstep(0.006, 0.014 + aw * 1.5, jd)) * (1.0 - top) * clamp(0.02 / aw, 0.0, 1.0) * step(0.3, seg);
        float side = dot(w.xz, normalize(vec2(-vN.z, vN.x) + 1e-4));
        float grit = vn(vec2(side * 7.0, vI.z * 0.8)) * 0.45 + vn(vec2(side, vI.z) * 5.0) * 0.3 + vn(vec2(side, vI.z) * 23.0) * 0.25;
        float moss = smoothstep(0.42, 0.75, vn(w.xz * 0.35 + vI.z * 0.22) * 0.7 + grit * 0.4);
        float alb = (0.030 + 0.045 * vI.x) * (0.45 + 1.1 * grit);
        alb = mix(alb, alb * 2.1 + 0.012, moss * 0.7);
        alb = mix(alb, 0.15 * (0.4 + 1.1 * grit), top * 0.8);
        alb *= 1.0 - 0.75 * joint;
        n = normalize(n + (vec3(vn(w.yz * 5.0 + 3.0), vn(w.xz * 5.0), vn(w.xy * 5.0 + 7.0)) - 0.5) * 0.22);
        float ao = mix(0.25, 1.0, 1.0 - exp(-max(vI.y, 0.0) * 1.1));
        float sun = max(dot(n, uSunD), 0.0);
        float net = web(vP);
        vec3 c = uSunC * sun * (0.30 + net * 3.2) * ao * 2.9;
        c += (water(normalize(n + vec3(0.0, 0.35, 0.0))) * 1.25 + uMidC * 0.4) * ao;
        c *= alb * vec3(0.98, 1.0, 1.0) * 1.5;
        c *= mix(0.05, 1.0, smoothstep(1.5, 10.0, dist)); // 貼著鏡頭掠過的柱子只留剪影
        c = veil(c * uDay, d, dist) + vec3(0.60, 1.0, 0.98) * uDay * shafts(d, dist) * 0.048;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const cliff = new THREE.Mesh(columns(-34, -4.6, phone ? 1.35 : 0.98, 5), stone);
  const bank = new THREE.Mesh(columns(3.8, 24, phone ? 1.35 : 1.06, 11), stone);
  cliff.frustumCulled = bank.frustumCulled = false;
  shallow.add(cliff, bank);

  // 海床
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(220, 260).rotateX(-Math.PI / 2).translate(0, FLOOR, -50), new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec3 vP;
      ${WATER}
      ${LIGHT}
      ${N2}
      void main() {
        vec3 to = vP - cameraPosition;
        float dist = length(to);
        vec3 d = to / dist;
        vec2 w = vP.xz + vec2(0.0, uRun);
        float near = exp(-dist * 0.07);
        // 沙紋
        float a = w.y * 2.6 + w.x * 0.9 + vn(w * 0.35) * 7.0 + vn(w * 1.1) * 1.6;
        vec3 n = normalize(vec3(cos(a) * 0.22 * near * 0.4, 1.0, cos(a) * 0.22 * near) + vec3(slope(w * 0.5), 0.0).xzy * 0.2);
        float alb = (0.27 + 0.12 * vn(w * 0.22) + 0.06 * vn(w * 6.0)) * (0.86 + 0.14 * sin(a) * near);
        // 列車的影子
        float under0 = 1.0 - 0.6 * exp(-pow(max(0.0, abs(vP.x + 2.2) - 1.0) * 0.7, 2.0)) * smoothstep(1.0, -6.0, vP.z);
        vec3 c = uSunC * max(dot(n, uSunD), 0.0) * (0.30 + web(vP) * 3.2) * 1.9 * under0;
        c += water(vec3(0.0, 1.0, 0.0)) * 0.5 * under0;
        c = veil(c * alb * uDay, d, dist) + vec3(0.60, 1.0, 0.98) * uDay * shafts(d, dist) * 0.048;
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  bed.frustumCulled = false;
  bed.renderOrder = 1;
  shallow.add(bed);

  // 從水下往上看的水面
  const skin = new THREE.Mesh(new THREE.PlaneGeometry(700, 700).rotateX(Math.PI / 2).translate(0, SURFACE, 0), new THREE.ShaderMaterial({
    uniforms: U,
    side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec3 vP;
      ${WATER}
      ${LIGHT}
      ${N2}
      void main() {
        vec3 to = vP - cameraPosition;
        float dist = length(to);
        vec3 d = to / dist;
        vec2 w = vP.xz + vec2(0.0, uRun);
        vec2 q = w + (vec2(vn(w * 0.21), vn(w * 0.21 + 9.0)) - 0.5) * 1.5;
        vec2 s = slope(q * vec2(0.22, 0.42) + uTide * 0.12) * 0.22 + slope(q * vec2(0.85, 1.35) - uTide * 0.2) * 0.24 * exp(-dist * 0.012) + slope(q.yx * vec2(2.7, 1.9) + uTide * 0.3) * 0.20 * exp(-dist * 0.028) + slope(q * 6.1 - uTide * 0.4) * 0.12 * exp(-dist * 0.06);
        vec3 n = normalize(vec3(-s.x, 1.0, -s.y));
        float ci = clamp(dot(d, n), 0.0, 1.0);
        float st = 1.777 * (1.0 - ci * ci);
        // 超過臨界角就看不到天空，水面變成鏡子
        float open = 1.0 - smoothstep(0.60, 1.03, st);
        vec3 t = normalize(d * 1.333 + n * (sqrt(max(0.0, 1.0 - st)) - 1.333 * ci));
        vec3 air = mix(vec3(0.10, 0.42, 0.48), vec3(0.78, 1.08, 1.08), smoothstep(0.10, 0.95, t.y)) + uSunC * (pow(max(dot(t, normalize(vec3(0.48, 0.74, 0.48))), 0.0), 60.0) * 9.0);
        vec3 c = mix(water(reflect(d, -n)) * 1.05 / max(uDay, 1e-3), air, open) * uDay;
        c = veil(c, d, dist * 0.8) + vec3(0.60, 1.0, 0.98) * uDay * shafts(d, dist) * 0.048;
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  skin.frustumCulled = false;
  skin.renderOrder = 2;
  shallow.add(skin);

  // 車身的光：陽光加上海水的環境光
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.position.copy(U.uSunD.value).multiplyScalar(30);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1);
  scene.add(sun, hemi);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(20, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vD; void main(){ vec3 d = normalize(vD); float up = smoothstep(0.35, 0.95, d.y); vec3 c = mix(vec3(0.05, 0.16, 0.18), vec3(0.75, 1.1, 1.12) * 1.6, up); if (d.y < 0.0) c = mix(vec3(0.05, 0.16, 0.18), vec3(0.012, 0.04, 0.05), min(1.0, -d.y * 2.5)); gl_FragColor = vec4(c, 1.0); }',
  }));
  const envScene = new THREE.Scene();
  envScene.add(ball);
  scene.environment = room; // 先借攝影棚的反射，著色器才編得對；開場後換成海水的
  later(() => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(envScene, 0.02, 0.1, 100).texture;
    pmrem.dispose();
  });

  // 玻璃管道
  const glass = buildGlass({
    water: `${WATER}\n${LIGHT.replace('uniform float uRun, uTide, uShaft;', 'uniform float uTide, uShaft;')}\nvec3 around(vec3 d) { return water(d) * (0.55 + 1.5 * smoothstep(0.55, 1.0, d.y)); }`,
    extra: 'float top = max(dot(normalize(vec3(vP.xy, 0.0)), uSunD), 0.0); float net = web(vP) * top * uDay * uShaft; col += uSunC * net * 0.30; alpha = min(1.0, alpha + net * 0.10);',
    uniforms: U,
  });
  scene.add(glass.group);
  // 托著管道的支架，每三十公尺一座
  const arm = new THREE.Shape();
  const at = (deg, r) => [Math.cos((deg * Math.PI) / 180) * r, Math.sin((deg * Math.PI) / 180) * r];
  for (let i = 0; i <= 24; i++) arm[i ? 'lineTo' : 'moveTo'](...at(-152 + (124 * i) / 24, 2.72));
  arm.lineTo(...at(-28, 2.90));
  arm.quadraticCurveTo(1.15, -3.05, 0.42, -3.7);
  arm.lineTo(0.62, FLOOR - 0.3);
  arm.lineTo(-0.62, FLOOR - 0.3);
  arm.lineTo(-0.42, -3.7);
  arm.quadraticCurveTo(-1.15, -3.05, ...at(-152, 2.90));
  const pierGeo = new THREE.ExtrudeGeometry(arm, { depth: 0.6, bevelEnabled: false }).translate(0, 0, -0.3);
  const PIERS = SPAN / 30;
  const piers = new THREE.InstancedMesh(pierGeo, new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: `uniform float uRun; varying vec3 vP, vN; void main(){ float z0 = mod(float(gl_InstanceID) * 30.0 + 8.0 - uRun, ${SPAN.toFixed(1)}) - ${(SPAN * BACK).toFixed(1)}; vP = position + vec3(0.0, 0.0, z0); vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP, vN;
      ${WATER}
      ${LIGHT}
      void main() {
        vec3 to = vP - cameraPosition;
        float dist = length(to);
        vec3 d = to / dist, n = normalize(vN);
        vec3 c = uSunC * max(dot(n, uSunD), 0.0) * (0.3 + web(vP) * 1.8) * 1.6 + water(normalize(n + vec3(0.0, 0.2, 0.0))) * 1.2;
        gl_FragColor = vec4(veil(c * 0.10 * uDay, d, dist), 1.0);
      }`,
  }), PIERS);
  for (let i = 0; i < PIERS; i++) piers.setMatrixAt(i, new THREE.Matrix4());
  piers.frustumCulled = false;
  shallow.add(piers);

  // 深海：鯨魚和懸浮的微粒
  const whale = buildWhale(WATER, U);
  scene.add(whale.group);
  const snow = buildSnow(phone ? 1200 : 3000, U);
  scene.add(snow);

  const mix = (a, b, k) => a + (b - a) * k;
  const view = new THREE.Matrix4();
  return {
    scene,
    glass,
    whale,
    /** depth：0 淺海，1 深海 */
    update(renderer, camera, S) {
      const k = S.depth;
      for (const [u, key] of [[U.uUpC, 'up'], [U.uMidC, 'mid'], [U.uLowC, 'low'], [U.uSunC, 'sun']]) u.value.set(...SHALLOW[key].map((a, i) => mix(a, DEEP[key][i], k)));
      U.uDense.value = mix(SHALLOW.dense, DEEP.dense, k) + S.murk;
      U.uDay.value = S.day2;
      U.uRun.value = S.miles;
      U.uTide.value = S.tide;
      const haze = THREE.MathUtils.smoothstep(S.murk, 0.1, 0.62);
      U.uHaze.value = haze;
      U.uShaft.value = (1 - k) * S.day2 * (1 - haze);
      shallow.visible = k < 0.995 && S.murk < 0.6;
      glass.uniforms.uSoft.value = S.ribs;
      const rib = mix(0.34, 0.16, k) * S.day2;
      glass.uniforms.uRib.value.setRGB(rib * mix(0.72, 0.34, k), rib * mix(0.98, 0.72, k), rib);
      glass.uniforms.uShow.value = S.tubeOn * (1 - haze);
      // 車身
      sun.intensity = mix(2.3, 0.10, k) * S.day2;
      sun.color.setRGB(mix(0.86, 0.35, k), mix(1.0, 0.8, k), mix(0.98, 1.0, k));
      hemi.color.setRGB(mix(0.55, 0.10, k), mix(0.95, 0.42, k), mix(0.98, 0.70, k));
      hemi.groundColor.setRGB(0.02, 0.05, 0.06);
      hemi.intensity = mix(1.1, 0.5, k) * S.day2;
      scene.environmentIntensity = mix(0.85, 0.11, k) * S.day2;
      hullUniforms.uWebLevel.value = S.web * (1 - k);
      hullUniforms.uWebShift.value.set(S.tide * 0.021, S.miles * 0.0 + S.tide * 0.013);
      const m = U.uMidC.value;
      const f = S.day2 * (1 + haze);
      hullUniforms.uMist.value.set(m.x * f, m.y * f, m.z * f, U.uDense.value * (0.9 + haze));
      scene.fog.color.setRGB(m.x * f, m.y * f, m.z * f);
      scene.fog.density = 0.012 + haze * 1.2;
      whale.update(S);
      snow.visible = k > 0.3;
      snow.material.uniforms.uGlide.value = S.glide;
      snow.material.uniforms.uAmount.value = Math.min(1, Math.max(0, (k - 0.3) / 0.5));
      snow.material.uniforms.uPx.value = S.pixels;
      view.extractRotation(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
      inv.value.copy(view);
    },
    /** 回到陸上時，把車身上的海水效果關掉 */
    leave() {
      hullUniforms.uMist.value.set(0, 0, 0, 0);
      hullUniforms.uWebLevel.value = 0;
    },
  };
}

/** 深海裡往下飄的微粒 */
function buildSnow(count, U) {
  const r = rng(77);
  const pos = [];
  const seed = [];
  while (pos.length < count * 3) {
    const x = (r() - 0.5) * 44;
    const y = (r() - 0.35) * 34;
    if (Math.hypot(x, y) < 3.1) continue;
    pos.push(x, y, r() * 70);
    seed.push(r());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { ...U, uGlide: { value: 0 }, uAmount: { value: 0 }, uPx: { value: 900 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uGlide, uPx, uDense;
      varying float vA;
      void main() {
        vec3 p = position;
        p.z = mod(p.z - uGlide, 70.0) - 28.0;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float d = max(0.2, -mv.z);
        float size = uPx * (0.010 + 0.020 * aSeed * aSeed) / d;
        gl_PointSize = clamp(size, 1.5, 9.0);
        vA = min(1.0, size / 1.5) * exp(-d * uDense * 2.4) * smoothstep(0.6, 3.0, d) * (0.3 + 0.7 * aSeed) * mix(1.0, 0.35, smoothstep(3.0, 9.0, size));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying float vA; uniform float uAmount; uniform vec3 uUpC;
      void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4((uUpC * 2.8 + 0.03) * vA * uAmount * smoothstep(1.0, 0.0, r), 1.0); }`,
  }));
  m.frustumCulled = false;
  return m;
}
