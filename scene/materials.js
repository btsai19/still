import * as THREE from 'three';
import { NOSE } from './hull.js';

// ── 光環：管道內壁和車身共用同一組參數 ───────────────
export const RINGS = { spacing: 7, first: -42.4, count: 18, radius: 2.66 };

export const ringUniforms = {
  uLit: { value: 0 },     // 點亮進度，由遠到近
  uRings: { value: 1 },   // 整體亮度
  uCamZ: { value: 80 },
};

export const RING_GLSL = /* glsl */ `
  uniform float uLit, uRings, uCamZ;
  const float R_SPACE = ${RINGS.spacing.toFixed(1)};
  const float R_FIRST = ${RINGS.first.toFixed(1)};
  const float R_COUNT = ${RINGS.count.toFixed(1)};
  float ringLevel(float i) {
    if (i < 0.0 || i >= R_COUNT) return 0.0;
    float on = smoothstep(0.0, 1.0, (uLit * (R_COUNT + 5.0) - i) / 5.0);
    float d = abs(uCamZ - (R_FIRST + i * R_SPACE));
    return on * uRings * mix(0.16, 1.0, smoothstep(8.0, 50.0, d));
  }
  float ringGlow(float z, float k) {
    float f = (z - R_FIRST) / R_SPACE;
    float i0 = floor(f);
    float sum = 0.0;
    for (int j = -1; j <= 2; j++) {
      float i = i0 + float(j);
      sum += ringLevel(i) * exp(-abs(f - i) * R_SPACE * k);
    }
    return sum;
  }
`;

// ── 車身 ─────────────────────────────────────────────
export const hullUniforms = {
  uLine: { value: 0 },       // 腰線燈亮度
  uLineLen: { value: 7 },    // 腰線往車尾延伸的長度
  uLogo: { value: null },
  uGap: { value: 0 },        // 車底浮起時，縫裡的光照到車腹
  uMist: { value: new THREE.Vector4(0, 0, 0, 0) }, // 海水的顏色和濃度，陸上是 0
  uWeb: { value: null },     // 水面聚光的紋路
  uWebLevel: { value: 0 },
  uWebShift: { value: new THREE.Vector2() },
};

const HULL_GLSL = /* glsl */ `
  varying vec3 vObj;
  uniform float uLine, uLineLen, uGap;
  uniform sampler2D uLogo, uWeb;
  uniform vec4 uMist;
  uniform float uWebLevel;
  uniform vec2 uWebShift;
  ${RING_GLSL}
  float hair(float d, float w) {
    float f = max(fwidth(d), 1e-5);
    return (1.0 - smoothstep(w, w + f * 1.2, abs(d))) * clamp(w * 6.0 / f, 0.0, 1.0);
  }
`;

export const LIVERIES = {
  silver: { paint: 0x858788, rough: 0.5, metal: 0.5, logo: 0x0e0f10 },
  white: { paint: 0xd6d9dc, rough: 0.36, metal: 0, logo: 0x303336 },
  black: { paint: 0x17181a, rough: 0.46, metal: 0, logo: 0x9a9ea2 },
};

export function hullMaterial(livery) {
  const { paint, rough, metal, logo } = LIVERIES[livery];
  const m = new THREE.MeshPhysicalMaterial({ color: paint, roughness: rough, metalness: metal, fog: false });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, hullUniforms, ringUniforms, { uLogoColor: { value: new THREE.Color(logo) } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uLogoColor;\n${HULL_GLSL}`)
      .replace('#include <color_fragment>', /* glsl */ `
        // 沒有窗、沒有門、沒有駕駛艙。只有車節之間的一圈細縫
        float seam = hair(vObj.z + ${(NOSE + 5).toFixed(2)}, 0.009);
        // 車身字樣
        float side = step(0.75, abs(vObj.x));
        vec2 lu = vec2(vObj.x > 0.0 ? -7.6 - vObj.z : vObj.z + 9.2, vObj.y - 0.24) / vec2(1.6, 0.2);
        float inLogo = step(0.0, lu.x) * step(lu.x, 1.0) * step(0.0, lu.y) * step(lu.y, 1.0) * side;
        float mark = texture2D(uLogo, clamp(lu, 0.0, 1.0)).r * inLogo;
        diffuseColor.rgb = mix(diffuseColor.rgb, uLogoColor, mark);
        diffuseColor.rgb *= 1.0 - seam * 0.96;
      `)
      .replace('#include <metalnessmap_fragment>', /* glsl */ `
        float metalnessFactor = metalness * (1.0 - mark) * (1.0 - seam);
      `)
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        float run = 1.0 - smoothstep(uLineLen * 0.35, uLineLen, -vObj.z);
        // 縫裡的光洩到兩片殼的刃口上
        totalEmissiveRadiance += vec3(0.86, 0.94, 1.0) * uLine * run * (exp(-max(0.0, abs(vObj.y) - 0.034) * 17.0) * 0.09 + exp(-max(0.0, abs(vObj.y) - 0.034) * 5.0) * 0.022);
        totalEmissiveRadiance += vec3(0.86, 0.94, 1.0) * uGap * exp(-length(vec2(abs(vObj.x) - 0.5, vObj.y + 1.375)) * 6.0) * 0.16 * smoothstep(-4.6, -6.2, vObj.z);
        float fres = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
        totalEmissiveRadiance += vec3(0.80, 0.90, 1.0) * ringGlow(vObj.z, 1.3) * 1.3 * fres * smoothstep(0.03, 0.4, -vObj.z / ${NOSE.toFixed(2)});
        if (uWebLevel > 0.001) {
          vec3 up = inverseTransformDirection(normal, viewMatrix);
          vec2 q = vObj.xz * 0.16 + vObj.y * vec2(-0.05, 0.03);
          float web = min(texture2D(uWeb, q + uWebShift).r, texture2D(uWeb, q * 1.27 - uWebShift.yx + 0.37).r);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(0.78, 1.0, 0.98) * web * uWebLevel * smoothstep(-0.1, 0.75, up.y);
        }
      `)
      .replace('#include <opaque_fragment>', `
        outgoingLight = mix(outgoingLight, uMist.rgb, 1.0 - exp(-length(vViewPosition) * uMist.w));
        #include <opaque_fragment>`);
  };
  return m;
}

/** 中縫裡的光帶 */
export function slitMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uLine: hullUniforms.uLine, uLineLen: hullUniforms.uLineLen, uMist: hullUniforms.uMist },
    vertexShader: 'varying float vZ, vY, vD; void main(){ vZ = position.z; vY = position.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = length(mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: /* glsl */ `
      varying float vZ, vY, vD;
      uniform float uLine, uLineLen;
      uniform vec4 uMist;
      void main() {
        float run = 1.0 - smoothstep(uLineLen * 0.35, uLineLen, -vZ);
        float soft = 0.05 + exp(-vY * vY / 0.00026);
        float clear = exp(-vD * uMist.w);
        gl_FragColor = vec4(vec3(0.86, 0.94, 1.0) * uLine * run * soft * 3.6 * clear + uMist.rgb * (1.0 - clear), 1.0);
      }`,
  });
}

/** 車殼內襯：細肋條 */
/** 縫隙裡的黑。在海裡會跟著車身一起被霧蓋住 */
export const voidMaterial = () => new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: { uMist: hullUniforms.uMist },
  vertexShader: 'varying float vD; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = length(mv.xyz); gl_Position = projectionMatrix * mv; }',
  fragmentShader: 'varying float vD; uniform vec4 uMist; void main(){ gl_FragColor = vec4(uMist.rgb * (1.0 - exp(-vD * uMist.w)), 1.0); }',
});

export function liningMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x8b9094, roughness: 0.72, metalness: 0.1, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <color_fragment>', /* glsl */ `
        float c = abs(fract(vObj.z / 0.7) - 0.5) * 0.7;
        float rib = 1.0 - smoothstep(0.03, 0.05, c);
        diffuseColor.rgb *= mix(0.5, 1.1, rib);
      `);
  };
  return m;
}

export const std = (color, roughness, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

export const parts = {
  ceramic: std(0xa4a9ad, 0.52),
  fabric: std(0x1f2224, 0.9),
  graphite: std(0x303438, 0.46, 0.3),
  tank: std(0x7d8387, 0.36, 0.75),
  steel: std(0xa9aeb2, 0.3, 1),
  darkSteel: std(0x4c5155, 0.4, 1),
  winding: std(0xd9dcde, 0.3, 0.55),
  battery: std(0x16181a, 0.42, 0.2),
};

/** 座艙遠側的內壁：一整條弧形螢幕，加上緣的洗牆光 */
export const cabinUniforms = { uCabin: { value: 0 } };
export function cabinWallMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x8f9498, roughness: 0.62 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, cabinUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj;
        uniform float uCabin;
        float rbox(vec2 p, vec2 b, float r) {
          vec2 q = abs(p) - b + r;
          return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
        }`)
      .replace('#include <color_fragment>', /* glsl */ `
        float d = rbox(vec2(vObj.z + 60.0, vObj.y - 0.36), vec2(60.0 - 7.3, 0.30), 0.2);
        float aa = max(fwidth(vObj.y), 1e-4) * 1.5;
        float win = 1.0 - smoothstep(-aa, aa, d);
        float lip = 1.0 - smoothstep(0.0, 0.02 + aa, abs(d - 0.02));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.006), win);
        diffuseColor.rgb *= 1.0 - 0.35 * lip;
      `)
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        float wash = exp(-max(0.0, 1.32 - vObj.y) * 2.3);
        totalEmissiveRadiance += vec3(0.86, 0.94, 1.0) * uCabin * wash * 0.16 * (1.0 - win * 0.9);
      `);
  };
  return m;
}

/** 自發光零件。強度由場景控制 */
export const glow = new THREE.MeshBasicMaterial({ color: 0xffffff });
