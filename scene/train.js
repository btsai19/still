// 列車：外殼、座艙、磁浮線圈、底盤，四層各自是一個 Group。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { LEN, SILL, loft, rim, point, section, halfWidthAt, firstZ, sillAngle, GAP, bladeRibbon, noseStations } from './hull.js';
import { chair, pod, stem } from './furniture.js';
import { voidMaterial, hullMaterial, slitMaterial, liningMaterial, cabinWallMaterial, parts, glow, hullUniforms } from './materials.js';

const BELLY = SILL + 0.03;
const WALL = 0.075;
const FLOOR_Y = -0.74;
const DECK_Z = firstZ(FLOOR_Y, 0.13, 0.3);   // 地板從哪裡開始
const CABIN_Z = firstZ(FLOOR_Y, 0.13, 0.72); // 座艙從哪裡開始

const mesh = (geo, mat, cast = true) => {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
};
const at = (geo, x, y, z, ry = 0) => geo.rotateY(ry).translate(x, y, z);
const plain = (geo) => {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  return g;
};
const merge = (list) => mergeGeometries(list.map(plain));
const box = (w, h, d, r = 0.02) => new RoundedBoxGeometry(w, h, d, 2, r);

// ── 外殼 ─────────────────────────────────────────────
function buildShell(hull, lining, zs) {
  const g = new THREE.Group();
  const PI = Math.PI;
  const E = 1e-5; // 停在中縫的邊緣，不跨到另一片
  // 上殼，以及中縫以下的左右兩片
  g.add(mesh(loft({ zs, range: () => [E, PI - E], seg: 190 }), hull));
  g.add(mesh(loft({ zs, range: (z) => [sillAngle(z), -E], seg: 60 }), hull));
  g.add(mesh(loft({ zs, range: (z) => [PI + E, PI - sillAngle(z)], seg: 60 }), hull));
  g.add(mesh(loft({ zs: zs.filter((z) => z < -0.6), range: (z) => [sillAngle(z), PI - sillAngle(z)], seg: 80, inset: WALL, inner: true }), lining, false));
  const edgeMat = parts.graphite.clone();
  edgeMat.side = THREE.DoubleSide;
  g.add(mesh(merge([
    rim({ zs, angle: (z) => sillAngle(z), inset: WALL }),
    rim({ zs, angle: (z) => PI - sillAngle(z), inset: WALL }),
  ]), edgeMat, false));
  // 中縫：深處一條光，後面是全黑的底
  const dark = voidMaterial();
  g.add(new THREE.Mesh(bladeRibbon({ zs, depth: 0.11, half: () => GAP + 0.004 }), dark));
  g.add(new THREE.Mesh(bladeRibbon({ zs, depth: 0.022, half: () => GAP + 0.002 }), slitMaterial()));
  return g;
}

// ── 座艙 ─────────────────────────────────────────────
/** 沿車身內側的拱形骨架 */
function arch(z, in0, in1, half, a0, a1, seg = 56) {
  const pos = [];
  const idx = [];
  const p = new THREE.Vector3();
  const face = (get) => {
    const o = pos.length / 3;
    for (let i = 0; i <= seg; i++) {
      const phi = a0 + ((a1 - a0) * i) / seg;
      pos.push(...get(phi, 0), ...get(phi, 1));
      if (i) {
        const k = o + i * 2;
        idx.push(k - 2, k - 1, k, k - 1, k + 1, k);
      }
    }
  };
  const at3 = (phi, inset, dz) => {
    point(z, phi, inset, p);
    return [p.x, p.y, z + dz];
  };
  face((phi, k) => at3(phi, in0, k ? -half : half));
  face((phi, k) => at3(phi, in1, k ? half : -half));
  face((phi, k) => at3(phi, k ? in0 : in1, half));
  face((phi, k) => at3(phi, k ? in1 : in0, -half));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function deckGeometry(zFront, y, inset, thick) {
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const z = zFront - (LEN - 0.2 + zFront) * (i / 40) ** 1.8;
    pts.push([halfWidthAt(z, y, inset), z]);
  }
  const shape = new THREE.Shape();
  // Shape 在 XY 平面，之後轉成水平：shape.y 對應 -z
  pts.forEach(([x, z], i) => (i ? shape.lineTo(x, -z) : shape.moveTo(x, -z)));
  [...pts].reverse().forEach(([x, z]) => shape.lineTo(-x, -z));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 });
  return g.rotateX(-Math.PI / 2).translate(0, y - thick, 0);
}

function buildCabin() {
  const g = new THREE.Group();
  g.add(mesh(deckGeometry(DECK_Z, FLOOR_Y, 0.13, 0.07), parts.ceramic));
  g.add(mesh(deckGeometry(DECK_Z - 0.3, FLOOR_Y - 0.075, 0.2, 0.05), parts.graphite));
  // 走道地毯
  const aisle = new THREE.BoxGeometry(0.42, 0.012, LEN + CABIN_Z - 1.6);
  g.add(mesh(aisle.translate(0, FLOOR_Y + 0.018, CABIN_Z - 1.4 - (LEN + CABIN_Z - 1.6) / 2), parts.fabric, false));

  // 前段是躺艙，後面是朝外的椅子（和車內看到的同一組家具）
  const inst = (geo, mat, list) => {
    const o = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => o.setMatrixAt(i, m));
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
    g.add(o);
  };
  const put = (x, z, ry) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, FLOOR_Y, z);
  const beds = [];
  const seats = [];
  let z = CABIN_Z - 1.45;
  for (let i = 0; i < 2; i++, z -= 2.34) {
    const x = Math.min(0.74, halfWidthAt(z + 1.0, FLOOR_Y + 0.45, 0.13) - 0.41);
    for (const s of [-1, 1]) beds.push(put(s * x, z, Math.PI));
  }
  for (z += 0.72; z > -LEN + 1.2; z -= 1.5) {
    for (const s of [-1, 1]) seats.push(put(s * 0.71, z - (s > 0 ? 0 : 0.5), s * 0.94));
  }
  const p = pod(0.6);
  inst(p.tub, parts.ceramic, beds);
  inst(p.hood, parts.ceramic, beds);
  inst(p.mattress, parts.fabric, beds);
  const c = chair(0.6);
  inst(c.shell, parts.ceramic, seats);
  inst(c.cushion, parts.fabric, seats);
  inst(stem(0.36), parts.darkSteel, seats);

  // 骨架與頂部縱梁
  const arches = [];
  for (let z = CABIN_Z; z > -LEN + 0.5; z -= 1.12) {
    const a = sillAngle(z, 0.55);
    arches.push(arch(z, 0.1, 0.135, 0.018, a, Math.PI - a));
  }
  const archMat = parts.steel.clone();
  archMat.side = THREE.DoubleSide;
  g.add(mesh(merge(arches), archMat));

  // 遠側內壁與天花板。近側打開，看得到裡面
  const wallZ = [];
  for (let i = 0; i <= 60; i++) wallZ.push(CABIN_Z - (LEN + CABIN_Z - 0.3) * (i / 60) ** 1.4);
  g.add(mesh(loft({ zs: wallZ, range: (z) => [1.32, Math.PI - sillAngle(z, 0.54)], seg: 60, inset: 0.15, inner: true }), cabinWallMaterial(), false));

  const rail = [];
  for (const phi of [1.15]) {
    const path = [];
    for (let i = 0; i <= 40; i++) path.push(point(CABIN_Z - (LEN + CABIN_Z - 0.6) * (i / 40) ** 1.6, phi, 0.118));
    rail.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 90, 0.014, 6));
  }
  g.add(mesh(merge(rail), parts.steel));

  // 頂燈：一條連續的光
  const strip = [];
  const topY = (z) => section(z).top - 0.17;
  const N = 40;
  for (let i = 0; i < N; i++) {
    const from = CABIN_Z - 0.5;
    const z0 = from - (LEN + from - 0.3) * (i / N) ** 1.4;
    const z1 = from - (LEN + from - 0.3) * ((i + 1) / N) ** 1.4;
    const b = new THREE.BoxGeometry(0.09, 0.014, z0 - z1);
    const p = b.attributes.position;
    for (let k = 0; k < p.count; k++) p.setY(k, p.getY(k) + topY(p.getZ(k) > 0 ? z0 : z1));
    strip.push(b.translate(0, 0, (z0 + z1) / 2));
  }
  const lamp = new THREE.Mesh(merge(strip), glow);
  g.add(lamp);
  return g;
}

// ── 磁浮線圈 ─────────────────────────────────────────
/** 跑道形迴圈，回傳每個點的位置和外向法線 */
function racetrack(length, height, arcSeg = 16) {
  const r = height / 2;
  const h = length / 2 - r;
  const pts = [];
  for (const [cx, a0] of [[h, -Math.PI / 2], [-h, Math.PI / 2]]) {
    for (let i = 0; i <= arcSeg; i++) {
      const a = a0 + (Math.PI * i) / arcSeg;
      pts.push({ x: cx + r * Math.cos(a), y: r * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) });
    }
  }
  return pts;
}

/** 把截面沿迴圈掃一圈 */
function sweep(loop, profile) {
  const pos = [];
  const nor = [];
  const idx = [];
  const P = profile.length;
  loop.forEach((l) => profile.forEach(({ u, v, nu, nv }) => {
    pos.push(l.x + l.nx * u, l.y + l.ny * u, v);
    nor.push(l.nx * nu, l.ny * nu, nv);
  }));
  for (let i = 0; i < loop.length; i++) {
    const j = (i + 1) % loop.length;
    for (let k = 0; k < P - 1; k++) {
      const a = i * P + k;
      const b = j * P + k;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** 一整排並列的導線：每一圈是一個半圓凸起 */
function windingProfile(turns, wire) {
  const out = [];
  for (let t = 0; t < turns; t++) {
    const c = (t - (turns - 1) / 2) * wire * 2;
    for (let i = 0; i <= 6; i++) {
      const a = Math.PI - (Math.PI * i) / 6;
      out.push({ u: c + wire * Math.cos(a), v: wire * Math.sin(a), nu: Math.cos(a), nv: Math.sin(a) });
    }
  }
  return out;
}

function racetrackShape(length, height) {
  return new THREE.Shape(racetrack(length, height, 20).map((p) => new THREE.Vector2(p.x, p.y)));
}

function buildCoils() {
  const g = new THREE.Group();
  const L = 2.0;
  const H = 0.62;
  const pitch = 2.14;
  const top = -0.52; // 線圈上緣對齊，越往車頭越小顆

  const winding = plain(sweep(racetrack(L - 0.2, H - 0.2), windingProfile(6, 0.0145)).translate(0, 0, 0.055));
  const frame = racetrackShape(L, H);
  frame.holes.push(new THREE.Path(racetrack(L - 0.46, H - 0.46, 12).map((p) => new THREE.Vector2(p.x, p.y)).reverse()));
  const caseGeo = plain(new THREE.ExtrudeGeometry(frame, { depth: 0.06, bevelSize: 0.014, bevelThickness: 0.014, bevelSegments: 2, curveSegments: 4 }).translate(0, 0, -0.03));
  const clamps = [];
  for (const cx of [-0.52, 0, 0.52]) {
    for (const s of [-1, 1]) clamps.push(at(box(0.075, 0.25, 0.1, 0.012), cx, s * (H / 2 - 0.1), 0.03));
  }
  const clampGeo = merge(clamps);

  const items = [];
  const rows = [];
  let zc = 0;
  for (let k = 0.56, edge = firstZ(top - 0.68 * k, 0, 0.5); edge > -LEN + 2; edge -= pitch * k) {
    // 這一顆前緣的車腹有多深，就做多大
    k = 1;
    while (k > 0.5 && halfWidthAt(edge, top - 0.68 * k, 0) < 0.72) k -= 0.02;
    zc = edge - (L / 2) * k;
    const y = top - (H / 2) * k;
    const w = (z) => halfWidthAt(z, y, 0.12);
    const yaw = Math.atan2(w(zc - 0.9 * k) - w(zc + 0.9 * k), 1.8 * k);
    rows.push({ z: edge - pitch * k + 0.07 * k, k });
    for (const side of [1, -1]) items.push({ z: zc, y, k, side, x: (w(zc) + 0.02) * side, yaw });
  }
  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ';
  const put = (geo, mat) => {
    const inst = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach(({ x, y, z, k, side, yaw }, i) => {
      dummy.position.set(x, y, z);
      dummy.scale.setScalar(k);
      // 線圈面朝外，並隨下緣內傾
      dummy.rotation.set(0.24, side > 0 ? Math.PI / 2 - yaw : -Math.PI / 2 + yaw, 0);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.castShadow = inst.receiveShadow = true;
    inst.frustumCulled = false;
    g.add(inst);
  };
  put(winding, parts.winding);
  put(caseGeo, parts.darkSteel);
  put(clampGeo, parts.steel);

  // 低溫管線與橫向連桿
  const pipes = [];
  for (const [yy, r, inset] of [[-0.5, 0.034, 0.24], [-0.58, 0.022, 0.26], [-1.08, 0.026, 0.2]]) {
    const start = firstZ(yy, inset, 0.5);
    for (const s of [1, -1]) {
      const path = [];
      for (let i = 0; i <= 50; i++) {
        const z = start - (LEN + start - 0.3) * (i / 50) ** 1.5;
        path.push(new THREE.Vector3(halfWidthAt(z, yy, inset) * s, yy, z));
      }
      pipes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 120, r, 8));
    }
  }
  g.add(mesh(merge(pipes), parts.steel));
  const ties = [];
  for (const { z, k } of rows) {
    const w = halfWidthAt(z, -0.54, 0.22) * 2;
    ties.push(at(box(w, 0.05, 0.09, 0.015), 0, -0.54, z));
    for (const s of [1, -1]) ties.push(at(box(0.05, 0.6 * k, 0.07, 0.015), (s * w) / 2, -0.52 - 0.3 * k, z));
  }
  g.add(mesh(merge(ties), parts.darkSteel));
  return g;
}

// ── 底盤 ─────────────────────────────────────────────
function buildChassis(hull, lining, zs) {
  const g = new THREE.Group();
  const range = (z) => {
    const a = sillAngle(z, BELLY);
    return [-Math.PI - a, a];
  };
  g.add(mesh(loft({ zs, range, seg: 80 }), hull));
  g.add(mesh(loft({ zs, range, seg: 40, inset: 0.05, inner: true }), lining, false));
  const edgeMat = parts.steel.clone();
  edgeMat.side = THREE.DoubleSide;
  g.add(mesh(merge([
    rim({ zs, angle: (z) => sillAngle(z, BELLY), inset: 0.05, up: true }),
    rim({ zs, angle: (z) => Math.PI - sillAngle(z, BELLY), inset: 0.05, up: true }),
  ]), edgeMat, false));

  // 縱梁（工字）與橫梁
  const beams = [];
  const front = firstZ(-1.06, 0.07, 0.62);
  const beamLen = LEN + front - 0.2;
  const bz = front - beamLen / 2;
  for (const x of [0.5, -0.5]) {
    beams.push(at(box(0.2, 0.03, beamLen, 0.01), x, -0.8, bz));
    beams.push(at(box(0.05, 0.24, beamLen, 0.01), x, -0.92, bz));
    beams.push(at(box(0.2, 0.03, beamLen, 0.01), x, -1.04, bz));
  }
  // 車頭收束的吸能管
  for (const s of [1, -1]) {
    const c = new THREE.CatmullRomCurve3([[0.5, -0.92, front], [0.45, -0.86, front + 1.3], [0.3, -0.72, front + 2.7], [0.0, -0.58, front + 3.7]].map(([x, y, z]) => new THREE.Vector3(x * s, y, z)));
    beams.push(new THREE.TubeGeometry(c, 30, 0.07, 14));
  }
  g.add(mesh(merge(beams), parts.steel));

  const cross = [];
  const packs = [];
  const packTops = [];
  const tanks = [];
  const bay = 1.5;
  for (let z = front - 0.2, i = 0; z > -LEN + 1; z -= bay, i++) {
    const w = halfWidthAt(z, -0.86, 0.1) * 2;
    cross.push(at(box(w, 0.09, 0.1, 0.015), 0, -0.86, z));
    const zc = z - bay / 2;
    packs.push(at(box(0.74, 0.2, bay - 0.24, 0.035), 0, -0.86, zc));
    for (let k = -2; k <= 2; k++) packTops.push(at(box(0.6, 0.018, 0.12, 0.006), 0, -0.752, zc + k * 0.215));
    const wx = halfWidthAt(zc, -0.88, 0.1);
    if (wx > 0.9) {
      const x = (wx + 0.6) / 2 + 0.02;
      for (const s of [1, -1]) {
        if (i % 3 === 2) {
          packs.push(at(box(0.32, 0.18, bay - 0.4, 0.03), x * s, -0.86, zc));
        } else {
          tanks.push(new THREE.CapsuleGeometry(0.115, bay - 0.56, 8, 20).rotateX(Math.PI / 2).translate(x * s, -0.85, zc));
        }
      }
    }
  }
  g.add(mesh(merge(cross), parts.darkSteel));
  g.add(mesh(merge(packs), parts.battery));
  g.add(mesh(merge(packTops), parts.darkSteel));
  g.add(mesh(merge(tanks), parts.tank));
  return g;
}

// ── 車身字樣 ─────────────────────────────────────────
function logoTexture(text) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#000';
  x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#fff';
  x.font = '500 104px "Mona Sans", sans-serif';
  x.fontStretch = 'expanded';
  x.letterSpacing = '10px';
  x.textBaseline = 'middle';
  x.fillText(text, 4, 68);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

export function buildTrain({ livery, wordmark }) {
  hullUniforms.uLogo.value = logoTexture(wordmark);
  const hull = hullMaterial(livery);
  const lining = liningMaterial();
  const zs = noseStations();
  const root = new THREE.Group();
  const layers = {
    shell: buildShell(hull, lining, zs),
    cabin: buildCabin(),
    coils: buildCoils(),
    chassis: buildChassis(hull, lining, zs),
  };
  Object.values(layers).forEach((l) => root.add(l));
  // 後面接續的車廂。路線段落會看到整列車，拆解時不顯示
  const rest = new THREE.Group();
  const far = [0, 1, 2, 4, 8, 14, 24, 40, 70, 120, 180].map((d) => -LEN + 0.02 - d);
  const E = 1e-5;
  rest.add(mesh(loft({ zs: far, range: () => [E, Math.PI - E], seg: 110 }), hull, false));
  rest.add(mesh(loft({ zs: far, range: () => [-Math.PI + E, -E], seg: 110 }), hull, false));
  const back = voidMaterial();
  for (const s of [-1, 1]) {
    const x = section(-LEN).a + section(-LEN).blade;
    const strip = (inset, h, m) => {
      const o = new THREE.Mesh(new THREE.PlaneGeometry(180, h * 2).rotateY((s * Math.PI) / 2).translate(s * (x - inset), 0, -LEN - 90), m);
      rest.add(o);
    };
    strip(0.11, GAP + 0.004, back);
    strip(0.022, GAP + 0.002, slitMaterial());
  }
  rest.visible = false;
  root.add(rest);
  // 說明線要接到每一層的哪一點
  const anchors = {
    shell: new THREE.Vector3(0, 0, 0.02),
    cabin: new THREE.Vector3(0.2, FLOOR_Y, DECK_Z),
    coils: new THREE.Vector3(0.5, -0.5, firstZ(-0.5, 0.24, 0.5)),
    chassis: new THREE.Vector3(0, -0.06, -0.2),
  };
  return { root, layers, anchors, rest };
}
