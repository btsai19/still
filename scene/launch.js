// 「發射」：第一人稱在管道裡加速。
// 每圈光環會沿著行進方向拉長，拉到和間距一樣長時，前後相接，整條管道變成一片不動的光。
import * as THREE from 'three';
import { RINGS } from './materials.js';

const { spacing: GAP, radius: R } = RINGS;
const COUNT = 30;
const BEHIND = 2;
const TUBE = 0.026;
export const RING_R = R - 0.05;

const COMMON = /* glsl */ `
  uniform float uRun, uHalf, uLit, uSilk, uDome, uLevel, uNarrow, uWave, uWaveZ;
  const float GAP = ${GAP.toFixed(1)};
  // 第 k 圈光環亮了沒：從最近的一圈往深處亮
  float on(float k) { return uLit > 0.999 ? 1.0 : k < 1.0 ? smoothstep(0.05, 0.4, uLit) : smoothstep(0.0, 1.0, (uLit * ${(COUNT + 6).toFixed(1)} - k + 1.0) / 5.0 + step(k, 1.5)); }
  float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
  // 沿行進方向不變的細紋：速度再快也看得見，因為它本來就是直的
  float silk(float a, float n) {
    float x = a * n;
    float i = floor(x);
    float f = fract(x);
    float w = fwidth(x);
    float v = mix(mod(i, n) == n - 1.0 ? h11(n - 1.0) : h11(mod(i, n)), h11(mod(i + 1.0, n)), f * f * (3.0 - 2.0 * f));
    return mix(v, 0.5, smoothstep(0.35, 1.0, w));
  }
  // 越快紋路越細、越淡，最後像拉過絲的金屬
  float grain(float a) {
    float rough = silk(a, 420.0) * 0.4 + silk(a, 150.0) * 0.35 + silk(a, 46.0) * 0.25;
    float fine = silk(a, 1300.0) * 0.42 + silk(a, 610.0) * 0.36 + silk(a, 230.0) * 0.22;
    return mix(rough, 0.5 + (fine - 0.5) * 0.46, uSilk);
  }
  // 越快，光越往上方集中，底下留暗，字才讀得清楚
  float dome(float y) { return mix(1.0, mix(0.14, 1.18, smoothstep(-0.85, 0.75, y)), uDome); }
  // 西線：一整片光收成幾條線，過站時一道寬光從前往後掃
  float strand(float a, float at, float w) { float d = abs(a - at); d = min(d, 1.0 - d); return exp(-d * d / (w * w)); }
  float lines(vec3 p) {
    if (uNarrow + uWave < 0.001) return 1.0;
    float a = atan(p.y, p.x) / 6.2831853 + 0.5;
    float l = strand(a, 0.75, 0.012) * 3.2 + strand(a, 0.475, 0.006) * 2.4 + strand(a, 0.025, 0.006) * 2.4 + strand(a, 0.62, 0.004) * 1.2 + strand(a, 0.88, 0.004) * 1.2;
    float w = (p.z - uWaveZ) / 6.5;
    return mix(1.0, l + 0.075, uNarrow) + uWave * exp(-w * w) * 1.5;
  }
  float deep(float z) { return exp(min(0.0, z + 6.0) / 34.0); }`;

/** 斷面是兩個半圓，中間可以拉開 */
function ringGeometry(seg = 200, cap = 6) {
  const pos = [];
  const nor = [];
  const end = [];
  const idx = [];
  const prof = [];
  for (let i = 0; i <= cap; i++) prof.push([(Math.PI * i) / cap, 1]);
  for (let i = 0; i <= cap; i++) prof.push([Math.PI + (Math.PI * i) / cap, -1]);
  const P = prof.length;
  for (let s = 0; s <= seg; s++) {
    const a = (s / seg) * Math.PI * 2;
    for (const [t, e] of prof) {
      const r = RING_R + Math.cos(t) * TUBE;
      pos.push(Math.cos(a) * r, Math.sin(a) * r, Math.sin(t) * TUBE);
      nor.push(Math.cos(a) * Math.cos(t), Math.sin(a) * Math.cos(t), Math.sin(t));
      end.push(e);
    }
  }
  for (let s = 0; s < seg; s++) {
    for (let j = 0; j < P; j++) {
      const k = (j + 1) % P;
      const A = s * P + j;
      const B = s * P + k;
      idx.push(A, A + P, B, B, A + P, B + P);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aEnd', new THREE.Float32BufferAttribute(end, 1));
  g.setIndex(idx);
  return g;
}

export function buildLaunch() {
  const scene = new THREE.Scene();
  const U = {
    uRun: { value: 0 },    // 走了幾公尺
    uHalf: { value: 0 },   // 光環往前後各拉長多少
    uLit: { value: 0 },    // 點亮進度
    uSilk: { value: 0 },   // 0 一圈一圈，1 連成一片
    uDome: { value: 0 },
    uNarrow: { value: 0 },
    uWave: { value: 0 },
    uWaveZ: { value: 99 },
    uLevel: { value: 1 },
  };

  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(R, R, 230, 180, 1, true).rotateX(Math.PI / 2).translate(0, 0, -100),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: U,
      vertexShader: 'varying vec3 vP, vW; void main(){ vP = position; vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vP, vW;
        ${COMMON}
        float glow(float z, float k) {
          float f = (uRun - z) / GAP;
          float i0 = floor(f);
          float sum = 0.0;
          for (int j = -1; j <= 2; j++) {
            float i = i0 + float(j);
            // 拉長之後，光暈也跟著攤平
            float d = max(0.0, abs(f - i) * GAP - uHalf * 0.6);
            sum += on(i) * exp(-d * k);
          }
          return mix(sum, 2.0 / (k * GAP), uSilk);
        }
        void main() {
          float ang = atan(vP.y, vP.x) / 6.2831853 + 0.5;
          vec3 v = normalize(cameraPosition - vW);
          float graze = pow(1.0 - abs(dot(v, normalize(vec3(vP.xy, 0.0)))), 5.0);
          float c = glow(vP.z, 1.7) * 0.075 + glow(vP.z, 0.42) * graze * 0.16;
          float seam = abs(fract(ang * 12.0 + 0.5) - 0.5) / 12.0 * 6.2831853 * ${R.toFixed(2)};
          float wa = fwidth(ang * 12.0) > 0.5 ? 1.0 : max(fwidth(seam), 1e-4);
          c *= 1.0 - 0.6 * (1.0 - smoothstep(0.008, 0.008 + wa, seam));
          c *= mix(1.0, 0.35, smoothstep(-0.70, -0.86, vP.y / ${R.toFixed(2)}));
          c *= mix(1.0, 0.45 + 1.1 * grain(ang), uSilk) * smoothstep(0.0, 0.3, uLit) * dome(vP.y / ${R.toFixed(2)}) * lines(vP);
          gl_FragColor = vec4(vec3(0.82, 0.90, 1.0) * c * deep(vP.z) * uLevel, 1.0);
        }`,
    }),
  );

  const rings = new THREE.InstancedMesh(ringGeometry(), new THREE.ShaderMaterial({
    uniforms: U,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aEnd;
      varying vec3 vN, vV, vP;
      varying float vS, vK;
      uniform float uRun, uHalf;
      void main() {
        float k = floor(uRun / ${GAP.toFixed(1)}) - ${BEHIND.toFixed(1)} + float(gl_InstanceID);
        vec3 p = position;
        p.z += aEnd * uHalf + uRun - k * ${GAP.toFixed(1)};
        vS = (position.z + aEnd * uHalf) / (${TUBE} + uHalf);
        vK = k;
        vP = p;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vN, vV, vP;
      varying float vS, vK;
      ${COMMON}
      void main() {
        float f = pow(max(dot(normalize(vN), normalize(vV)), 0.0), 0.6);
        float c = cos(1.5707963 * clamp(vS, -1.0, 1.0));
        // 兩圈重疊的地方加起來剛好等於一，全速時就完全均勻
        float prof = mix(1.0, c * c, smoothstep(0.02, 0.8, uHalf));
        float amp = mix(0.7, 2.6, f) / (1.0 + uHalf * 2.9);
        float ang = atan(vP.y, vP.x) / 6.2831853 + 0.5;
        float g = mix(1.0, 0.25 + 1.5 * grain(ang), smoothstep(0.1, 3.5, uHalf));
        gl_FragColor = vec4(vec3(0.88, 0.95, 1.0) * on(floor(vK + 0.5)) * amp * prof * g * dome(vP.y / ${R.toFixed(2)}) * lines(vP) * deep(vP.z) * uLevel, 1.0);
      }`,
  }), COUNT);
  for (let i = 0; i < COUNT; i++) rings.setMatrixAt(i, new THREE.Matrix4());

  const railMat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: 'varying vec3 vP, vN, vW; void main(){ vP = position; vN = normal; vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec3 vP, vN, vW;
      ${COMMON}
      void main() {
        float f = (uRun - vP.z) / GAP;
        float i0 = floor(f);
        float c = 0.0;
        vec3 v = normalize(cameraPosition - vW);
        float graze = pow(1.0 - abs(dot(v, normalize(vN))), 4.0);
        for (int j = -1; j <= 2; j++) {
          float d = max(0.0, abs(f - i0 - float(j)) * GAP - uHalf * 0.6);
          c += on(i0 + float(j)) * (exp(-d * 1.2) * 0.05 + exp(-d * 0.35) * graze * 0.24);
        }
        c = mix(c, 0.012 + graze * 0.2, uSilk) * mix(0.3, 1.0, step(0.5, vN.y)) * smoothstep(0.0, 0.3, uLit);
        c *= mix(1.0, 0.4, uNarrow);
        gl_FragColor = vec4(vec3(0.82, 0.90, 1.0) * c * deep(vP.z) * uLevel, 1.0);
      }`,
  });
  const tube = new THREE.Group();
  scene.add(tube);
  const rails = new THREE.Group();
  tube.add(rails);
  for (const x of [-0.92, 0.92]) rails.add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, 230).translate(x, -1.98, -100), railMat));
  tube.add(wall, rings);
  scene.traverse((o) => { o.frustumCulled = false; });

  return {
    scene,
    tube,
    uniforms: U,
    /** pace：車速 0 到 1；rush：這一格捲動推進了幾公尺 */
    update(S, pace, rush) {
      const half = GAP * Math.min(1, pace ** 1.25 + (rush * 0.75) / GAP);
      U.uRun.value = S.run;
      U.uHalf.value = half;
      U.uSilk.value = THREE.MathUtils.smoothstep(half / GAP, 0.72, 1);
      U.uDome.value = THREE.MathUtils.smoothstep(half / GAP, 0.12, 0.62);
      U.uLit.value = S.ignite;
      U.uLevel.value = S.beam;
      // 一開始只有一圈完整的光，導軌等後面的光環亮了才升上來
      rails.position.y = -0.9 * (1 - THREE.MathUtils.smoothstep(S.ignite, 0.04, 0.4));
    },
  };
}
