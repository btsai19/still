// 「原理」用的兩樣東西：管道裡的空氣粒子，以及車底和軌道之間的那道縫。
import * as THREE from 'three';
import { RINGS, hullUniforms, std } from './materials.js';

const rng = (seed) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};

// ── 空氣 ─────────────────────────────────────────────
// 每顆粒子原本隨意飄著，抽氣時加速流向最近的光環，從那裡離開管道。
const PATH = /* glsl */ `
  attribute vec3 aSeed;
  attribute float aRing;
  uniform float uPump, uWander, uShow, uPx, uCamZ;
  varying float vA;
  float when(float back) { return clamp((uPump * 1.4 - aSeed.x) / 0.4 - back, 0.0, 1.0); }
  vec3 path(float u) {
    float e = u * u * (0.35 + 0.65 * u);
    float r0 = length(position.xy);
    float a = atan(position.y, position.x) + e * (0.35 + aSeed.y * 0.55);
    float r = mix(r0, ${(RINGS.radius - 0.03).toFixed(2)}, e);
    vec3 p = vec3(cos(a) * r, sin(a) * r, mix(position.z, aRing, 1.0 - (1.0 - e) * (1.0 - e)));
    vec3 w = vec3(sin(uWander * (1.0 + aSeed.y * 2.0) + aSeed.z * 40.0), cos(uWander * (1.3 + aSeed.z * 2.0) + aSeed.x * 40.0), sin(uWander * 0.9 + aSeed.y * 40.0) * 2.0);
    return p + w * 0.16 * (1.0 - e);
  }
  float level(float z, float u) {
    float near = smoothstep(0.7, 2.6, uCamZ - z);
    float lamp = 0.3 + 0.7 * exp(-abs(z - aRing) * 0.55);
    return uShow * near * lamp * (0.35 + 0.65 * aSeed.z) * (1.0 - smoothstep(0.93, 1.0, u));
  }`;

export function buildAir(count) {
  const next = rng(11);
  const pos = [];
  const seed = [];
  const ring = [];
  while (pos.length < count * 3) {
    const z = -9 + 52 * next() ** 1.25;
    const r = 2.5 * Math.sqrt(next());
    const a = next() * Math.PI * 2;
    if (z < 0.4 && r < 1.75) continue; // 不要生在車身裡
    pos.push(Math.cos(a) * r, Math.sin(a) * r, z);
    seed.push(next(), next(), next());
    ring.push(RINGS.first + Math.round((z - RINGS.first) / RINGS.spacing) * RINGS.spacing);
  }
  const uniforms = { uPump: { value: 0 }, uWander: { value: 0 }, uShow: { value: 0 }, uPx: { value: 1 }, uCamZ: { value: 0 } };
  const base = { uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const geo = (copies) => {
    const g = new THREE.BufferGeometry();
    const rep = (src, n) => {
      const out = new Float32Array((src.length / n) * copies * n);
      for (let i = 0; i < src.length / n; i++) for (let c = 0; c < copies; c++) for (let k = 0; k < n; k++) out[(i * copies + c) * n + k] = src[i * n + k];
      return new THREE.BufferAttribute(out, n);
    };
    g.setAttribute('position', rep(pos, 3));
    g.setAttribute('aSeed', rep(seed, 3));
    g.setAttribute('aRing', rep(ring, 1));
    return g;
  };

  const dots = new THREE.Points(geo(1), new THREE.ShaderMaterial({
    ...base,
    vertexShader: `${PATH}
      void main() {
        float u = when(0.0);
        vec3 p = path(u);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float size = uPx * (0.007 + 0.011 * aSeed.y) / max(0.1, -mv.z);
        gl_PointSize = clamp(size, 1.6, 15.0);
        // 小於一個像素時改用亮度表現，遠處才不會閃
        vA = level(p.z, u) * min(1.0, size / 1.6) * mix(1.0, 0.3, smoothstep(4.0, 15.0, size));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying float vA;
      void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(0.86, 0.93, 1.0) * vA * smoothstep(1.0, 0.0, r) * 1.5, 1.0); }`,
  }));

  // 被抽走時拖出的細線
  const tg = geo(2);
  tg.setAttribute('aTail', new THREE.BufferAttribute(Float32Array.from({ length: count * 2 }, (_, i) => i % 2), 1));
  const trails = new THREE.LineSegments(tg, new THREE.ShaderMaterial({
    ...base,
    vertexShader: `attribute float aTail;\n${PATH}
      void main() {
        float u = when(0.0);
        vec3 p = path(when(aTail * 0.1));
        vA = level(p.z, u) * (1.0 - aTail) * smoothstep(0.04, 0.3, u) * 0.85;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4(vec3(0.86, 0.93, 1.0) * vA, 1.0); }',
  }));
  dots.frustumCulled = trails.frustumCulled = false;
  const group = new THREE.Group();
  group.add(dots, trails);
  return { group, uniforms };
}

// ── 車底 ─────────────────────────────────────────────
export const HOVER = 0.03;     // 浮起的高度，公尺
export const SKID = -1.36;     // 浮起之後，滑橇底面的高度
export const RAIL_X = 0.5;
const RAIL_TOP = SKID - HOVER;
const TIP = -4.1;              // 滑橇前端
const FLAT = -5.5;             // 從這裡開始是平的
const TAIL = -37.4;

/** 只在需要時才亮起來的材質 */
function lit(mat, uniforms, body = '') {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying vec3 vNor;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position; vNor = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj; varying vec3 vNor;
        uniform float uBerth, uGap;
        float rbox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${body}`)
      .replace('#include <opaque_fragment>', `
        float along = smoothstep(${FLAT.toFixed(1)} + 0.7, ${FLAT.toFixed(1)} - 0.5, vObj.z);
        float d = abs(vObj.y - ${(RAIL_TOP + HOVER / 2).toFixed(4)});
        outgoingLight += vec3(0.86, 0.94, 1.0) * uGap * along * (exp(-d * 34.0) * 0.34 + exp(-d * 7.0) * 0.05);
        outgoingLight *= uBerth;
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `berth${body}`; // 內容不同，著色器不能共用
  return mat;
}

export function buildBerth() {
  const U = { uBerth: { value: 0 }, uGap: hullUniforms.uGap };
  const rail = new THREE.Group();   // 固定在地上
  const skids = new THREE.Group();  // 跟著列車升降
  const add = (g, geo, mat) => {
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    g.add(m);
  };

  // 軌道：斷面沿 z 拉長，側面露出一排線圈
  const from = 30;
  const w = 0.17;
  const head = new THREE.Shape([[-w, -0.42], [w, -0.42], [w, -0.018], [w - 0.018, 0], [-w + 0.018, 0], [-w, -0.018]].map(([x, y]) => new THREE.Vector2(x, y)));
  const railMat = lit(std(0x8b9094, 0.36, 0.75), U, /* glsl */ `
    float sideFace = step(0.8, abs(vNor.x));
    vec2 cell = vec2(mod(vObj.z, 0.72) - 0.36, vObj.y - ${(RAIL_TOP - 0.2).toFixed(3)});
    float e = rbox(cell, vec2(0.325, 0.125), 0.09);
    float aw = max(fwidth(e), 1e-4);
    float wires = 0.5 + 0.5 * cos(e * 6.2831853 / 0.0125);
    wires = mix(wires, 0.5, smoothstep(0.003, 0.009, aw));
    float band = smoothstep(aw, -aw, e) * smoothstep(-0.075 - aw, -0.075 + aw, e);
    float inner = smoothstep(-0.075 + aw, -0.075 - aw, e);
    float edge = 1.0 - smoothstep(0.004, 0.004 + aw, abs(e));
    diffuseColor.rgb *= mix(1.0, mix(mix(0.3, mix(0.45, 1.25, wires), band), 0.12, inner) * (1.0 - edge * 0.8), sideFace);
  `);
  for (const s of [-1, 1]) {
    add(rail, new THREE.ExtrudeGeometry(head, { depth: from + 40, bevelEnabled: false }).translate(s * RAIL_X, RAIL_TOP, -40), railMat);
  }
  add(rail, new THREE.BoxGeometry(1.5, 0.3, from + 40).translate(0, RAIL_TOP - 0.57, (from - 40) / 2), lit(std(0x1d2022, 0.7), U));

  // 滑橇：前端往上收進車腹
  const side = new THREE.Shape();
  side.moveTo(-TIP, -0.86);
  side.bezierCurveTo(-TIP + 0.12, SKID + 0.18, -FLAT - 0.62, SKID, -FLAT, SKID);
  side.lineTo(-TAIL, SKID);
  side.lineTo(-TAIL, -0.9);
  side.lineTo(-TIP + 2.6, -0.9);
  side.closePath();
  const half = 0.115;
  const skid = new THREE.ExtrudeGeometry(side, { depth: half * 2 - 0.02, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 3, curveSegments: 40 })
    .translate(0, 0.01, -half + 0.01).rotateY(Math.PI / 2);
  for (const s of [-1, 1]) add(skids, skid.clone().translate(s * RAIL_X, 0, 0), lit(std(0x6a6f73, 0.42, 0.5), U));

  // 縫裡的光
  const glow = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uPower: { value: 0 } },
    vertexShader: 'varying float vZ; void main(){ vZ = position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    // 前端隨著滑橇翹起慢慢淡掉
    fragmentShader: `varying float vZ; uniform float uPower; void main(){ gl_FragColor = vec4(vec3(0.86, 0.94, 1.0) * uPower * smoothstep(${(FLAT + 0.35).toFixed(2)}, ${(FLAT - 0.75).toFixed(2)}, vZ), 1.0); }`,
  });
  const slits = [];
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(-TAIL + FLAT + 0.35, 1).rotateY(Math.PI / 2).translate(s * RAIL_X, 0.5, (FLAT + 0.35 + TAIL) / 2), glow);
    m.position.y = RAIL_TOP;
    m.frustumCulled = false;
    slits.push(m);
    rail.add(m);
  }
  return {
    rail, skids,
    /** level：整體亮度；lift：0 停在軌道上，1 完全浮起 */
    update(level, lift) {
      rail.visible = skids.visible = level > 0.001;
      U.uBerth.value = level;
      hullUniforms.uGap.value = level * lift;
      for (const m of slits) {
        m.visible = lift > 0.002;
        m.scale.y = Math.max(1e-4, HOVER * lift);
      }
      glow.uniforms.uPower.value = level * lift * 3.4;
    },
    /** 縫的上下緣，用來畫尺寸線 */
    edges(lift, z, a, b) {
      a.set(RAIL_X + 0.17, RAIL_TOP, z);
      b.set(RAIL_X + 0.17, RAIL_TOP + HOVER * lift, z);
    },
  };
}
