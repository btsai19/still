// 車票的票面。同一份排版有兩種用途：動畫版當成刻在金屬上的圖樣，下載時畫成 PNG。
import { BRAND, CABINS, LINES, MAIDEN, STATIONS, clock, distanceAt } from './config.js';
import { CARD, onCard, place, spot, trackOf } from './scene/network.js';

const CW = CARD.w * CARD.px; // 票面 1500 × 2400
const CH = CARD.h * CARD.px;
const EDGE = 112;            // 票面左右留白
const CJK = '"Plex TC", "Plex Name", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif';
const cjk = (size, weight) => `${weight} ${size}px ${CJK}`;
const num = (size, weight) => `${weight} ${size}px "Mona Wide", ${CJK}`;

// ── 名字用的完整字型：切成 82 小包，打到哪個字才下載哪一包 ──
const NAME_FONT = { from: 0x4e, to: 0x9f };
export function offerNameFont() {
  for (let i = NAME_FONT.from; i <= NAME_FONT.to; i++) {
    const hex = i.toString(16);
    const url = new URL(`./assets/fonts/name/${hex}.woff2`, import.meta.url);
    document.fonts.add(new FontFace('Plex Name', `url(${url}) format('woff2')`, { weight: '300', unicodeRange: `U+${hex}00-${hex}FF` }));
  }
}
/** 票面會用到的字型都載好 */
export const fontsReady = (name = '') => Promise.all([
  document.fonts.load('300 40px "Plex TC"', '靜'),
  document.fonts.load('400 40px "Plex TC"', '靜'),
  document.fonts.load('500 40px "Plex TC"', '靜'),
  document.fonts.load('300 40px "Mona Wide"', '0'),
  name ? document.fonts.load('300 40px "Plex Name"', name) : null,
]).catch(() => {});

/** 中文和英數分段，各用各的字型 */
function setText(ctx, text, x, y, { size, weight = 300, gap = 0, align = 'left', max = Infinity }) {
  const split = (s) => (text.match(/[\x20-\u017f]+|[^\x20-\u017f]+/g) || []).flatMap((run) => {
    const latin = run.charCodeAt(0) < 0x180;
    ctx.font = latin ? num(s, weight) : cjk(s, weight);
    const g = latin ? 0 : gap * s;
    // 英數整段量，字距才會用字型裡調好的；中文一個字一個字排
    return (latin ? [run] : [...run]).map((t) => ({ t, font: ctx.font, w: ctx.measureText(t).width + g, g }));
  });
  const total = (list) => list.reduce((sum, p) => sum + p.w, 0) - (list.at(-1)?.g || 0);
  let s = size;
  let parts = split(s);
  if (total(parts) > max) {
    s *= max / total(parts);
    parts = split(s);
  }
  const width = total(parts);
  let at = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (const p of parts) {
    ctx.font = p.font;
    ctx.fillText(p.t, at, y);
    at += p.w;
  }
  return width;
}

/** 像條碼的那一排：每 10 秒經過的位置畫一道，起步和到站時擠在一起，全速時等距 */
function drawPace(ctx, trip, x, y, w, h) {
  const GAP = 30; // 轉乘的地方斷開
  const usable = w - GAP * (trip.legs.length - 1);
  let base = 0;
  trip.legs.forEach((leg, i) => {
    const T = leg.minutes * 60;
    for (let t = 0, n = 0; t <= T; t += 10, n++) {
      const thick = n % 6 === 0 ? 7 : 2.6; // 每一分鐘粗一點
      const p = (base + leg.km * distanceAt(leg.km, t / T)) / trip.km;
      ctx.fillRect(Math.min(x + w - thick, x + p * usable + i * GAP), y, thick, h);
    }
    base += leg.km;
    ctx.fillRect(x + (base / trip.km) * usable + i * GAP - 7, y, 7, h);
  });
}

/** 票面上所有要刻的東西，用目前的填色畫。座標以 1500 × 2400 為準。
 *  sink 是往下偏多少，用來畫刻痕的陰影；小字刻得淺一點 */
export function drawFace(ctx, { from, to, trip, cabin, seat, name }, sink = 0) {
  const text = (t, x, y, o) => setText(ctx, t, x, y + sink * Math.min(1, o.size / 110), o);
  // 品牌
  const mark = text(BRAND.zh, EDGE, 158, { size: 50, weight: 500, gap: 0.08 });
  text(BRAND.en, EDGE + mark + 24, 157, { size: 37, weight: 600 });
  text('首航', CW - EDGE, 158, { size: 50, weight: 500, gap: 0.08, align: 'right' });

  // 十三座車站，起訖站大一點
  for (const id in STATIONS) {
    const [x, y] = onCard(place(STATIONS[id].lat, STATIONS[id].lon));
    const end = id === from || id === to;
    ctx.beginPath();
    ctx.arc(x, y + sink, end ? 13 : 6.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // 起訖站、時間
  if (from) text(STATIONS[from].name, EDGE - 8, 1812, { size: 150, gap: 0.03 });
  if (to) text(STATIONS[to].name, CW - EDGE + 8, 1812, { size: 150, gap: 0.03, align: 'right' });
  if (trip) {
    text(MAIDEN.depart, EDGE - 3, 1900, { size: 62 });
    text(clock(MAIDEN.depart, trip.minutes), CW - EDGE + 3, 1900, { size: 62, align: 'right' });
    text(`${Math.round(trip.minutes)} 分鐘`, CW / 2, 1900, { size: 62, gap: 0.04, align: 'center' });
    drawPace(ctx, trip, EDGE, 1944 + sink, CW - EDGE * 2, 116);
    const way = trip.legs.length === 1 ? `${LINES[trip.legs[0].line].name}直達` : trip.legs.map((l) => LINES[l.line].name).join('轉');
    text(`${way}，${trip.km} 公里`, EDGE, 2110, { size: 31, weight: 400, gap: 0.05 });
    text('每 10 秒一道', CW - EDGE, 2110, { size: 31, weight: 400, gap: 0.05, align: 'right' });
  }

  // 名字、座位
  if (name) text(name, EDGE - 4, 2240, { size: 104, gap: 0.04, max: 860 });
  if (seat) {
    const cls = CABINS.find((c) => c.id === cabin).name;
    text(`${cls} ${String(seat).padStart(2, '0')}`, CW - EDGE + 4, 2240, { size: 104, align: 'right' });
  }
  text(BRAND.legal, EDGE, 2314, { size: 29, weight: 400, gap: 0.06 });
}

// ── 下載用的圖片 ─────────────────────────────────────
const sheet = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
let plate = null;
/** 金屬板的底圖：事先用同一個 3D 場景拍好的，沒有字、沒有路線 */
const loadPlate = () => (plate ||= new Promise((done) => {
  const img = new Image();
  img.onload = () => done(img);
  img.onerror = () => { plate = null; done(null); };
  img.src = new URL('./assets/stills/ticket.jpg', import.meta.url).href;
}));

/** 先在背景備好底圖和字型，按下按鈕時就不用等 */
export const warmUp = (name) => Promise.all([loadPlate(), fontsReady(name)]);

/** 行程經過的路線，在票面上是哪些點 */
function legPath(leg) {
  const { pts, at } = trackOf[leg.line];
  const km = (st) => trackOf[leg.line].km[trackOf[leg.line].stops.indexOf(st)];
  const [a, b] = [km(leg.from), km(leg.to)].sort((x, y) => x - y);
  return [spot(leg.line, a), ...pts.filter((_, i) => at[i] > a && at[i] < b), spot(leg.line, b)].map(onCard);
}

/** 畫出整張車票。cut 為 false 時還沒刻上去，字只有淡淡的光 */
export async function renderTicket(data, { scale = 1, cut = true } = {}) {
  const [img] = await Promise.all([loadPlate(), fontsReady(data.name)]);
  const w = Math.round((CW + CARD.pad * 2) * scale);
  const h = Math.round((CH + CARD.pad * 2) * scale);
  const out = sheet(w, h);
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  if (img) ctx.drawImage(img, 0, 0, w, h);
  else {
    // 底圖讀不到時，畫一塊素的板子，車票還是能用
    ctx.fillStyle = '#1b1d1f';
    ctx.beginPath();
    ctx.roundRect(CARD.pad * scale, CARD.pad * scale, CW * scale, CH * scale, CARD.r * CARD.px * scale);
    ctx.fill();
  }
  const setup = (c) => c.setTransform(scale, 0, 0, scale, CARD.pad * scale, CARD.pad * scale);

  // 路線：一條發亮的細線
  setup(ctx);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const leg of data.trip?.legs || []) {
    const line = new Path2D(`M${legPath(leg).map((p) => p.map((n) => n.toFixed(1)).join(' ')).join('L')}`);
    for (const [width, color] of [[34, 'rgba(210, 226, 240, .05)'], [18, 'rgba(214, 228, 240, .08)'], [6.5, '#eef3f6']]) {
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke(line);
    }
  }

  // 刻進去的字：亮的底，上緣有陰影，下緣有一道反光
  const layer = (color, shift, minus) => {
    const c = sheet(w, h);
    const x = c.getContext('2d');
    setup(x);
    x.fillStyle = color;
    drawFace(x, data, shift);
    if (minus !== undefined) {
      x.globalCompositeOperation = 'destination-out';
      x.fillStyle = '#000';
      drawFace(x, data, minus);
    }
    return c;
  };
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (!cut) {
    ctx.globalAlpha = 0.4;
    ctx.drawImage(layer('#dfe7ec', 0), 0, 0);
    ctx.globalAlpha = 1;
    return out;
  }
  const deep = 2.4;
  ctx.globalAlpha = 0.3;
  ctx.drawImage(layer('#ffffff', deep * 0.7, 0), 0, 0);
  ctx.globalAlpha = 1;
  ctx.drawImage(layer('#d3d8db', 0), 0, 0);
  ctx.globalAlpha = 0.5;
  ctx.drawImage(layer('#0a0b0c', 0, deep), 0, 0);
  ctx.globalAlpha = 1;
  return out;
}

export const toPNG = (canvas) => new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('瀏覽器無法輸出 PNG'))), 'image/png'));
