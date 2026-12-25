// 全站設定。品牌名、路線、數字都從這裡改。

export const BRAND = {
  zh: '靜界',
  en: 'STILL',
  legal: '概念網站，非真實服務',
};

// 列車外觀：'silver' 消光深銀、'white' 霧面白、'black' 霧面黑
export const LIVERY = 'silver';

// ── 行車時間 ─────────────────────────────────────────
export const PHYSICS = {
  topSpeed: 1200 / 3.6, // m/s
  accel: 1.96,          // m/s²，0.2 g
  transferMin: 4,       // 轉乘分鐘
};

/** 直達行車時間（分鐘，未取整） */
export function travelMinutes(km) {
  const d = km * 1000;
  const { topSpeed: v, accel: a } = PHYSICS;
  const seconds = d >= (v * v) / a ? d / v + v / a : 2 * Math.sqrt(d / a);
  return seconds / 60;
}

/** 從靜止加速到極速：要幾秒、走幾公里、每秒經過幾圈光環（間距 7 公尺） */
export const LAUNCH = {
  seconds: PHYSICS.topSpeed / PHYSICS.accel,
  km: PHYSICS.topSpeed ** 2 / (2 * PHYSICS.accel) / 1000,
  rings: PHYSICS.topSpeed / 7,
};

/** 從起站開出 f（0 到 1，時間比例）之後，走了全程的幾分之幾。中途不停 */
export function distanceAt(km, f) {
  const d = km * 1000;
  const { topSpeed: v, accel: a } = PHYSICS;
  const T = travelMinutes(km) * 60;
  const t = Math.min(1, Math.max(0, f)) * T;
  const ta = Math.min(v / a, T / 2);
  const s = t < ta ? (a * t * t) / 2 : t > T - ta ? d - (a * (T - t) ** 2) / 2 : a * ta * (t - ta / 2);
  return s / d;
}
/** 反過來：經過全程 p 的位置時，時間過了幾分之幾 */
export function timeAt(km, p) {
  let a = 0;
  let b = 1;
  for (let i = 0; i < 40; i++) {
    const m = (a + b) / 2;
    if (distanceAt(km, m) < p) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

// ── 首航 ─────────────────────────────────────────────
export const MAIDEN = { depart: '09:00' }; // 四條線同時發車

/** 從 depart 出發，過 minutes 分鐘是幾點 */
export function clock(depart, minutes) {
  const [h, m] = depart.split(':').map(Number);
  const t = h * 60 + m + Math.round(minutes);
  return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

// 管道內的氣壓（帕）：抽氣前是一大氣壓，抽完剩千分之一
export const PRESSURE = { from: 101325, to: 100 };

/** 加速時，合力和鉛垂線的夾角（度）。「席」的地板就傾斜這麼多 */
export const tiltDegrees = () => (Math.atan(PHYSICS.accel / 9.8) * 180) / Math.PI;

// ── 車站（緯度, 經度） ───────────────────────────────
export const STATIONS = {
  taipei:    { name: '台北',   lat: 25.048, lon: 121.517 },
  taoyuan:   { name: '桃園',   lat: 24.99,  lon: 121.31 },
  hsinchu:   { name: '新竹',   lat: 24.80,  lon: 120.97 },
  taichung:  { name: '台中',   lat: 24.14,  lon: 120.68 },
  chiayi:    { name: '嘉義',   lat: 23.48,  lon: 120.45 },
  tainan:    { name: '台南',   lat: 23.00,  lon: 120.21 },
  kaohsiung: { name: '高雄',   lat: 22.64,  lon: 120.30 },
  yilan:     { name: '宜蘭',   lat: 24.75,  lon: 121.76 },
  hualien:   { name: '花蓮',   lat: 23.99,  lon: 121.60 },
  taitung:   { name: '台東',   lat: 22.79,  lon: 121.12 },
  pingtung:  { name: '屏東',   lat: 22.669, lon: 120.486 },
  sunmoon:   { name: '日月潭', lat: 23.86,  lon: 120.91 },
  penghu:    { name: '澎湖',   lat: 23.57,  lon: 119.57 },
};

// ── 路線。km 是相鄰兩站的距離 ────────────────────────
export const LINES = {
  west:    { name: '西線',   note: '從七座城市的正下方經過，\n每秒 {333} 公尺。', alt: '列車在管道裡全速前進，光環連成一條條線，映在車身上', stops: ['taipei', 'taoyuan', 'hsinchu', 'taichung', 'chiayi', 'tainan', 'kaohsiung'], km: [22, 40, 79, 77, 59, 41] },
  east:    { name: '東線',   note: '太平洋，水下 {200} 公尺。\n只剩最後一點藍光。', alt: '深海裡，一隻鯨魚從透明管道的正上方游過', stops: ['taipei', 'yilan', 'hualien', 'taitung', 'pingtung', 'kaohsiung'], km: [41, 86, 142, 66, 19] },
  central: { name: '中央線', note: '穿過中央山脈，\n頭頂的山高 {3,000} 公尺。', alt: '透明管道穿過岩層，兩側是一層層傾斜的黑白岩石', stops: ['taichung', 'sunmoon', 'hualien'], km: [39, 72] },
  strait:  { name: '海峽線', note: '海峽平均水深 {60} 公尺，\n陽光照得到管道。', alt: '陽光穿過淺海，照在透明管道和兩旁的玄武岩柱上', stops: ['taichung', 'penghu', 'tainan'], km: [129, 91] },
};

// 四條路線在頁面上出現的順序：地下、岩層、淺海、深海
export const TOUR = ['west', 'central', 'strait', 'east'];

/** 和鯨魚相遇的時間（秒）：看得見的距離約 60 公尺，除以車速 */
export const ENCOUNTER = 60 / PHYSICS.topSpeed;

/** 同一條線上兩站的距離（km） */
export function lineDistance(lineId, from, to) {
  const { stops, km } = LINES[lineId];
  const [a, b] = [stops.indexOf(from), stops.indexOf(to)].sort((x, y) => x - y);
  if (a < 0) throw new Error(`${lineId} 沒有這個站`);
  return km.slice(a, b).reduce((sum, n) => sum + n, 0);
}

/** 任兩站最快的走法。直達照整段距離算；需要換線時各段分開算，每次轉乘再加 4 分鐘 */
export function planTrip(from, to) {
  const linesAt = (st) => Object.keys(LINES).filter((id) => LINES[id].stops.includes(st));
  let best = null;
  const walk = (at, legs, minutes) => {
    for (const line of linesAt(at)) {
      if (legs.some((l) => l.line === line)) continue;
      const ride = (st) => {
        const km = lineDistance(line, at, st);
        return { legs: [...legs, { line, from: at, to: st, km, minutes: travelMinutes(km) }], minutes: minutes + travelMinutes(km) };
      };
      const { stops } = LINES[line];
      if (stops.includes(to)) {
        const r = ride(to);
        if (!best || r.minutes < best.minutes - 1e-9) best = r;
      } else if (legs.length < 2) {
        for (const st of stops) {
          if (st === at || linesAt(st).length < 2) continue;
          const r = ride(st);
          walk(st, r.legs, r.minutes + PHYSICS.transferMin);
        }
      }
    }
  };
  if (from !== to) walk(from, [], 0);
  return best && { ...best, from, to, km: best.legs.reduce((sum, l) => sum + l.km, 0) };
}

/** 全路網最遠的兩站要幾分鐘 */
export function longestTrip() {
  const ids = Object.keys(STATIONS);
  let worst = null;
  ids.forEach((a, i) => ids.slice(i + 1).forEach((b) => {
    const t = planTrip(a, b);
    if (!worst || t.minutes > worst.minutes) worst = t;
  }));
  return worst;
}

// ── 拆解段落的四層 ───────────────────────────────────
export const LAYERS = [
  { id: 'shell',   name: '外殼',     value: '10',  unit: '噸', note: '每平方公尺承受的壓力。\n車外接近真空，車內是一大氣壓。' },
  { id: 'cabin',   name: '座艙',     value: '0.2', unit: 'g',  note: '加速時的推力，\n相當於汽車平穩起步。' },
  { id: 'coils',   name: '磁浮線圈', value: '20',  unit: 'K',  note: '約攝氏零下 253 度。\n進入超導狀態，電阻為零。' },
  { id: 'chassis', name: '底盤',     value: '3',   unit: '公分', note: '行駛時與軌道的間隙。\n沒有接觸，沒有摩擦。' },
];

// ── 三種艙等。seats 是一節車廂的座位數，pick 是選位時的說明 ──
export const CABINS = [
  { id: 'dark', name: '暗', seats: 10, pick: '一人一格，平躺。', note: '一人一格，平躺。\n沒有螢幕，沒有廣播，\n只有一道光跟著車速移動。', alt: '全黑的車廂，兩排躺艙，一道弧形的光從中間掃過' },
  { id: 'view', name: '景', seats: 18, pick: '座椅朝外，面對整面內壁。', note: '車身沒有窗。\n座椅朝外，整面內壁\n顯示車外此刻的山、海和城市。', alt: '車廂內壁全是螢幕，兩排朝外的座椅，外面是海、小島和山壁' },
  { id: 'meet', name: '席', seats: 12, pick: '四個人，一張桌子。', note: '四個人，一張桌子。\n加速時整個隔間傾斜 {tilt} 度，\n水面始終和桌面平行。', alt: '四張座椅圍著一張圓桌，整個平台像鐘擺一樣傾斜' },
];
