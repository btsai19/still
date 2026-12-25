// 座頭鯨。身體用截面放樣，胸鰭和尾鰭是有厚度的翼面。
// 鯨魚自己的座標：吻端在 z = -7.5，尾鰭在 +7.5，肚子朝下，單位公尺。
// 牠大半是剪影，只有肚子被管道裡的光照到。
import * as THREE from 'three';

const L = 15;

// 沿身體的比例 s：半寬、背高、腹深
const BODY = [
  [0.000, 0.10, 0.05, 0.10],
  [0.012, 0.42, 0.16, 0.30],
  [0.040, 0.74, 0.27, 0.56],
  [0.090, 1.02, 0.38, 0.92],
  [0.160, 1.28, 0.56, 1.28],
  [0.240, 1.52, 0.86, 1.56],
  [0.320, 1.66, 1.10, 1.66],
  [0.400, 1.62, 1.20, 1.56],
  [0.500, 1.42, 1.18, 1.32],
  [0.600, 1.12, 1.04, 1.04],
  [0.700, 0.79, 0.84, 0.80],
  [0.800, 0.47, 0.62, 0.60],
  [0.880, 0.27, 0.46, 0.46],
  [0.940, 0.19, 0.34, 0.34],
  [0.985, 0.16, 0.16, 0.16],
  [1.000, 0.05, 0.05, 0.05],
];
const curve = (k) => {
  const pts = BODY.map((b) => new THREE.Vector2(b[0], b[k]));
  return (s) => {
    let i = 0;
    while (i < pts.length - 2 && s > pts[i + 1].x) i++;
    const p = (j) => pts[Math.min(pts.length - 1, Math.max(0, j))];
    const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    const h = c.x - b.x;
    const t = Math.min(1, Math.max(0, (s - b.x) / h));
    const m0 = i ? ((c.y - a.y) / (c.x - a.x)) * h : (c.y - b.y);
    const m1 = i < pts.length - 2 ? ((d.y - b.y) / (d.x - b.x)) * h : (c.y - b.y);
    const t2 = t * t;
    const t3 = t2 * t;
    return Math.max(0.005, (2 * t3 - 3 * t2 + 1) * b.y + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * c.y + (t3 - t2) * m1);
  };
};
const wide = curve(1);
const back = curve(2);
const belly = curve(3);
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** kind：0 身體、1 胸鰭、2 尾鰭。aUV 是各部位自己的座標 */
function sheet(rows, cols, at, kind, closed) {
  const lat = [];
  const pos = [];
  const uv = [];
  const k = [];
  const idx = [];
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j <= cols; j++) {
      const { p, u, v, w = 0 } = at(i / rows, j / cols);
      lat.push(w);
      pos.push(...p);
      uv.push(u, v);
      k.push(kind);
      if (i && j) {
        const D = i * (cols + 1) + j;
        const C = D - 1;
        const B = D - cols - 1;
        const A = B - 1;
        idx.push(A, C, B, B, C, D);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aUV', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(k, 1));
  g.setAttribute('aLat', new THREE.Float32BufferAttribute(lat, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (closed) {
    // 頭尾相接的那一排，法線取平均，才不會有一條縫
    const n = g.attributes.normal;
    for (let i = 0; i <= rows; i++) {
      const a = i * (cols + 1);
      const b = a + cols;
      const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z);
      n.setXYZ(b, v.x, v.y, v.z);
    }
  }
  return g;
}

// 頭部和下巴邊緣的瘤狀突起
const KNOBS = [];
for (let i = 0; i < 9; i++) for (const s of [-1, 1]) KNOBS.push([0.02 + i * 0.022, s * (1.42 - i * 0.03), 0.055]);
for (let i = 0; i < 6; i++) KNOBS.push([0.03 + i * 0.026, Math.PI, 0.05]);
for (let i = 0; i < 5; i++) for (const s of [-1, 1]) KNOBS.push([0.045 + i * 0.03, Math.PI - s * 0.5, 0.045]);

const bodyGeometry = () => sheet(220, 128, (f, g) => {
  const s = f ** 1.25;
  const a = (g - 0.5) * 2 * Math.PI; // 0 是肚子正中，±PI 是背
  const w = wide(s);
  const up = Math.abs(a) > Math.PI / 2;
  const h = up ? back(s) : belly(s);
  const n = up ? 2.0 : 2.15;
  let x = Math.sign(Math.sin(a)) * w * Math.abs(Math.sin(a)) ** (2 / n);
  let y = -Math.sign(Math.cos(a)) * h * Math.abs(Math.cos(a)) ** (2 / n);
  // 背鰭：一個小小的隆起
  if (up) y += 0.34 * Math.exp(-(((s - 0.655) / 0.030) ** 2)) * Math.exp(-(((Math.PI - Math.abs(a)) / 0.16) ** 2));
  // 尾柄上下收成稜
  const keel = smooth(0.7, 0.9, s);
  x *= 1 - keel * 0.35 * Math.abs(Math.cos(a)) ** 2;
  for (const [ks, ka, r] of KNOBS) {
    const ds = (s - ks) * L;
    const da = (a - ka) * w;
    const d2 = (ds * ds + da * da) / (r * r * 2.2);
    if (d2 < 6) {
      const l = Math.hypot(x, y) || 1;
      x += (x / l) * r * Math.exp(-d2);
      y += (y / l) * r * Math.exp(-d2);
    }
  }
  return { p: [x, y + 0.10 * Math.sin(s * Math.PI), -L / 2 + s * L], u: s, v: a, w: a * w };
}, 0, true);

/** 胸鰭：全長的三分之一，前緣一排瘤 */
const flipperGeometry = (side) => sheet(110, 44, (f, g) => {
  const u = f;
  const span = 4.9 * u;
  // 弦長和前緣的掃掠
  const chord = (0.92 + 0.42 * Math.sin(Math.min(1, u * 2.1) * Math.PI) * (1 - u) + 0.12 * u) * Math.sqrt(Math.max(0, 1 - u ** 5)) * (1 - 0.34 * u);
  const sweep = 0.30 * u + 1.35 * u * u;
  const th = g * 2 * Math.PI;
  const c = (1 - Math.cos(th)) / 2;                  // 0 前緣，1 後緣
  const root = 1 - smooth(0, 0.2, u);
  const thick = chord * 0.17 * (1 - 0.35 * u) * (1 + root * 1.5) * Math.sqrt(Math.max(0, c)) * (1 - c) * 1.9 + 0.006;
  const lead = (0.062 + 0.026 * Math.sin(u * 31)) * (0.5 + 0.5 * Math.cos((u + 0.035 * u * Math.sin(u * 9)) * 10.5 * 2 * Math.PI)) ** 2 * smooth(0.10, 0.2, u) * (1 - 0.35 * u);
  const scallop = 0.035 * Math.sin(u * 46) * u;
  const z = sweep - lead * (1 - c) ** 3 - root * root * 0.28 * (1 - c) + c * (chord + scallop + root * root * 0.42);
  const y = (Math.sin(th) >= 0 ? 1 : -1) * thick;
  const bend = -0.55 * u - 0.55 * u * u;             // 往下垂
  const rx = 1.18 + span * 0.955;
  return { p: [side * rx, -0.72 + bend + y, -L / 2 + 0.272 * L + z], u, v: Math.sin(th) >= 0 ? c : -c };
}, 1, true);

/** 尾鰭：左右各一片，後緣呈鋸齒，中間有缺口 */
const flukeGeometry = (side) => sheet(80, 40, (f, g) => {
  const u = f;
  const lead = 0.20 * u + 1.35 * u ** 1.5;           // 前緣往後掃
  const trail = 1.55 - 0.46 * Math.exp(-((u / 0.06) ** 2)) - 0.30 * Math.sin(u * Math.PI) ** 1.2 + 0.18 * u * u + (0.017 * Math.sin(u * 37 + 1) + 0.014 * Math.sin(u * 61 + side) + 0.010 * Math.sin(u * 97)) * smooth(0.08, 0.3, u);
  const chord = Math.max(0.012, trail - lead);
  const th = g * 2 * Math.PI;
  const c = (1 - Math.cos(th)) / 2;
  const thick = (0.115 * (1 - 0.8 * u) + 0.10 * Math.exp(-((u / 0.09) ** 2))) * Math.sqrt(Math.max(0, c)) * (1 - c) * 2.2 + 0.005;
  const y = (Math.sin(th) >= 0 ? 1 : -1) * thick;
  return { p: [side * 2.35 * u, y + 0.16 * u * u, L / 2 - 0.92 + lead + c * chord], u, v: Math.sin(th) >= 0 ? c : -c };
}, 2, true);

// 牠的航線和管道斜交。meet 從 0 到 1，中間最慢
const YAW = 0.40;
const spot = { p: new THREE.Vector3(), d: 0 };
export function whaleAt(S) {
  const u = 1 - 1.75 * S.meet;
  const d = 14 * u + 61 * u * u * u;
  spot.d = d;
  spot.p.set(S.px + Math.sin(YAW) * d, S.py + S.whaleY + d * d * 0.0042, S.pz + Math.cos(YAW) * d);
  return spot;
}

export function buildWhale(WATER, seaUniforms) {
  const U = {
    ...seaUniforms,
    uSwim: { value: 0 },    // 游動的相位
    uGlow: { value: 1 },    // 管道照上來的光
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: U,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec2 aUV;
      attribute float aKind, aLat;
      uniform float uSwim;
      varying vec3 vP, vN;
      varying vec2 vUv2;
      varying float vKind, vS, vLat;
      void main() {
        vLat = aLat;
        vec3 p = position;
        vec3 n = normal;
        float s = clamp((p.z + ${(L / 2).toFixed(1)}) / ${L.toFixed(1)}, 0.0, 1.12);
        // 胸鰭緩緩上下擺
        if (aKind > 0.5 && aKind < 1.5) {
          float u = aUV.x;
          float w = 0.17 * sin(uSwim * 0.8 + 0.9 - u * 1.1);
          p.y += w * u * u * 4.9 + 0.10 * u;
          n.x -= sign(p.x) * w * 2.0 * u * n.y;
          s = 0.30;
        }
        // 全身的波動，越靠近尾巴幅度越大
        float amp = 0.05 + 1.0 * pow(s, 2.6);
        float ph = uSwim - s * 3.4;
        float y0 = amp * sin(ph);
        float dy = (2.6 * pow(max(s, 0.001), 1.6) * sin(ph) - amp * 3.4 * cos(ph)) / ${L.toFixed(1)};
        p.y += y0;
        n.z -= dy * n.y;
        if (aKind > 1.5) {
          float lag = 0.30 * cos(ph - 0.5);
          p.y -= lag * (p.z - ${(L / 2 - 0.9).toFixed(1)}) * 0.8;
          p.y -= 0.16 * sin(ph - 0.8) * aUV.x * aUV.x;
        }
        vec4 w4 = modelMatrix * vec4(p, 1.0);
        vP = w4.xyz;
        vN = mat3(modelMatrix) * n;
        vUv2 = aUV;
        vKind = aKind;
        vS = s;
        gl_Position = projectionMatrix * viewMatrix * w4;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP, vN;
      varying vec2 vUv2;
      varying float vKind, vS, vLat;
      uniform float uGlow;
      ${WATER}
      float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float n3(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      void main() {
        vec3 to = vP - cameraPosition;
        float dist = length(to);
        vec3 d = to / dist;
        vec3 n = normalize(vN);
        if (dot(n, d) > 0.0) n = -n;
        vec3 q = vKind < 0.5 ? vec3(vUv2.x * 15.0, sin(vUv2.y) * 2.0, cos(vUv2.y) * 2.0) : vec3(vUv2.x * 6.0, vUv2.y * 1.3, vKind * 9.0);
        float blot = n3(q * 0.75 + 4.0) * 0.6 + n3(q * 2.1) * 0.3 + n3(q * 6.0) * 0.1;
        float alb = 0.045;
        float groove = 0.0;
        if (vKind < 0.5) {
          float a = abs(vUv2.y);
          // 喉腹褶：從下巴到肚臍，一道道縱向的溝
          float zone = smoothstep(1.32, 1.12, a) * smoothstep(0.012, 0.05, vUv2.x) * smoothstep(0.56, 0.40, vUv2.x + a * 0.06);
          float t = vLat * 6.2 + sin(vUv2.x * 9.0) * 0.12;
          float f = abs(fract(t) - 0.5) * 2.0;
          float aw = fwidth(t) * 2.0;
          groove = smoothstep(0.72 - aw, 0.93 + aw, f) * zone * clamp(1.4 - aw, 0.0, 1.0);
          float pale = smoothstep(1.35, 0.5, a) * smoothstep(0.66, 0.2, vUv2.x);
          alb = mix(alb, 0.22, pale * smoothstep(0.34, 0.66, blot + 0.10));
          n = normalize(n + normalize(vec3(cos(vUv2.y), sin(vUv2.y), 0.0)) * zone * (fract(t) - 0.5) * 0.55 * clamp(1.2 - aw, 0.0, 1.0));
        } else if (vKind < 1.5) {
          float under = step(vUv2.y, 0.0);
          float worn = 0.62 + 0.5 * n3(vec3(vUv2.x * 9.0, vUv2.y * 2.2, 3.0)) - 0.25 * n3(vec3(vUv2.x * 42.0, vUv2.y * 7.0, 8.0));
          alb = mix(0.05, 0.30 * worn, under * smoothstep(0.32, 0.60, blot + 0.10));
          alb = mix(alb, 0.24, smoothstep(0.14, 0.02, abs(vUv2.y)) * 0.5);
          alb *= mix(1.0, 0.55, smoothstep(0.55, 1.0, abs(vUv2.y)));
          alb = mix(alb, 0.055, smoothstep(0.24, 0.05, vUv2.x));
        } else {
          float under = step(vUv2.y, 0.0);
          float c = abs(vUv2.y);
          alb = mix(0.045, 0.30, under * smoothstep(0.40, 0.62, blot + 0.12) * smoothstep(1.0, 0.72, c) * smoothstep(0.0, 0.16, c) * smoothstep(0.96, 0.7, vUv2.x) * smoothstep(0.05, 0.30, vUv2.x + c * 0.10));
        }
        // 藤壺
        float barn = smoothstep(0.70, 0.92, n3(q * 15.0)) * smoothstep(0.50, 0.75, n3(q * 1.4 + 9.0)) * smoothstep(0.5, 0.15, vS);
        alb = mix(alb, 0.24, barn * 0.5);
        alb *= 1.0 - 0.82 * groove;

        // 上面來的海光、下面管道的光
        vec3 c = uUpC * (0.5 + 0.5 * n.y) * (0.35 + 0.65 * max(n.y, 0.0)) * 1.4 + uMidC * 0.35;
        vec2 rad = -vP.xy;
        float R = length(rad);
        vec3 lt = vec3(rad / R, 0.0);
        float wrap = max(0.0, dot(n, lt) * 0.92 + 0.08);
        wrap *= wrap;
        c += vec3(0.62, 0.86, 1.0) * uGlow * 1.5 * wrap / (1.0 + R * R * 0.035) * exp(-R * 0.05);
        c *= alb;
        // 逆光的邊
        c += uUpC * pow(1.0 - max(dot(n, -d), 0.0), 3.5) * 0.10 * (0.5 + 0.5 * n.y);
        gl_FragColor = vec4(veil(c * uDay, d, dist), 1.0);
      }`,
  });
  const group = new THREE.Group();
  for (const g of [bodyGeometry(), flipperGeometry(1), flipperGeometry(-1), flukeGeometry(1), flukeGeometry(-1)]) {
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    group.add(m);
  }
  group.visible = false;
  return {
    group,
    uniforms: U,
    update(S) {
      group.visible = S.whale > 0.001 && S.depth > 0.3;
      if (!group.visible) return;
      U.uSwim.value = S.swim;
      U.uGlow.value = S.whaleGlow;
      const w = whaleAt(S);
      group.position.copy(w.p);
      group.rotation.set(-Math.atan(w.d * 0.0084), YAW, S.whaleRoll, 'YXZ');
      group.updateMatrixWorld();
    },
  };
}
