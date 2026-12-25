// 路網的幾何：經緯度換成地圖座標、四條線的走向、走到第幾分鐘時在哪裡。
// 不用 three，靜態版也共用。
import { LINES, PHYSICS, STATIONS, distanceAt, lineDistance } from '../config.js';

/** 地形檔的範圍（經緯度）和格數 */
export const GRID = { west: 119.1, east: 122.5, north: 25.6, south: 21.6, w: 816, h: 960 };
const LAT0 = 23.7;
const LON0 = 120.85;
const KX = Math.cos((LAT0 * Math.PI) / 180) * 11.132; // 地圖上 1 單位是 10 公里
const KZ = 11.08;
/** 經緯度 → 地圖平面：x 往東、z 往南 */
export const place = (lat, lon) => [(lon - LON0) * KX, -(lat - LAT0) * KZ];
export const PLATE = { x0: (GRID.west - LON0) * KX, x1: (GRID.east - LON0) * KX, z0: -(GRID.north - LAT0) * KZ, z1: -(GRID.south - LAT0) * KZ };

/** 站名放在哪一側 */
export const SIDE = { taipei: 'r', taoyuan: 'l', hsinchu: 'l', taichung: 'l', chiayi: 'l', tainan: 'l', kaohsiung: 'l', yilan: 'r', hualien: 'r', taitung: 'r', pingtung: 'r', sunmoon: 'r', penghu: 'l' };

// 東線在太平洋裡，兩站之間往外海繞一點
const VIA = {
  'east:yilan': [[24.40, 121.97]],
  'east:hualien': [[23.50, 121.68], [23.08, 121.50]],
};

const STEP = 14; // 每一小段切幾份
/** 圓滑地穿過每一個點 */
function curve(pts) {
  const at = (i) => pts[Math.max(0, Math.min(pts.length - 1, i))];
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const gap = (p, q) => Math.max(1e-3, Math.hypot(p[0] - q[0], p[1] - q[1])) ** 0.5;
    const [t1, t2, t3] = [gap(a, b), gap(b, c), gap(c, d)];
    const slope = (k) => {
      const m1 = i === 0 ? c[k] - b[k] : t2 * ((b[k] - a[k]) / t1 - (c[k] - a[k]) / (t1 + t2) + (c[k] - b[k]) / t2);
      const m2 = i === pts.length - 2 ? c[k] - b[k] : t2 * ((c[k] - b[k]) / t2 - (d[k] - b[k]) / (t2 + t3) + (d[k] - c[k]) / t3);
      return [m1, m2];
    };
    const [mx, mz] = [slope(0), slope(1)];
    for (let j = i ? 1 : 0; j <= STEP; j++) {
      const t = j / STEP;
      const h = [2 * t ** 3 - 3 * t ** 2 + 1, t ** 3 - 2 * t ** 2 + t, -2 * t ** 3 + 3 * t ** 2, t ** 3 - t ** 2];
      out.push([0, 1].map((k) => h[0] * b[k] + h[1] * (k ? mz : mx)[0] + h[2] * c[k] + h[3] * (k ? mz : mx)[1]));
    }
  }
  return out;
}

/** 四條線：每個點的位置，以及從起站算起的里程（公里） */
export const TRACKS = Object.entries(LINES).map(([id, { stops, km }]) => {
  const knots = [];
  const marks = []; // 每一站在曲線上的第幾個點
  stops.forEach((s, i) => {
    marks.push(knots.length * STEP);
    knots.push(place(STATIONS[s].lat, STATIONS[s].lon));
    (VIA[`${id}:${s}`] || []).forEach(([la, lo]) => knots.push(place(la, lo)));
  });
  const pts = curve(knots);
  const at = new Array(pts.length).fill(0);
  let base = 0;
  km.forEach((d, i) => {
    let len = 0;
    const run = [0];
    for (let j = marks[i]; j < marks[i + 1]; j++) run.push(len += Math.hypot(pts[j + 1][0] - pts[j][0], pts[j + 1][1] - pts[j][1]));
    run.forEach((r, j) => { at[marks[i] + j] = base + (r / len) * d; });
    base += d;
  });
  return { id, pts, at, total: base, km: stops.map((s) => lineDistance(id, stops[0], s)), stops };
});
export const trackOf = Object.fromEntries(TRACKS.map((t) => [t.id, t]));

/** 某條線上，里程 km 的位置 */
export function spot(line, km) {
  const { pts, at } = trackOf[line];
  let i = 0;
  while (i < at.length - 2 && at[i + 1] < km) i++;
  const f = Math.min(1, Math.max(0, (km - at[i]) / Math.max(1e-6, at[i + 1] - at[i])));
  return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
}
export const markOf = (line, station) => trackOf[line].km[trackOf[line].stops.indexOf(station)];

/** 從花蓮沿著路網走，到每個點最近要幾公里。四條線亮起的順序照這個來 */
export const SOURCE = 'hualien';
export const REACH = (() => {
  const far = Object.fromEntries(Object.keys(STATIONS).map((s) => [s, s === SOURCE ? 0 : Infinity]));
  for (let n = 0; n < 12; n++) {
    TRACKS.forEach(({ stops, km }) => stops.forEach((s, i) => stops.forEach((q, j) => {
      far[q] = Math.min(far[q], far[s] + Math.abs(km[i] - km[j]));
    })));
  }
  const along = Object.fromEntries(TRACKS.map(({ id, stops, km, at }) => [id, at.map((a) => Math.min(...stops.map((s, i) => far[s] + Math.abs(a - km[i]))))]));
  return { station: far, along, max: Math.max(...Object.values(along).flat()) };
})();

/** 行程走了 m 分鐘（含轉乘）：正在哪一段、那一段走了幾公里 */
export function tripAt(trip, m) {
  let left = Math.max(0, m);
  const done = [];
  let head = null;
  trip.legs.forEach((leg, i) => {
    const f = Math.min(1, Math.max(0, left / leg.minutes));
    const from = markOf(leg.line, leg.from);
    const to = markOf(leg.line, leg.to);
    const now = from + (to - from) * distanceAt(leg.km, f);
    done.push({ line: leg.line, from, to, now });
    if (f > 0 || i === 0) head = { line: leg.line, km: now, moving: f > 0 && f < 1 };
    left -= leg.minutes + PHYSICS.transferMin;
  });
  return { done, head, spot: spot(head.line, head.km) };
}

// 靜態版那張台灣圖的鏡頭。map.js 的 poseStill 用同一組數字拍，站點才會對準
export const STILL = { w: 1200, h: 1500, tilt: 14, fov: 28, dist: 86, x: -0.9, z: 0.3 };

const rad = Math.PI / 180;
/** 地圖座標 → 圖上的像素 */
export function onStill([x, z]) {
  const { w, h, tilt, fov, dist } = STILL;
  const dx = x - STILL.x;
  const dz = z - STILL.z;
  const s = Math.sin(tilt * rad);
  const c = Math.cos(tilt * rad);
  const k = h / 2 / Math.tan((fov / 2) * rad) / (dist - dz * s);
  return [w / 2 + dx * k, h / 2 + dz * c * k];
}

/** 車票：地圖座標裡的一塊金屬板，台灣就刻在上面。1 單位是 px 像素，pad 是下載的圖片四周留的黑邊 */
export const CARD = { x0: -20.65, z0: -25.5, w: 40, h: 64, r: 1.5, px: 37.5, pad: 60 };
/** 地圖座標 → 票面上的像素 */
export const onCard = ([x, z]) => [(x - CARD.x0) * CARD.px, (z - CARD.z0) * CARD.px];
