// 在顯示卡上算好的貼圖：岩層、水面聚光的紋路。不下載任何圖檔。
import * as THREE from 'three';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// 這些貼圖開場時還用不到，先排著，等列車亮相之後才算
const jobs = [];

/** 排一件開場後才做的事。ready 傳回 false 時先跳過 */
export const later = (run, { ready = () => true, look = null } = {}) => { jobs.push({ run, ready, look }); };

/** 還沒做的事：貼圖要用的著色器可以先送編譯 */
export const waiting = () => jobs.filter((j) => j.look).map((j) => j.look);

/** 做掉排好的事。count 是最多做幾件；捲得太快、馬上要用到時就一次做完 */
export function settle(count = Infinity) {
  for (let i = 0; i < jobs.length && count > 0;) {
    if (!jobs[i].ready()) { i++; continue; }
    jobs.splice(i, 1)[0].run();
    count--;
  }
  return jobs.length;
}

/** 用一段著色器畫出一張貼圖。done 在畫好之後執行 */
export function bake(renderer, { w, h, frag, uniforms = {}, mip = true, clampY = false, ready, done }) {
  const rt = new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    generateMipmaps: mip,
    minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: clampY ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping,
    anisotropy: mip ? renderer.capabilities.getMaxAnisotropy() : 1,
  });
  const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: `varying vec2 vUv;\n${frag}`, uniforms, depthTest: false, depthWrite: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  scene.add(quad);
  later(() => {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    renderer.setRenderTarget(before);
    mat.dispose();
    quad.geometry.dispose();
    done?.();
  }, { ready, look: [rt, scene, camera] });
  return rt;
}

/** 水面把陽光聚成網狀的亮紋 */
export const bakeWeb = (renderer) => bake(renderer, {
  w: 1024,
  h: 1024,
  frag: /* glsl */ `
    const float TAU = 6.28318530718;
    float web(vec2 uv, float t) {
      vec2 p = mod(uv * TAU, TAU) - 250.0;
      vec2 i = p;
      float c = 1.0;
      for (int n = 0; n < 5; n++) {
        float q = t * (1.0 - 3.5 / float(n + 1));
        i = p + vec2(cos(q - i.x) + sin(q + i.y), sin(q - i.y) + cos(q + i.x));
        c += 1.0 / length(vec2(p.x / (sin(i.x + q) / 0.005), p.y / (cos(i.y + q) / 0.005)));
      }
      c = 1.17 - pow(c / 5.0, 1.4);
      return pow(abs(c), 8.0);
    }
    void main() {
      float a = web(vUv, 23.7);
      float b = web(vUv * 2.0 + 0.31, 41.3);
      gl_FragColor = vec4(min(a, 2.2) * 0.8 + min(b, 2.0) * 0.22, 0.0, 0.0, 1.0);
    }`,
}).texture;
