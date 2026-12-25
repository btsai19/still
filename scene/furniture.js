// 車內的家具：單人椅、躺艙、鐘擺平台。都由有厚度、圓邊的曲面組成。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
/** 兩端收圓的寬度係數 */
const round = (u, r0, r1 = r0, p = 2.4) => {
  const f = (x) => (1 - (1 - clamp01(x)) ** p) ** (1 / p);
  return f(u / r0) * f((1 - u) / r1);
};
/** 依控制點取平滑曲線 */
const keyed = (list) => (u) => {
  const x = clamp01(u) * (list.length - 1);
  const i = Math.min(list.length - 2, Math.floor(x));
  const t = x - i;
  const p1 = list[i];
  const p2 = list[i + 1];
  const p0 = i > 0 ? list[i - 1] : 2 * p1 - p2;
  const p3 = i < list.length - 2 ? list[i + 2] : 2 * p2 - p1;
  return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
};

/**
 * 有厚度的曲面。P(u, v, out)：u 從頭到尾，v 由 -1 到 1 橫跨寬度。
 * 兩側（以及 openEnd 的尾端）是半圓形的邊。
 */
export function sheet({ P, nu = 60, nv = 24, half = 0.012, openEnd = false, flip = false }) {
  const us = Array.from({ length: nu + 1 }, (_, i) => (openEnd ? 1 - Math.cos((Math.PI / 2) * (i / nu)) : 0.5 - 0.5 * Math.cos((Math.PI * i) / nu)));
  const vs = Array.from({ length: nv + 1 }, (_, j) => Math.sin((Math.PI / 2) * ((2 * j) / nv - 1)));
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const pos = [];
  const nor = [];
  const idx = [];
  const q0 = new THREE.Vector3();
  const frame = (u, v) => {
    const uc = Math.min(0.992, Math.max(0.008, u));
    // 收成一點的端點，整排共用同一個法線，左右兩邊才接得起來
    const tip = P(u, 1, a).distanceToSquared(P(u, -1, b)) < 1e-8;
    const vc = tip ? 0 : Math.min(0.99, Math.max(-0.99, v));
    const du = new THREE.Vector3().subVectors(P(uc + 0.004, vc, a), P(uc - 0.004, vc, b));
    const dv = new THREE.Vector3().subVectors(P(uc, vc + 0.008, a), P(uc, vc - 0.008, b));
    const n = new THREE.Vector3().crossVectors(du, dv).normalize();
    if (flip) n.negate();
    const p = P(u, v, new THREE.Vector3());
    // 邊緣朝外的方向：沿著輪廓走，兩端才接得起來
    let t = null;
    if (tip) t = du.clone().normalize().multiplyScalar(u < 0.5 ? -1 : 1);
    else if (Math.abs(v) === 1) {
      const along = new THREE.Vector3().subVectors(P(Math.min(1, u + 0.003), v, a), P(Math.max(0, u - 0.003), v, b));
      t = along.cross(n).normalize();
      if (t.dot(q0.subVectors(p, P(Math.min(0.85, Math.max(0.15, u)), 0, a))) < 0) t.negate();
    }
    return { p, n, t, du: du.normalize() };
  };
  const push = (p, n) => {
    pos.push(p.x, p.y, p.z);
    nor.push(n.x, n.y, n.z);
    return pos.length / 3 - 1;
  };
  const quad = (A, B, C, D, turn) => (turn ? idx.push(A, C, B, B, C, D) : idx.push(A, B, C, B, D, C));
  const grid = us.map((u) => vs.map((v) => frame(u, v)));
  const q = new THREE.Vector3();
  const m = new THREE.Vector3();
  for (const side of [1, -1]) {
    const o = pos.length / 3;
    grid.forEach((row) => row.forEach((f) => push(q.copy(f.p).addScaledVector(f.n, side * half), m.copy(f.n).multiplyScalar(side))));
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const k = o + i * (nv + 1) + j;
        quad(k, k + 1, k + nv + 1, k + nv + 2, (side > 0) !== flip);
      }
    }
  }
  const S = 6;
  const edge = (frames, dir, turn) => {
    const o = pos.length / 3;
    frames.forEach((f) => {
      const t = dir(f);
      for (let s = 0; s <= S; s++) {
        const ang = (Math.PI * s) / S;
        m.copy(f.n).multiplyScalar(Math.cos(ang)).addScaledVector(t, Math.sin(ang));
        push(q.copy(f.p).addScaledVector(m, half), m);
      }
    });
    for (let i = 0; i < frames.length - 1; i++) for (let s = 0; s < S; s++) quad(o + i * (S + 1) + s, o + i * (S + 1) + s + 1, o + (i + 1) * (S + 1) + s, o + (i + 1) * (S + 1) + s + 1, turn);
  };
  edge(grid.map((r) => r[nv]), (f) => f.t, !flip);
  edge(grid.map((r) => r[0]), (f) => f.t, flip);
  if (openEnd) edge(grid[nu], (f) => f.du, flip);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

export const join = (list) => mergeGeometries(list.map((g) => {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
  return n;
}));

/** 旋轉體，輪廓點為 [半徑, 高度] */
export const lathe = (pts, seg = 48) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);

// ── 單人椅：一片連續的勺形殼，面向 +z，地面在 y = 0 ──
export function chair(detail = 1) {
  const spine = new THREE.CatmullRomCurve3([[-0.63, 1.05], [-0.54, 0.9], [-0.40, 0.66], [-0.26, 0.45], [-0.06, 0.355], [0.18, 0.365], [0.4, 0.42], [0.5, 0.415]].map(([z, y]) => new THREE.Vector3(0, y, z)));
  const width = keyed([0.27, 0.3, 0.335, 0.355, 0.35, 0.325, 0.29]);
  const curl = keyed([0.05, 0.09, 0.15, 0.2, 0.19, 0.12, 0.05]);
  const t = new THREE.Vector3();
  const shape = (u0, u1, w, lift, r) => (u, v, out) => {
    const s = lerp(u0, u1, u);
    spine.getPoint(s, out);
    spine.getTangent(s, t);
    // 兩側的捲度跟著實際寬度走，收尖的地方才會收在同一點
    const wide = Math.min(w * round(u, r[0], r[1]), round(s, 0.13, 0.1) - (1 - w) * 0.8);
    const c = curl(s) * Math.abs(v * wide) ** 2.3 + lift;
    // 朝向坐的人的法線
    out.y += t.z * c;
    out.z += -t.y * c;
    out.x = v * width(s) * wide;
    return out;
  };
  const N = (n) => Math.max(8, Math.round(n * detail));
  const shell = sheet({ P: shape(0, 1, 1, 0, [0.13, 0.1]), nu: N(60), nv: N(26), half: 0.013, flip: true });
  const cushion = join([
    sheet({ P: shape(0.06, 0.2, 0.7, 0.062, [0.4, 0.4]), nu: N(18), nv: N(16), half: 0.024, flip: true }),
    sheet({ P: shape(0.045, 0.5, 0.88, 0.032, [0.13, 0.07]), nu: N(34), nv: N(20), half: 0.018, flip: true }),
    sheet({ P: shape(0.508, 0.96, 0.88, 0.036, [0.07, 0.13]), nu: N(30), nv: N(20), half: 0.022, flip: true }),
  ]);
  return { shell, cushion };
}

// ── 躺艙：頭朝 -z，長 2.1 公尺，地面在 y = 0 ─────────
export function pod(detail = 1) {
  const L = 2.12;
  const rimY = (u) => 0.6 + 0.12 * (1 - u) ** 2.2;
  const width = (u) => lerp(0.41, 0.34, u) * round(u, 0.24, 0.2);
  const z = (u) => (u - 0.5) * L;
  const N = (n) => Math.max(8, Math.round(n * detail));
  const tub = sheet({
    nu: N(64), nv: N(44), half: 0.014, flip: true,
    P: (u, v, out) => out.set(width(u) * Math.sign(v) * Math.abs(v) ** 0.85, rimY(u) - lerp(0.42, 0.33, u) * round(u, 0.3, 0.26, 2) * (1 - Math.abs(v) ** 3.4), z(u)),
  });
  // 罩住頭部的上殼，前緣往後斜
  const hood = sheet({
    nu: N(44), nv: N(40), half: 0.012, openEnd: true,
    P: (u, v, out) => {
      const s = (u * (0.76 + 0.44 * v * v)) / L;
      return out.set(width(s) * 1.004 * Math.sign(v) * Math.abs(v) ** 0.92, rimY(s) + 0.016 + 0.45 * round(u * 0.5, 0.5, 9, 2.1) * (1 - Math.abs(v) ** 2.7), z(s));
    },
  });
  const bed = (u0, u1, w, y, half, r) => sheet({
    nu: N(30), nv: N(18), half, flip: true,
    P: (u, v, out) => {
      const s = lerp(u0, u1, u);
      return out.set(width(s) * w * v * round(u, r, r), y(s) + 0.05 * Math.abs(v) ** 2.4, z(s));
    },
  });
  const lie = (s) => 0.44 + 0.13 * (1 - s) ** 3 + 0.03 * Math.exp(-(((s - 0.68) / 0.12) ** 2));
  const mattress = join([
    bed(0.06, 0.95, 0.88, lie, 0.04, 0.12),
    bed(0.1, 0.25, 0.62, (s) => lie(s) + 0.075, 0.03, 0.4),
  ]);
  return { tub, hood, mattress };
}

// ── 鐘擺平台：月牙形的底，半徑從支點算起 ─────────────
export function crescent(R, spread, halfWidth) {
  return sheet({
    nu: 90, nv: 20, half: 0.022, flip: true,
    P: (u, v, out) => {
      const a = (u * 2 - 1) * spread;
      return out.set(v * halfWidth * round(u, 0.2, 0.2, 3), -R * Math.cos(a), R * Math.sin(a));
    },
  });
}

/** 薄圓桌：桌面在 y = top */
export function table(top, r) {
  return join([
    lathe([[0, top - 0.026], [r * 0.9, top - 0.026], [r - 0.006, top - 0.014], [r, top - 0.006], [r - 0.004, top - 0.001], [r - 0.012, top], [0, top]], 72),
    lathe([[0.15, 0], [0.15, 0.008], [0.05, 0.03], [0.026, 0.09], [0.022, top * 0.55], [0.03, top - 0.09], [0.1, top - 0.03]], 40),
  ]);
}

/** 水杯。回傳玻璃和水 */
export function glass(level = 0.075) {
  return {
    cup: lathe([[0, 0], [0.028, 0], [0.031, 0.004], [0.036, 0.115], [0.0345, 0.116], [0.0295, 0.012], [0, 0.012]], 40),
    water: lathe([[0, 0.013], [0.0292, 0.013], [0.0292 + level * 0.045, level], [0, level]], 40),
  };
}

/** 椅腳：從地面接到椅身底部 */
export const stem = (h, foot = 0.17) => lathe([[foot, 0], [foot, 0.007], [foot * 0.55, 0.014], [0.032, 0.05], [0.026, 0.1], [0.026, h - 0.08], [0.04, h - 0.03], [0.075, h]], 40);

/** 平台中間鋪平的實心塊：上面是平的，下面貼著弧形 */
export function segment(R, top, width) {
  const a = Math.acos(top / R);
  const s = new THREE.Shape();
  s.absarc(0, 0, R, -Math.PI / 2 - a, -Math.PI / 2 + a, false);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: false, curveSegments: 40 }).translate(0, 0, -width / 2).rotateY(Math.PI / 2);
}
