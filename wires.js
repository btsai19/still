// 靜態版的路網圖：在立體台灣的圖上，用 SVG 疊四條線和車站。沒有 WebGL 也能選站。
import { STILL, TRACKS, onStill, place, tripAt } from './scene/network.js';
import { STATIONS } from './config.js';

const path = (pts) => `M${pts.map((p) => onStill(p).map((n) => n.toFixed(1)).join(' ')).join('L')}`;

export function drawWires(planner) {
  const svg = document.querySelector('.wires');
  const { shown, picking } = planner;
  let html = TRACKS.map(({ pts }) => `<path class="wire" d="${path(pts)}"/>`).join('');
  if (shown) {
    for (const leg of tripAt(shown, shown.minutes).done) {
      const { pts, at } = TRACKS.find((t) => t.id === leg.line);
      const [a, b] = [Math.min(leg.from, leg.to), Math.max(leg.from, leg.to)];
      html += `<path class="wire ${picking ? 'maybe' : 'used'}" d="${path(pts.filter((_, i) => at[i] >= a - 1e-6 && at[i] <= b + 1e-6))}"/>`;
    }
  }
  svg.innerHTML = html;
  for (const [id, { el }] of Object.entries(planner.pins)) {
    const [x, y] = onStill(place(STATIONS[id].lat, STATIONS[id].lon));
    el.style.transform = '';
    el.style.opacity = '';
    el.style.left = `${((x / STILL.w) * 100).toFixed(3)}%`;
    el.style.top = `${((y / STILL.h) * 100).toFixed(3)}%`;
  }
  planner.show(picking ? 0 : planner.trip.minutes);
}
