// 攝影棚：渲染器、燈光、背景、後製。
import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';

export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 1);
  // 檢查著色器錯誤會強迫瀏覽器停下來等，平常關掉；網址加 ?check 可以打開
  renderer.debug.checkShaderErrors = /[?&]check\b/.test(location.search);
  renderer.toneMapping = THREE.NoToneMapping; // 色調在後製處理
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  return renderer;
}

/** 還沒算好之前先佔位的反射。規格和真的一樣，著色器才編得對；不會真的拿來畫 */
function blankEnvironment() {
  const t = new THREE.CubeTexture();
  t.isPMREMTexture = true;
  for (let w = 256; w >= 8; w /= 2) t.mipmaps.push({ width: w, height: w });
  return t;
}

/** 給金屬反射用的暗棚環境：頭頂長燈條加兩側細邊光 */
export function studioEnvironment(renderer) {
  const s = new THREE.Scene();
  const panel = (w, h, power, pos) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power, power * 1.03), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  const shell = new THREE.Mesh(new THREE.SphereGeometry(40, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 p; void main(){ float h = p.y * 0.5 + 0.5; gl_FragColor = vec4(mix(vec3(0.010, 0.011, 0.012), vec3(0.05, 0.053, 0.057), pow(h, 2.0)), 1.0); }',
  }));
  s.add(shell);
  panel(3.2, 34, 9, [1.5, 15, 0]);
  panel(30, 1.0, 5, [20, 6, 0]);
  panel(30, 0.8, 5, [-20, 5, 0]);
  panel(6, 6, 1.6, [4, 6, 22]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(s, 0.01, 0.1, 100);
  pmrem.dispose();
  return rt.texture;
}

export function buildStudio(renderer, scene) {
  RectAreaLightUniformsLib.init();
  scene.environment = blankEnvironment();

  const area = (w, h, pos, look, color = 0xf4f8ff) => {
    const l = new THREE.RectAreaLight(color, 0, w, h);
    l.position.set(...pos);
    l.lookAt(...look);
    scene.add(l);
    return l;
  };
  const lights = {
    top: area(1.5, 15, [0.6, 7.2, -6], [0.6, 0, -6]),
    side: area(16, 0.9, [9.5, 4.4, -6], [0, 0.2, -6]),
    rim: area(16, 1.2, [-7, 3.4, -7], [0, 0.4, -7]),
    front: area(7, 0.5, [0, 5.2, 5.5], [0, -0.2, -0.5]),
  };

  const sun = new THREE.DirectionalLight(0xf4f8ff, 0);
  sun.position.set(4.5, 20, 2);
  sun.target.position.set(0, 0, -8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 7, bottom: -7, near: 4, far: 34 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 5;
  scene.add(sun, sun.target);
  lights.sun = sun;

  // 看得見的長燈條
  const fixtureMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const fixture = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 15), fixtureMat);
  fixture.position.set(-1.6, 4.6, -6.5);
  scene.add(fixture);
  lights.fixture = fixture;

  // 背景：車身後方的一片薄霧光
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { uLevel: { value: 0 }, uCenter: { value: new THREE.Vector2(0.25, 0.05) }, uAspect: { value: 1.6 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uLevel, uAspect;
        uniform vec2 uCenter;
        void main() {
          vec2 d = (vUv - uCenter) * vec2(uAspect * 0.52, 0.86);
          float g = exp(-dot(d, d) * 1.5);
          gl_FragColor = vec4(vec3(0.90, 0.95, 1.0) * g * 0.03 * uLevel, 1.0);
        }`,
    }),
  );
  backdrop.renderOrder = -10;
  backdrop.frustumCulled = false;
  scene.add(backdrop);
  lights.backdrop = backdrop;
  return lights;
}

// ── 後製：場景只解析一次，光暈全部在低解析度計算 ─────
const QUAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const LEVELS = 5;

const BRIGHT = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tSrc;
  uniform vec2 uTexel;
  vec3 pick(vec2 o) {
    vec3 c = min(texture2D(tSrc, vUv + o * uTexel).rgb, vec3(12.0));
    float l = max(c.r, max(c.g, c.b));
    return c * smoothstep(0.75, 1.35, l) / (1.0 + l * 0.15);
  }
  void main() {
    gl_FragColor = vec4((pick(vec2(-1.0)) + pick(vec2(1.0, -1.0)) + pick(vec2(-1.0, 1.0)) + pick(vec2(1.0)) + pick(vec2(0.0)) * 2.0) / 6.0, 1.0);
  }`;
const DOWN = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tSrc;
  uniform vec2 uTexel;
  void main() {
    vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
    c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
    c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
    gl_FragColor = vec4(c / 8.0, 1.0);
  }`;
const UP = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tSrc, tBase;
  uniform vec2 uTexel;
  void main() {
    vec3 c = vec3(0.0);
    c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 0.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 0.0)).rgb;
    c += texture2D(tSrc, vUv + uTexel * vec2(0.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.0, 1.0)).rgb;
    c += 2.0 * (texture2D(tSrc, vUv + uTexel * vec2(-0.5, -0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, -0.5)).rgb);
    c += 2.0 * (texture2D(tSrc, vUv + uTexel * vec2(-0.5, 0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, 0.5)).rgb);
    gl_FragColor = vec4(texture2D(tBase, vUv).rgb + c / 12.0 * 0.85, 1.0);
  }`;
const FINISH = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tSrc, tBase;
  uniform vec2 uSize;
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  vec3 film(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }
  void main() {
    vec3 c = texture2D(tSrc, vUv).rgb + texture2D(tBase, vUv).rgb * 0.075;
    vec2 d = (vUv - 0.5) * vec2(1.0, 0.9);
    c *= 1.0 - dot(d, d) * 0.62;
    c = film(c * 0.8);
    c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    // 細顆粒：同時避免暗部漸層出現色帶
    vec2 px = floor(vUv * uSize);
    float n = hash(px) + hash(px + 71.7) - 1.0;
    c += n * mix(0.014, 0.024, smoothstep(0.0, 0.35, c.g)) * smoothstep(-0.02, 0.05, c.g + 0.012);
    gl_FragColor = vec4(c, 1.0);
  }`;

export function createPost(renderer, { samples }) {
  const opts = { type: THREE.HalfFloatType, depthBuffer: false };
  const main = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples });
  const down = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(2, 2, opts));
  const up = Array.from({ length: LEVELS - 1 }, () => new THREE.WebGLRenderTarget(2, 2, opts));
  const mat = (fragmentShader) => new THREE.ShaderMaterial({
    vertexShader: QUAD_VS,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    uniforms: { tSrc: { value: null }, tBase: { value: null }, uTexel: { value: new THREE.Vector2() }, uSize: { value: new THREE.Vector2() } },
  });
  const mats = { bright: mat(BRIGHT), down: mat(DOWN), up: mat(UP), finish: mat(FINISH) };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mats.finish);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.Camera();

  const pass = (m, src, base, dst) => {
    m.uniforms.tSrc.value = src.texture;
    m.uniforms.tBase.value = base ? base.texture : null;
    m.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
    quad.material = m;
    renderer.setRenderTarget(dst);
    renderer.render(quadScene, quadCam);
  };

  return {
    target: main,
    /** 後製用的著色器，先送編譯用 */
    looks: () => ['bright', 'down', 'up', 'finish'].map((k) => [k === 'finish' ? null : down[0], new THREE.Mesh(quad.geometry, mats[k]), quadCam, quadScene]),
    render(scene, camera) {
      renderer.setRenderTarget(main);
      renderer.render(scene, camera);
      pass(mats.bright, main, null, down[0]);
      for (let i = 1; i < LEVELS; i++) pass(mats.down, down[i - 1], null, down[i]);
      for (let i = LEVELS - 2; i >= 0; i--) pass(mats.up, i === LEVELS - 2 ? down[LEVELS - 1] : up[i + 1], down[i], up[i]);
      pass(mats.finish, main, up[0], null);
    },
    resize(w, h, ratio) {
      const pw = Math.floor(w * ratio);
      const ph = Math.floor(h * ratio);
      main.setSize(pw, ph);
      // 光暈的尺寸只跟畫面高度有關，解析度變動時外觀不變
      down.forEach((t, i) => t.setSize(Math.max(2, Math.round((360 * w) / h / 2 ** i)), Math.max(2, Math.round(360 / 2 ** i))));
      up.forEach((t, i) => t.setSize(down[i].width, down[i].height));
      mats.finish.uniforms.uSize.value.set(pw, ph);
    },
  };
}
