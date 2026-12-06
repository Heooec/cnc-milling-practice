// 밀링과 친해지기: 문제 목록 도우미 + 위에서 본 부품 그림(SVG)
import { DRILLS, KINDS } from './data/drills.js';
import { loopPoly } from './geom.js';
import { depthColor } from './sim/view.js';
import { holesOf } from './grade.js';

export { DRILLS, KINDS };
export const KIND_ORDER = ['line', 'arc', 'comp', 'cycle'];
export const LEVEL = { 1: '기초', 2: '응용', 3: '도전' };
DRILLS.forEach((d) => { d.key = 'drill:' + d.id; d.name = `${KINDS[d.kind].code} ${d.level}단계`; d.isDrill = true; });
export const drillById = (id) => DRILLS.find((d) => d.id === id);
export const drillHref = (d) => `#/basic/${d.id}`;
export const drillsOf = (k) => DRILLS.filter((d) => d.kind === k);

const nf = (v) => String(parseFloat((+v).toFixed(3)));
const pathOf = (loops, H, step = 0.3) => loops.map((lp) => 'M' + loopPoly(lp, step).map(([x, y]) => `${x.toFixed(2)},${(H - y).toFixed(2)}`).join('L') + 'Z').join('');

// 위에서 본 부품 (깊이 색). opts: { marks: 좌표 점 표시, pad, cls }
export function partSvg(d, { marks = false, pad = 3, cls = '', title = '' } = {}) {
  const { W, H, t } = d;
  const [d0, d1] = d.depth;
  const full = d.islands.length === 1 && d.islands[0].length === 4 && d.islands[0].every((p) => p[0] === 'L')
    && Math.abs(Math.min(...d.islands[0].map((p) => p[1]))) < 1e-6 && Math.abs(Math.max(...d.islands[0].map((p) => p[1])) - W) < 1e-6;
  const top = depthColor(0, t), outer = depthColor(-d0, t), pk = depthColor(-d1, t);
  const holes = holesOf(d);
  let s = `<svg class="partsvg ${cls}" viewBox="${-pad} ${-pad} ${W + 2 * pad} ${H + 2 * pad}" role="img" aria-label="${title || '위에서 본 형상'}">`;
  s += `<rect x="0" y="0" width="${W}" height="${H}" fill="${full ? top : outer}" stroke="#52606d" stroke-width=".35"/>`;
  if (!full) s += `<path d="${pathOf(d.islands, H)}" fill="${top}" stroke="#52606d" stroke-width=".3"/>`;
  if (d.pockets.length) s += `<path d="${pathOf(d.pockets, H)}" fill="${pk}" fill-rule="evenodd" stroke="#2b4a63" stroke-width=".3"/>`;
  if (d.cbore && holes[0]) s += `<circle cx="${holes[0][0]}" cy="${H - holes[0][1]}" r="${d.cbore[0] / 2}" fill="${depthColor(-(d1 + d.cbore[1]), t)}" stroke="#2b4a63" stroke-width=".3"/>`;
  for (const [x, y] of holes) s += `<circle cx="${x}" cy="${H - y}" r="4" fill="#14202b" stroke="#000" stroke-width=".3"/>`;
  if (marks && d.marks) {
    const fs = Math.max(2.4, Math.min(W, H) / 16);
    for (const [x, y, lb] of d.marks) {
      const right = x < W * 0.6;
      const ty = H - y + (y > H * 0.5 ? fs * 1.3 : -fs * 0.6);
      s += `<circle cx="${x}" cy="${H - y}" r="${fs * 0.28}" fill="#e11d48"/>`;
      s += `<text x="${x + (right ? fs * 0.4 : -fs * 0.4)}" y="${ty}" font-size="${fs}" text-anchor="${right ? 'start' : 'end'}" class="mk">${lb}</text>`;
    }
    // 원점 표시
    s += `<path d="M0,${H}h${fs * 2.2}M0,${H}v${-fs * 2.2}" stroke="#0e1819" stroke-width="${fs * 0.14}"/><text x="${fs * 0.3}" y="${H + fs * 1.15}" font-size="${fs * 0.85}" class="mk">원점 X0 Y0</text>`;
  }
  return s + '</svg>';
}

// 문제 그림 (위에서 본 모습 + 좌표)
export function drillSketch(d, { big = false } = {}) {
  const depthTxt = d.kind === 'cycle' ? `두께 ${d.t}, ø8 관통 구멍 ${holesOf(d).length}개` : d.kind === 'comp' && d.pockets.length ? `포켓 깊이 ${d.depth[1]}` : d.kind === 'comp' ? `바깥 깊이 ${d.depth[0]}` : `홈 깊이 ${d.depth[1]} (폭 10)`;
  return `<figure class="dsketch${big ? ' big' : ''}">${partSvg(d, { marks: true, pad: Math.max(4, Math.min(d.W, d.H) / 8), title: d.title })}
    <figcaption>소재 ${d.W}×${d.H}×${d.t} · ${depthTxt}</figcaption></figure>`;
}

// 첫 화면용 문제 격자 (종류 4 × 단계 3)
export function drillsGrid(store, { compact = false } = {}) {
  return `<div class="drills${compact ? ' compact' : ''}">${KIND_ORDER.map((k, i) => {
    const info = KINDS[k];
    const list = drillsOf(k);
    const done = list.filter((d) => (store.get(`best:${d.key}`, null) || {}).pass).length;
    return `<div class="dk${i === 0 ? ' dark' : ''}">
      <div class="dk-h"><span class="dk-code">${info.code}</span><span class="dk-done">${done} / ${list.length}</span></div>
      <h3>${info.name}</h3>
      ${compact ? '' : `<p>${info.desc}</p>`}
      <div class="dk-lv">${list.map((d) => {
        const b = store.get(`best:${d.key}`, null);
        return `<a class="lv${b && b.pass ? ' ok' : ''}" href="${drillHref(d)}" title="${d.title}"><b>${d.level}</b><span>${LEVEL[d.level]}</span>${b && b.pass ? '<i aria-label="통과">✓</i>' : ''}</a>`;
      }).join('')}</div></div>`;
  }).join('')}</div>`;
}

export { nf };
