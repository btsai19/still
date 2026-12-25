// 真空管道：內壁、光環、導軌。
import * as THREE from 'three';
import { RINGS, RING_GLSL, ringUniforms } from './materials.js';

export function buildTunnel() {
  const g = new THREE.Group();
  const { spacing, first, count, radius } = RINGS;
  const end = first + spacing * (count - 1);
  const len = end - first + 14;

  // 光環
  const ringMat = new THREE.ShaderMaterial({
    uniforms: ringUniforms,
    vertexShader: /* glsl */ `
      varying float vI;
      varying vec3 vN, vV;
      void main() {
        vI = float(gl_InstanceID);
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vI;
      varying vec3 vN, vV;
      ${RING_GLSL}
      void main() {
        float l = ringLevel(floor(vI + 0.5));
        float f = pow(max(dot(normalize(vN), normalize(vV)), 0.0), 0.6);
        gl_FragColor = vec4(vec3(0.88, 0.95, 1.0) * l * mix(0.7, 2.6, f), 1.0);
      }`,
  });
  const rings = new THREE.InstancedMesh(new THREE.TorusGeometry(radius - 0.05, 0.026, 10, 160), ringMat, count);
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) rings.setMatrixAt(i, m.makeTranslation(0, 0, first + i * spacing));
  rings.frustumCulled = false;
  g.add(rings);

  // 內壁：只被光環照亮，光環關掉就是全黑
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, len, 144, 1, true).rotateX(Math.PI / 2).translate(0, 0, (first + end) / 2),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: ringUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vP;
        void main() {
          vP = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vP;
        ${RING_GLSL}
        void main() {
          float ang = atan(vP.y, vP.x) / 6.2831853;
          float near = ringGlow(vP.z, 1.7);
          float far = ringGlow(vP.z, 0.42);
          vec3 v = normalize(cameraPosition - vP);
          float graze = pow(1.0 - abs(dot(v, normalize(vec3(vP.xy, 0.0)))), 5.0);
          float c = near * 0.075 + far * graze * 0.16;
          // 管片接縫：每節五公尺，環向十二片
          float a = abs(fract(ang * 12.0 + 0.5) - 0.5) / 12.0 * 6.2831853 * ${radius.toFixed(2)};
          float wa = fwidth(ang * 12.0) > 0.5 ? 1.0 : max(fwidth(a), 1e-4);
          c *= 1.0 - 0.55 * (1.0 - smoothstep(0.008, 0.008 + wa, a));
          // 下方導軌槽較暗
          float floorMask = smoothstep(-0.70, -0.86, vP.y / ${radius.toFixed(2)});
          c *= mix(1.0, 0.35, floorMask);
          gl_FragColor = vec4(vec3(0.82, 0.90, 1.0) * c, 1.0);
        }`,
    }),
  );
  wall.frustumCulled = false;
  g.add(wall);

  // 導軌：兩條長梁，頂面反射光環
  const railMat = new THREE.ShaderMaterial({
    uniforms: ringUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vP, vN;
      void main() {
        vP = position; vN = normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP, vN;
      ${RING_GLSL}
      void main() {
        vec3 v = normalize(cameraPosition - vP);
        float graze = pow(1.0 - abs(dot(v, normalize(vN))), 4.0);
        float c = ringGlow(vP.z, 1.2) * 0.05 + ringGlow(vP.z, 0.35) * graze * 0.24;
        c *= mix(0.35, 1.0, step(0.5, vN.y));
        gl_FragColor = vec4(vec3(0.82, 0.90, 1.0) * c, 1.0);
      }`,
  });
  for (const x of [-0.92, 0.92]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, len).translate(x, -1.98, (first + end) / 2), railMat);
    rail.frustumCulled = false;
    g.add(rail);
  }
  return g;
}
