// 印製車票：一台細長的機器。空白票收進去，印頭左右來回，印一道、往外送一格。
// 整個過程只看一個時鐘 t（秒），所以每一刻的樣子都是算出來的。
import * as THREE from 'three';
import { CARD } from './network.js';

const END = CARD.z0 + CARD.h;
export const LINE = END + 1.4;            // 印頭所在的那條線
const SLOT = LINE + 1.0;                  // 機器的上緣
const BODY = { x: 24.6, y: 1.5, z: 2.1 }; // 機器的半長、半高、半深
const MID = -0.45;                        // 票的厚度中心
export const CLIP = SLOT + BODY.z;        // 票進到這裡就看不到了
const INSIDE = CLIP - CARD.z0 + 0.6;      // 整張收進去要走多遠
const SIDE = CARD.w / 2 + 2.6;            // 印頭來回的範圍

const clamp = (x) => Math.min(1, Math.max(0, x));
const ramp = (t, a, b) => clamp((t - a) / (b - a));
const soft = (x) => x * x * (3 - 2 * x);
const mix = (a, b, k) => a + (b - a) * k;

// 每一道印到票面的哪裡（票面座標，和 ticket.js 的排版一致）、印頭走一趟幾秒。0 是空白，直接送過去
const PLAN = [[96, 0], [186, 0.2]];
for (let y = 368; y <= 1650; y += 182) PLAN.push([y, 0.19]);
PLAN.push([1682, 0], [1832, 0.24], [1922, 0.18], [2070, 0.24], [2132, 0.16], [2262, 0.38], [2326, 0.16]);

const T = { pull: 0.36, shut: 0.94, print: 1.26 };
const passes = [];
{
  let z = CARD.z0;
  let t = T.print;
  let side = -1;
  for (const [y, sweep] of PLAN) {
    const next = CARD.z0 + y / CARD.px;
    const feed = 0.05 + (next - z) * 0.011;  // 送票：越長越久
    passes.push({ a: z, b: next, t, feed, sweep, side, no: sweep ? passes.filter((p) => p.sweep).length + 1 : 0 });
    t += feed + sweep;
    if (sweep) side = -side;
    z = next;
  }
  T.free = t + 0.12;
  T.end = T.free + 1.05;
}
export const PASSES = passes.filter((p) => p.sweep).length;
export const PRINT_TIME = T.end;

/** 還沒印（mode 0）和印好（mode 2）時的樣子 */
export const REST = { mode: 0, feed: 0, clip: 1000, open: 0, long: 0, near: 0, held: 0, a: 0, b: 0, x: 0, way: 1, rise: 0, hot: 0, lamp: 0, no: 0, done: 0 };

/** 第 t 秒的樣子，寫進 out */
export function printAt(t, out) {
  Object.assign(out, REST);
  if (t >= T.end) { out.mode = 2; out.done = 1; return out; }
  out.long = soft(ramp(t, 0, 0.3)) * (1 - soft(ramp(t, T.free + 0.36, T.free + 0.62)));
  out.open = soft(ramp(t, 0.16, 0.46)) * (1 - soft(ramp(t, T.free + 0.2, T.free + 0.5)));
  out.clip = t < T.free + 0.3 ? CLIP : 1000;
  // 收進去：先慢後快，到底時頓一下
  const pull = ramp(t, T.pull, T.shut);
  out.feed = INSIDE * pull ** 2.4;
  out.x = -SIDE * soft(ramp(t, T.shut, T.print - 0.04));
  out.lamp = ramp(t, T.shut, T.shut + 0.12) * (1 - ramp(t, T.free, T.free + 0.2));
  if (t >= T.shut) out.mode = 1;
  out.a = out.b = out.rise = CARD.z0;
  if (t >= T.print) {
    const at = passes.findLastIndex((p) => t >= p.t);
    const p = passes[at];
    const step = soft(ramp(t, p.t, p.t + p.feed));
    const go = p.sweep ? ramp(t, p.t + p.feed, p.t + p.feed + p.sweep) : 1;
    out.feed = mix(at ? LINE - p.a : INSIDE, LINE - p.b, step);
    out.rise = mix(at ? passes[at - 1].a : CARD.z0, p.a, step);
    out.a = p.a;
    out.b = p.b;
    out.way = -p.side;
    out.x = p.sweep ? mix(p.side, -p.side, go * 0.6 + soft(go) * 0.4) * SIDE : p.side * SIDE;
    if (!p.sweep) out.b = p.a; // 空白的地方沒有東西要印
    out.no = p.no || passes[at - 1]?.no || 0;
    out.done = clamp((t - T.print) / (T.free - T.print));
    out.hot = 1;
  }
  if (t >= T.free) {
    // 印完：往外彈一下，再落回原位
    const k = t - T.free;
    const from = LINE - passes.at(-1).b;
    out.a = out.b = 1000;
    out.rise = mix(passes.at(-1).a, END + 8, soft(ramp(k, 0, 0.5)));
    out.feed = from * Math.exp(-k * 7.5) * Math.cos(k * 8.2) * (1 - ramp(k, 0.75, 1.05));
    out.hot = 1 - soft(ramp(k, 0.1, 1.0));
    out.no = PASSES;
    out.done = 1;
  }
  // 鏡頭先靠近，票越長退得越遠
  out.held = soft(ramp(t, 0, 0.45)) * (1 - soft(ramp(t, T.free + 0.25, T.end)));
  out.near = soft(ramp(t, 0.1, 1.15)) * (1 - soft(ramp(t, T.print + 0.75, T.free + 0.15)));
  return out;
}

const metal = /* glsl */ `
  varying vec3 vN, vP;
  varying float vLit;
  uniform float uOpen, uLamp, uHead;
  void main() {
    vec3 n = normalize(vN);
    float a = atan(n.z, n.y);
    // 上緣接到一支長燈，往下很快暗掉；兩端再暗一點
    float along = 0.55 + 0.45 * exp(-pow((vP.x + 6.0) / 17.0, 2.0));
    float top = exp(-pow((a - 0.12) / 0.16, 2.0)) * 0.52 + exp(-pow((a - 0.30) / 0.50, 2.0)) * 0.16;
    vec3 col = vec3(0.010) + vec3(0.32, 0.33, 0.342) * top * along;
    float d = vP.x - uHead;
    col += vec3(0.86, 0.94, 1.0) * uLamp * exp(-d * d * 0.05) * smoothstep(0.25, -0.7, n.z) * 0.55; // 印頭的光打在機器上緣
    col = mix(vec3(0.86, 0.94, 1.0) * 1.25, col, smoothstep(0.0, 0.3, uOpen) * mix(1.0, smoothstep(0.0, 1.3 * min(fwidth(vLit), 0.3), abs(vLit) - 0.09), step(0.0, vN.z)));
    gl_FragColor = vec4(col, 1.0);
  }`;

/** 機器的外殼：兩端收圓的長條，中間一道光，和車身同一種語言 */
function shell({ x, y, z }, nx, seam) {
  const ring = 72;
  const pos = [], lit = [], idx = [];
  const pow = (v, e) => Math.sign(v) * Math.abs(v) ** e;
  for (let i = 0; i <= nx; i++) {
    const u = -Math.cos((i / nx) * Math.PI);
    const s = Math.max(0.0001, (1 - Math.abs(u) ** 9) ** 0.5);
    for (let j = 0; j <= ring; j++) {
      const a = (j / ring) * Math.PI * 2;
      const py = pow(Math.sin(a), 0.72) * y * s;
      pos.push(u * x, py, pow(Math.cos(a), 0.72) * z * s);
      lit.push(seam ? py : 9);
      if (i && j) {
        const n = pos.length / 3 - 1;
        const m = n - ring - 1;
        idx.push(m - 1, n - 1, m, m, n - 1, n);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aLit', new THREE.Float32BufferAttribute(lit, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function buildPrinter() {
  const U = { uOpen: { value: 0 }, uLamp: { value: 0 }, uHead: { value: 0 } };
  const material = (own) => new THREE.ShaderMaterial({
    uniforms: { ...U, ...own },
    vertexShader: 'attribute float aLit; varying vec3 vN, vP; varying float vLit; void main(){ vN = normal; vLit = aLit; vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: metal,
  });
  const cx = CARD.x0 + CARD.w / 2;
  const body = new THREE.Mesh(shell(BODY, 60, true), material());
  const head = new THREE.Mesh(shell({ x: 1.9, y: 0.62, z: 1.5 }, 24, false), material());
  const group = new THREE.Group();
  group.add(body, head);
  group.visible = false;
  for (const m of [body, head]) m.frustumCulled = false;
  return {
    group,
    update(p) {
      group.visible = p.long > 0.001;
      if (!group.visible) return;
      const fat = mix(0.045, 1, p.open);
      body.position.set(cx, MID, SLOT + BODY.z);
      body.scale.set(p.long, fat, fat);
      head.position.set(cx + p.x, MID + BODY.y + 0.25, SLOT + 0.75);
      head.visible = p.open > 0.05;
      head.scale.setScalar(p.open);
      U.uOpen.value = p.open;
      U.uLamp.value = p.lamp;
      U.uHead.value = cx + p.x;
    },
  };
}
