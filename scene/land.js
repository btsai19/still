// 「景」艙的模擬風景：左邊是海，右邊是山，最後是入夜的城市。
// 全部用程式產生。單位是 100 公尺，往 -z 前進。
import * as THREE from 'three';

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const hash = (x, y) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
function noise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
  const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** 有稜線的山形 */
function ridges(x, y) {
  let sum = 0;
  let amp = 0.55;
  let prev = 1;
  for (let i = 0; i < 6; i++) {
    const n = 1 - Math.abs(noise(x, y) * 2 - 1);
    const r = n * n;
    sum += r * amp * prev;
    prev = 0.35 + 0.65 * r;
    amp *= 0.5;
    const nx = x * 1.62 + y * 1.18;
    y = y * 1.62 - x * 1.18 + 7.3;
    x = nx + 3.1;
  }
  return sum;
}

const CITY = -104; // 從這裡開始，山往後退，平原打開
const coast = (z) => 2.0 + 2.6 * noise(z * 0.07, 3.3) + 0.8 * noise(z * 0.31, 9.1);
function height(x, z) {
  const plain = smooth(CITY + 14, CITY - 26, z);
  const d = x - coast(z);
  if (d < 0) return -0.6;
  const inland = d - plain * 30;
  const flat = 0.06 + 0.1 * noise(x * 0.4, z * 0.4) * Math.min(1, d);
  if (inland < 0) return flat;
  const ramp = smooth(0, 5, inland) * 0.3 + (1 - Math.exp(-inland / 15)) * 0.7;
  return flat + ramp * (3.2 + 27 * ridges(x * 0.034 + 11.7, z * 0.034 + 4.2) ** 1.25);
}

function terrain(nx, nz, zNear, zFar) {
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3);
  const nor = new Float32Array(pos.length);
  const X = (i) => 0.6 + 118 * (i / nx) ** 2.1;
  const Z = (j) => zNear + ((zFar - zNear) * j) / nz;
  const hs = new Float32Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) hs[j * (nx + 1) + i] = height(X(i), Z(j));
  const at = (i, j) => hs[Math.min(nz, Math.max(0, j)) * (nx + 1) + Math.min(nx, Math.max(0, i))];
  const n = new THREE.Vector3();
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const k = (j * (nx + 1) + i) * 3;
      pos.set([X(i), at(i, j), Z(j)], k);
      const dx = (at(i + 1, j) - at(i - 1, j)) / (X(Math.min(nx, i + 1)) - X(Math.max(0, i - 1)));
      const dz = (at(i, j + 1) - at(i, j - 1)) / (Z(Math.min(nz, j + 1)) - Z(Math.max(0, j - 1)));
      n.set(-dx, 1, -dz).normalize();
      nor.set([n.x, n.y, n.z], k);
    }
  }
  const idx = new Uint32Array(nx * nz * 6);
  let o = 0;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      idx.set([a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1], o);
      o += 6;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** 海上的小島 */
function island(cx, cz, r, h) {
  const g = new THREE.PlaneGeometry(2, 2, 90, 90).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const d = Math.hypot(x, z * 1.3) + 0.22 * (noise(x * 3 + 20, z * 3) - 0.5);
    p.setXYZ(i, cx + x * r, h * Math.max(-0.1, 1 - Math.max(0, d) ** 1.5) * (0.45 + 0.75 * ridges(x * 1.3 + 5, z * 1.3)) - 0.12, cz + z * r);
  }
  g.computeVertexNormals();
  g.deleteAttribute('uv');
  return g;
}

/** 城市燈火：沿著街道排列的光點 */
function cityLights(count) {
  const pos = [];
  const lum = [];
  let seed = 7;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  while (pos.length / 3 < count) {
    const z = CITY - 2 - rnd() ** 0.8 * 150;
    const x = coast(z) + 0.3 + rnd() ** 1.35 * 42;
    const density = noise(x * 0.16 + 2, z * 0.16 + 8);
    if (rnd() > density ** 2 * 2.1) continue;
    // 吸附到街道格線，角度隨區域改變
    const turn = Math.floor(noise(x * 0.05, z * 0.05) * 4) * 0.35;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    let u = x * c - z * s;
    let v = x * s + z * c;
    if (rnd() < 0.55) u = Math.round(u / 0.62) * 0.62;
    else v = Math.round(v / 0.46) * 0.46;
    const px = u * c + v * s;
    const pz = -u * s + v * c;
    if (px < coast(pz) + 0.15) continue;
    const y = height(px, pz);
    if (y > 2.4) continue;
    const tower = rnd() < 0.06 ? rnd() * 1.3 : 0.03;
    pos.push(px, y + tower, pz);
    lum.push(0.25 + rnd() ** 4 * 1.6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aLum', new THREE.Float32BufferAttribute(lum, 1));
  return g;
}

// 一天的光線。冷色，不出現橘紅
const DAY = [
  // t, 天頂, 地平線, 陽光, 太陽高度, 霧
  [0.0, [0.005, 0.0065, 0.009], [0.045, 0.055, 0.066], [0.10, 0.115, 0.13], -0.035, 0.012],
  [0.24, [0.012, 0.016, 0.021], [0.17, 0.195, 0.215], [0.85, 0.9, 0.95], 0.045, 0.010],
  [0.52, [0.034, 0.043, 0.054], [0.25, 0.28, 0.30], [1.0, 1.05, 1.08], 0.25, 0.0065],
  [0.76, [0.014, 0.019, 0.026], [0.10, 0.12, 0.137], [0.28, 0.31, 0.35], 0.07, 0.008],
  [1.0, [0.0035, 0.0045, 0.006], [0.02, 0.026, 0.033], [0.02, 0.024, 0.03], -0.03, 0.007],
];

const SKY = /* glsl */ `
  uniform vec3 uZenith, uHorizon, uSunC, uSun;
  uniform float uNight;
  float h21(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float vn(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.0), f.x), f.y);
  }
  vec3 haze(vec3 d) {
    float s = max(dot(d, uSun), 0.0);
    return uHorizon + uSunC * (pow(s, 9.0) * 0.22 + pow(s, 48.0) * 0.4);
  }
  vec3 sky(vec3 d) {
    float h = max(d.y, 0.0);
    vec3 c = mix(haze(normalize(vec3(d.x, 0.02, d.z))), uZenith, 1.0 - exp(-h * 3.4));
    float s = max(dot(d, uSun), 0.0);
    c += uSunC * (pow(s, 48.0) * 0.12 + pow(s, 420.0) * 0.7 + smoothstep(0.99986, 0.99993, s) * 9.0);
    // 高空的薄雲
    vec2 p = d.xz / (h + 0.09);
    float cl = vn(p * vec2(0.8, 0.34) + 3.0) * 0.55 + vn(p * vec2(2.1, 0.8)) * 0.3 + vn(p * vec2(5.0, 1.9)) * 0.15;
    cl = smoothstep(0.48, 0.86, cl) * smoothstep(0.02, 0.2, h);
    c += (uHorizon * 0.5 + uSunC * pow(s, 5.0) * 0.16) * cl;
    return c;
  }`;

export function buildLand() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.25, 700);
  const U = {
    uZenith: { value: new THREE.Vector3() },
    uHorizon: { value: new THREE.Vector3() },
    uSunC: { value: new THREE.Vector3() },
    uSun: { value: new THREE.Vector3() },
    uNight: { value: 0 },
    uFog: { value: 0.01 },
    uPx: { value: 1 },
  };
  const world = 'varying vec3 vP; varying vec3 vN; void main(){ vP = position; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }';

  // 天空
  const dome = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { ...U, uInv: { value: new THREE.Matrix4() } },
    depthTest: false,
    depthWrite: false,
    vertexShader: 'uniform mat4 uInv; varying vec3 vD; void main(){ vec4 a = uInv * vec4(position.xy, 1.0, 1.0); vD = a.xyz / a.w; gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec3 vD;
      ${SKY}
      void main() {
        vec3 d = normalize(vD);
        vec3 c = sky(d);
        if (uNight > 0.01 && d.y > 0.0) {
          vec2 q = vec2(atan(d.x, -d.z), asin(d.y)) * 90.0;
          vec2 id = floor(q);
          float r = h21(id);
          vec2 o = fract(q) - 0.5 - (vec2(h21(id + 3.1), h21(id + 8.7)) - 0.5) * 0.7;
          c += vec3(0.8, 0.9, 1.0) * step(0.93, r) * smoothstep(0.07, 0.0, length(o)) * uNight * smoothstep(0.05, 0.4, d.y) * (r - 0.9) * 6.0;
        }
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  scene.add(dome);

  // 海
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: 'varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      varying vec3 vP;
      uniform float uFog;
      ${SKY}
      vec2 slope(vec2 p) {
        float e = 0.35;
        float a = vn(p);
        return vec2(vn(p + vec2(e, 0.0)) - a, vn(p + vec2(0.0, e)) - a) / e;
      }
      void main() {
        vec3 to = vP - cameraPosition;
        float dist = length(to);
        vec3 v = to / dist;
        // 波紋越遠越平，避免閃爍
        vec2 s = slope(vP.xz * 1.3) * 0.13 * exp(-dist * 0.018);
        s += slope(vP.xz * vec2(4.2, 6.1) + 9.0) * 0.17 * exp(-dist * 0.07);
        s += slope(vP.xz * vec2(15.0, 21.0)) * 0.16 * exp(-dist * 0.26);
        s += slope(vP.xz * vec2(0.16, 0.36) + 31.0) * 0.05;
        vec3 n = normalize(vec3(-s.x, 1.0, -s.y));
        vec3 r = reflect(v, n);
        r.y = abs(r.y);
        float f = 0.025 + 0.975 * pow(1.0 - max(dot(-v, n), 0.0), 5.0);
        vec3 deep = uZenith * 0.10 + uHorizon * vec3(0.012, 0.02, 0.024);
        vec3 c = mix(deep, min(sky(r), vec3(2.2)), f * 0.9);
        float g = max(dot(r, uSun), 0.0);
        c += uSunC * pow(g, 220.0) * 1.1 * smoothstep(-0.04, 0.03, uSun.y);
        c = mix(haze(normalize(vec3(v.x, 0.02, v.z))), c, exp(-dist * uFog * 0.9));
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  sea.frustumCulled = false;
  scene.add(sea);

  // 山
  const rock = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: world,
    fragmentShader: /* glsl */ `
      varying vec3 vP;
      varying vec3 vN;
      uniform float uFog;
      ${SKY}
      float ridge(vec2 p) { float r = 1.0 - abs(vn(p) * 2.0 - 1.0); return r * r; }
      void main() {
        if (vP.y < -0.02) discard;
        vec3 to = vP - cameraPosition;
        float dist = length(to);
        vec3 v = to / dist;
        float near = exp(-dist * 0.05);
        // 岩壁：帶稜線的雜訊，溝槽順著坡往下走
        vec2 q = vec2(vP.z * 0.62 + vP.x * 0.34, vP.y * 0.3 - vP.x * 0.12);
        vec3 h = vec3(0.0);
        float amp = 1.0;
        float keep = 1.0;
        for (int i = 0; i < 5; i++) {
          vec3 r = vec3(ridge(q), ridge(q + vec2(0.16, 0.0)), ridge(q + vec2(0.0, 0.16)));
          h += r * amp * keep;
          q = mat2(1.72, 0.62, -0.62, 1.72) * q + 5.1;
          amp *= 0.62;
          if (i > 1) keep = near;
        }
        vec2 bump = (h.x - h.yz) * 1.5;
        float grit = h.x * 0.5 - 0.6;
        vec3 n = normalize(normalize(vN) + vec3(bump.x * 0.3, bump.y * 0.5, bump.x));
        float steep = 1.0 - normalize(vN).y;
        vec3 alb = mix(vec3(0.016, 0.021, 0.021), vec3(0.062, 0.066, 0.068), smoothstep(0.42, 0.74, steep + grit * 0.22));
        float sun = max(dot(n, uSun), 0.0) * smoothstep(-0.05, 0.04, uSun.y);
        vec3 c = alb * (uSunC * sun * 2.3 + (uHorizon * 1.1 + uZenith) * (0.5 + 0.5 * n.y) * clamp(0.8 + grit * 0.9, 0.25, 1.5));
        // 霧：谷底濃，稜線淡，加上一層飄在半山腰的雲
        float low = exp(-max(vP.y, 0.0) * 0.17);
        float bank = smoothstep(0.42, 0.75, vn(vP.xz * vec2(0.11, 0.05) + vP.y * 0.1)) * exp(-pow((vP.y - 5.5) * 0.5, 2.0));
        float fog = 1.0 - exp(-dist * uFog * (0.55 + 2.0 * low));
        fog = max(fog, bank * 0.75 * smoothstep(5.0, 24.0, dist));
        c = mix(c, haze(normalize(vec3(v.x, 0.02, v.z))), clamp(fog, 0.0, 1.0));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const hills = new THREE.Mesh(terrain(200, 560, 18, -330), rock);
  const isle = new THREE.Mesh(island(-58, -128, 15, 7), rock);
  hills.frustumCulled = isle.frustumCulled = false;
  scene.add(hills, isle);

  // 城市
  const city = new THREE.Points(cityLights(15000), new THREE.ShaderMaterial({
    uniforms: U,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aLum;
      uniform float uNight, uPx, uFog;
      varying float vL;
      void main() {
        vec4 mv = viewMatrix * vec4(position, 1.0);
        float d = -mv.z;
        float size = uPx * 0.028 / max(d, 0.5);
        gl_PointSize = clamp(size, 1.5, 9.0);
        vL = aLum * uNight * exp(-d * uFog * 1.1) * min(1.0, 0.35 + size);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vL;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vec3(0.90, 0.96, 1.0) * vL * smoothstep(1.0, 0.1, r) * 1.5, 1.0);
      }`,
  }));
  city.frustumCulled = false;
  scene.add(city);

  const target = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 });
  const view = new THREE.Matrix4();
  const light = new THREE.Vector3(); // 給車廂內部用的環境亮度

  return {
    texture: target.texture,
    sun: U.uSun.value,
    sunColor: U.uSunC.value,
    light,
    resize(w, h) {
      target.setSize(w, h);
      U.uPx.value = h;
    },
    /** 車內鏡頭往哪裡看，風景就從同一個方向看 */
    render(renderer, inside, { travel, day, eye }) {
      let i = 0;
      while (i < DAY.length - 2 && day > DAY[i + 1][0]) i++;
      const a = DAY[i];
      const b = DAY[i + 1];
      const k = smooth(0, 1, (day - a[0]) / (b[0] - a[0]));
      const mix = (x, y) => x + (y - x) * k;
      U.uZenith.value.set(...a[1].map((x, j) => mix(x, b[1][j])));
      U.uHorizon.value.set(...a[2].map((x, j) => mix(x, b[2][j])));
      U.uSunC.value.set(...a[3].map((x, j) => mix(x, b[3][j])));
      const el = mix(a[4], b[4]);
      const az = 0.62 - day * 0.25; // 太陽在左前方的海上
      U.uSun.value.set(-Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
      U.uFog.value = mix(a[5], b[5]);
      U.uNight.value = smooth(0.7, 0.97, day);
      light.copy(U.uHorizon.value).multiplyScalar(0.7).addScaledVector(U.uZenith.value, 0.6);

      camera.projectionMatrix.copy(inside.projectionMatrix);
      // 換掉近遠平面，其餘投影完全沿用車內鏡頭
      const { near, far } = camera;
      camera.projectionMatrix.elements[10] = -(far + near) / (far - near);
      camera.projectionMatrix.elements[14] = (-2 * far * near) / (far - near);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      camera.quaternion.copy(inside.quaternion);
      camera.position.set(-0.9 + inside.position.x * 0.01, 1.35 + (inside.position.y - eye) * 0.01, -travel);
      camera.updateMatrixWorld();
      view.extractRotation(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
      dome.material.uniforms.uInv.value.copy(view);
      sea.position.set(camera.position.x, 0, camera.position.z);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
    },
    scene,
    camera,
    target,
  };
}
