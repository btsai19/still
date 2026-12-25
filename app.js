import { BRAND, CABINS, ENCOUNTER, LAUNCH, LAYERS, LINES, LIVERY, PRESSURE, PHYSICS, STATIONS, TOUR, lineDistance, tiltDegrees, travelMinutes } from './config.js';
import { createPlanner } from './planner.js';
import { drawWires } from './wires.js';
import { createBooking } from './booking.js';
import { drawFace, fontsReady, renderTicket } from './ticket.js';

const $ = (q) => document.querySelector(q);
const $$ = (q) => [...document.querySelectorAll(q)];

// ── 內容 ─────────────────────────────────────────────
document.title = `${BRAND.zh} ${BRAND.en}`;
$$('[data-brand]').forEach((el) => { el.textContent = BRAND[el.dataset.brand]; });
$$('[data-minutes]').forEach((el) => {
  const [line, from, to] = el.dataset.minutes.split(':');
  el.textContent = Math.round(travelMinutes(lineDistance(line, from, to)));
});
$('#layers').innerHTML = LAYERS.map((l) => `
  <li class="layer" data-layer="${l.id}">
    <h3 class="layer-name">${l.name}</h3>
    <span class="layer-line"></span>
    <div class="layer-body">
      <p class="layer-value"><span class="num">${l.value}</span><span class="layer-unit">${l.unit}</span></p>
      <p class="layer-note">${l.note}</p>
    </div>
  </li>`).join('');

$('#cabin-list').innerHTML = CABINS.map((c) => `
  <li class="cabin" data-cabin="${c.id}">
    <h3 class="cabin-name">${c.name}</h3>
    <p class="cabin-note">${c.note.replace('{tilt}', `<span class="num">${tiltDegrees().toFixed(1)}</span>`)}</p>
    <img class="still" src="assets/stills/${c.id}.jpg" alt="${c.alt}" loading="lazy" width="1600" height="900">
  </li>`).join('');

// 四條路線：名稱、說明、時間，以及一條照實際距離排的站名列
$('#route-list').innerHTML = TOUR.map((id) => {
  const { name, note, alt, stops } = LINES[id];
  const total = lineDistance(id, stops[0], stops[stops.length - 1]);
  const body = note.replace(/\{(.+?)\}/g, '<span class="num">$1</span>');
  return `
  <li class="route" data-route="${id}">
    <div class="route-head">
      <h2 class="route-name">${name}</h2>
      <p class="route-note">${body}</p>
      <p class="route-time"><span class="num">${Math.round(travelMinutes(total))}</span><span class="unit">分鐘</span><span class="route-km"><span class="num">${total}</span> 公里</span></p>
    </div>
    <div class="strip">
      <span class="strip-line"></span><span class="strip-run"></span>
      <ol class="stops">${stops.map((s, i) => `<li class="stop" style="--p:${(lineDistance(id, stops[0], s) / total).toFixed(4)};--i:${(i / (stops.length - 1)).toFixed(4)}">${STATIONS[s].name}</li>`).join('')}</ol>
      <span class="strip-head" aria-hidden="true"><span class="strip-now num">0</span></span>
    </div>
    <img class="still" src="assets/stills/${id}.jpg" alt="${alt}" loading="lazy" width="1600" height="900">
  </li>`;
}).join('');
$('[data-encounter]').textContent = ENCOUNTER.toFixed(1);

const stat = Object.fromEntries($$('[data-stat]').map((el) => [el.dataset.stat, el]));
stat.s.textContent = Math.round(LAUNCH.seconds);
stat.km.textContent = LAUNCH.km.toFixed(1);
stat.rings.textContent = Math.round(LAUNCH.rings);

// 路網圖的選站：畫面由動畫版接手之前，先用靜態的畫法
const view = { change: drawWires, press: () => {} };
const planner = createPlanner({ onChange: (p, done) => { view.change(p, done); booking.tripChanged(); }, onPress: (id) => view.press(id) });

// 預約：靜態版直接把車票畫在頁面上
const paper = $('.ticket');
let sheetNo = 0;
async function drawPaper(data, cut) {
  const mine = ++sheetNo;
  const c = await renderTicket(data, { scale: 0.5, cut });
  if (mine === sheetNo) paper.getContext('2d').drawImage(c, 0, 0, paper.width, paper.height);
}
const PAPER = {
  change: (data) => drawPaper(data, false),
  cut: (done) => drawPaper(booking.data(), true).then(done),
  reset: () => {},
  save: () => {},
};
const desk = { ...PAPER };
const booking = createBooking(planner, {
  onChange: (data, what) => desk.change(data, what),
  onCut: (done, onPass) => desk.cut(done, onPass),
  onReset: () => desk.reset(),
  onSave: () => desk.save(),
});

// ── 動畫版或靜態版（index.html 開頭已判斷） ──────────
const root = document.documentElement;
const fallBack = () => {
  root.classList.remove('live', 'booting');
  view.change = drawWires;
  view.press = () => {};
  $('#map').classList.remove('ready');
  $('#book').classList.remove('ready');
  Object.assign(desk, PAPER);
  drawWires(planner, true);
  drawPaper(booking.data(), booking.state === 'issued');
};

if (root.classList.contains('live')) {
  if (window.gsap) start().catch((err) => { console.error(err); fallBack(); });
  else fallBack();
} else {
  drawWires(planner, true);
  drawPaper(booking.data(), false);
}
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => location.reload());

// ── 顯示卡中斷（切到別的程式太久、記憶體不足）：重新載入會回到原本的位置 ──
const keep = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, x) { try { sessionStorage.setItem(k, x); } catch { /* 無痕模式可能不給存 */ } },
};
/** 等分頁回到眼前再重新載入 */
const reload = () => {
  if (!document.hidden) location.reload();
  else document.addEventListener('visibilitychange', () => location.reload(), { once: true });
};
/** 這個分頁之後都用靜態版 */
function goStatic() {
  keep.set('still:static', '1');
  if (keep.get('still:static')) reload();
  else fallBack();
}
function recover() {
  const now = Date.now();
  const past = (keep.get('still:lost') || '').split(',').filter((t) => t && now - t < 180000);
  past.push(now);
  keep.set('still:lost', past.join());
  if (past.length > 2) goStatic(); // 三分鐘內第三次，這台裝置大概撐不住
  else setTimeout(reload, 600);
}

async function start() {
  const [THREE, { createRenderer, buildStudio, studioEnvironment, createPost }, { buildTrain }, { buildTunnel }, { ringUniforms, hullUniforms, cabinUniforms, glow, RINGS }, { buildInterior, PLACE, EYE, CUP }, { buildAir, buildBerth, HOVER, SKID, RAIL_X }, { buildLaunch, RING_R }, { buildRoutes, scoreRoutes, ROUTE_STATE, TOUR_LEN }, { buildMap, MAP_STATE }, { CARD, REACH, SOURCE }, { createWarmer }, { settle, waiting }, { PASSES, PRINT_TIME, REST, printAt }] = await Promise.all([
    import('three'), import('./scene/studio.js'), import('./scene/train.js'), import('./scene/tunnel.js'), import('./scene/materials.js'), import('./scene/interior.js'), import('./scene/air.js'), import('./scene/launch.js'), import('./scene/routes.js'), import('./scene/map.js'), import('./scene/network.js'), import('./scene/warm.js'), import('./scene/bake.js'), import('./scene/printer.js'),
    document.fonts.load('500 40px "Mona Sans"').catch(() => {}),
  ]);
  const { gsap, ScrollTrigger } = window;
  gsap.registerPlugin(ScrollTrigger);

  // 網址加 ?livery=white、black 或 silver 可以比較車身顏色
  const asked = new URLSearchParams(location.search).get('livery');
  const livery = ['silver', 'white', 'black'].includes(asked) ? asked : LIVERY;
  const phone = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
  const renderer = createRenderer($('#view'));
  $('#view').addEventListener('webglcontextlost', recover, { once: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 220);
  const lights = buildStudio(renderer, scene);
  const train = buildTrain({ livery, wordmark: BRAND.en });
  const tunnel = buildTunnel();
  const air = buildAir(phone ? 4000 : 9000);
  const berth = buildBerth();
  train.root.add(berth.skids);
  scene.add(train.root, tunnel, air.group, berth.rail);
  // 開場要用的先送編譯，顯示卡在編的同時，這裡繼續蓋其他場景
  const post = createPost(renderer, { samples: phone ? 2 : 4 });
  const warmer = createWarmer(renderer);
  warmer.send([
    ...[tunnel, train.layers.shell, train.layers.chassis, lights.backdrop].map((thing) => [post.target, thing, camera, scene]),
    ...post.looks(),
    warmer.shadows(post.target, camera, scene),
  ]);
  const launch = buildLaunch();
  const inside = buildInterior();
  const routes = buildRoutes({ renderer, scene, train, launch, phone });
  const map = buildMap(renderer, { phone });
  map.loaded.catch((err) => { console.error(err); goStatic(); });
  scene.environment = inside.scene.environment = studioEnvironment(renderer);
  /** 其餘場景的著色器，照捲動的順序 */
  const rest = [
    [post.target, scene, camera],
    [post.target, inside.scene, camera],
    [inside.land.target, inside.land.scene, inside.land.camera],
    warmer.shadows(post.target, camera, inside.scene),
    [post.target, launch.scene, camera],
    [post.target, routes.sea.scene, camera],
    [post.target, train.root, camera, routes.sea.scene], // 列車會開進海裡
    ...waiting(),
    [post.target, map.scene, camera],
  ];

  // ── 狀態：時間軸只改這些數字，畫面完全由它們決定 ──
  const S = {
    az: 0, el: 0.4, dist: 80, tx: 0, ty: -0.12, tz: 0, fov: 40, shift: 0,
    lit: 0, rings: 1, line: 0.7, lineLen: 7,
    top: 0, sweep: 9, side: 0, rim: 0, front: 0, sun: 0, env: 0, fixture: 0, back: 0, cabin: 0,
    shell: 0, cabinY: 0, coils: 0, chassis: 0,
    // 原理
    haze: 0, pump: 0, drift: 0, berth: 0, lift: 0, gauge: 0,
    // 車內
    match: 0,                                   // 1 時車內外的鏡頭完全重合，用來接門
    ix: 0, iy: 0, iz: 0, yaw: 0, pitch: 0, ifov: 28,
    doorOpen: 0, doorGlow: 0.85,
    arc: 0, arcZ: -12,
    cove: 0, screen: 0, open: 0, travel: 0, day: 0,
    lamp: 0, slot: 0, tilt: 0, mark: 0, brim: 0, calm: 0,
    over: 0, rise: 0, reach: 0,                 // 繞到杯子正上方：是否啟用、仰角、距離
    // 發射
    run: 0, pace: 0, ignite: 0, beam: 1, lfov: 62,
    ...ROUTE_STATE,
    ...MAP_STATE,
    title: 0, panel: 0,                         // 路網圖的文字
    bookHead: 0, book: 0,                       // 預約的文字和表單
  };
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  let W = 1;
  let H = 1; // 看得到的高度，構圖以它為準
  let VH = 1; // 畫布的高度。手機收起網址列後，底下會多出一截
  let dirty = true;
  let lastExplode = -1;
  let quality = 1; // 跑不動時自動降低解析度

  const target = new THREE.Vector3();
  const v = new THREE.Vector3();
  const labels = LAYERS.map((l) => {
    const el = $(`[data-layer="${l.id}"]`);
    return { id: l.id, el, line: el.querySelector('.layer-line'), nameW: 0, state: { o: 0, draw: 0 } };
  });

  const inCam = new THREE.PerspectiveCamera(40, 1, 0.03, 60);
  const cuts = { door: 1e9, view: 1e9, meet: 1e9, launch: 1e9, west: 1e9, central: 1e9, strait: 1e9, east: 1e9, map: 1e9, ticket: 1e9 }; // 換場的時間點，由時間軸填入
  const order = Object.keys(cuts);
  const roomAt = (t) => order.reduce((r, k, i) => (t >= cuts[k] ? i : r), -1);

  let undone = 1; // 還有幾張貼圖沒算。捲得太快、馬上要用到時，先一次算完
  function draw() {
    const room = roomAt(tl.time());
    if (room !== -1) drawGauge(false);
    mapStage.style.visibility = room === 8 || (room === 7 && S.irisOn > 0.002) ? 'visible' : 'hidden';
    bookStage.style.visibility = room === 9 ? 'visible' : 'hidden';
    if (room !== 9) leaveBook();
    if (room >= 4 && undone) undone = settle();
    if (room >= 8) {
      drawMap(room);
      return;
    }
    leaveMap();
    if (room >= 4) {
      drawRoute(room);
      return;
    }
    routes.leave();
    if (room === 3) {
      drawLaunch();
      return;
    }
    if (room >= 0) {
      drawInside(room);
      return;
    }
    drawPlumb(-1);
    // 直式畫面看不到整節車，鏡頭往後退
    const portrait = Math.max(0, 1.45 - W / H);
    const dist = S.dist * (1 + portrait * 0.85 * Math.min(1, Math.abs(S.az) / 50));
    const sway = 1 - S.match;
    const az = THREE.MathUtils.degToRad(S.az + pointer.x * 2.2 * sway);
    const el = THREE.MathUtils.degToRad(S.el - pointer.y * 1.3 * sway);
    target.set(S.tx, S.ty, S.tz);
    camera.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist).add(target);
    camera.fov = S.fov;
    camera.setViewOffset(W, H, S.shift * W * (1 + Math.min(1, portrait) * 0.95), portrait * H * 0.12 * Math.min(1, S.az / 50), W, VH);
    camera.lookAt(target);
    camera.updateMatrixWorld();

    ringUniforms.uLit.value = S.lit;
    ringUniforms.uRings.value = S.rings;
    ringUniforms.uCamZ.value = camera.position.z;
    tunnel.visible = S.rings > 0.002;
    lightTrain();
    const { coils } = train.layers;
    airNum.textContent = Math.round(PRESSURE.from * (PRESSURE.to / PRESSURE.from) ** S.pump).toLocaleString('en-US');
    liftNum.textContent = (S.lift * HOVER * 100).toFixed(1);
    floatEl.style.transform = `translateY(${((1 - S.lift) * 3.2).toFixed(2)}vh)`;
    const open = poseTrain();
    // 原理：空氣、浮起
    train.root.position.y = (S.lift - 1) * HOVER;
    berth.update(S.berth, S.lift);
    air.group.visible = S.haze > 0.002 && S.pump < 0.999;
    air.uniforms.uShow.value = S.haze;
    air.uniforms.uPump.value = S.pump;
    air.uniforms.uWander.value = S.drift;
    air.uniforms.uCamZ.value = camera.position.z;
    air.uniforms.uPx.value = (H * renderer.getPixelRatio()) / (2 * Math.tan((S.fov * Math.PI) / 360));
    coils.visible = open || S.chassis < -0.001;
    train.root.updateMatrixWorld();

    post.render(scene, camera);
    placeLabels(W / H <= 1.25);
    drawGauge(S.gauge > 0.004);
  }

  /** 外殼、座艙、線圈、底盤的位置。直接跳到後面的段落時也要收回來 */
  function poseTrain() {
    const { shell, cabin, coils, chassis } = train.layers;
    shell.position.y = S.shell;
    cabin.position.y = S.cabinY;
    coils.position.y = S.coils;
    // 線圈平常收在殼內，外殼升起時才往兩側滑出
    const out = Math.min(1, S.shell / 1.4);
    coils.scale.x = 0.62 + 0.38 * out * out * (3 - 2 * out);
    chassis.position.y = S.coils + S.chassis; // 底盤跟著線圈走，才不會互相穿過
    const explode = S.shell + S.cabinY * 3 + S.coils * 5 + S.chassis * 7;
    if (explode !== lastExplode) {
      renderer.shadowMap.needsUpdate = true;
      lastExplode = explode;
    }
    // 還沒拆開時，內部零件不用畫
    const open = S.shell > 0.001;
    cabin.visible = open;
    return open;
  }

  /** 攝影棚的燈和車身的光，全部照狀態擺好 */
  function lightTrain() {
    hullUniforms.uLine.value = S.line;
    hullUniforms.uLineLen.value = S.lineLen;
    lights.top.intensity = S.top;
    lights.top.position.z = S.sweep;
    lights.side.intensity = S.side;
    lights.rim.intensity = S.rim;
    lights.front.intensity = S.front;
    lights.sun.intensity = S.sun;
    lights.fixture.visible = S.fixture > 0.002;
    lights.fixture.material.color.setScalar(S.fixture * 1.7);
    lights.backdrop.material.uniforms.uLevel.value = S.back;
    lights.backdrop.material.uniforms.uAspect.value = W / VH;
    scene.environmentIntensity = S.env;
    cabinUniforms.uCabin.value = S.cabin;
    glow.color.setRGB(0.9 * S.cabin, 0.96 * S.cabin, S.cabin);

  }

  // ── 四條路線 ──
  function drawRoute(room) {
    routes.aim(S, W, H, VH, pointer, widen);
    ringUniforms.uRings.value = 0;
    lightTrain();
    poseTrain();
    if (room <= 5) {
      tunnel.visible = air.group.visible = false;
      lights.fixture.visible = false;
      berth.update(0, 1);
      train.root.position.y = 0;
      train.layers.cabin.visible = train.layers.coils.visible = false;
      routes.land(S, room, rush, flow);
      train.root.updateMatrixWorld();
      post.render(scene, routes.cam);
    } else {
      berth.update(0, 1);
      train.layers.cabin.visible = train.layers.coils.visible = false;
      routes.water(S, H, renderer.getPixelRatio());
      post.render(routes.sea.scene, routes.cam);
    }
    labels.forEach((l) => { l.el.style.visibility = 'hidden'; });
    drawPlumb(-1);
    routes.drawStrips();
    if (room === 7 && S.irisOn > 0.002) drawIris();
  }

  // ── 路網圖 ──
  const mapEl = $('#map');
  const mapStage = $('#map .stage');
  const planTitle = $('.plan-title');
  const planBody = $('.plan-body');
  const iris = { svg: $('.iris'), c: $('.iris circle') };
  const run = { p: 1, own: false }; // 使用者選過站之後，光點自己跑，不再跟著滑動
  const HOLD = { x: 0, y: 0 };
  const rib = [];
  /** 深海最後一圈肋在畫面上的圓：取頂端三個點算出來 */
  function ribCircle() {
    routes.aim(S, W, H, VH, HOLD, widen);
    const z = Math.ceil((S.pz + 0.9 + S.miles) / RINGS.spacing) * RINGS.spacing - S.miles;
    [-0.42, 0, 0.42].forEach((a, i) => {
      v.set(Math.sin(a) * RINGS.radius, Math.cos(a) * RINGS.radius, z).project(routes.cam);
      rib[i] = [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * VH];
    });
    const [[ax, ay], [bx, by], [cx, cy]] = rib;
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    const [a2, b2, c2] = [ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy];
    const x = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
    const y = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
    return [x, y, Math.hypot(ax - x, ay - y)];
  }
  /** 那一圈肋一路縮小，變成地圖上的花蓮站 */
  function drawIris(goal) {
    const k = S.iris;
    const show = S.irisOn > 0.002 && k < 0.999;
    iris.svg.style.visibility = show ? 'visible' : 'hidden';
    if (!show) return;
    const [x, y, r] = ribCircle();
    const [gx, gy] = goal || [x, y];
    // 看著圓的頂端走：先從畫面底下升起來，再收成一點
    const size = r * (4 / r) ** k;
    const top = y - r + (gy - 4 - (y - r)) * k * k - Math.sin(Math.PI * k) * H * 0.2 * (1 - k);
    iris.c.setAttribute('cx', (x + (gx - x) * k).toFixed(2));
    iris.c.setAttribute('cy', (top + size).toFixed(2));
    iris.c.setAttribute('r', size.toFixed(2));
    iris.c.setAttribute('stroke-width', (H * 0.0135 * (1 - k) ** 2 + 1.5).toFixed(2));
    const mix = (a, b) => Math.round(a + (b - a) * k ** 0.6);
    iris.c.setAttribute('stroke', `rgb(${mix(44, 243)}, ${mix(72, 245)}, ${mix(94, 246)})`);
    iris.svg.style.opacity = S.irisOn;
  }
  function drawMap(room) {
    if (cutting && S.card < 0.97) cutting.progress(1); // 印到一半滑走，直接印好
    map.aim(S, W, H, VH, pointer);
    if (S.trace <= 0) run.own = false;
    const { trip, shown, picking, from, to: end } = planner;
    const minutes = picking ? 0 : (run.own ? run.p : S.trace) * trip.minutes;
    map.update(S, { trip: shown, minutes, preview: !!picking, from, to: end, W, H, C: VH, ratio: renderer.getPixelRatio(), bar: press.bar });
    post.render(map.scene, map.cam);
    if (room === 9) {
      drawBook();
      return;
    }
    const front = S.spread * (REACH.max + 60);
    for (const id in planner.pins) {
      const { el } = planner.pins[id];
      const [x, y] = map.project(id, W, VH);
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      const seen = id === SOURCE ? (S.iris >= 0.999 ? 1 : 0) : Math.min(1, Math.max(0, (front - REACH.station[id]) / 14));
      el.style.opacity = seen * (1 - S.clear);
      el.style.setProperty('--tag', id === SOURCE ? Math.min(1, front / 20) : 1);
    }
    drawIris(map.project(SOURCE, W, VH));
    mapEl.classList.toggle('ready', S.spread > 0.98 && S.clear < 0.02);
    planTitle.style.setProperty('--in', S.title);
    planBody.style.setProperty('--in', S.panel);
    planTitle.classList.toggle('set', S.title > 0.999);
    planBody.classList.toggle('set', S.panel > 0.999);
    planner.show(minutes);
    labels.forEach((l) => { l.el.style.visibility = 'hidden'; });
    drawPlumb(-1);
  }
  function leaveMap() {
    run.own = false;
    mapEl.classList.remove('ready');
    iris.svg.style.visibility = 'hidden';
    for (const id in planner.pins) planner.pins[id].el.style.opacity = 0;
    planTitle.style.setProperty('--in', 0);
    planBody.style.setProperty('--in', 0);
    planTitle.classList.remove('set');
    planBody.classList.remove('set');
  }
  // ── 車票 ──
  const bookEl = $('#book');
  const bookStage = $('#book .stage');
  const bookHead = $('.book-head');
  const bookBody = $('.book-body');
  // 印製：t 是走了幾秒（0 還沒印，走完就是印好），bar 是頂燈移動多少
  const press = { t: 0, bar: 0 };
  const k = phone ? 0.5 : 1;
  const face = Object.assign(document.createElement('canvas'), { width: CARD.w * CARD.px * k, height: CARD.h * CARD.px * k });
  const faceCtx = face.getContext('2d', { willReadFrequently: false });
  const faceMap = new THREE.CanvasTexture(face);
  faceMap.anisotropy = 8;
  faceMap.colorSpace = THREE.NoColorSpace;
  map.engrave(faceMap);
  /** 重畫票面的字，交給 3D 車票當圖樣 */
  function paintFace() {
    faceCtx.setTransform(1, 0, 0, 1, 0, 0);
    faceCtx.fillStyle = '#000';
    faceCtx.fillRect(0, 0, face.width, face.height);
    faceCtx.setTransform(k, 0, 0, k, 0, 0);
    faceCtx.fillStyle = '#fff';
    drawFace(faceCtx, booking.data());
    faceMap.needsUpdate = true;
    dirty = true;
  }
  /** 一圈光從票面上的某個點推開 */
  const rippleAt = (x, z) => {
    map.ripple.x = x;
    map.ripple.z = z;
    gsap.fromTo(map.ripple, { t: 0 }, { t: 1, duration: 1.0, ease: 'power2.out', overwrite: true, onUpdate: () => { dirty = true; } });
  };
  desk.change = (data, what) => {
    paintFace();
    if (what === 'seat' && data.seat) rippleAt(CARD.x0 + CARD.w - 6.5, CARD.z0 + 58.8);
  };
  let cutting = null;
  desk.reset = () => {
    cutting?.kill(); // 印到一半改內容，整段作廢
    cutting = null;
    gsap.killTweensOf(press);
    press.t = press.bar = 0;
    // 票還在機器裡就先送回來
    const back = { ...map.press };
    Object.assign(map.press, REST);
    if (back.long > 0) {
      const { feed, near, held, open, long, clip } = back;
      Object.assign(map.press, { feed, near, held, open, long, clip });
      const move = { overwrite: 'auto', onUpdate: () => { dirty = true; } };
      gsap.to(map.press, { ...move, feed: 0, near: 0, held: 0, duration: 0.55, ease: 'power2.inOut' });
      gsap.to(map.press, { ...move, open: 0, long: 0, duration: 0.3, delay: 0.42, ease: 'power1.in', onStart: () => { map.press.clip = 1000; } });
    }
    dirty = true;
  };
  desk.cut = (done, onPass) => {
    desk.reset();
    gsap.killTweensOf(map.press);
    const step = () => {
      dirty = true;
      const { no } = printAt(press.t, map.press);
      if (step.no === no) return;
      step.no = no;
      bookBody.style.setProperty('--cut', no / PASSES); // 按鈕的填色也是一道一格
      if (no) onPass(no, PASSES);
    };
    cutting = gsap.timeline({ onUpdate: step, onComplete: () => { cutting = null; printAt(Infinity, map.press); dirty = true; done(); } })
      .fromTo(press, { t: 0 }, { t: PRINT_TIME, duration: PRINT_TIME, ease: 'none' }, 0)
      .fromTo(press, { bar: -40 }, { bar: 0, duration: 1.3, ease: 'sine.out', immediateRender: false }, PRINT_TIME - 1.0);
  };
  desk.save = () => {
    gsap.fromTo(press, { bar: -44 }, { bar: 0, duration: 1.1, ease: 'power2.out', overwrite: true, onUpdate: () => { dirty = true; } });
  };
  function drawBook() {
    bookEl.classList.toggle('ready', S.book > 0.98);
    for (const [el, v] of [[bookHead, S.bookHead], [bookBody, S.book]]) {
      el.style.setProperty('--in', v);
      el.classList.toggle('set', v > 0.999);
    }
    iris.svg.style.visibility = 'hidden';
    labels.forEach((l) => { l.el.style.visibility = 'hidden'; });
    drawPlumb(-1);
  }
  function leaveBook() {
    bookEl.classList.remove('ready');
    for (const el of [bookHead, bookBody]) {
      el.style.setProperty('--in', 0);
      el.classList.remove('set');
    }
  }
  paintFace();
  fontsReady().then(() => { paintFace(); dirty = true; });
  view.change = (p, done) => {
    dirty = true;
    gsap.killTweensOf(run);
    if (!done) return;
    run.own = true;
    gsap.fromTo(run, { p: 0 }, { p: 1, duration: 1 + p.trip.minutes * 0.06, delay: 0.12, ease: 'none', onUpdate: () => { dirty = true; } });
  };
  view.press = (id) => {
    [map.ripple.x, map.ripple.z] = map.at[id];
    gsap.fromTo(map.ripple, { t: 0 }, { t: 1, duration: 1.15, ease: 'power2.out', overwrite: true, onUpdate: () => { dirty = true; } });
  };

  // 原理：氣壓讀數，以及車底間隙的尺寸線
  const airNum = $('.air-value .num');
  const liftNum = $('.float-value .num');
  const floatEl = $('.float');
  const gauge = { svg: $('.gauge'), path: $('.gauge path') };
  const g0 = new THREE.Vector3();
  const g1 = new THREE.Vector3();
  function drawGauge(show) {
    gauge.svg.style.visibility = show ? 'visible' : 'hidden';
    if (!show) return;
    const spot = [];
    berth.edges(S.lift, -6.1, g0, g1);
    for (const p of [g0, g1]) {
      p.project(camera);
      spot.push([((p.x + 1) / 2) * W, ((1 - p.y) / 2) * VH]);
    }
    const [[x, y0], [, y1]] = spot;
    const reach = Math.min(W, H) * 0.05;
    const arrow = reach * 0.9;
    const tip = reach * 0.14;
    const P = (n) => n.toFixed(1);
    // 上下兩支箭頭夾住縫隙
    gauge.path.setAttribute('d', `M${P(x)} ${P(y1 - arrow - 7)}V${P(y1 - 9)}m${P(-tip)} ${P(-tip)}l${P(tip)} ${P(tip)}l${P(tip)} ${P(-tip)}M${P(x)} ${P(y0 + arrow + 7)}V${P(y0 + 9)}m${P(-tip)} ${P(tip)}l${P(tip)} ${P(-tip)}l${P(tip)} ${P(tip)}`);
    gauge.svg.style.opacity = S.gauge;
  }

  // ── 發射 ──
  const shotCam = new THREE.PerspectiveCamera(62, 1, 0.05, 240);
  const speedNum = $('.launch-value .num');
  let rush = 0;      // 這一格捲動推進了幾公尺，經過平滑
  let flow = 0;      // 同樣是推進量，但換算成固定的 1/60 秒，螢幕更新率不同也一樣
  let lastRun = 0;
  const widen = (sway) => 1 + (Math.min(1.75, Math.max(1, 1.35 / (W / H))) - 1) * sway;
  function drawLaunch() {
    const portrait = Math.max(0, 1.45 - W / H);
    const sway = 1 - S.calm;
    shotCam.position.set(pointer.x * 0.12 * sway, -pointer.y * 0.08 * sway, 0);
    shotCam.rotation.set(THREE.MathUtils.degToRad(-pointer.y * 0.8 * sway), THREE.MathUtils.degToRad(-pointer.x * 1.4 * sway), 0, 'YXZ');
    shotCam.fov = (2 * Math.atan(Math.tan((S.lfov * Math.PI) / 360) * widen(1)) * 180) / Math.PI;
    shotCam.aspect = W / H;
    shotCam.setViewOffset(W, H, 0, portrait * H * 0.12, W, VH);
    shotCam.updateMatrixWorld();
    launch.update(S, S.pace, rush);
    post.render(launch.scene, shotCam);
    labels.forEach((l) => { l.el.style.visibility = 'hidden'; });
    drawPlumb(-1);
    // 等加速度：時間和速度成正比，距離和速度平方成正比
    speedNum.textContent = Math.round(S.pace * PHYSICS.topSpeed * 3.6).toLocaleString('en-US');
    speedNum.style.fontStretch = `${(75 + 50 * S.pace).toFixed(1)}%`;
    stat.s.textContent = Math.round(S.pace * LAUNCH.seconds);
    stat.km.textContent = (S.pace ** 2 * LAUNCH.km).toFixed(1);
  }

  // ── 車內 ──
  const DOOR_DIST = 3.8; // 接門時，車外鏡頭離車身中線的距離
  function drawInside(room) {
    const portrait = Math.max(0, 1.45 - W / H);
    // 接門的那一刻，和車外鏡頭離光縫一樣遠
    const gap = DOOR_DIST * (1 + portrait * 0.85) - 1.61;
    const sway = (1 - S.match) * (1 - S.calm);
    if (S.over > 0) {
      // 一路看著杯口，從側面繞到正上方，橢圓慢慢變成正圓
      const th = THREE.MathUtils.degToRad(S.rise);
      inside.swing.rotation.x = -THREE.MathUtils.degToRad(S.tilt); // 先擺好傾斜，杯口位置才是這一格的
      inside.brim.getWorldPosition(v);
      v.set(CUP.x, v.y + (S.iy - v.y) * (1 - S.over), v.z + (S.iz - v.z) * (1 - S.over));
      inCam.position.set(v.x - Math.cos(th) * S.reach, v.y + Math.sin(th) * S.reach, v.z);
      inCam.rotation.set(-th, -Math.PI / 2, 0, 'YXZ');
    } else inCam.position.set(S.ix + pointer.x * 0.05 * sway, S.iy - pointer.y * 0.03 * sway, S.iz + gap * S.match);
    if (S.over <= 0) inCam.rotation.set(THREE.MathUtils.degToRad(S.pitch - pointer.y * 0.8 * sway), THREE.MathUtils.degToRad(S.yaw - pointer.x * 1.6 * sway), 0, 'YXZ');
    // 直式畫面放寬視角
    const wide = widen(1 - S.match);
    inCam.fov = (2 * Math.atan(Math.tan((S.ifov * Math.PI) / 360) * wide) * 180) / Math.PI;
    inCam.aspect = W / H;
    inCam.setViewOffset(W, H, 0, portrait * H * 0.12, W, VH);
    inCam.updateMatrixWorld();
    inside.update(renderer, inCam, S, room);
    post.render(inside.scene, inCam);
    labels.forEach((l) => { l.el.style.visibility = 'hidden'; });
    drawPlumb(room);
  }

  // 席：畫出鉛垂線和吊燈線的夾角
  const plumb = { svg: $('.plumb'), t: $('.plumb-true'), c: $('.plumb-cord'), a: $('.plumb-arc'), v: $('.plumb-value'), n: $('.plumb-value .num') };
  function drawPlumb(room) {
    const show = room === 2 && S.mark > 0.004;
    plumb.svg.style.visibility = plumb.v.style.visibility = show ? 'visible' : 'hidden';
    if (!show) return;
    const ang = (S.tilt * Math.PI) / 180;
    const len = 1.62;
    const px = (a, r) => {
      v.set(0, inside.pivot.y - r * Math.cos(a), inside.pivot.z + r * Math.sin(a)).project(inCam);
      return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * VH];
    };
    const o = px(0, 0);
    const set = (el, a, b) => { el.setAttribute('x1', a[0]); el.setAttribute('y1', a[1]); el.setAttribute('x2', b[0]); el.setAttribute('y2', b[1]); };
    set(plumb.t, o, px(0, len));
    set(plumb.c, px(ang, 0.76), px(ang, len));
    const pts = Array.from({ length: 13 }, (_, i) => px((ang * i) / 12, len * 0.97).map((q) => q.toFixed(1)).join(' '));
    plumb.a.setAttribute('d', `M${pts.join('L')}`);
    plumb.svg.style.opacity = plumb.v.style.opacity = S.mark;
    plumb.n.textContent = S.tilt.toFixed(1);
    const q = px(ang, len * 1.02);
    plumb.v.style.transform = `translate3d(${(q[0] + 14).toFixed(1)}px, ${(q[1] - 10).toFixed(1)}px, 0)`;
  }

  function placeLabels(stacked) {
    for (const l of labels) {
      l.el.style.opacity = l.state.o;
      l.el.style.visibility = l.state.o > 0.004 ? 'visible' : 'hidden';
      if (l.state.o <= 0.004) continue;
      if (stacked) {
        l.el.style.transform = 'none';
        continue;
      }
      v.copy(train.anchors[l.id]).applyMatrix4(train.layers[l.id].matrixWorld).project(camera);
      const x = ((v.x + 1) / 2) * W;
      const y = ((1 - v.y) / 2) * VH;
      l.el.style.transform = `translate3d(0, ${(y - 9).toFixed(1)}px, 0)`;
      l.line.style.left = `${l.nameW + 18}px`;
      l.line.style.width = `${Math.max(0, x - l.el.offsetLeft - l.nameW - 30).toFixed(1)}px`;
      l.line.style.transform = `scaleX(${l.state.draw})`;
    }
  }

  const nameBox = $('.who-input');
  nameBox.addEventListener('blur', () => resize());
  const frameEl = $('#arrival .stage');
  const viewEl = $('#view');
  let set = 0;
  function resize() {
    const wide = document.documentElement.clientWidth;
    // 手機跳出鍵盤時畫面會變矮，寫完名字再重算，車票才不會跟著縮
    if (wide === W && document.activeElement === nameBox) return;
    W = wide;
    H = frameEl.clientHeight;
    VH = viewEl.clientHeight;
    root.classList.toggle('compact', W / H <= 1.25 && H < 790); // 直式但不夠高
    root.classList.toggle('low', W / H > 1.25 && H < 480);     // 手機橫放
    camera.aspect = W / H;
    root.style.setProperty('--rise', `${Math.max(0, 1.45 - W / H) * H * 0.12}px`); // 直式畫面的主體往上移，文字跟著移
    const ratio = quality * Math.min(devicePixelRatio, 2, Math.sqrt((phone ? 1.4e6 : 3.2e6) / (W * VH)));
    if (set !== (set = `${W},${VH},${ratio}`)) { // 網址列伸縮也會跑到這裡，尺寸沒變就不動畫布
      renderer.setPixelRatio(ratio);
      renderer.setSize(W, VH, false);
      post.resize(W, VH, ratio);
      inside.resize(Math.floor(W * ratio), Math.floor(VH * ratio));
    }
    for (const l of labels) {
      const r = document.createRange();
      r.selectNodeContents(l.el.querySelector('.layer-name'));
      l.nameW = r.getBoundingClientRect().width;
      if (root.classList.contains('low')) l.nameW = l.el.querySelector('.layer-value').getBoundingClientRect().right - l.el.getBoundingClientRect().left; // 數字和名稱排在同一行
    }
    dirty = true;
  }

  // ── 滑動腳本。時間單位：一個畫面高度 ───────────────
  const ARRIVAL = 2.4;
  const PRINCIPLE = 7.4;
  const ANATOMY = 8.3;
  const CABIN = 12.7;
  const LAUNCHING = 6.4;
  const MAP_LEN = 6.1;
  const BOOK_LEN = 3.3;
  const setHeights = () => {
    $('#arrival').style.height = `${ARRIVAL * 100}vh`;
    $('#principle').style.height = `${PRINCIPLE * 100}vh`;
    $('#anatomy').style.height = `${ANATOMY * 100}vh`;
    $('#cabins').style.height = `${CABIN * 100}vh`;
    $('#launch').style.height = `${LAUNCHING * 100}vh`;
    $('#routes').style.height = `${TOUR_LEN * 100}vh`;
    $('#map').style.height = `${MAP_LEN * 100}vh`;
    $('#book').style.height = `${(BOOK_LEN + 1) * 100}vh`;
  };
  setHeights();

  const tl = gsap.timeline({ defaults: { ease: 'none' }, onUpdate: () => { dirty = true; } });
  const to = (vars, at, dur, ease = 'sine.inOut') => tl.to(S, { ...vars, duration: dur, ease }, at);

  // 登場：沿管道前進到車頭
  to({ dist: 11.2 }, 0, 2.7, 'power1.inOut');
  to({ el: 1.3, fov: 34 }, 1.6, 1.5);
  tl.to('.headline-from', { x: '-34vw', scale: 1.5, duration: 1.15, ease: 'power2.in' }, 0.06)
    .to('.headline-time', { x: '34vw', scale: 1.5, duration: 1.15, ease: 'power2.in' }, 0.06)
    .to('.headline', { autoAlpha: 0, duration: 0.5, ease: 'power1.in' }, 0.68)
    .to('.cue', { autoAlpha: 0, duration: 0.2 }, 0.04)
    .to('.headline-sub', { autoAlpha: 0, duration: 0.4 }, 0.1);
  to({ line: 1 }, 1.7, 0.9);
  to({ front: 1.8 }, 1.9, 1.1);
  to({ rings: 0.6 }, 2.0, 0.7);

  // ── 原理 ─────────────────────────────────────────
  // 空氣：先看見它，再把它抽走。粒子流進光環，氣壓跟著往下掉
  to({ haze: 1 }, 0.9, 1.1);
  to({ drift: 5 }, 0.7, 4.3, 'none');
  tl.fromTo('.air', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.4, immediateRender: true }, 2.35)
    .fromTo('.air-title', { x: '9vw' }, { x: 0, duration: 0.55, ease: 'power2.out' }, 2.35)
    .fromTo('.air-value', { x: '-9vw' }, { x: 0, duration: 0.55, ease: 'power2.out' }, 2.35);
  to({ pump: 1 }, 2.95, 1.65, 'none');
  to({ dist: 10.6 }, 2.9, 1.7);
  to({ dist: 7.8 }, 4.6, 1.1);
  to({ rings: 0.07 }, 4.2, 0.6);
  tl.to('.air', { autoAlpha: 0, duration: 0.3 }, 4.7);
  // 安靜
  tl.fromTo('.quiet', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.45, immediateRender: true }, 4.95)
    .to('.quiet', { autoAlpha: 0, duration: 0.3 }, 5.85);
  to({ rings: 0 }, 5.7, 0.35);
  to({ front: 0.25, line: 0.45 }, 5.7, 0.6);
  // 潛到車底，看列車離開軌道
  to({ az: 40, el: 1.6, dist: 2.75, tx: RAIL_X, ty: SKID + 0.09, tz: -6.1, fov: 26, shift: -0.1 }, 5.75, 1.45, 'sine.inOut');
  to({ berth: 1, env: 0.45, side: 1.6 }, 6.1, 0.8);
  tl.fromTo('.float', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.35, immediateRender: true }, 6.95);
  to({ gauge: 1 }, 7.15, 0.25);
  to({ lift: 1 }, 7.25, 0.75, 'power2.inOut');
  to({ gauge: 0 }, 8.35, 0.25);
  tl.to('.float', { autoAlpha: 0, duration: 0.3 }, 8.35);
  to({ berth: 0 }, 8.4, 0.45);

  // 拉遠，轉到側面，頂燈掃過車身
  const X = 8.35;
  to({ rim: 4 }, X, 1.0);
  to({ az: 63, el: 5.5, dist: 17.6, tx: 0, tz: -5.0, ty: 0.25, fov: 28 }, X, 1.55, 'sine.inOut');
  to({ shift: -0.1 }, X + 0.3, 1.2);
  to({ top: 3.6, env: 0.5 }, X + 0.2, 1.1);
  to({ sweep: -6 }, X, 1.6, 'power1.out');
  to({ side: 3 }, X + 0.4, 1.1);
  to({ back: 1, fixture: 1 }, X + 0.55, 1.0);
  to({ front: 1.2, line: 0.75, lineLen: 13 }, X + 0.4, 1.1);

  // 拆解
  const A = ARRIVAL + PRINCIPLE;
  tl.fromTo('.anatomy-title', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.4, immediateRender: true }, A + 0.35)
    .to('.anatomy-title', { autoAlpha: 0, duration: 0.35 }, A + 1.15);
  to({ el: 8.5, dist: 22.4, ty: 0.12, tz: -4.4, az: 60, shift: -0.13 }, A + 1.2, 2.6);
  to({ fixture: 0 }, A + 1.0, 0.6);
  to({ sun: 0.7, cabin: 1.5, env: 0.9, top: 2.4 }, A + 1.1, 0.9);
  const steps = [
    ['shell', { shell: 3.2 }, A + 1.25, 1.35],
    ['cabin', { cabinY: 0.55 }, A + 2.35, 0.95],
    ['coils', { coils: -1.28 }, A + 3.15, 1.05],
    ['chassis', { chassis: -1.75 }, A + 4.0, 1.15],
  ];
  steps.forEach(([id, move, at, dur], i) => {
    to(move, at, dur, 'power2.inOut');
    const st = labels.find((l) => l.id === id).state;
    const show = at + dur * 0.55;
    tl.to(st, { o: 1, duration: 0.3 }, show).to(st, { draw: 1, duration: 0.45, ease: 'power2.out' }, show);
    if (i < 3) {
      const next = steps[i + 1];
      const t = next[2] + next[3] * 0.4;
      tl.to(st, { o: 0.32, duration: 0.3 }, t).to(st, { o: 1, duration: 0.35 }, A + 5.25);
    }
  });
  to({ az: 65 }, A + 4.9, 1.3);

  // 合回去：由下往上，最後蓋上外殼
  const B = A + 6.15;
  labels.forEach((l) => tl.to(l.state, { o: 0, draw: 0, duration: 0.3 }, B - 0.1));
  to({ chassis: 0 }, B + 0.1, 0.9, 'power2.inOut');
  to({ coils: 0 }, B + 0.25, 0.85, 'power2.inOut');
  to({ cabinY: 0 }, B + 0.35, 0.8, 'power2.inOut');
  to({ shell: 0 }, B + 0.4, 1.05, 'power2.inOut');
  to({ dist: 16.8, ty: 0.05, tz: -5.6, el: 4, az: 74, shift: 0 }, B + 0.1, 1.7);
  // 燈一盞盞關掉，剩下腰線
  to({ sun: 0, cabin: 0, side: 0, back: 0 }, B + 1.1, 0.7);
  to({ top: 0, env: 0, front: 0 }, B + 1.35, 0.7);
  to({ rim: 0 }, B + 1.5, 0.6);
  to({ line: 0.85, lineLen: 34 }, B + 1.2, 0.8);

  // ── 走進車內 ─────────────────────────────────────
  const C = ARRIVAL + PRINCIPLE + ANATOMY;
  // 推近車身那道光，直到畫面只剩一條線
  to({ az: 90, el: 0, dist: DOOR_DIST, ty: 0, tz: -12, match: 1 }, C - 0.35, 1.75, 'power2.inOut');
  to({ lineLen: 80 }, C - 0.35, 0.8);
  tl.fromTo('.classes', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.4, immediateRender: true }, C + 0.75);
  cuts.door = C + 1.9;

  // 光縫裂開成兩扇門
  const D = cuts.door;
  to({ doorOpen: 1 }, D + 0.05, 1.05, 'power2.in');
  tl.to('.classes-title', { y: '-62vh', duration: 0.85, ease: 'power2.in' }, D + 0.05)
    .to('.classes-sub', { y: '62vh', duration: 0.85, ease: 'power2.in' }, D + 0.05)
    .to('.classes', { autoAlpha: 0, duration: 0.2 }, D + 0.8);
  to({ ifov: 62, match: 0, iy: 0.46, iz: 0.1, pitch: -2.5 }, D + 0.1, 1.15, 'sine.inOut');

  // 暗：一道光從遠處掃過來
  to({ arc: 1 }, D + 0.45, 0.5);
  to({ arcZ: -0.4 }, D + 0.45, 2.35, 'sine.inOut');
  to({ iz: -1.3 }, D + 1.25, 1.75, 'none');
  to({ arc: 0.42 }, D + 1.55, 0.75);
  to({ arc: 0 }, D + 2.62, 0.2);
  const darkText = $('[data-cabin="dark"]');
  tl.set(darkText, { visibility: 'visible' }, D + 0.9)
    .fromTo(darkText, { '--lit': 0 }, { '--lit': 1, duration: 0.8, ease: 'none', immediateRender: true }, D + 0.9)
    .to(darkText, { opacity: 0, duration: 0.25 }, D + 2.55)
    .set(darkText, { visibility: 'hidden' }, D + 2.82);

  // 景：視線高度先亮起一條縫，再打開到整個車廂消失
  cuts.view = D + 2.9;
  const V = cuts.view;
  tl.set(S, { ix: 0, iy: EYE, iz: PLACE.view - 0.6, yaw: 0, pitch: 0, ifov: 66 }, V);
  to({ cove: 0.5 }, V, 0.3);
  to({ screen: 1 }, V + 0.05, 0.35);
  to({ open: 0.012 }, V + 0.05, 0.3);
  to({ open: 1 }, V + 0.42, 1.25, 'power2.inOut');
  to({ travel: 128 }, V, 4.0, 'none');
  to({ day: 0.26 }, V, 1.35, 'none');
  to({ day: 0.55 }, V + 1.35, 1.1, 'none');
  to({ day: 1 }, V + 2.45, 1.15, 'none');
  to({ yaw: 17 }, V + 0.5, 1.0);
  to({ yaw: -19 }, V + 1.6, 1.5);
  to({ iz: PLACE.view - 2.0 }, V, 4.0, 'none');
  const viewText = $('[data-cabin="view"]');
  tl.fromTo(viewText, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.35, immediateRender: true }, V + 1.15)
    .to(viewText, { autoAlpha: 0, duration: 0.3 }, V + 3.35);
  to({ open: 0.012 }, V + 3.2, 0.6, 'power2.inOut');
  to({ yaw: 0, cove: 0 }, V + 3.1, 0.7);
  to({ screen: 0 }, V + 3.78, 0.2);

  // 席：先亮吊燈，再看到整個隔間擺動
  cuts.meet = V + 4.0;
  const M = cuts.meet;
  tl.set(S, { ix: -7.6, iy: 0.16, iz: PLACE.table, yaw: -90, pitch: 0, ifov: 24 }, M);
  to({ lamp: 1 }, M + 0.02, 0.4);
  to({ slot: 1 }, M + 0.3, 0.6);
  const meetText = $('[data-cabin="meet"]');
  tl.fromTo(meetText, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.35, immediateRender: true }, M + 0.55);
  to({ mark: 1 }, M + 0.85, 0.25);
  to({ tilt: tiltDegrees() }, M + 1.0, 1.0, 'power1.inOut');
  to({ mark: 0 }, M + 2.15, 0.25);
  to({ ix: -2.5, iy: -0.02, ifov: 22 }, M + 2.05, 0.75);
  tl.to(meetText, { autoAlpha: 0, duration: 0.3 }, M + 2.5);
  to({ slot: 0 }, M + 2.6, 0.35);

  // 走到其中一個杯子的正上方，只剩杯口的一圈光
  const START = 62;      // 發射時的視角
  const OVER = 0.3;      // 鏡頭離杯口多高
  const same = (2 * Math.atan((CUP.r / OVER) / (RING_R / (7 * Math.tan((START * Math.PI) / 360)))) * 180) / Math.PI;
  to({ tilt: 0 }, M + 2.75, 0.75);
  to({ lamp: 0 }, M + 2.75, 0.75);
  to({ brim: 1 }, M + 2.75, 0.5);
  to({ calm: 1 }, M + 2.3, 0.45);
  tl.set(S, { reach: 2.5 + CUP.x, over: 0.0001 }, M + 2.8);
  to({ over: 1 }, M + 2.8, 0.55);
  to({ rise: 90 }, M + 2.8, 1.05);
  to({ reach: OVER }, M + 2.8, 1.05, 'power2.out');
  to({ ifov: same }, M + 2.8, 1.05);
  cuts.launch = M + 3.9;

  // ── 發射 ─────────────────────────────────────────
  // 杯口就是第一圈光環。後面的一圈一圈往深處亮起
  const L = cuts.launch;
  to({ ignite: 1 }, L + 0.02, 1.0, 'none');
  to({ calm: 0 }, L + 0.4, 0.8);
  tl.fromTo('.launch', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.4, immediateRender: true }, L + 0.7)
    .fromTo('.launch-end', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5, immediateRender: true }, L + 4.75)
    .to('.launch-stats', { autoAlpha: 0, duration: 0.3 }, L + 4.45);
  const GO = L + 1.15;
  to({ pace: 1 }, GO, 3.1, 'none');
  to({ run: 230 }, GO, 3.1, 'power2.in');
  to({ run: 640 }, GO + 3.1, 2.0, 'none');
  to({ lfov: 84 }, GO + 0.2, 2.7, 'sine.in');
  to({ lfov: 66 }, GO + 3.0, 1.4, 'sine.inOut');
  to({ calm: 1 }, L + LAUNCHING - 0.4, 0.35);
  Object.assign(cuts, scoreRoutes({ tl, to, S, routes, from: L + LAUNCHING }));
  to({ calm: 0 }, cuts.west + 0.8, 0.8);

  // ── 路網圖 ───────────────────────────────────────
  // 海整個暗掉，只剩最近的一圈肋。它縮成花蓮站，山從黑裡亮起來
  const N = L + LAUNCHING + TOUR_LEN;
  tl.to('.meeting', { autoAlpha: 0, duration: 0.3 }, N + 0.12);
  to({ calm: 1 }, N, 0.3);
  to({ day2: 0 }, N + 0.25, 0.5);
  to({ irisOn: 1 }, N + 0.32, 0.25);
  to({ tubeOn: 0 }, N + 0.36, 0.38);
  cuts.map = N + 0.8;
  to({ iris: 1 }, N + 0.8, 1.35, 'power1.inOut');
  to({ calm: 0 }, N + 1.2, 0.6);
  to({ sunlight: 1 }, N + 1.0, 0.7);
  to({ dawn: 1 }, N + 1.15, 2.1, 'sine.inOut');
  to({ fly: 1 }, N + 1.55, 1.75, 'sine.inOut');
  to({ spread: 1 }, N + 2.95, 1.0, 'none');
  to({ title: 1 }, N + 3.15, 0.55, 'power1.inOut');
  to({ panel: 1 }, N + 3.6, 0.55, 'power1.inOut');
  to({ trace: 1 }, N + 4.05, 1.0, 'none');

  // ── 預約首航 ─────────────────────────────────────
  // 鏡頭往後退，黑色的海原來是車票的表面
  const R = N + MAP_LEN;
  to({ title: 0, panel: 0 }, R, 0.45, 'power1.inOut');
  to({ clear: 1 }, R + 0.1, 0.4);
  cuts.ticket = R + 0.55;
  to({ card: 1 }, R + 0.55, 1.75, 'sine.inOut');
  to({ plate: 1 }, R + 0.6, 1.0);
  to({ ink: 1 }, R + 1.75, 0.75, 'none');
  to({ bookHead: 1 }, R + 1.85, 0.5, 'power1.inOut');
  to({ book: 1 }, R + 2.2, 0.55, 'power1.inOut');
  tl.to({}, { duration: 0.001 }, R + BOOK_LEN);

  // 直式畫面一次只顯示一層，所以前一層要完全退場
  const portraitQuery = matchMedia('(max-aspect-ratio: 5/4)');
  if (portraitQuery.matches) {
    // 重建標籤的時間軸
    labels.forEach((l, i) => {
      tl.getTweensOf(l.state).forEach((t) => t.kill());
      const at = steps[i][2] + steps[i][3] * 0.5;
      tl.to(l.state, { o: 1, duration: 0.25 }, at);
      tl.to(l.state, { o: 0, duration: 0.2 }, i < 3 ? steps[i + 1][2] + steps[i + 1][3] * 0.5 - 0.22 : B - 0.1);
    });
  }
  portraitQuery.addEventListener('change', () => location.reload());

  // 重新載入時回到上次看到的地方：那一段的著色器也要先等到
  resize();
  const kept = Number(keep.get('still:at'));
  if (kept && performance.getEntriesByType('navigation')[0]?.type !== 'navigate') scrollTo(0, kept * VH);
  addEventListener('pagehide', () => keep.set('still:at', (scrollY / VH).toFixed(3)));
  const total = tl.duration();
  const begin = () => Math.min(total, scrollY / VH);
  if (begin() > 0.5) warmer.send(rest);
  await warmer.ready();
  tl.time(begin());
  draw();

  const track = ScrollTrigger.create({ animation: tl, trigger: 'main', start: 'top top', end: 'bottom bottom', scrub: 0.7 });
  track.getTween?.()?.progress(1);

  root.classList.remove('booting');

  // ── 開場：光環由遠到近亮起，只播一次 ───────────────
  const intro = gsap.timeline({ onUpdate: () => { dirty = true; } });
  intro.to(S, { lit: 1, duration: 3.0, ease: 'power1.inOut' }, 0.15);
  if (begin() < 0.2) {
    intro.from('.headline-from, .headline-time', { opacity: 0, duration: 1.1, ease: 'power1.out', stagger: 0.35 }, 1.5)
      .from('.headline-sub', { opacity: 0, duration: 0.9 }, 2.7)
      .from('.cue', { opacity: 0, duration: 0.9 }, 3.1);
  } else {
    intro.progress(1);
  }

  if (!phone) {
    addEventListener('pointermove', (e) => {
      pointer.tx = (e.clientX / W) * 2 - 1;
      pointer.ty = (e.clientY / H) * 2 - 1;
    }, { passive: true });
  }
  addEventListener('resize', resize);
  document.fonts.ready.then(resize);
  resize();

  // 連續捲動時若每格太慢，就降一級解析度。降兩級還是一樣慢，代表是螢幕或省電模式的限制，改回原本的畫質；
  // 之後順了很久，再試著升回一級
  let slow = 0;
  let fine = 0;
  let last = 0;
  let spent = [0, 0];
  let first = 0; // 還沒降之前每格多久
  let locked = false;
  let retry = 1;
  const setQuality = (q) => {
    quality = q;
    slow = fine = 0;
    spent = [0, 0];
    resize();
  };
  const watch = (now) => {
    const dt = now - last;
    last = now;
    if (locked) return;
    if (dt > 120) { slow = 0; spent = [0, 0]; return; } // 剛開始捲動或切換分頁
    if (dt > 21) {
      slow++;
      fine = 0;
      spent[0] += dt;
      spent[1]++;
    } else {
      slow = Math.max(0, slow - 0.5);
      fine++;
    }
    if (slow > 24 && quality > 0.55) {
      const pace = spent[0] / spent[1];
      first ||= pace;
      if (quality < 0.7 && pace > first * 0.92) {
        locked = true;
        setQuality(1);
      } else setQuality(quality * 0.82);
    } else if (fine > 600 && quality < 1 && retry > 0) {
      retry--;
      first = 0;
      setQuality(Math.min(1, quality / 0.82));
    }
  };

  // 其餘的場景：等著色器編好，趁畫面靜止時各畫一次。同一格裡馬上畫回原來的樣子，看不出來
  let still = 0; // 畫面連續幾格沒動
  const calm = (patience = 4000) => new Promise((go) => {
    const until = performance.now() + patience;
    const look = () => {
      const typing = document.activeElement?.matches('input');
      if (!document.hidden && !typing && !intro.isActive() && (still > 8 || performance.now() > until)) go();
      else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  (async () => {
    await warmer.trickle(rest);
    await warmer.ready();
    await warmer.touch(calm);
    await map.loaded;
    while (undone) {
      await calm();
      undone = settle(1);
    }
    for (const t of [1.8, 3.6, 7.8, A - 0.5, A + 5.5, cuts.door + 1.6, cuts.view + 2, cuts.meet + 1, cuts.launch + 1.6, cuts.launch + 4, cuts.west + 2, cuts.central + 2, cuts.strait + 2, cuts.east + 3, cuts.map + 2, cuts.map + 4.4, cuts.ticket + 1.2, cuts.ticket + 2.6]) {
      await calm();
      const now = tl.time();
      const { own } = run;
      tl.time(t);
      draw();
      tl.time(now);
      run.own = own;
      draw();
      dirty = false;
    }
    root.dataset.warm = 'done';
  })();

  // 只有畫面有變化時才重畫
  gsap.ticker.add(() => {
    const dx = pointer.tx - pointer.x;
    const dy = pointer.ty - pointer.y;
    if (Math.abs(dx) + Math.abs(dy) > 0.0008) {
      pointer.x += dx * 0.06;
      pointer.y += dy * 0.06;
      dirty = true;
    }
    // 滑越快，光環拉越長；停下來之後慢慢收回
    const step = Math.abs(S.run - lastRun);
    lastRun = S.run;
    flow = Math.max(step / Math.max(0.25, gsap.ticker.deltaRatio(60)), flow * 0.9);
    if (flow < 0.05) flow = 0;
    if (step > 0.001 || rush > 0.01 || flow) {
      rush += (Math.min(step, 14) - rush) * 0.3;
      dirty = true;
    } else rush = 0;
    if (!dirty || document.hidden) {
      still++;
      return;
    }
    dirty = false;
    still = 0;
    draw();
    watch(performance.now());
  });

  if (new URLSearchParams(location.search).has('debug')) window.still = { get quality() { return quality; }, S, tl, draw, camera, renderer, scene, THREE, train, lights, inside, cuts, labels, routes, map, planner, booking, press, paintFace, post };
}
