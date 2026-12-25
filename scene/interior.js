// 車內：門、暗、景、席。三個空間各自一個 Group，一次只畫一個。
// 座標：往 -z 前進，y 和車身相同（地板在 -0.74），單位公尺。
import * as THREE from 'three';
import { buildLand } from './land.js';
import { chair, pod, crescent, segment, stem, table, glass, lathe, join } from './furniture.js';
import { std } from './materials.js';

export const FLOOR = -0.74;
export const EYE = 0.42;             // 景艙的視線高度，細縫從這裡打開
export const PIVOT = 1.2;            // 席艙鐘擺的支點高度
export const CUP = { x: -0.2, z: 0.19, r: 0.0357 }; // 最後鏡頭對準的那個杯子
export const PLACE = { door: 0, dark: 0, view: -40, table: -90 }; // 每個空間的 z 起點
const DARK_LEN = 12;
const VIEW_LEN = 17;
const ROOM = 3.05; // 席艙的半長

// 內壁截面：和車身同一條曲線，往內縮 12 公分
const A = 1.22;
const TOP = 1.3;
const N = 2.6;
const wallX = (y) => A * (1 - Math.min(1, Math.abs(y) / TOP) ** N) ** (1 / N);

/** 沿內壁走一圈（左側地板 → 頂 → 右側地板），等距取點 */
function profile(steps) {
  const raw = [];
  const M = 2400;
  for (let i = 0; i <= M; i++) {
    const t = -0.7 + ((Math.PI + 1.4) * i) / M;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const x = -A * Math.sign(c) * Math.abs(c) ** (2 / N);
    const y = TOP * Math.sign(s) * Math.abs(s) ** (2 / N);
    if (y >= FLOOR) raw.push([x, y]);
  }
  const len = [0];
  for (let i = 1; i < raw.length; i++) len.push(len[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const total = len[len.length - 1];
  const pts = [];
  let k = 0;
  for (let i = 0; i <= steps; i++) {
    const d = (total * i) / steps;
    while (k < len.length - 2 && len[k + 1] < d) k++;
    const f = (d - len[k]) / (len[k + 1] - len[k]);
    pts.push([raw[k][0] + (raw[k + 1][0] - raw[k][0]) * f, raw[k][1] + (raw[k + 1][1] - raw[k][1]) * f]);
  }
  return { pts, total };
}

/** 內壁。flute 有值時是一道道縱向的凹槽，光掃過才看得出來 */
function wall(z0, z1, { steps = 160, flute = null, slices = 1 } = {}) {
  const { pts, total } = profile(steps);
  const out = pts.map(([x, y], i) => {
    const [xa, ya] = pts[Math.max(0, i - 1)];
    const [xb, yb] = pts[Math.min(steps, i + 1)];
    const l = Math.hypot(xb - xa, yb - ya) || 1;
    const nx = (yb - ya) / l; // 朝內
    const ny = -(xb - xa) / l;
    let d = 0;
    if (flute) {
      const f = ((total * i) / steps / flute.pitch) % 1;
      d = flute.depth * Math.sqrt(Math.max(0, 1 - (2 * f - 1) ** 2));
    }
    return [x + nx * d, y + ny * d];
  });
  const pos = [];
  const nor = [];
  const idx = [];
  for (let s = 0; s <= slices; s++) {
    const z = z0 + ((z1 - z0) * s) / slices;
    out.forEach(([x, y], i) => {
      const [xa, ya] = out[Math.max(0, i - 1)];
      const [xb, yb] = out[Math.min(steps, i + 1)];
      const l = Math.hypot(xb - xa, yb - ya) || 1;
      pos.push(x, y, z);
      nor.push((yb - ya) / l, -(xb - xa) / l, 0);
      if (s && i) {
        const c = s * (steps + 1) + i;
        const a = c - steps - 1;
        idx.push(a - 1, c - 1, a, a, c - 1, c);
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** 隔牆：填滿內壁截面 */
function bulkhead(z, face) {
  const { pts } = profile(90);
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ShapeGeometry(s, 4).translate(0, 0, z);
  if (face < 0) {
    const i = g.index.array;
    for (let k = 0; k < i.length; k += 3) [i[k], i[k + 1]] = [i[k + 1], i[k]];
    g.attributes.normal.array.forEach((v, k, a) => { a[k] = -v; });
  }
  return g;
}

/** 頂到地的細拱 */
function hoop(z, half, depth) {
  const { pts } = profile(80);
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x * (1 - depth / A), y * (1 - depth / TOP), z)));
  return new THREE.TubeGeometry(curve, 120, half, 6);
}

const mesh = (geo, mat, cast = false, receive = true) => {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  m.frustumCulled = false;
  return m;
};
const instances = (geo, mat, list, cast = false) => {
  const inst = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((m, i) => inst.setMatrixAt(i, m));
  inst.castShadow = cast;
  inst.receiveShadow = true;
  inst.frustumCulled = false;
  return inst;
};
const place = (x, y, z, ry = 0) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);

/** 接觸陰影：物件底下的一片柔和暗部 */
const contact = (w, d, strength) => new THREE.Mesh(
  new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { k: { value: strength } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; vec4 p = vec4(position, 1.0);\n#ifdef USE_INSTANCING\np = instanceMatrix * p;\n#endif\ngl_Position = projectionMatrix * modelViewMatrix * p; }',
    fragmentShader: 'varying vec2 vUv; uniform float k; void main(){ vec2 d = (vUv - 0.5) * 2.0; gl_FragColor = vec4(0.0, 0.0, 0.0, k * pow(max(0.0, 1.0 - dot(d, d)), 1.4)); }',
  }),
);

export function buildInterior() {
  const scene = new THREE.Scene();
  const land = buildLand();
  const U = {
    tLand: { value: land.texture },
    uSize: { value: new THREE.Vector2(1, 1) },
    uOpen: { value: 0 },    // 螢幕從視線高度往上下打開的弧長
    uScreen: { value: 0 },  // 螢幕亮度
    uVP: { value: new THREE.Matrix4() },
    uDoor: { value: 1 },
    uLamp: { value: 0 },
  };

  // ── 燈 ──
  const lights = {
    sky: new THREE.HemisphereLight(0xdfe9f2, 0x1a1d20, 0),
    sun: new THREE.DirectionalLight(0xf0f5fa, 0),
    sweep: new THREE.RectAreaLight(0xeaf3ff, 0, 1.5, 0.05),
    slot: new THREE.RectAreaLight(0xeff3f6, 0, 0.09, ROOM * 2 - 0.4),
    lamp: new THREE.SpotLight(0xf2f7ff, 0, 0, 1.02, 0.9, 1.6),
  };
  scene.add(lights.sky, lights.sun, lights.sun.target, lights.sweep, lights.slot);
  lights.sweep.rotation.x = -Math.PI / 2; // 朝下

  // ── 門：和車身同一個樣子，兩片殼夾著一道光 ──
  const door = new THREE.Group();
  const leaf = (dir) => {
    const g = new THREE.PlaneGeometry(30, 8).translate(0, dir * (4 + 0.034), 0);
    return new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uDoor: U.uDoor },
      vertexShader: 'varying float vY; void main(){ vY = abs(position.y) - 0.034; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vY; uniform float uDoor; void main(){ gl_FragColor = vec4(vec3(0.86, 0.94, 1.0) * uDoor * (exp(-vY * 17.0) * 0.09 + exp(-vY * 5.0) * 0.022), 1.0); }',
    }));
  };
  const doorTop = leaf(1);
  const doorBottom = leaf(-1);
  const strip = (dir) => new THREE.Mesh(new THREE.PlaneGeometry(30, 0.034).translate(0, dir * 0.017, 0.001), new THREE.ShaderMaterial({
    uniforms: { uDoor: U.uDoor },
    vertexShader: 'varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying float vY; uniform float uDoor; void main(){ gl_FragColor = vec4(vec3(0.86, 0.94, 1.0) * uDoor * (0.05 + exp(-vY * vY / 0.00026)) * 3.6, 1.0); }',
  }));
  doorTop.add(strip(1));
  doorBottom.add(strip(-1));
  door.add(doorTop, doorBottom);
  scene.add(door);

  const shellMat = std(0x9ea3a7, 0.46);
  const clothMat = std(0x191b1d, 0.95);
  const metal = std(0x6b7074, 0.34, 0.9);

  // ── 暗 ──────────────────────────────────────────────
  const dark = new THREE.Group();
  dark.position.z = PLACE.dark;
  {
    dark.add(mesh(wall(0.4, -DARK_LEN, { steps: 900, flute: { pitch: 0.096, depth: 0.015 } }), std(0x1c1e20, 0.4)));
    dark.add(mesh(bulkhead(-DARK_LEN, 1), std(0x0c0d0e, 0.6)));
    dark.add(mesh(new THREE.PlaneGeometry(2.4, DARK_LEN + 0.4).rotateX(-Math.PI / 2).translate(0, FLOOR, -DARK_LEN / 2 + 0.2), std(0x0d0e0f, 0.26)));
    const p = pod();
    const spots = [];
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) spots.push(place(s * 0.79, FLOOR, -1.75 - i * 2.42, s * 0.05));
    dark.add(instances(p.tub, std(0x5d6164, 0.32, 0.25), spots), instances(p.hood, std(0x5d6164, 0.32, 0.25), spots), instances(p.mattress, std(0x3b3f42, 0.92), spots));
    // 艙體從側牆懸臂伸出，底下是空的
    const arm = join([new THREE.BoxGeometry(0.34, 0.05, 0.9).translate(0.26, 0.3, 0.1)]);
    dark.add(instances(arm, metal, spots.map((m, i) => m.clone().multiply(new THREE.Matrix4().makeScale(i % 2 ? 1 : -1, 1, 1)))));
    const shade = contact(1.15, 2.5, 0.85);
    dark.add(instances(shade.geometry, shade.material, spots.map((m) => m.clone().setPosition(new THREE.Vector3().setFromMatrixPosition(m).setY(FLOOR + 0.004)))));
  }
  // 看得見的那道弧光
  const arc = new THREE.Mesh(hoop(0, 0.0065, 0.035), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  arc.frustumCulled = false;
  dark.add(arc);
  scene.add(dark);

  // ── 景 ──────────────────────────────────────────────
  const view = new THREE.Group();
  view.position.z = PLACE.view;
  const screenChunk = /* glsl */ `
    uniform sampler2D tLand;
    uniform vec2 uSize;
    uniform float uOpen, uScreen;
    varying float vArc;`;
  /** 平常是霧面金屬，打開之後變成窗 */
  const screenMat = (base) => {
    const m = base;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aArc;\nvarying float vArc;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvArc = aArc;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\n${screenChunk}`)
        .replace('#include <opaque_fragment>', /* glsl */ `
          float aw = max(fwidth(vArc), 1e-4);
          float inside = 1.0 - smoothstep(uOpen - aw, uOpen + aw, vArc);
          vec3 seen = texture2D(tLand, gl_FragCoord.xy / uSize).rgb;
          float lip = exp(-abs(vArc - uOpen) * 60.0) * step(0.0005, uOpen) * (1.0 - smoothstep(1.2, 2.6, uOpen));
          outgoingLight = mix(outgoingLight, seen, inside * uScreen) + vec3(0.86, 0.94, 1.0) * lip * uScreen * 0.55;
          #include <opaque_fragment>`);
    };
    return m;
  };
  const arcAttr = (geo, f) => {
    const p = geo.attributes.position;
    const a = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) a[i] = f(p.getX(i), p.getY(i), p.getZ(i));
    geo.setAttribute('aArc', new THREE.BufferAttribute(a, 1));
    return geo;
  };
  // 沿內壁從視線高度量起的弧長
  const { pts: ring, total } = profile(600);
  const eyeAt = ring.findIndex(([, y]) => y >= EYE);
  const arcOf = (x, y) => {
    let best = 0;
    let bd = 1e9;
    for (let i = 0; i <= 300; i++) {
      const d = (ring[i][0] + Math.abs(x)) ** 2 + (ring[i][1] - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return (Math.abs(best - eyeAt) * total) / 600;
  };
  const downArc = (eyeAt * total) / 600;
  {
    const skin = std(0x8f9599, 0.5);
    const w = arcAttr(wall(1, -VIEW_LEN, { steps: 220 }), arcOf);
    view.add(mesh(w, screenMat(skin)));
    // 盡頭的隔牆也是螢幕
    const end = new THREE.PlaneGeometry(2.6, 2.3, 60, 60).translate(0, 0.35, -VIEW_LEN);
    view.add(mesh(arcAttr(end, (x, y) => Math.abs(y - EYE)), screenMat(std(0x8f9599, 0.5))));
    // 地板：中間一條實的，兩側往下也看得到
    const F = 0.94;
    for (const s of [-1, 1]) {
      const side = new THREE.PlaneGeometry(wallX(FLOOR) - F, VIEW_LEN + 1, 12, 1).rotateX(-Math.PI / 2).translate((s * (wallX(FLOOR) + F)) / 2, FLOOR, -VIEW_LEN / 2 + 0.5);
      view.add(mesh(arcAttr(side, (x) => downArc + wallX(FLOOR) - Math.abs(x)), screenMat(std(0x2a2d30, 0.4))));
    }
    const deck = std(0x15171a, 0.34);
    deck.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW;\nuniform sampler2D tLand;\nuniform mat4 uVP;\nuniform float uOpen, uScreen;')
        .replace('#include <opaque_fragment>', /* glsl */ `
          // 地板映出窗外：把反射方向投影回風景貼圖
          vec3 vd = normalize(vW - cameraPosition);
          vec3 rd = vec3(vd.x, -vd.y, vd.z);
          vec4 cp = uVP * vec4(rd, 0.0);
          vec2 ruv = cp.xy / max(cp.w, 1e-3) * 0.5 + 0.5;
          vec2 e = smoothstep(vec2(-0.05), vec2(0.12), ruv) * (1.0 - smoothstep(vec2(0.88), vec2(1.05), ruv));
          vec3 rc = vec3(0.0);
          for (int i = -2; i <= 2; i++) rc += texture2D(tLand, clamp(ruv + vec2(0.0, float(i) * 0.012), 0.002, 0.998)).rgb * 0.2;
          float fr = 0.05 + 0.6 * pow(1.0 - max(-vd.y, 0.0), 4.0);
          outgoingLight += min(rc, vec3(1.5)) * fr * e.x * e.y * uScreen * smoothstep(0.1, 1.4, uOpen);
          #include <opaque_fragment>`);
    };
    view.add(mesh(new THREE.BoxGeometry(F * 2, 0.05, VIEW_LEN + 1).translate(0, FLOOR - 0.025, -VIEW_LEN / 2 + 0.5), deck));

    // 椅子斜斜朝外，中間留走道
    const c = chair();
    const spots = [];
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) spots.push(place(s * 0.71, FLOOR + 0.02, -2.7 - i * 1.5 - (s > 0 ? 0.55 : 0), s * 2.2).multiply(new THREE.Matrix4().makeScale(0.94, 0.94, 0.94)));
    view.add(instances(c.shell, shellMat, spots), instances(c.cushion, clothMat, spots));
    view.add(instances(stem(0.34), metal, spots.map((m) => m.clone().setPosition(new THREE.Vector3().setFromMatrixPosition(m).setY(FLOOR)))));
    const shade = contact(1.2, 0.95, 0.6);
    view.add(instances(shade.geometry, shade.material, spots.map((m) => new THREE.Matrix4().setPosition(new THREE.Vector3().setFromMatrixPosition(m).setY(FLOOR + 0.004)))));
  }
  scene.add(view);

  // ── 席 ──────────────────────────────────────────────
  const meet = new THREE.Group();
  meet.position.z = PLACE.table;
  const swing = new THREE.Group(); // 整個隔間像鐘擺，繞天花板的支點擺動
  swing.position.y = PIVOT;
  const R = 2.2;
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const gapMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  // 杯口的一圈光。粗細和半徑的比例跟管道光環一樣
  const brim = new THREE.Mesh(new THREE.TorusGeometry(CUP.r, CUP.r * 0.00996, 8, 200).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  {
    const g2 = { pitch: 0.075, depth: 0.011 };
    meet.add(mesh(wall(ROOM, -ROOM, { steps: 1100, flute: g2 }), std(0x4c5053, 0.6)));
    meet.add(mesh(bulkhead(-ROOM, 1), std(0x3a3d40, 0.7)), mesh(bulkhead(ROOM, -1), std(0x3a3d40, 0.7)));
    // 地板中間挖一道弧形的槽，平台懸浮在裡面
    const r = R + 0.075;
    const zCut = Math.sqrt(r * r - (PIVOT - FLOOR) ** 2);
    const a0 = Math.asin(zCut / r);
    const cut = new THREE.Shape();
    cut.moveTo(-ROOM, FLOOR);
    cut.lineTo(-ROOM, FLOOR - 0.62);
    cut.lineTo(ROOM, FLOOR - 0.62);
    cut.lineTo(ROOM, FLOOR);
    cut.lineTo(zCut, FLOOR);
    cut.absarc(0, PIVOT, r, -Math.PI / 2 + a0, -Math.PI / 2 - a0, true);
    cut.closePath();
    const width = wallX(FLOOR) * 2;
    meet.add(mesh(new THREE.PlaneGeometry(zCut * 2, 0.5).rotateY(-Math.PI / 2).translate(width / 2 - 0.002, FLOOR - 0.25, 0), std(0x35393c, 0.7)));
    meet.add(mesh(new THREE.ExtrudeGeometry(cut, { depth: width, bevelEnabled: false, curveSegments: 48 }).translate(0, 0, -width / 2).rotateY(Math.PI / 2), [std(0x141618, 0.8), std(0x25282a, 0.5)]));

    swing.add(mesh(crescent(R, 0.88, 0.95), std(0x9ca1a5, 0.4, 0.15), true));
    // 平台底下的磁浮間隙光
    for (const x of [-0.86, 0.86]) {
      const line = Array.from({ length: 41 }, (_, i) => {
        const a = ((i / 40) * 2 - 1) * 0.6;
        return new THREE.Vector3(x, -(R + 0.03) * Math.cos(a), (R + 0.03) * Math.sin(a));
      });
      swing.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 80, 0.005, 6), gapMat));
    }
    // 平台中間鋪平
    const deckY = -(PIVOT - FLOOR) - 0.075;
    swing.add(mesh(segment(R - 0.01, -deckY, 1.84), [std(0x8d9296, 0.45), std(0x3a3e41, 0.62)], true));

    const c = chair();
    const spots = [];
    for (const s of [-1, 1]) for (const x of [-0.42, 0.42]) spots.push(place(x, deckY + 0.05, s * 1.02, s > 0 ? Math.PI : 0));
    swing.add(instances(c.shell, shellMat, spots, true), instances(c.cushion, clothMat, spots, true));
    swing.add(instances(stem(0.4, 0.045), metal, spots.map((m) => {
      const p = new THREE.Vector3().setFromMatrixPosition(m);
      return new THREE.Matrix4().setPosition(p.x, p.y - 0.05, p.z);
    }), true));

    const topY = 0.72;
    const tab = mesh(table(topY, 0.4), std(0x3c4043, 0.36), true);
    tab.position.y = deckY + 0.01;
    swing.add(tab);
    const cup = glass();
    const clear = (body, edge) => new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uL: U.uLamp },
      vertexShader: 'varying vec3 vN, vV, vU; void main(){ vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vU = normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `
        varying vec3 vN, vV, vU;
        uniform float uL;
        void main() {
          float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          float rim = pow(f, 3.2);
          float top = smoothstep(0.8, 0.98, normalize(vU).y);
          float a = ${body.toFixed(2)} + ${edge.toFixed(2)} * rim + top * 0.25;
          gl_FragColor = vec4(vec3(0.80, 0.88, 0.95) * uL * (0.10 + 0.9 * rim + top * 0.5), clamp(a, 0.0, 1.0));
        }`,
    });
    const glassMat = clear(0.05, 0.75);
    const waterMat = clear(0.2, 0.45);
    const cups = [[-0.2, 0.19], [0.21, 0.17], [-0.17, -0.2], [0.19, -0.21]].map(([x, z]) => place(x, deckY + 0.01 + topY, z));
    swing.add(instances(cup.water, waterMat, cups), instances(cup.cup, glassMat, cups));
    brim.position.set(CUP.x, deckY + 0.01 + topY + 0.1155, CUP.z);
    swing.add(brim);

    // 吊燈：線就是鉛垂線
    const drop = 0.72;
    swing.add(mesh(new THREE.CylinderGeometry(0.0035, 0.0035, drop, 8).translate(0, -drop / 2, 0), std(0xb9bec2, 0.4)));
    swing.add(mesh(lathe([[0, 0.03], [0.05, 0.028], [0.17, 0.004], [0.172, -0.001], [0.165, -0.002]], 64).translate(0, -drop, 0), std(0x2a2d30, 0.4, 0.5)));
    swing.add(new THREE.Mesh(new THREE.CircleGeometry(0.16, 48).rotateX(Math.PI / 2).translate(0, -drop - 0.001, 0), lampMat));
    const lamp = lights.lamp;
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(1024, 1024);
    lamp.shadow.camera.near = 0.1;
    lamp.shadow.camera.far = 3;
    lamp.shadow.bias = -0.0006;
    lamp.shadow.normalBias = 0.01;
    lamp.shadow.radius = 6;
    scene.add(lamp, lamp.target); // 不放進群組：燈的數量固定，著色器才不用重編
    const axle = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.12, 20).rotateZ(Math.PI / 2), metal);
    swing.add(axle);
  }
  meet.add(swing);
  scene.add(meet);

  // 頂部的長縫燈，照亮席艙的牆
  const slotMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.008, ROOM * 2 - 0.3), slotMat);
  slot.position.set(0.55, 1.19, PLACE.table);
  scene.add(slot);
  lights.slot.position.set(0.55, 1.17, PLACE.table);
  lights.slot.rotation.set(-Math.PI / 2, 0, 0);

  const vp = new THREE.Matrix4();
  const size = new THREE.Vector2();
  const tint = new THREE.Color();
  let lastRoom = -1;
  let lastTilt = 0;

  return {
    scene, land, lights, groups: { door, dark, view, meet }, swing,
    pivot: new THREE.Vector3(0, PIVOT, PLACE.table),
    brim,
    resize(pw, ph) {
      size.set(pw, ph);
      U.uSize.value.set(pw, ph);
      const k = Math.min(1, Math.sqrt(1.5e6 / (pw * ph)));
      land.resize(Math.max(2, Math.round(pw * k)), Math.max(2, Math.round(ph * k)));
    },
    /** 依狀態擺好場景。room：0 門與暗、1 景、2 席 */
    update(renderer, camera, S, room) {
      door.visible = room === 0 && S.doorOpen < 0.999;
      dark.visible = room === 0;
      view.visible = room === 1;
      meet.visible = slot.visible = room === 2;

      const lift = S.doorOpen * 2.2;
      doorTop.position.y = lift;
      doorBottom.position.y = -lift;
      U.uDoor.value = S.doorGlow;

      // 暗：弧光
      const on = room === 0 ? S.arc : 0;
      lights.sweep.intensity = on * 150;
      lights.sweep.position.set(0, 1.12, S.arcZ);
      arc.position.z = S.arcZ;
      arc.visible = on > 0.002;
      arc.material.color.setRGB(0.86, 0.94, 1).multiplyScalar(on * 4.5);

      // 景：螢幕打開多少，外面的光就進來多少
      U.uOpen.value = S.open * 2.75;
      U.uScreen.value = S.screen;
      const gate = room === 1 ? S.screen * THREE.MathUtils.smoothstep(S.open, 0, 0.8) : 0;
      if (room === 1 && S.screen > 0.001) {
        land.render(renderer, camera, { travel: S.travel, day: S.day, eye: EYE });
        vp.copy(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
        U.uVP.value.copy(vp);
        const { sun, sunColor, light } = land;
        lights.sun.color.setRGB(sunColor.x, sunColor.y, sunColor.z);
        lights.sun.position.copy(sun).multiplyScalar(10).add(camera.position);
        lights.sun.target.position.copy(camera.position);
        lights.sky.color.setRGB(light.x, light.y, light.z);
      } else {
        lights.sky.color.setRGB(0.82, 0.85, 0.88);
      }
      lights.sun.intensity = gate * 2.4;
      lights.sky.groundColor.copy(tint.copy(lights.sky.color).multiplyScalar(0.22));
      lights.sky.intensity = room === 1 ? gate * 3.2 + S.cove * 0.5 : room === 2 ? S.slot * 0.85 : 0;

      // 席
      const ang = THREE.MathUtils.degToRad(S.tilt);
      U.uLamp.value = S.lamp * 0.8;
      swing.rotation.x = -ang;
      lights.lamp.position.set(0, PIVOT - 0.74 * Math.cos(ang), PLACE.table + 0.74 * Math.sin(ang));
      lights.lamp.target.position.set(0, PIVOT - 2 * Math.cos(ang), PLACE.table + 2 * Math.sin(ang));
      if (room !== lastRoom || S.tilt !== lastTilt) renderer.shadowMap.needsUpdate = true;
      lastRoom = room;
      lastTilt = S.tilt;
      lights.lamp.intensity = room === 2 ? S.lamp * 15 : 0;
      lampMat.color.setRGB(0.9, 0.96, 1).multiplyScalar(S.lamp * 3.2);
      lights.slot.intensity = room === 2 ? S.slot * 26 : 0;
      slotMat.color.setRGB(0.88, 0.95, 1).multiplyScalar(S.slot * 2.6);
      brim.visible = S.brim > 0.002;
      brim.material.color.setRGB(0.88, 0.95, 1).multiplyScalar(S.brim * 2.6);
      gapMat.color.setRGB(0.86, 0.94, 1).multiplyScalar(S.slot * 1.6);
      scene.environmentIntensity = room === 0 ? on * 0.03 : room === 1 ? gate * 0.25 + 0.02 : S.slot * 0.22 + S.lamp * 0.06;
    },
  };
}
