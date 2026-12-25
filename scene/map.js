// 路網圖：一塊深銀色的立體台灣。地形是真的（ETOPO 2022），光從太平洋那側升起來。
import * as THREE from 'three';
import { STATIONS } from '../config.js';
import { bake } from './bake.js';
import { LINE, REST, buildPrinter } from './printer.js';
import { CARD, GRID, PLATE, REACH, SOURCE, STILL, TRACKS, place, tripAt } from './network.js';

const deg = THREE.MathUtils.degToRad;
const TALL = 2.6;              // 高度放大的倍數，山才看得出來
const METER = TALL / 10000;    // 1 公尺在地圖上多高
const SPAN = [PLATE.x1 - PLATE.x0, PLATE.z1 - PLATE.z0];

/** 併進主要的狀態物件 */
export const MAP_STATE = {
  iris: 0, irisOn: 0,                         // 最後一圈肋縮成花蓮站
  fly: 0,                                     // 鏡頭：0 貼近花蓮外海，1 正上方
  dawn: 0, sunlight: 0,                       // 光的高度、強度
  spread: 0,                                  // 四條線從花蓮往外亮到哪裡
  trace: 0,                                   // 示範行程走到哪裡
  clear: 0,                                   // 地圖上的站名退場
  card: 0, plate: 0, ink: 0,                  // 車票：鏡頭拉遠、海變成金屬、字的光從上往下出現
};

/** 還原地形檔：先解壓縮，再把鄰格的差加回來 */
async function loadHeights(url, tries = 3) {
  let res;
  try {
    res = await fetch(url);
    if (!res.ok) throw new Error(`地形檔讀取失敗 ${res.status}`);
  } catch (err) {
    if (tries <= 1) throw err;
    await new Promise((r) => { setTimeout(r, 1500); });
    return loadHeights(url, tries - 1);
  }
  const raw = new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const { w, h } = GRID;
  const n = w * h;
  const q = new Int16Array(n);
  const out = new Uint16Array(n * 2);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const p = x && y ? q[i - 1] + q[i - w] - q[i - w - 1] : x ? q[i - 1] : y ? q[i - w] : 0;
      q[i] = p + (raw[i] | (raw[n + i] << 8));
      out[i * 2] = THREE.DataUtils.toHalfFloat(q[i] * 2 * METER);
      out[i * 2 + 1] = q[i] > 0 ? 15360 : 0; // 半精度的 1
    }
  }
  const t = new THREE.DataTexture(out, w, h, THREE.RGFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const CELL = [SPAN[0] / GRID.w, SPAN[1] / GRID.h];

/** 車票的輪廓：圓角長方形，out 是往外或往內幾單位。回傳 [x, z, 法線x, 法線z] */
function outline(out) {
  const { x0, z0, w, h, r } = CARD;
  const pts = [];
  for (const [cx, cz, a0] of [[x0 + w - r, z0 + r, -90], [x0 + w - r, z0 + h - r, 0], [x0 + r, z0 + h - r, 90], [x0 + r, z0 + r, 180]]) {
    for (let i = 0; i <= 12; i++) {
      const a = deg(a0 + (i / 12) * 90);
      pts.push([cx + Math.cos(a) * (r + out), cz + Math.sin(a) * (r + out), Math.cos(a), Math.sin(a)]);
    }
  }
  return pts;
}
const CHAMFER = 0.16;
/** 正面 */
function cardFace(y) {
  const pts = outline(-CHAMFER);
  const pos = [CARD.x0 + CARD.w / 2, y, CARD.z0 + CARD.h / 2];
  const idx = [];
  pts.forEach(([x, z], i) => { pos.push(x, y, z); idx.push(0, ((i + 1) % pts.length) + 1, i + 1); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}
/** 側面：上片、中間發光的縫、下片。lit 是發不發光 */
function cardSide(top) {
  const pos = [], nor = [], lit = [], idx = [];
  const T = 0.92;
  // [外擴, 深度] 起訖、法線朝上多少、發光
  for (const [o0, y0, o1, y1, up, on] of [
    [-CHAMFER, 0, 0, CHAMFER, 0.7071, 0], [0, CHAMFER, 0, T * 0.42, 0, 0], [-0.03, T * 0.42, -0.03, T * 0.58, 0, 1], [0, T * 0.58, 0, T - CHAMFER, 0, 0], [0, T - CHAMFER, -CHAMFER, T, -0.7071, 0],
  ]) {
    const a = outline(o0);
    const b = outline(o1);
    const base = pos.length / 3;
    const flat = Math.sqrt(1 - up * up);
    a.forEach((p, i) => {
      for (const [q, y] of [[p, y0], [b[i], y1]]) {
        pos.push(q[0], top - y, q[1]);
        nor.push(q[2] * flat, up, q[3] * flat);
        lit.push(on);
      }
      const j = (i + 1) % a.length;
      idx.push(base + i * 2, base + j * 2, base + i * 2 + 1, base + j * 2, base + j * 2 + 1, base + i * 2 + 1);
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aLit', new THREE.Float32BufferAttribute(lit, 1));
  g.setIndex(idx);
  return g;
}

export function buildMap(renderer, { phone }) {
  const heights = { value: null };
  const arrived = () => heights.value !== null;
  const loaded = loadHeights(new URL('../assets/map/taiwan.bin', import.meta.url)).then((t) => { heights.value = t; });

  // 高度、兩個方向的坡度、海陸
  const relief = bake(renderer, {
    w: GRID.w,
    h: GRID.h,
    clampY: true,
    ready: arrived,
    uniforms: { tRaw: heights },
    frag: /* glsl */ `
      uniform sampler2D tRaw;
      const vec2 PX = vec2(1.0 / ${GRID.w}.0, 1.0 / ${GRID.h}.0);
      float H(float x, float y) { return texture2D(tRaw, vUv + PX * vec2(x, y)).r; }
      void main() {
        float s = 0.0, w = 0.0, c = 0.0;
        for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
          float k = exp(-float(i * i + j * j) * 0.45);
          vec2 t = texture2D(tRaw, vUv + PX * vec2(float(i), float(j))).rg;
          s += t.r * k; c += t.g * k; w += k;
        }
        float dx = (H(1.,-1.) + 2. * H(1.,0.) + H(1.,1.) - H(-1.,-1.) - 2. * H(-1.,0.) - H(-1.,1.)) / 8.0;
        float dz = (H(-1.,1.) + 2. * H(0.,1.) + H(1.,1.) - H(-1.,-1.) - 2. * H(0.,-1.) - H(1.,-1.)) / 8.0;
        gl_FragColor = vec4(mix(s / w, H(0., 0.), 0.55), dx / ${CELL[0].toFixed(6)}, dz / ${CELL[1].toFixed(6)}, c / w);
      }`,
  });
  // 山谷收不到天光的地方、離海岸多近
  const shade = bake(renderer, {
    w: GRID.w,
    h: GRID.h,
    clampY: true,
    ready: arrived,
    done: () => heights.value.dispose(),
    uniforms: { tRelief: { value: relief.texture } },
    frag: /* glsl */ `
      uniform sampler2D tRelief;
      void main() {
        float h0 = textureLod(tRelief, vUv, 0.0).r;
        float sky = 0.0;
        for (int a = 0; a < 16; a++) {
          float t = float(a) * 0.39269908;
          vec2 d = vec2(cos(t), sin(t));
          float top = 0.0;
          for (int i = 1; i <= 9; i++) {
            float r = 0.055 * pow(1.52, float(i));
            float h = textureLod(tRelief, vUv + d * r / vec2(${SPAN[0].toFixed(3)}, ${SPAN[1].toFixed(3)}), float(i) * 0.4).r;
            top = max(top, (h - h0) / r);
          }
          sky += 1.0 - top / sqrt(1.0 + top * top);
        }
        float near = textureLod(tRelief, vUv, 3.0).a * 0.4 + textureLod(tRelief, vUv, 4.0).a * 0.35 + textureLod(tRelief, vUv, 5.2).a * 0.25;
        gl_FragColor = vec4(sky / 16.0, near, 0.0, 1.0);
      }`,
  });

  const U = {
    tRelief: { value: relief.texture },
    tShade: { value: shade.texture },
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uKey: { value: 0 },
    uSky: { value: 0 },
    uLamp: { value: [0, 1, 2].map(() => new THREE.Vector4(0, 0, 1, 0)) }, // 起站、終站、列車
    uRipple: { value: new THREE.Vector4(0, 0, 0, 0) },
    uAir: { value: 0 },        // 貼近地面時的薄霧
    // 車票
    tMark: { value: null },    // 票面的字
    uPlate: { value: 0 },
    uInk: { value: 0 },
    uMode: { value: 0 },       // 0 還沒印，1 印製中，2 印好了
    uFeed: { value: 0 },       // 票往機器裡退了多少
    uClip: { value: 1000 },    // 超過這條線就在機器裡
    uBand: { value: new THREE.Vector4(0, 0, 0, 1) }, // 正在印的那一道：起、訖、印頭在哪、往哪邊走
    uRise: { value: 0 },       // 山隆起到哪裡
    uHot: { value: 0 },        // 剛印好的地方還有多亮
    uBar: { value: new THREE.Vector2(0, 0) }, // 頭頂長燈的位置
  };
  const seg = phone ? [204, 240] : [408, 480];
  // 同一份材質：預設是路網圖的黑海，CARD 是車票，FLAT 是車票上沒有地形的部分
  const landMaterial = (defines) => new THREE.ShaderMaterial({
      uniforms: U,
      defines,
      vertexShader: /* glsl */ `
        uniform sampler2D tRelief;
        varying vec2 vMap;
        varying vec3 vW;
        #ifdef CARD
        uniform float uMode, uFeed, uRise;
        varying float vUp;
        #endif
        void main() {
          vMap = (position.xz - vec2(${PLATE.x0.toFixed(4)}, ${PLATE.z0.toFixed(4)})) / vec2(${SPAN[0].toFixed(4)}, ${SPAN[1].toFixed(4)});
          vec3 p = position;
          #ifndef FLAT
          p.y = max(0.0, textureLod(tRelief, vMap, 0.0).r);
          #endif
          #ifdef CARD
          // 印製中：平的金屬離開印頭之後，山才隆起來
          vUp = uMode > 0.5 && uMode < 1.5 ? smoothstep(0.0, 7.0, uRise - p.z) : 1.0;
          p.y *= vUp;
          #endif
          vW = p;
          #ifdef CARD
          p.z += uFeed;
          #endif
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tRelief, tShade;
        uniform vec3 uSun;
        uniform float uKey, uSky, uAir;
        uniform vec4 uLamp[3], uRipple;
        varying vec2 vMap;
        varying vec3 vW;
        const vec2 SPAN = vec2(${SPAN[0].toFixed(4)}, ${SPAN[1].toFixed(4)});
        #ifdef CARD
        #define LAMP * mix(fade, 1.0, uPlate) * made
        varying float vUp;
        uniform sampler2D tMark;
        uniform float uPlate, uInk, uMode, uFeed, uClip, uRise, uHot;
        uniform vec4 uBand;
        uniform vec2 uBar;
        const vec4 FACE = vec4(${CARD.x0.toFixed(3)}, ${CARD.z0.toFixed(3)}, ${CARD.w.toFixed(1)}, ${CARD.h.toFixed(1)});
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
        }
        // 頭頂一支長燈，在金屬上映出一道柔和的亮帶
        float bar(vec3 n, vec3 v, float rough) {
          vec2 h = normalize(normalize(vec2(46.0, uBar.y - vW.z)) + normalize(v.yz));
          float a = atan(h.y, h.x) - atan(n.z, max(n.y, 0.05));
          float x = (vW.x - uBar.x) / 30.0;
          return exp(-a * a / (rough * rough)) * exp(-x * x) * max(0.0, 1.0 - abs(n.x) * 0.8);
        }
        #else
        #define LAMP
        #endif
        // 往光的方向走，看有沒有被山擋住
        float shadow(float h0) {
          vec2 dir = uSun.xz / SPAN;
          float open = 1.0, t = 0.05;
          for (int i = 0; i < 22; i++) {
            float ray = h0 + 0.012 + uSun.y * t;
            if (ray > 1.02) break;
            float h = textureLod(tRelief, vMap + dir * t, clamp(log2(t * 2.2), 0.0, 3.0)).r;
            open = min(open, 0.5 + (ray - h) / (0.02 + t * 0.055));
            if (open <= 0.0) break;
            t *= 1.27;
          }
          return smoothstep(0.0, 1.0, open);
        }
        void main() {
          #ifdef FLAT
          vec4 r = vec4(-1.0, 0.0, 0.0, 0.0);
          vec2 s = vec2(1.0, 0.0);
          #else
          vec4 r = texture2D(tRelief, vMap);
          vec2 s = texture2D(tShade, vMap).rg;
          #endif
          float land = smoothstep(0.44, 0.60, r.a);
          #ifdef CARD
          if (vW.z + uFeed > uClip) discard;
          // done：印頭走過了沒。made：這塊金屬上有沒有東西（還沒印之前先給人看草稿，所以是有）
          float done = step(1.5, uMode), made = 1.0;
          if (uMode > 0.5 && uMode < 1.5) {
            float swept = smoothstep(-0.12, 0.12, (uBand.z - vW.x) * uBand.w);
            done = made = vW.z < uBand.x ? 1.0 : vW.z < uBand.y ? swept : 0.0;
          }
          land *= made;
          s.g *= made;
          r.gb *= vUp;
          vec3 v = normalize(cameraPosition - vW - vec3(0.0, 0.0, uFeed));
          #else
          vec3 v = normalize(cameraPosition - vW);
          #endif
          vec3 n = normalize(vec3(-r.g, 1.0, -r.b));
          float ao = s.r * s.r;
          // 刀具一層層銑過留下的細紋，沿著等高線走，遠看會消失
          float step0 = max(r.r, 0.0) * 74.0;
          float fine = fwidth(step0);
          float cut = (abs(fract(step0) - 0.5) * 2.0 - 0.5) * (1.0 - smoothstep(0.16, 0.62, fine)) * smoothstep(0.03, 0.12, length(r.gb));
          n = normalize(n + vec3(r.g, 0.0, r.b) * cut * 0.34);
          float lit = uKey > 0.001 ? shadow(max(r.r, 0.0)) : 0.0;
          // 陸地：和車身一樣的消光深銀
          vec3 h = normalize(uSun + v);
          float dif = max(dot(n, uSun), 0.0);
          float nh = max(dot(n, h), 0.0);
          float spec = pow(nh, 34.0) * 1.5 + pow(nh, 8.0) * 0.30;
          vec3 metal = vec3(0.150, 0.155, 0.161);
          vec3 col = metal * (dif * 1.0 + spec) * (1.0 - 0.16 * max(0.0, cut)) * lit * uKey * vec3(0.97, 0.99, 1.0);
          col += metal * ao * (0.32 + 0.68 * n.y) * uSky;
          // 海：黑玻璃，底下隱約看得到海床的起伏
          float depth = clamp(-r.r / ${(4200 * METER).toFixed(4)}, 0.0, 1.0);
          vec3 bed = normalize(vec3(-r.g * 0.8, 1.0, -r.b * 0.8));
          float floorLit = max(dot(bed, normalize(uSun + vec3(0.0, 0.5, 0.0))), 0.0);
          vec3 sea = vec3(0.030, 0.034, 0.038) * exp(-depth * 5.0) * floorLit * (uKey * 0.55 + uSky * 0.8);
          sea += vec3(0.020, 0.023, 0.026) * s.g * (uKey * 0.6 + uSky);
          col = mix(sea, col, land);
          #ifdef CARD
          // 海變成車票的表面：消光深灰的金屬，橫向有極細的拉絲
          float hairs = noise(vec2(vW.x * 0.35, vW.z * 34.0)) * 0.6 + noise(vec2(vW.x * 0.9 + 7.0, vW.z * 90.0)) * 0.4 - 0.5;
          vec3 np = normalize(vec3(0.0, 1.0, hairs * 0.09));
          vec3 face = vec3(0.0100, 0.0104, 0.0110) + vec3(0.088, 0.091, 0.095) * bar(np, v, 0.15) + vec3(0.026, 0.027, 0.0285) * bar(np, v, 0.42);
          vec2 e0 = (vW.xz - vec2(-1.6, 0.6)) / vec2(16.0, 21.5);
          col *= 1.0 - (1.0 - land) * smoothstep(0.35, 1.0, length(e0));
          col = mix(col, face * (1.0 + hairs * 0.16) * (1.0 - s.g * 0.30), (1.0 - land) * uPlate);
          col += land * uPlate * metal * ao * bar(n, v, 0.55) * 1.1;
          #endif
          // 板子的邊緣退進黑裡
          vec2 e = (vW.xz - vec2(-1.6, 0.6)) / vec2(16.0, 21.5);
          float fade = 1.0 - (1.0 - land) * smoothstep(0.35, 1.0, length(e));
          // 車站和列車的光，照在四周的山上
          for (int i = 0; i < 3; i++) {
            vec4 L = uLamp[i];
            if (L.w <= 0.001) continue;
            vec3 to = vec3(L.x, max(r.r, 0.0) * 0.35 + 0.55, L.y) - vec3(vW.x, max(r.r, 0.0), vW.z);
            float d2 = dot(to.xz, to.xz) / (L.z * L.z);
            float f = exp(-d2 * 1.6) + 0.22 / (1.0 + d2 * d2 * 1.2);
            float c = 0.35 + 0.65 * max(dot(n, normalize(to)), 0.0);
            col += mix(vec3(0.05, 0.055, 0.06) * exp(-depth * 3.0), metal * (0.5 + 0.5 * ao), land) * c * f * L.w LAMP;
          }
          // 按下車站時，一圈光往外推過地面
          if (uRipple.w > 0.001) {
            float d = distance(vW.xz, uRipple.xy);
            float edge = (d - uRipple.z) / (0.16 + uRipple.z * 0.10);
            float ring = exp(-edge * edge) + 0.25 * exp(-max(0.0, -edge) * 0.7) * step(d, uRipple.z);
            float face = 0.35 + 0.65 * max(0.0, dot(n, normalize(vec3(uRipple.x - vW.x, 0.8, uRipple.y - vW.z))));
            col += mix(vec3(0.035, 0.038, 0.041), metal, land) * ring * face * uRipple.w LAMP;
          }
          #ifdef CARD
          // 字：還沒刻之前只是一層淡淡的光；刻過之後是露出來的亮金屬
          vec2 q = (vW.xz - FACE.xy) / FACE.zw;
          vec2 muv = vec2(q.x, 1.0 - q.y);
          float m = texture2D(tMark, muv).r;
          vec2 e1 = vec2(1.7 / 1500.0, 0.0), e2 = vec2(0.0, 1.7 / 2400.0);
          vec2 g = vec2(texture2D(tMark, muv + e1).r - texture2D(tMark, muv - e1).r, texture2D(tMark, muv - e2).r - texture2D(tMark, muv + e2).r);
          float shown = smoothstep(0.0, 0.05, uInk * 1.06 - q.y);
          col += (1.0 - done) * made * m * shown * vec3(0.125, 0.134, 0.142);
          vec3 nt = normalize(vec3(g.x * 0.8, 1.0, g.y * 0.8));
          vec3 raw = vec3(0.27, 0.278, 0.286) + vec3(0.42, 0.43, 0.44) * bar(nt, v, 0.5);
          col = mix(col, raw * (1.0 - 0.45 * clamp(-g.y, 0.0, 1.0)), m * done);
          col += done * clamp(g.y, 0.0, 1.0) * (1.0 - m) * 0.10;
          if (uHot > 0.001) {
            // 剛印好的地方還亮著，離印頭越遠越冷。看得出一道一道的橫紋
            vec3 white = vec3(0.86, 0.94, 1.0);
            float dx = vW.x - uBand.z, inBand = step(uBand.x, vW.z) * step(vW.z, uBand.y);
            float cool = exp(-max(0.0, uRise - vW.z) * 0.16);
            float weave = 0.72 + 0.28 * sin(vW.z * 19.0);
            col += white * uHot * done * cool * weave * (m * 1.5 + land * 0.10);
            col += white * uHot * done * inBand * exp(-abs(dx) * 0.16) * weave * (m * 2.2 + land * 0.20);
            // 印頭正下方的一條光，和它照亮的金屬
            col += white * uHot * inBand * exp(-dx * dx * 30.0) * (1.1 + 3.0 * m);
            float dz = vW.z - (uBand.x + uBand.y) * 0.5;
            col += (metal * 1.1 + vec3(0.03)) * uHot * step(uBand.x + 0.01, uBand.y) * exp(-dx * dx * 0.022 - dz * dz * 0.045);
          }
          #endif
          col = mix(col, vec3(0.010, 0.0112, 0.0125) * (uKey + uSky), 1.0 - exp(-max(0.0, distance(cameraPosition, vW) - 6.0) * uAir));
          #ifndef CARD
          col *= fade;
          #endif
          gl_FragColor = vec4(col, 1.0);
        }`,
  });
  const patch = new THREE.PlaneGeometry(SPAN[0], SPAN[1], ...seg).rotateX(-Math.PI / 2).translate((PLATE.x0 + PLATE.x1) / 2, 0, (PLATE.z0 + PLATE.z1) / 2);
  const ground = new THREE.Mesh(patch, landMaterial({}));
  ground.frustumCulled = false;

  // ── 車票：同一塊地形，外面多一圈金屬 ──
  const card = new THREE.Group();
  const top = new THREE.Mesh(patch, landMaterial({ CARD: 1 }));
  const flat = new THREE.Mesh(cardFace(-0.02), landMaterial({ CARD: 1, FLAT: 1 }));
  const side = new THREE.Mesh(cardSide(-0.02), new THREE.ShaderMaterial({
    uniforms: { uPlate: U.uPlate, uBar: U.uBar, uFeed: U.uFeed, uClip: U.uClip },
    vertexShader: 'uniform float uFeed; attribute float aLit; varying vec3 vN, vW; varying float vLit; void main(){ vN = normal; vW = position; vLit = aLit; gl_Position = projectionMatrix * modelViewMatrix * vec4(position + vec3(0.0, 0.0, uFeed), 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec3 vN, vW;
      varying float vLit;
      uniform float uPlate, uFeed, uClip;
      uniform vec2 uBar;
      void main() {
        if (vW.z + uFeed > uClip) discard;
        vec3 n = normalize(vN);
        float key = max(0.0, dot(n, normalize(vec3(0.55, 0.62, 0.45))));
        float lip = smoothstep(0.35, 0.75, n.y);                      // 上緣的倒角接到頂燈
        vec3 col = vec3(0.020) + vec3(0.060, 0.063, 0.067) * key + vec3(0.30, 0.31, 0.32) * lip * (0.35 + 0.65 * exp(-pow((vW.z - uBar.y) / 26.0, 2.0)));
        col = mix(col, vec3(0.86, 0.94, 1.0) * 1.25, vLit);           // 兩片殼之間的一道光，和車身一樣
        gl_FragColor = vec4(col * uPlate, 1.0);
      }`,
  }));
  for (const m of [top, flat, side]) m.frustumCulled = false;
  card.add(top, flat, side);
  card.visible = false;

  // ── 四條線：畫面上固定粗細的光 ──
  const L = { pos: [], dir: [], side: [], km: [], far: [], line: [], idx: [] };
  TRACKS.forEach(({ id, pts, at }, k) => {
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      for (const s of [-1, 1]) {
        L.pos.push(p[0], 0.02, p[1]);
        L.dir.push(b[0] - a[0], 0, b[1] - a[1]);
        L.side.push(s);
        L.km.push(at[i]);
        L.far.push(REACH.along[id][i]);
        L.line.push(k);
      }
      if (i) { const n = L.side.length; L.idx.push(n - 4, n - 3, n - 2, n - 3, n - 1, n - 2); }
    });
  });
  const geo = new THREE.BufferGeometry();
  for (const [name, arr, size] of [['position', L.pos, 3], ['aDir', L.dir, 3], ['aSide', L.side, 1], ['aKm', L.km, 1], ['aFar', L.far, 1], ['aLine', L.line, 1]]) geo.setAttribute(name, new THREE.Float32BufferAttribute(arr, size));
  geo.setIndex(L.idx);
  const N = {
    uMode: U.uMode, uFeed: U.uFeed, uBand: U.uBand,
    uSize: { value: new THREE.Vector2(1, 1) },
    uPx: { value: 1 },
    uFront: { value: 0 },
    uDim: { value: 1 },
    uRest: { value: 1 },       // 沒用到的線還剩多亮。車票上只留搭乘的那一段
    uLeg: { value: TRACKS.map(() => new THREE.Vector4(-1, -1, -1, 0)) }, // 起、訖、走到哪、有沒有用到
  };
  const wires = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: N,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute vec3 aDir;
      attribute float aSide, aKm, aFar, aLine;
      uniform vec2 uSize;
      uniform float uPx, uFeed;
      uniform vec4 uLeg[4];
      varying float vSide, vKm, vFar;
      varying vec4 vLeg;
      varying vec2 vXZ;
      void main() {
        vXZ = position.xz;
        vec3 at = position + vec3(0.0, 0.0, uFeed);
        vec4 a = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
        vec4 b = projectionMatrix * modelViewMatrix * vec4(at + normalize(aDir) * 0.05, 1.0);
        vec2 d = normalize((b.xy / b.w - a.xy / a.w) * uSize);
        a.xy += vec2(-d.y, d.x) * aSide * 5.0 * uPx / uSize * 2.0 * a.w;
        gl_Position = a;
        vSide = aSide * 5.0;
        vKm = aKm;
        vFar = aFar;
        vLeg = uLeg[int(aLine + 0.5)];
      }`,
    fragmentShader: /* glsl */ `
      uniform float uFront, uDim, uPx, uRest, uMode, uFeed;
      uniform vec4 uBand;
      varying float vSide, vKm, vFar;
      varying vec4 vLeg;
      varying vec2 vXZ;
      float stroke(float w) { return 1.0 - smoothstep(w - 0.6 / uPx, w + 0.6 / uPx, abs(vSide)); }
      void main() {
        float seen = 1.0 - smoothstep(-2.0, 0.0, vFar - uFront);
        if (vXZ.y + uFeed > ${LINE.toFixed(2)}) seen = 0.0;
        if (uMode > 0.5 && uMode < 1.5 && (vXZ.y > uBand.y || (vXZ.y > uBand.x && (uBand.z - vXZ.x) * uBand.w < 0.0))) seen = 0.0;
        if (seen <= 0.0) discard;
        // 剛亮起來的那一段最亮
        float head = exp(-max(0.0, uFront - vFar) / 14.0) * step(uFront, ${(REACH.max + 40).toFixed(1)});
        float c = stroke(0.62) * (0.36 * uDim + 1.6 * head) * uRest;
        float dark = exp(-vSide * vSide * 0.16) * 0.55 * uRest; // 線的兩側壓暗，走過山脈才看得清楚
        if (vLeg.w > 0.5) {
          float lo = min(vLeg.x, vLeg.y), hi = max(vLeg.x, vLeg.y);
          float on = smoothstep(lo - 0.6, lo, vKm) * (1.0 - smoothstep(hi, hi + 0.6, vKm));
          float way = vLeg.y > vLeg.x ? 1.0 : -1.0;
          float back = (vLeg.z - vKm) * way;               // 列車後面是正的
          float past = smoothstep(-0.8, 0.0, back);
          float glow = exp(-vSide * vSide * 0.34);
          c = max(c, on * (stroke(0.9) * mix(vLeg.w > 1.5 ? 0.95 : 0.30, 1.05, past) + glow * past * 0.10));
          c += on * past * exp(-back / 16.0) * (2.0 - vLeg.w) * (stroke(1.3) * 1.6 + glow * 0.5) * smoothstep(0.02, 0.4, abs(vLeg.z - vLeg.y));
        }
        gl_FragColor = vec4(vec3(0.90, 0.95, 1.0) * c, dark) * seen;
      }`,
  }));
  wires.frustumCulled = false;
  wires.renderOrder = 4;

  // 列車：線上的一個光點
  const headGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0.02, 0], 3));
  const H = { uPx: N.uPx, uOn: { value: 0 } };
  const runner = new THREE.Points(headGeo, new THREE.ShaderMaterial({
    uniforms: H,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: 'uniform float uPx; void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = 34.0 * uPx; }',
    fragmentShader: 'uniform float uOn, uPx; void main(){ float d = length(gl_PointCoord - 0.5) * 34.0; float c = (1.0 - smoothstep(3.1, 3.1 + 1.2 / uPx, d)) * 3.2 + exp(-d * d * 0.022) * 0.34; gl_FragColor = vec4(vec3(0.92, 0.96, 1.0) * c * uOn, 1.0); }',
  }));
  runner.frustumCulled = false;
  runner.renderOrder = 6;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const printer = buildPrinter();
  scene.add(ground, card, printer.group, wires, runner);

  const cam = new THREE.PerspectiveCamera(28, 1, 0.5, 400);
  const at = Object.fromEntries(Object.entries(STATIONS).map(([id, s]) => [id, place(s.lat, s.lon)]));
  const look = new THREE.Vector3();
  const p = new THREE.Vector3();
  const TIP = Math.tan(deg(14));
  const face = new THREE.Vector3(CARD.x0 + CARD.w / 2, 0, CARD.z0 + CARD.h / 2);
  const from1 = new THREE.Vector3();
  const from2 = new THREE.Vector3();
  /** 從正上方的地圖，退到看見整塊車票。途中壓低一次，讓人看到它的厚度 */
  function holdCard(k, W, H0, C, wide, pointer, { near, held }) {
    const dist1 = cam.position.distanceTo(look);
    from1.copy(cam.position).sub(look).divideScalar(dist1);
    const dip = Math.sin(Math.PI * k) ** 2;
    const a = deg((wide ? 15 : 9) + pointer.x * 7 + dip * 14 - near * 11);
    const b = deg((wide ? 13 : 9) + pointer.y * 6 + dip * 34 + near * 19);
    from2.set(Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), Math.sin(b));
    const low = wide && H0 < 480; // 手機橫放：讓出頁尾
    const tall = (wide ? (low ? 0.7 : 0.77) : Math.min(0.355 * Math.min(1, H0 / 640), (0.56 * W * (CARD.h / CARD.w)) / H0)) * mix(mix(1, 0.9, held), wide ? Math.min(1.6, (0.75 * W) / H0) : 1.7, near);
    const dist2 = CARD.h / (2 * TIP * tall);
    const dist = Math.exp(mix(Math.log(dist1), Math.log(dist2), k));
    look.lerp(face, k);
    look.z += mix(3.3 * held, LINE - (wide ? 9 : 10) - look.z, near); // 印製時看著印頭，印完前連機器一起留在畫面裡
    from1.lerp(from2, k).normalize();
    cam.position.copy(look).addScaledVector(from1, dist);
    cam.up.set(0, 1 - k, -k).normalize();
    cam.near = dist * 0.3;
    cam.far = dist * 2;
    cam.setViewOffset(W, H0, mix(wide ? -0.165 * W : 0, wide ? -0.222 * W : 0, k), mix(wide ? 0 : 0.158 * H0, wide ? (low ? 0.045 : 0.022) * H0 : 0.238 * H0 + Math.max(0, 640 - H0) * 0.14, k), W, C);
  }
  const mix = THREE.MathUtils.lerp;

  return {
    loaded,
    scene,
    cam,
    at,
    uniforms: U,
    ripple: { t: 1, x: 0, z: 0 },
    /** 鏡頭：從花蓮外海貼著海面看山，一路升到正上方 */
    aim(S, W, H0, C, pointer) {
      const wide = W / H0 > 1.25;
      const k = S.fly;
      const far = wide ? 47.5 / (2 * TIP) : Math.max(29.5 / (2 * TIP * (W / H0)), (68 / (2 * TIP)) * Math.max(1, 600 / H0));
      const [hx, hz] = at[SOURCE];
      const lift = k * k * (3 - 2 * k);
      const tilt = mix(80.5, 20, 1 - (1 - k) ** 1.7);
      const yaw = mix(wide ? 74 : 84, 0, lift) + pointer.x * 3.2;
      const dist = Math.exp(mix(Math.log(13), Math.log(far), k));
      look.set(mix(hx - 3.4, -0.9, lift), mix(1.3, 0, k), mix(hz + (wide ? 0.6 : -0.1), wide ? 0.1 : 0.4, lift));
      const t = deg(tilt - pointer.y * 1.6 * k);
      const y = deg(yaw);
      cam.position.set(look.x + Math.sin(y) * Math.sin(t) * dist, look.y + Math.cos(t) * dist, look.z + Math.cos(y) * Math.sin(t) * dist);
      cam.fov = 28;
      cam.aspect = W / H0;
      cam.near = dist * 0.02;
      cam.far = dist * 3 + 60;
      if (wide) cam.setViewOffset(W, H0, -0.165 * W * lift, 0, W, C);
      else cam.setViewOffset(W, H0, 0, 0.158 * H0 * lift, W, C);
      cam.up.set(0, 1, 0);
      if (S.card > 0) holdCard(S.card, W, H0, C, wide, pointer, this.press);
      cam.lookAt(look);
      cam.updateMatrixWorld();
    },
    /** 擺成靜態版那張圖的樣子：只有地形，沒有線和光點 */
    poseStill() {
      const t = deg(STILL.tilt);
      cam.fov = STILL.fov;
      cam.aspect = STILL.w / STILL.h;
      cam.near = 2;
      cam.far = 300;
      cam.clearViewOffset();
      cam.position.set(STILL.x, Math.cos(t) * STILL.dist, STILL.z + Math.sin(t) * STILL.dist);
      cam.lookAt(STILL.x, 0, STILL.z);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      U.uLamp.value.forEach((v) => { v.w = 0; });
      wires.visible = runner.visible = false;
    },
    card,
    /** 換上新的票面圖樣 */
    engrave(texture) { U.tMark.value = texture; },
    press: { ...REST }, // 印製到哪裡，由 printAt() 填
    /** 正面拍一張空白的車票，當作下載圖片的底圖 */
    posePlate() {
      const h = CARD.h + (CARD.pad * 2) / CARD.px;
      cam.fov = 8;
      cam.aspect = (CARD.w * CARD.px + CARD.pad * 2) / (CARD.h * CARD.px + CARD.pad * 2);
      const d = h / 2 / Math.tan(deg(4));
      cam.near = d * 0.8;
      cam.far = d * 1.2;
      cam.clearViewOffset();
      cam.up.set(0, 0, -1);
      cam.position.set(face.x, d, face.z);
      cam.lookAt(face);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      U.uLamp.value.forEach((v) => { v.w = 0; });
      U.uInk.value = 0;
      U.uMode.value = U.uFeed.value = 0;
      U.uClip.value = 1000;
      U.uBar.value.set(face.x - 4, -14);
      wires.visible = runner.visible = false;
    },
    /** 車站在畫面上的位置（CSS 像素） */
    project(id, W, C) {
      p.set(at[id][0], 0.02, at[id][1]).project(cam);
      return [((p.x + 1) / 2) * W, ((1 - p.y) / 2) * C];
    },
    /** trip 是目前的行程，minutes 是走了幾分鐘，lamps 是起訖站的亮度 */
    update(S, { trip, minutes, preview, from, to, W, H: H0, C, ratio, bar = 0 }) {
      const isCard = S.card > 0 || S.plate > 0;
      ground.visible = !isCard;
      card.visible = isCard;
      U.uPlate.value = S.plate;
      U.uInk.value = S.ink;
      const q = this.press;
      U.uMode.value = isCard ? q.mode : 0;
      U.uFeed.value = isCard ? q.feed : 0;
      U.uClip.value = q.clip;
      U.uBand.value.set(q.a, q.b, face.x + q.x, q.way);
      U.uRise.value = q.rise;
      U.uHot.value = q.hot;
      printer.update(isCard ? q : REST);
      U.uBar.value.set(face.x + mix(-14, 4, S.card), mix(-92, -30, S.card) + bar - U.uFeed.value);
      N.uRest.value = 1 - S.plate;
      const el = deg(mix(2.2, 21, S.dawn));
      const az = deg(mix(82, 32, S.dawn));
      U.uSun.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
      U.uKey.value = S.sunlight * mix(1.5, 1.35, S.dawn);
      U.uSky.value = S.sunlight * mix(0.01, 0.07, S.dawn);
      U.uAir.value = 0.075 * (1 - S.fly) ** 3;
      N.uSize.value.set(W * ratio, C * ratio);
      N.uPx.value = ratio * Math.min(1.5, Math.max(1, H0 / 860));
      N.uFront.value = S.spread * (REACH.max + 60);
      const live = trip && S.spread > 0.98;
      N.uLeg.value.forEach((v) => { v.w = 0; });
      H.uOn.value = 0;
      U.uLamp.value.forEach((v) => { v.w = 0; });
      const lamp = (i, xz, r, w) => U.uLamp.value[i].set(xz[0], xz[1], r, w);
      if (S.spread > 0.98) {
        if (from) lamp(0, at[from], 2.6, 1.1);
        if (to) lamp(1, at[to], 2.6, live ? 1.1 : 0);
      }
      if (live) {
        const now = tripAt(trip, minutes);
        N.uDim.value = 0.72;
        now.done.forEach((d) => N.uLeg.value[TRACKS.findIndex((t) => t.id === d.line)].set(d.from, d.to, d.now, preview ? 2 : 1));
        headGeo.attributes.position.setXYZ(0, now.spot[0], 0.02, now.spot[1]);
        headGeo.attributes.position.needsUpdate = true;
        const going = minutes > 0 && minutes < trip.minutes - 1e-6 ? 1 : 0;
        H.uOn.value = going;
        lamp(2, now.spot, 2.2, going * 2.0);
      } else N.uDim.value = 1;
      const { ripple } = this;
      U.uRipple.value.set(ripple.x, ripple.z, 0.4 + ripple.t * 11, ripple.t < 1 ? 1.7 * (1 - ripple.t) ** 1.8 : 0);
    },
  };
}
