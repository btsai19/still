// 預約首航：起訖站、座位、名字。所有資料只留在這一頁，不會送出。
import { BRAND, CABINS, MAIDEN, STATIONS } from './config.js';
import { offerNameFont, fontsReady, renderTicket, toPNG, warmUp } from './ticket.js';

const two = (n) => String(n).padStart(2, '0');
// 每種艙等一排幾個位子，照車廂裡的實際排法
const seatMap = {
  dark: (n) => rows('dark', n, 5),
  view: (n) => rows('view', n, 9),
  meet: (n) => Array.from({ length: n / 4 }, (_, t) => `<div class="table"><i class="table-top"></i>${[1, 2, 3, 4].map((k) => seat('meet', t * 4 + k)).join('')}</div>`).join(''),
};
const seat = (cabin, n) => `<label class="seat"><input type="radio" name="seat" value="${n}" aria-label="${CABINS.find((c) => c.id === cabin).name} ${n} 號"><i class="seat-shape"></i><span class="seat-no num" aria-hidden="true">${two(n)}</span></label>`;
const rows = (cabin, n, cols) => [0, 1].map((r) => `<div class="row">${Array.from({ length: cols }, (_, i) => (r * cols + i < n ? seat(cabin, i * 2 + r + 1) : '')).join('')}</div>`).join('');

/** 名字最多 10 個中文字，或 20 個英文字母 */
function trimName(raw) {
  let room = 20;
  let out = '';
  for (const ch of raw.normalize('NFC').replace(/[\u0000-\u001f\u200b-\u200f\u2028-\u202e]/g, '').replace(/\s+/g, ' ').replace(/^ /, '')) {
    room -= ch.codePointAt(0) < 0x2e80 ? 1 : 2;
    if (room < 0) break;
    out += ch;
  }
  return out;
}

/**
 * onChange(data, what)：票面的內容變了。what 是 'trip'、'seat' 或 'name'
 * onCut(done, onPass)：開始印，每印一道呼叫 onPass(第幾道, 共幾道)，印完呼叫 done
 * onReset()：改了內容，回到還沒印的樣子
 */
export function createBooking(planner, view) {
  const $ = (q) => document.querySelector(q);
  const form = $('.book');
  const car = $('.car');
  const input = $('.who-input');
  const button = $('.issue');
  const label = $('.issue-text');
  const note = $('.book-note');
  const NOTE = note.textContent;
  $('[data-depart]').textContent = MAIDEN.depart;
  offerNameFont();

  $('.decks').innerHTML = CABINS.map((c) => `<label class="deck"><input type="radio" name="cabin" value="${c.id}" aria-label="${c.name}，${c.pick}"><span class="deck-name" aria-hidden="true">${c.name}</span></label>`).join('') + '<p class="deck-note"></p>';
  const decks = [...form.elements.cabin];

  const B = {
    cabin: 'view',
    seat: null,
    name: '',
    state: 'draft', // draft → cutting → issued
    data() {
      const { shown } = planner; // 正在選站時，滑鼠停在哪一站就先預覽哪一站
      return { from: shown?.from ?? planner.from, to: shown?.to ?? planner.to, trip: shown, cabin: B.cabin, seat: B.seat, name: B.name.trim() };
    },
  };
  let turn = 0;    // 每次印製的編號，改了內容之後舊的結果就作廢
  let file = null; // 做好的 PNG

  const fileName = () => `${BRAND.en}_${STATIONS[planner.from].name}_${STATIONS[planner.to].name}_${CABINS.find((c) => c.id === B.cabin).name}${two(B.seat)}.png`;

  function setState(state) {
    B.state = state;
    button.classList.toggle('cutting', state === 'cutting');
    button.classList.toggle('issued', state === 'issued');
    label.textContent = state === 'issued' ? '下載車票' : state === 'cutting' ? '印製中' : '產生車票';
    button.setAttribute('aria-busy', String(state === 'cutting'));
    note.setAttribute('aria-live', state === 'cutting' ? 'off' : 'polite'); // 每一道都念出來太吵
  }
  function changed(what) {
    if (B.state !== 'draft') {
      turn++;
      file = null;
      setState('draft');
      view.onReset();
    }
    note.textContent = NOTE;
    note.classList.remove('alert');
    view.onChange(B.data(), what);
  }

  function showCabin(id) {
    B.cabin = id;
    decks.forEach((d) => { d.checked = d.value === id; });
    $('.deck-note').textContent = CABINS.find((c) => c.id === id).pick;
    car.dataset.cabin = id;
    car.setAttribute('role', 'radiogroup');
    car.setAttribute('aria-label', '座位');
    car.innerHTML = seatMap[id](CABINS.find((c) => c.id === id).seats);
  }
  showCabin(B.cabin);

  form.addEventListener('change', (e) => {
    if (e.target.name === 'cabin') {
      B.seat = null;
      showCabin(e.target.value);
      changed('seat');
    } else if (e.target.name === 'seat') {
      warmUp(B.name);
      B.seat = Number(e.target.value);
      changed('seat');
    }
  });

  // 名字：注音還沒選字之前不更新票面
  let composing = false;
  const takeName = () => {
    const next = trimName(input.value);
    if (next !== input.value) input.value = next;
    if (next === B.name) return;
    B.name = next;
    changed('name');
    // 這個字的字型可能還在下載，載好再畫一次
    fontsReady(next).then(() => { if (B.name === next) view.onChange(B.data(), 'font'); });
  };
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; takeName(); });
  input.addEventListener('input', () => { if (!composing) takeName(); });
  input.addEventListener('blur', () => { composing = false; takeName(); });

  /** 少了什麼就指出來 */
  function nudge(el, text) {
    note.textContent = text;
    note.classList.add('alert');
    el.classList.remove('nudge');
    void el.offsetWidth; // 重新播放
    el.classList.add('nudge');
  }

  async function issue() {
    planner.cancel();
    if (!B.seat) {
      nudge(car, '還沒選位子。');
      car.querySelector('input').focus({ preventScroll: true });
      return;
    }
    if (!B.name.trim()) {
      nudge($('.who'), '還沒寫名字。');
      input.focus({ preventScroll: true });
      return;
    }
    const mine = ++turn;
    input.blur();
    setState('cutting');
    note.textContent = NOTE;
    note.classList.remove('alert');
    try {
      warmUp(B.name);
      await new Promise((done) => view.onCut(done, (no, all) => { if (mine === turn) note.textContent = `第 ${two(no)} 道，共 ${all} 道`; }));
      if (mine !== turn) return;
      // 印完才做圖，動畫進行時不搶效能
      const blob = await toPNG(await renderTicket(B.data()));
      if (mine !== turn) return;
      file = blob;
      setState('issued');
      note.textContent = `${B.name.trim()}，車票好了。`;
    } catch (err) {
      console.error(err);
      if (mine !== turn) return;
      setState('draft');
      view.onReset();
      note.textContent = '車票沒有做成，再按一次。';
      note.classList.add('alert');
    }
  }
  function download() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = fileName();
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    button.classList.remove('saved');
    void button.offsetWidth;
    button.classList.add('saved');
    note.textContent = `已存成 ${a.download}`;
    view.onSave?.();
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (composing || B.state === 'cutting') return;
    if (B.state === 'issued') download();
    else issue();
  });

  B.tripChanged = () => changed('trip');
  B.file = () => file;
  return B;
}
