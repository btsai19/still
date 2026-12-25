// 透明管道：玻璃本體、一圈圈的肋。陸上和海裡共用，反射的顏色由場景決定。
import * as THREE from 'three';
import { RINGS } from './materials.js';

const R = RINGS.radius;

export function buildGlass({ from = 40, to = -210, water = 'vec3 around(vec3 d) { float a = atan(d.x, d.y); float s = exp(-pow((abs(a) - 0.62) * 9.0, 2.0)) * 1.0 + exp(-pow((abs(a) - 1.25) * 16.0, 2.0)) * 0.5; return uLow + uHigh * (0.10 + s * 2.4); }', extra = '', uniforms = {} } = {}) {
  const U = {
    uLow: { value: new THREE.Color(0, 0, 0) },
    uHigh: { value: new THREE.Color(0.1, 0.11, 0.12) },
    uRun: { value: 0 },
    uSoft: { value: 1.6 },     // 肋因為速度糊開的寬度
    uRib: { value: new THREE.Color(0.2, 0.22, 0.24) },
    uShow: { value: 1 },
    ...uniforms,
  };
  const geo = new THREE.CylinderGeometry(R, R, from - to, 160, 1, true).rotateX(Math.PI / 2).translate(0, 0, (from + to) / 2);
  const make = (side) => {
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      side,
      uniforms: U,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vP;
        uniform vec3 uLow, uHigh, uRib;
        uniform float uRun, uSoft, uShow;
        ${water}
        void main() {
          vec3 n = normalize(vec3(vP.xy, 0.0)) * ${side === THREE.BackSide ? '-1.0' : '1.0'};
          vec3 to = cameraPosition - vP;
          float dist = length(to);
          vec3 v = to / dist;
          float c = clamp(dot(n, v), 0.0, 1.0);
          float f = 0.025 + 0.975 * pow(1.0 - c, 5.0);
          vec3 col = around(reflect(-v, n)) * f;
          float alpha = f * 0.6;
          ${extra}
          // 肋：速度越快糊得越開，總亮度不變
          float d = (0.5 - abs(fract((vP.z + uRun) / ${RINGS.spacing.toFixed(1)}) - 0.5)) * ${RINGS.spacing.toFixed(1)};
          float aw = max(fwidth(vP.z), 0.01);
          float rib = (1.0 - smoothstep(uSoft + 0.05, uSoft + 0.09 + aw + uSoft * 0.9, d)) * 0.16 / (0.16 + uSoft * 0.7);
          rib *= exp(-dist * 0.012);
          col += uRib * rib * (0.35 + 0.65 * pow(1.0 - c, 1.5));
          alpha = min(1.0, alpha + rib * 0.6);
          gl_FragColor = vec4(col, alpha) * uShow;
        }`,
    }));
    m.frustumCulled = false;
    m.renderOrder = side === THREE.BackSide ? 5 : 8;
    return m;
  };
  const group = new THREE.Group();
  group.add(make(THREE.BackSide), make(THREE.FrontSide));
  return { group, uniforms: U };
}
