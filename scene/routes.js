// 四條路線：一個長鏡頭。列車一直在畫面裡，換的是它周圍的台灣。
import * as THREE from 'three';
import { LINES, TOUR, lineDistance, travelMinutes, timeAt, distanceAt } from '../config.js';
import { buildRock } from './rock.js';
import { buildGlass } from './glass.js';
import { buildSea } from './sea.js';
import { hullUniforms } from './materials.js';
import { whaleAt } from './whale.js';

const deg = THREE.MathUtils.degToRad;

/** 併進主要的狀態物件 */
export const ROUTE_STATE = {
  px: 0, py: 0, pz: 150, qx: 0, qy: 0, qz: 0, rfov: 66, rshift: 0, rise2: 0, roll: 0, // 鏡頭
  nod: 0, aim: 0,                                       // 東線改用仰角控制
  narrow: 0, wave: 0, waveZ: 40,                        // 西線
  stone: 0, haul: 0, blur: 0.16, stonePower: 1, tubeOn: 1,          // 中央線
  day2: 0, depth: 0, murk: 0, miles: 0, tide: 0, web: 0, ribs: 1.4, pixels: 900, // 海
  whale: 1, meet: 0, follow: 0, whaleY: 7.4, whaleRoll: 0, whaleGlow: 1, swim: 0, glide: 0,
};

export function buildRoutes({ renderer, scene, train, launch, phone }) {
  const rock = buildRock(renderer, { phone });
  const glass = buildGlass({ from: 24 });
  glass.group.visible = false;
  scene.add(rock.group, glass.group);
  const sea = buildSea(renderer, { phone, room: scene.environment });
  const cam = new THREE.PerspectiveCamera(60, 1, 0.08, 420);

  // 每條路線的站名列
  const strips = TOUR.map((id) => {
    const li = document.querySelector(`[data-route="${id}"]`);
    const { stops } = LINES[id];
    const total = lineDistance(id, stops[0], stops[stops.length - 1]);
    return { id, li, total, minutes: travelMinutes(total), run: li.querySelector('.strip-run'), head: li.querySelector('.strip-head'), now: li.querySelector('.strip-now'), stops: [...li.querySelectorAll('.stop')], at: stops.map((s) => lineDistance(id, stops[0], s) / total), trip: 0, seen: -1 };
  });

  return {
    cam,
    rock,
    sea,
    strips,
    glass,
    /** 站名列：走到哪裡，亮到哪裡 */
    drawStrips() {
      for (const s of strips) {
        if (s.trip === s.seen) continue;
        s.seen = s.trip;
        const p = distanceAt(s.total, s.trip);
        s.run.style.transform = `scaleX(${p.toFixed(4)})`;
        s.head.style.setProperty('--p', p.toFixed(4));
        s.now.textContent = Math.round(s.trip * s.minutes);
        s.stops.forEach((el, i) => el.classList.toggle('on', p >= s.at[i] - 1e-4));
      }
    },
    /** 擺好鏡頭。H 是看得到的高度，C 是畫布的高度。pointer 是滑鼠帶來的小幅視差 */
    aim(S, W, H, C, pointer, widen) {
      const portrait = Math.max(0, 1.45 - W / H);
      const sway = 1 - S.calm;
      cam.position.set(S.px + pointer.x * 0.10 * sway, S.py - pointer.y * 0.07 * sway, S.pz);
      if (S.aim > 0.5) {
        cam.up.set(0, 1, 0);
        // 鯨魚靠近時，視線跟著牠抬起來
        const w = whaleAt(S);
        const lead = w.d - 2.4;
        const up = Math.min(76, THREE.MathUtils.radToDeg(Math.atan2(w.p.y - S.py, Math.max(0.6, lead))) * 0.95);
        const side = Math.max(0, w.p.x) / Math.hypot(w.p.x, w.p.z - S.pz, 6);
        const nod = S.nod + (Math.max(S.nod, up) - S.nod) * S.follow;
        cam.rotation.set(deg(nod - pointer.y * 1.2 * sway), Math.PI + side * Math.min(1, 0.5 + portrait * 0.5) * S.follow - deg(pointer.x * 2 * sway), deg(S.roll), 'YXZ');
      } else {
        cam.up.set(0, 1, 0);
        cam.lookAt(S.qx, S.qy, S.qz);
        cam.rotateY(deg(-pointer.x * 1.0 * sway));
        cam.rotateZ(deg(S.roll));
      }
      cam.fov = (2 * Math.atan(Math.tan(deg(S.rfov) / 2) * widen(1)) * 180) / Math.PI;
      cam.aspect = W / H;
      cam.setViewOffset(W, H, S.rshift * W, portrait * H * 0.12 + S.rise2 * H, W, C);
      cam.updateMatrixWorld();
    },
    /** 西線、中央線：都在主要的攝影棚場景裡 */
    land(S, room, rush, flow) {
      sea.leave();
      if (train.root.parent !== scene) scene.add(train.root);
      train.rest.visible = true;
      const west = room === 4;
      if (west) {
        if (launch.tube.parent !== scene) scene.add(launch.tube);
        launch.tube.position.z = cam.position.z;
        const U = launch.uniforms;
        U.uNarrow.value = S.narrow;
        // 滑得快時，過站的光會連續閃過，對光敏感的人不好，所以自動變暗
        U.uWave.value = S.wave * (1 - 0.88 * Math.min(1, Math.max(0, flow - 2.5) / 3.5));
        U.uWaveZ.value = S.waveZ - cam.position.z;
        launch.update(S, S.pace, rush);
      } else if (launch.tube.parent === scene) launch.scene.add(launch.tube);
      rock.group.visible = glass.group.visible = !west;
      rock.uniforms.uRun.value = S.haul;
      rock.uniforms.uLit.value = S.stone;
      rock.uniforms.uPower.value = S.stonePower;
      rock.uniforms.uBlur.value = S.blur + rush * 0.12;
      glass.uniforms.uRun.value = S.haul;
      glass.uniforms.uShow.value = S.tubeOn;
    },
    /** 離開路線段落，把借來的東西還回去 */
    leave() {
      sea.leave();
      if (train.root.parent !== scene) scene.add(train.root);
      if (launch.tube.parent !== launch.scene) launch.scene.add(launch.tube);
      launch.tube.position.z = 0;
      launch.uniforms.uNarrow.value = launch.uniforms.uWave.value = 0;
      rock.group.visible = glass.group.visible = train.rest.visible = false;
    },
    /** 海峽線、東線 */
    water(S, H, ratio) {
      if (train.root.parent !== sea.scene) sea.scene.add(train.root);
      train.rest.visible = true;
      train.root.position.y = 0;
      S.pixels = (H * ratio) / (2 * Math.tan(deg(S.rfov) / 2));
      sea.glass.uniforms.uRun.value = S.depth > 0.5 ? S.glide : S.miles;
      sea.update(renderer, cam, S);
      train.root.updateMatrixWorld();
    },
  };
}

/** 四段的長度，單位是畫面高度。合計不超過全頁的四成 */
export const LEGS = { west: 4.0, central: 3.8, strait: 4.0, east: 6.4 };
export const TOUR_LEN = Object.values(LEGS).reduce((a, b) => a + b, 0);

/** 把四段排進主時間軸。from 是起點，回傳每段的開始時間 */
export function scoreRoutes({ tl, to, S, routes, from }) {
  const strip = (i) => routes.strips[i];
  const line = 'none';
  /** 文字：線先從左畫到右，字跟著亮；離開時線往右收 */
  const caption = (i, a, b, run0, run1, end = 1) => {
    const s = strip(i);
    tl.set(s.li, { visibility: 'visible' }, a)
      .fromTo(s.li, { '--in': 0 }, { '--in': 1, duration: 0.55, ease: 'power1.inOut', immediateRender: true }, a)
      .fromTo(s.li, { '--out': 0 }, { '--out': 1, duration: 0.4, ease: 'power1.in', immediateRender: true }, b)
      .set(s.li, { visibility: 'hidden' }, b + 0.41);
    tl.to(s, { trip: end, duration: run1 - run0, ease: line }, run0);
  };
  const cuts = {};
  const T = from;

  // ── 西線：接著發射的最後一格。列車從管道盡頭追上來 ──
  cuts.west = T;
  tl.set(S, { px: 0, py: 0, pz: 170, qx: 0, qy: 0, qz: 0, rfov: 66, narrow: 0, wave: 0, line: 1, lineLen: 90, sweep: 30 }, T);
  tl.to('.launch', { autoAlpha: 0, duration: 0.3 }, T + 0.05);
  to({ narrow: 1 }, T + 0.15, 0.95);
  to({ pz: 9.5 }, T + 0.1, 1.15, 'power2.out');
  to({ env: 0.42, top: 1.0, side: 0.7, rim: 1.6, front: 0.8 }, T + 0.5, 0.7);
  to({ run: 1400 }, T, LEGS.west, line);
  to({ px: -1.70, py: -0.62, pz: 3.5, qx: 0.35, qy: -0.02, qz: -3.4, rfov: 62 }, T + 0.75, 1.35, 'sine.inOut');
  to({ px: -1.95, py: 0.86, pz: 1.35, qx: -0.05, qy: -0.12, qz: -4.4, rfov: 66 }, T + 2.1, 1.35, 'sine.inOut');
  const w0 = T + 0.75;
  const w1 = T + 3.55;
  caption(0, T + 0.6, T + 3.5, w0, w1);
  // 每過一站，一道寬光從車頭掃到車尾
  const W = LINES.west;
  W.stops.slice(1, -1).forEach((id) => {
    const f = timeAt(strip(0).total, lineDistance('west', W.stops[0], id) / strip(0).total);
    const at = w0 + (w1 - w0) * f - 0.12;
    tl.fromTo(S, { waveZ: 14 }, { waveZ: -46, duration: 0.3, ease: 'none', immediateRender: false }, at);
  });
  to({ wave: 1 }, w0 - 0.1, 0.1);
  // 光全部收掉，只剩車身那條線
  to({ beam: 0, env: 0, top: 0, side: 0, rim: 0, front: 0 }, T + 3.35, 0.5);
  to({ wave: 0 }, T + 3.3, 0.3);

  // ── 中央線：線還在，光打開之後周圍變成岩層 ──
  const C = T + LEGS.west;
  cuts.central = C;
  tl.set(S, { px: 4.9, py: 0.0, pz: -9, qx: 0, qy: 0, qz: -9, rfov: 50, line: 0.85 }, C - 0.12);
  to({ px: 4.4, py: 2.3, pz: 9.5, qx: -0.6, qy: 0.35, qz: -7, rfov: 50 }, C + 0.05, 1.75, 'sine.inOut');
  to({ px: 3.0, py: 0.15, pz: 9.5, qx: -0.3, qy: 1.0, qz: -7, rfov: 58 }, C + 1.8, 1.7, 'sine.inOut');
  to({ stone: 1 }, C + 0.1, 1.15, 'sine.in');
  to({ haul: 210 }, C - 0.1, LEGS.central + 0.1, line);
  to({ env: 0.30, top: 1.4, side: 1.0, rim: 1.6 }, C + 0.25, 0.8);
  tl.set(S, { sweep: -6 }, C - 0.1);
  caption(1, C + 0.95, C + 3.2, C + 1.0, C + 3.3);
  to({ stone: 0, env: 0, top: 0, side: 0, rim: 0, tubeOn: 0 }, C + 3.2, 0.5);

  // ── 海峽線：同一個角度，水面的光先照到車身，海才亮起來 ──
  const B = C + LEGS.central;
  cuts.strait = B;
  to({ web: 1.6 }, B - 0.02, 0.45);
  to({ web: 5 }, B + 0.43, 0.7);
  to({ day2: 0.86, tubeOn: 1 }, B + 0.05, 0.85, 'sine.in');
  to({ miles: 128 }, B, LEGS.strait, line);
  to({ tide: 9 }, B, LEGS.strait, line);
  to({ px: 8.6, py: -1.9, pz: 7.0, qx: -1.6, qy: 1.9, qz: -9, rfov: 58 }, B + 0.1, 1.6, 'sine.inOut');
  to({ px: 8.0, py: -2.6, pz: 2.0, qx: -3.0, qy: 3.0, qz: -13, rfov: 62 }, B + 1.7, 1.7, 'sine.inOut');
  caption(2, B + 0.7, B + 3.1, B + 0.75, B + 3.25);

  // ── 東線：一路往下潛。同一片海，光慢慢收掉 ──
  const E = B + LEGS.strait;
  cuts.east = E;
  to({ murk: 0.9 }, B + 3.0, 0.85, 'power2.in');
  to({ depth: 1 }, B + 3.45, 0.75);
  to({ day2: 0.55 }, B + 3.3, 0.5);
  to({ web: 0 }, B + 3.2, 0.5);
  tl.set(S, { aim: 1, px: 0, py: 2.12, pz: -11.5, nod: 1, rfov: 60, ribs: 0.0, roll: 0, line: 0.6 }, E - 0.1);
  to({ murk: 0, day2: 1 }, E - 0.05, 0.85, 'power2.out');
  to({ glide: 78 }, E - 0.1, 5.2, line);
  to({ nod: 7 }, E, 1.4);
  caption(3, E + 0.25, E + 1.75, E + 0.3, E + 2.1, 0.45);
  // 鯨魚：從前方的藍裡出現，從頭頂過去。整段的主角，走得最慢
  to({ meet: 1 }, E + 0.4, 5.0, line);
  to({ swim: 6.6 }, E + 0.4, 5.0, line);
  to({ whaleRoll: 0.14 }, E + 1.6, 2.2, 'sine.inOut');
  to({ follow: 1 }, E + 0.9, 1.2, 'sine.inOut');
  to({ follow: 0, nod: 33 }, E + 4.3, 1.35, 'sine.inOut');
  to({ tubeOn: 0.55 }, E + 4.3, 1.2);
  tl.fromTo('.meeting', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.6, immediateRender: true }, E + 4.75);
  tl.to({}, { duration: 0.001 }, E + LEGS.east);
  return cuts;
}
