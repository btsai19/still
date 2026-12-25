// 選起點和終點。動畫版和靜態版共用同一套按鈕，畫面由呼叫的一方負責。
import { LINES, PHYSICS, STATIONS, longestTrip, planTrip } from './config.js';
import { SIDE } from './scene/network.js';

const name = (id) => STATIONS[id].name;

/** 行程的一句說明 */
export function describe(trip) {
  const km = `<span class="num">${trip.km}</span> 公里`;
  if (trip.legs.length === 1) return `${LINES[trip.legs[0].line].name}直達，${km}。`;
  const hubs = trip.legs.slice(1).map((l) => name(l.from)).join('、');
  const wait = (trip.legs.length - 1) * PHYSICS.transferMin;
  return `${trip.legs.map((l) => LINES[l.line].name).join('轉')}，${km}。\n在${hubs}轉乘，含 <span class="num">${wait}</span> 分鐘。`;
}

export function createPlanner({ onChange = () => {}, onPress = () => {} } = {}) {
  const $ = (q) => document.querySelector(q);
  const box = $('#stations');
  $('[data-longest]').textContent = Math.round(longestTrip().minutes);

  box.innerHTML = Object.keys(STATIONS).map((id) => `
    <button type="button" class="st st-${SIDE[id]}" data-st="${id}" aria-label="${name(id)}"><i class="st-dot"></i><span class="st-tag"><span class="st-name">${name(id)}</span><span class="st-min num"></span></span></button>`).join('');
  const pins = Object.fromEntries([...box.querySelectorAll('.st')].map((el) => [el.dataset.st, { el, min: el.querySelector('.st-min') }]));
  const plan = $('.plan');
  const all = (q) => [...document.querySelectorAll(q)];
  // 預約那一段不看地圖，站名直接列出來選
  $('.picker').innerHTML = Object.keys(STATIONS).map((id) => `<button type="button" class="pick" data-pick="${id}"><span class="pick-name">${name(id)}</span><span class="pick-min num"></span></button>`).join('');
  const picks = Object.fromEntries(all('.pick').map((el) => [el.dataset.pick, { el, min: el.querySelector('.pick-min') }]));
  const book = $('.book');
  const slots = { from: all('[data-slot="from"]'), to: all('[data-slot="to"]') };
  const time = $('.plan-time .num');
  const detail = $('.plan-detail');
  const hint = $('.plan-hint');
  const say = $('.plan-say');
  const swaps = all('.swap');
  const HINT = hint.textContent;

  const P = {
    from: 'taipei',
    to: 'kaohsiung',
    trip: planTrip('taipei', 'kaohsiung'),
    shown: null,     // 畫在地圖上的行程：選好的，或滑鼠停留時預覽的
    picking: null,   // 正在選哪一格：'from'、'to' 或 null
    hover: null,
    pins,
    /** 走了 m 分鐘，更新讀數。沿途經過的站亮起來 */
    show(m) {
      const shown = String(P.picking ? (P.hover ? Math.round(planFor(P.hover)?.minutes ?? 0) : 0) : Math.round(m));
      if (time.textContent !== shown) time.textContent = shown;
    },
  };
  let before = null; // 取消選站時要回到的行程

  /** 如果選了這一站，會是哪段行程 */
  const planFor = (id) => {
    const fixed = P.picking === 'from' ? P.to : P.from;
    if (!fixed || id === fixed) return null;
    return P.picking === 'from' ? planTrip(id, fixed) : planTrip(fixed, id);
  };

  function paint() {
    const picking = P.picking;
    book.classList.toggle('picking', !!picking);
    plan.classList.toggle('waiting', !!picking && !(P.hover && planFor(P.hover)));
    box.classList.toggle('picking', !!picking);
    const shown = picking ? (P.hover && planFor(P.hover)) : P.trip;
    const on = new Set();
    shown?.legs.forEach((l) => {
      const { stops } = LINES[l.line];
      const [a, b] = [stops.indexOf(l.from), stops.indexOf(l.to)].sort((x, y) => x - y);
      stops.slice(a, b + 1).forEach((s) => on.add(s));
    });
    for (const [id, pin] of Object.entries(pins)) {
      const end = id === P.from || id === P.to;
      pin.el.classList.toggle('end', end);
      pin.el.classList.toggle('on', on.has(id));
      pin.el.setAttribute('aria-pressed', String(end));
      const t = picking ? planFor(id) : null;
      pin.min.textContent = t ? Math.round(t.minutes) : '';
      pin.el.setAttribute('aria-label', t ? `${name(id)}，${Math.round(t.minutes)} 分鐘` : name(id));
      picks[id].min.textContent = pin.min.textContent;
      picks[id].el.classList.toggle('end', end);
      picks[id].el.setAttribute('aria-label', t ? `${name(id)}，${Math.round(t.minutes)} 分鐘` : `${name(id)}，取消`);
    }
    for (const k of ['from', 'to']) {
      const open = picking === k;
      for (const el of slots[k]) {
        el.classList.toggle('open', open);
        el.setAttribute('aria-pressed', String(open));
        el.querySelector('.slot-name').textContent = P[k] ? name(P[k]) : open && P.hover && planFor(P.hover) ? name(P.hover) : '選一站';
        el.classList.toggle('empty', !P[k]);
      }
    }
    const fixed = picking === 'from' ? P.to : P.from;
    hint.textContent = picking && fixed ? `站名旁是${picking === 'from' ? '到' : '從'}${name(fixed)}${picking === 'from' ? '' : '出發'}的分鐘數。` : HINT;
    P.shown = shown || null;
    detail.innerHTML = shown ? describe(shown) : '\u00a0';
  }

  function settle() {
    P.trip = planTrip(P.from, P.to);
    P.picking = null;
    P.hover = null;
    before = null;
    paint();
    say.textContent = `${name(P.from)}到${name(P.to)}，${Math.round(P.trip.minutes)} 分鐘。${detail.textContent}`;
    onChange(P, true);
  }
  const open = (which) => {
    if (!before) before = [P.from, P.to];
    P.picking = which;
    P[which] = null;
    paint();
    onChange(P, false);
  };
  const cancel = () => {
    if (!P.picking || !before) return;
    [P.from, P.to] = before;
    settle();
  };

  function pick(id) {
    onPress(id);
    if (!P.picking) {
      // 重新開始：這一站是起點，接著選終點
      before = [P.from, P.to];
      P.from = id;
      open('to');
      say.textContent = `起點${name(id)}。再選終點。`;
      return;
    }
    const fixed = P.picking === 'from' ? P.to : P.from;
    if (id === fixed) return cancel();
    P[P.picking] = id;
    settle();
  }

  for (const [id, { el }] of [...Object.entries(pins), ...Object.entries(picks)]) {
    el.addEventListener('click', () => pick(id));
    const over = (v) => () => {
      if (!P.picking || P.hover === v) return;
      P.hover = v;
      paint();
      onChange(P, false);
    };
    el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') over(id)(); });
    el.addEventListener('pointerleave', over(null));
    el.addEventListener('focus', () => { if (el.matches(':focus-visible')) over(id)(); });
    el.addEventListener('blur', over(null));
  }
  for (const k of ['from', 'to']) {
    slots[k].forEach((el) => el.addEventListener('click', () => {
      if (P.picking === k) return cancel();
      if (P.picking) cancel();
      open(k);
      // 用鍵盤開的，直接移到站名列
      if (book.contains(el) && el.matches(':focus-visible')) picks[Object.keys(STATIONS)[0]].el.focus();
    }));
  }
  let turns = 0;
  swaps.forEach((swap) => swap.addEventListener('click', () => {
    turns++;
    swaps.forEach((el) => el.style.setProperty('--turn', `${turns * 180}deg`));
    [P.from, P.to] = [P.to, P.from];
    if (!P.picking) return settle();
    // 選到一半：已經選好的那一站換到另一格，接著選剩下的
    P.picking = P.picking === 'from' ? 'to' : 'from';
    paint();
    onChange(P, false);
  }));
  addEventListener('keydown', (e) => { if (e.key === 'Escape') cancel(); });

  P.cancel = cancel;
  paint();
  P.show(P.trip.minutes);
  return P;
}
