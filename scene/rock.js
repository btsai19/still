// 中央線：一條貫穿山體的岩洞。岩層傾斜、黑白相間，只被管道裡的光照亮。
import * as THREE from 'three';
import { bake } from './bake.js';

const TILE = [60, 26];   // 貼圖蓋住的範圍，公尺
const DEEP = 1.15;       // 岩層凹凸的深度，公尺
const BEDS = 20;         // 走完一張貼圖，岩層往上爬幾層

const STRATA = /* glsl */ `
  const vec2 TILE = vec2(${TILE[0].toFixed(1)}, ${TILE[1].toFixed(1)});
  float h1(float n) { n = fract(n * 0.1031); n *= n + 33.33; n *= n + n; return fract(n); }
  float h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  // u 方向可以無縫接續的雜訊
  float pn(vec2 p, float per) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float x0 = mod(i.x, per), x1 = mod(i.x + 1.0, per);
    return mix(mix(h2(vec2(x0, i.y)), h2(vec2(x1, i.y)), f.x), mix(h2(vec2(x0, i.y + 1.0)), h2(vec2(x1, i.y + 1.0)), f.x), f.y);
  }
  // 回傳 x：高度，y：反照率
  vec2 strata(vec2 uv) {
    float v = uv.y * TILE.y;
    float s = v / 0.95 - uv.x * ${BEDS.toFixed(1)};
    s += sin(uv.x * 6.2831853 + v * 0.16) * 0.8 + sin(uv.x * 12.566371 - v * 0.27 + 1.3) * 0.28;
    s += (pn(vec2(uv.x * 9.0, v * 0.35), 9.0) - 0.5) * 0.6 + (pn(vec2(uv.x * 40.0, v * 1.6), 40.0) - 0.5) * 0.16;
    // 每一層厚薄不同
    float i = floor(s);
    float lo = (h1(mod(i, ${BEDS.toFixed(1)}) + 3.7) - 0.5) * 0.7;
    float hi = (h1(mod(i + 1.0, ${BEDS.toFixed(1)}) + 3.7) - 0.5) * 0.7;
    if (s < i + lo) { i -= 1.0; hi = lo; lo = (h1(mod(i, ${BEDS.toFixed(1)}) + 3.7) - 0.5) * 0.7; }
    else if (s > i + 1.0 + hi) { i += 1.0; lo = hi; hi = (h1(mod(i + 1.0, ${BEDS.toFixed(1)}) + 3.7) - 0.5) * 0.7; }
    float a = i + lo, b = i + 1.0 + hi;
    float thick = b - a;
    float f = (s - a) / thick;
    float id = mod(i, ${BEDS.toFixed(1)});
    // 層裡再分薄片
    float n = 1.0 + floor(h1(id + 11.3) * 5.0);
    float j = floor(f * n);
    float g = fract(f * n);
    float sub = id * 7.0 + j;
    float w = thick / n * 0.95;               // 薄片厚度，公尺
    float edge = min(g, 1.0 - g) * w;
    // 沿層裂成一塊塊
    float nb = floor(mix(16.0, 74.0, h1(sub + 5.1)));
    float bx = uv.x * nb + h1(sub + 9.4) + (pn(vec2(uv.x * 60.0, v * 2.0), 60.0) - 0.5) * 0.12;
    float bi = mod(floor(bx), nb);
    float bf = fract(bx);
    float crack = min(bf, 1.0 - bf) * TILE.x / nb;
    float block = h2(vec2(bi, sub));
    float h = 0.16 + 0.42 * h1(id + 1.9) + 0.2 * h1(sub + 2.3) + 0.30 * (block - 0.35);
    h -= 0.16 * exp(-edge / 0.045) + 0.20 * exp(-crack / 0.045) * step(0.3, h1(sub + bi * 3.3));
    float rough = pn(uv * vec2(60.0, 26.0), 60.0) * 0.5 + pn(uv * vec2(180.0, 78.0), 180.0) * 0.3 + pn(uv * vec2(540.0, 234.0), 540.0) * 0.2;
    h += (rough - 0.5) * 0.15;
    // 顏色：黑色片岩、灰岩，間隔著白色大理岩
    float kind = h1(id + 21.7);
    float alb = kind > 0.80 ? 0.46 : kind > 0.52 ? 0.135 : 0.05;
    alb *= 0.72 + 0.5 * h1(sub + 31.0);
    float fine = pn(vec2(uv.x * 14.0, s * 15.0), 14.0);
    alb = mix(alb, alb < 0.2 ? alb * 2.1 : alb * 0.55, smoothstep(0.60, 0.74, fine));
    // 石英脈：細、白、切過岩層
    float vein = abs(pn(vec2(uv.x * 11.0, v * 0.42 + 40.0), 11.0) - 0.5) + abs(pn(vec2(uv.x * 38.0, v * 1.5), 38.0) - 0.5) * 0.16;
    alb = mix(alb, 0.5, (1.0 - smoothstep(0.003, 0.010, vein)) * 0.3);
    alb *= 0.65 + 0.7 * rough;
    return vec2(clamp(h, 0.0, 1.0), alb);
  }`;

const BLOOM_IN = 'smoothstep(0.0, 1.0, (uLit * 1.35 * 190.0 - abs(vP.z)) / 60.0)'; // 光從車邊往兩頭亮開

/** 洞壁的半個截面：從底部中線往上到頂部中線 */
function boreGeometry(side) {
  const a = 7.4;
  const cy = 2.6;
  const up = 11;
  const dn = 7.6;
  const N = 2.5;
  const cols = 72;
  const rows = 150;
  const ring = [];
  let arc = 0;
  for (let i = 0; i <= cols * 8; i++) {
    const t = -Math.PI / 2 + (Math.PI * i) / (cols * 8);
    const c = Math.cos(t);
    const s = Math.sin(t);
    const x = a * Math.max(0, c) ** (2 / N);
    const y = cy + (s >= 0 ? up : dn) * Math.sign(s) * Math.abs(s) ** (2 / N);
    if (i) arc += Math.hypot(x - ring[i - 1][0], y - ring[i - 1][1]);
    ring.push([x, y, arc]);
  }
  const pts = Array.from({ length: cols + 1 }, (_, i) => {
    const want = (arc * i) / cols;
    let k = 1;
    while (k < ring.length - 1 && ring[k][2] < want) k++;
    const [p, q] = [ring[k - 1], ring[k]];
    const f = (want - p[2]) / Math.max(1e-6, q[2] - p[2]);
    return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, want];
  });
  const pos = [];
  const nor = [];
  const vs = [];
  const idx = [];
  for (let j = 0; j <= rows; j++) {
    const f = j / rows;
    const z = 26 - 236 * f ** 1.7;
    pts.forEach(([x, y, v], i) => {
      const [x0, y0] = pts[Math.max(0, i - 1)];
      const [x1, y1] = pts[Math.min(cols, i + 1)];
      const l = Math.hypot(x1 - x0, y1 - y0) || 1;
      pos.push(x * side, y, z);
      nor.push((-(y1 - y0) / l) * side, (x1 - x0) / l, 0); // 朝內
      vs.push(v);
      if (i && j) {
        const D = j * (cols + 1) + i;
        const C = D - 1;
        const B = D - cols - 1;
        const A = B - 1;
        idx.push(A, B, C, B, D, C);
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aV', new THREE.Float32BufferAttribute(vs, 1));
  g.setIndex(idx);
  g.userData.len = arc;
  return g;
}

export function buildRock(renderer, { phone }) {
  const w = phone ? 1536 : 3072;
  const h = phone ? 640 : 1280;
  const raw = bake(renderer, { w, h, mip: false, clampY: true, frag: `${STRATA}\nvoid main(){ gl_FragColor = vec4(strata(vUv), 0.0, 1.0); }` });
  const map = bake(renderer, {
    w,
    h,
    clampY: true,
    uniforms: { tH: { value: raw.texture }, uStep: { value: new THREE.Vector2(1 / w, 1 / h) } },
    frag: /* glsl */ `
      uniform sampler2D tH;
      uniform vec2 uStep;
      float H(vec2 o) { return texture2D(tH, vUv + o * uStep).r; }
      void main() {
        vec2 c = texture2D(tH, vUv).rg;
        vec2 m = vec2(${TILE[0].toFixed(1)}, ${TILE[1].toFixed(1)}) * uStep * 2.0;
        vec2 g = vec2(H(vec2(1, 0)) - H(vec2(-1, 0)), H(vec2(0, 1)) - H(vec2(0, -1))) * ${DEEP.toFixed(2)} / m;
        gl_FragColor = vec4(c, clamp(g, -3.0, 3.0));
      }`,
    done: () => raw.dispose(),
  }).texture;

  const U = { tRock: { value: map }, uSize: { value: new THREE.Vector2(w, h) }, uRun: { value: 0 }, uLit: { value: 0 }, uBlur: { value: 0.3 }, uPower: { value: 1 } };
  const group = new THREE.Group();
  for (const side of [1, -1]) {
    const geo = boreGeometry(side);
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { ...U, uSide: { value: side }, uLen: { value: geo.userData.len } },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute float aV;
        uniform float uRun, uSide, uLen;
        varying vec3 vP, vN;
        varying vec2 vS;
        varying float vEdge;
        void main() {
          // 岩洞的大起伏，跟著山體往後退
          float z = position.z + uRun + uSide * 23.0;
          float seam = smoothstep(0.0, 3.2, min(aV, uLen - aV));
          vec3 a = vec3(z * 0.105 + aV * 0.19, z * 0.236 - aV * 0.37 + 1.7, z * 0.51 + aV * 0.31 + 4.0);
          vec3 k = vec3(0.62, 0.40, 0.22);
          float d = dot(sin(a), k) * seam;
          vec3 c = cos(a) * k * seam;
          vec2 g = vec2(dot(c, vec3(0.105, 0.236, 0.51)), dot(c, vec3(0.19, -0.37, 0.31)));
          vec3 up = vec3(-normal.y * uSide, normal.x * uSide, 0.0) * -1.0;
          vN = normalize(normal - vec3(0.0, 0.0, 1.0) * g.x - up * g.y);
          vP = position + normal * d;
          vS = vec2(z, aV);
          vEdge = min(aV, uLen - aV);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vP, vN;
        varying vec2 vS;
        varying float vEdge;
        uniform sampler2D tRock;
        uniform float uLit, uBlur, uPower, uSide;
        uniform vec2 uSize;
        const vec2 TILE = vec2(${TILE[0].toFixed(1)}, ${TILE[1].toFixed(1)});
        const float DEEP = ${DEEP.toFixed(2)};
        void main() {
          float lit = ${BLOOM_IN};
          if (lit < 0.002) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
          vec3 N = normalize(vN);
          vec3 T = normalize(vec3(0.0, 0.0, 1.0) - N * N.z);
          vec3 B = cross(N, T) * uSide;
          vec3 to = cameraPosition - vP;
          float dist = length(to);
          vec3 V = to / dist;
          vec3 vt = vec3(dot(V, T), dot(V, B), dot(V, N));
          vec2 uv = vS / TILE;
          vec2 dx = dFdx(uv), dy = dFdy(uv);
          // 速度造成的殘影：只沿行進方向取平均
          vec2 smear = vec2(uBlur / TILE.x, 0.0);
          if (length(dx) > length(dy)) dx += sign(dx.x + 1e-6) * smear; else dy += sign(dy.x + 1e-6) * smear;

          // 沿視線往岩壁裡走，找到真正碰到的那一層
          vec2 slope = -vt.xy / max(vt.z, 0.16) * DEEP / TILE;
          // 找位置用便宜的取樣，最後上色才用完整的；遠處看不出深淺，少走幾步
          float lod = max(0.0, log2(min(length(dx * uSize), length(dy * uSize))));
          const int STEPS = 26;
          float st = 1.0 / mix(26.0, 6.0, smoothstep(12.0, 55.0, dist));
          // 比一步還窄的裂縫先抹平，不然會變成一條條梳齒
          lod = max(lod, log2(max(1.0, length(slope * st * uSize))) - 0.6);
          float depth = 0.0, prevH = 1.0, prevD = 0.0;
          float hh = textureLod(tRock, uv, lod).r;
          for (int i = 0; i < STEPS; i++) {
            if (1.0 - depth <= hh) break;
            prevH = hh; prevD = depth;
            depth += st;
            hh = textureLod(tRock, uv + slope * depth, lod).r;
          }
          float over = hh - (1.0 - depth);
          float under = (1.0 - prevD) - prevH;
          depth = mix(depth, prevD, clamp(over / max(1e-4, over + under), 0.0, 1.0));
          vec2 q = uv + slope * depth;
          vec4 r = textureGrad(tRock, q, dx, dy);
          vec3 n = normalize(N - T * r.z - B * r.w);

          // 光源是整條發亮的管道：從軸線垂直照過來
          vec3 P = vP - N * DEEP * depth;
          vec2 rad = vec2(0.0, 0.1) - P.xy;
          float R = length(rad);
          vec3 L = vec3(rad / R, 0.0);
          vec3 lt = vec3(dot(L, T), dot(L, B), max(dot(L, N), 0.12));
          vec2 ls = lt.xy / lt.z * DEEP / TILE;
          float shade = 1.0;
          float h0 = r.x + 0.02;
          float lodS = max(lod, log2(max(1.0, length(ls * 0.1 * uSize))) - 0.6);
          for (int i = 1; i <= 9; i++) {
            if (dist > 70.0) break;
            float f = float(i) / 9.0 * (1.0 - r.x) * 0.9;
            float hs = textureLod(tRock, q + ls * f, lodS).r;
            shade = min(shade, 1.0 - smoothstep(0.0, 0.10, hs - h0 - f));
          }
          float diff = max(dot(n, L), 0.0);
          vec3 H = normalize(L + V);
          float spec = pow(max(dot(n, H), 0.0), 26.0) * 0.10 + pow(1.0 - max(dot(n, V), 0.0), 4.0) * 0.02;
          float ao = mix(0.25, 1.0, smoothstep(0.05, 0.75, r.x));
          float a = r.y;
          vec3 alb = mix(vec3(0.86, 1.0, 1.02), vec3(1.0, 0.985, 0.94), smoothstep(0.06, 0.34, a)) * a;
          float fall = 1.0 / (0.6 + R * 0.40 + R * R * 0.070);
          vec3 c = vec3(0.88, 0.95, 1.0) * uPower * fall * (diff * shade * alb * 9.5 + spec * shade * (0.4 + a)) * ao;
          c += alb * 0.02 * ao * uPower;
          c *= exp(-max(0.0, -vP.z) * 0.011) * lit * smoothstep(0.1, 2.4, vEdge);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    m.frustumCulled = false;
    group.add(m);
  }
  group.visible = false;
  return { group, uniforms: U };
}
