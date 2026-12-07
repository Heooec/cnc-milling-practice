// CNC 밀링(머시닝센터) 기계 조작 연습 — 화면 (#/op 단계 목록, #/op/<단계> 보기 + 따라 하기)
import { Machine, TOOL_INFO, MODES, MACH, PRE, WP, EXPECT, WK_ROWS, CARD_FILES, REF_T } from './model.js';
import { STEPS, GROUPS, stepById, keyId } from './steps.js';
import { Tracker, startSnap } from './flow.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const f3 = (um) => (um / 1000).toFixed(3);
const sg3 = (um) => (um > 0 ? '+' : um < 0 ? '−' : '') + (Math.abs(um) / 1000).toFixed(3);
const p2 = (n) => String(n).padStart(2, '0');
const p3 = (n) => String(n).padStart(3, '0');
const n4 = (v) => +(+v).toFixed(4);
const later = (ms) => new Promise((r) => setTimeout(r, ms));
const ABORT = { abort: true };
const MODE_EN = { EDIT: 'EDIT', MEM: 'AUTO', MDI: 'MDI', HND: 'HANDLE', JOG: 'JOG', REF: 'ZRN' };
const JOG_F = 2000, RAPID_F = 15000, F0 = 400;   // mm/min
const jogSpeed = (m) => (m.jrap ? (m.ovr ? RAPID_F * m.ovr / 100 : F0) : JOG_F) / 60;   // µm/ms

// ---------- 진행 기록: mct:op = { done: [완료한 단계 id] }
function loadProg(store) { const o = store.get('op', null) || {}; return { done: Array.isArray(o.done) ? o.done : [] }; }
const nextOf = (P) => STEPS.find((s) => !P.done.includes(s.id)) || STEPS[0];
let carry = null;   // [다음 단계] 로 넘어갈 때 지금 기계 상태를 그대로 이어 간다

/** 첫 화면에 넣는 카드 */
export function opsCard(store) {
  const P = loadProg(store);
  return `<a class="basic-card op-hcard" href="#/op">
    <span class="basic-tag">시험 전 기계 익히기</span>
    <span class="basic-main"><b>머시닝센터 기계 조작</b><small>하이트 프리세터로 Z · 공구 길이 보정(C 입력) · 터치 센서로 X·Y · 프로그램 불러오기를 모션으로 보고 직접 따라 하기 (${STEPS.length}단계)</small></span>
    <span class="basic-codes"><i>G54</i><i>C 입력</i><i>측정</i></span>
    <span class="basic-foot"><span class="basic-prog">완료 <b>${P.done.length}</b> / ${STEPS.length}</span><span class="btn primary">조작 연습 →</span></span>
  </a>`;
}

/** #/op, #/op/<id> */
export function pageOps(app, store, id, deco = {}) {
  const st = id ? stepById(id) : null;
  return st ? pageStep(app, store, st, !!deco.play) : pageIntro(app, store, deco);
}

// ======================================================================
// 단계 목록
function pageIntro(app, store, deco) {
  document.title = '머시닝센터 기계 조작 · 컴퓨터응용밀링기능사 실기 연습실';
  app.className = 'home';
  const P = loadProg(store), done = P.done, nx = nextOf(P);
  const card = (s) => `<a class="op-scard${done.includes(s.id) ? ' done' : ''}" href="#/op/${s.id}">
    <span class="op-sno">${s.label}</span>
    <span class="op-sbody"><b>${esc(s.title)}</b><small>${esc(s.manual)}</small></span>
    ${done.includes(s.id) ? '<span class="tag ok">완료</span>' : ''}</a>`;
  app.innerHTML = `
  <section class="hx basic op-hero">
    <div class="hx-in">
      <div class="hx-txt">
        <a class="hx-back" href="#/">← 첫 화면</a>
        <span class="rule"></span>
        <h1>머시닝센터<br>기계 조작</h1>
        <p class="hx-lead">시험장 기계 앞에서 당황하지 않도록 — <b>하이트 프리세터로 Z → 공구 길이 보정(C 입력) → 터치 센서로 X·Y → 프로그램 불러오기</b>를 매뉴얼(FANUC) 순서대로 <b>모션으로 먼저 보고</b>, 조작반·MDI 키·핸들로 <b>직접 따라 해</b> 봅니다.</p>
        <div class="hx-cta"><a class="btn primary lg" href="#/op/${nx.id}">${done.length >= STEPS.length ? '1단계부터 다시 하기 →' : done.length ? `${nx.label}단계 이어서 하기 →` : '1단계부터 시작 →'}</a></div>
        <p class="hx-prog">진행: 완료 <b>${done.length}</b> / ${STEPS.length} 단계</p>
      </div>
      <ol class="hx-how">
        <li><b>▶ 모션 보기</b><span>손가락이 누르는 버튼, 돌리는 핸들, 움직이는 공구를 차례로 봅니다.</span></li>
        <li><b>✋ 따라 하기</b><span>조작반·MDI 키·핸들·조그 버튼을 직접 눌러 목표를 하나씩 채웁니다.</span></li>
        <li><b>💡 힌트</b><span>틀리거나 막히면 눌러야 할 곳이 반짝입니다.</span></li>
        <li><b>✔ 완료</b><span>14번까지 마치면 G54 와 공구 길이 보정(H) 표가 완성됩니다.</span></li>
      </ol>
    </div>
    ${deco.leaves || ''}
  </section>
  ${deco.wave || ''}
  <div class="wrap">
    <section class="sec">
      <div class="sec-h"><span class="rule"></span><h2>공구 번호 (이 연습의 매뉴얼 기준)</h2><p class="muted">공작물 좌표계·공구 길이 보정 매뉴얼(FANUC 조작법)의 번호를 따릅니다. 도면 프로그램(T01 센터드릴 …)과 번호가 다르니 주의!</p></div>
      <div class="op-tools">${Object.entries(TOOL_INFO).map(([t, T]) => `<span><b>T${p2(t)}</b>${esc(T.name)}${+t === REF_T ? ' <em>Z 기준</em>' : ''}</span>`).join('')}</div>
    </section>
    <section class="sec">
      <div class="sec-h"><span class="rule"></span><h2>안전 수칙 먼저!</h2><p class="muted">시뮬레이션에서도 같은 규칙을 지켜야 다음으로 넘어갈 수 있어요.</p></div>
      <ul class="op-safe">
        <li><b>비상 정지</b> 버튼 위치를 먼저 확인합니다. 이상하면 바로 누릅니다.</li>
        <li>공구 세팅(프리세터·터치 센서) 중에는 <b>주축을 돌리지 않습니다</b>. 터치 센서는 절대 회전 금지.</li>
        <li><b>급속(RAPID)</b>은 공작물·프리세터에서 멀리 있을 때만. 처음에는 급속 오버라이드를 낮게(25 %).</li>
        <li>프리세터·공작물에 가까워지면 조그를 멈추고 <b>핸들 ×100 → ×10 → ×1</b> 로 천천히.</li>
        <li>터치 센서는 <b>LED 가 켜지는 순간</b> 멈춥니다. 더 밀면 센서가 휘거나 부러집니다.</li>
        <li>터치 센서(T6)로 바꾸기 전에 <b>Z(+) 로 올리고 프리세터를 치웁니다</b>.</li>
      </ul>
    </section>
    ${[1, 2, 3, 4].map((g) => `<section class="sec">
      <div class="sec-h"><span class="rule"></span><h2>${GROUPS[g]}</h2></div>
      <div class="op-sgrid">${STEPS.filter((s) => s.grp === g).map(card).join('')}</div>
    </section>`).join('')}
  </div>`;
  return null;
}

// ======================================================================
// 장면: 세계 좌표 (mm). 정면 = (x, −z), 위에서 = (x, −y)
const NS = 'vector-effect="non-scaling-stroke"';
const V = (a, b) => `${n4(a)},${n4(-b)}`;
const box = (a0, b0, a1, b1, cls, extra = '') => `<rect class="${cls}" x="${n4(Math.min(a0, a1))}" y="${n4(-Math.max(b0, b1))}" width="${n4(Math.abs(a1 - a0))}" height="${n4(Math.abs(b1 - b0))}" ${NS}${extra ? ' ' + extra : ''}/>`;
const poly = (pts, cls) => `<polygon class="${cls}" points="${pts.map(([a, b]) => V(a, b)).join(' ')}" ${NS}/>`;
const circ = (a, b, r, cls) => `<circle class="${cls}" cx="${n4(a)}" cy="${n4(-b)}" r="${n4(r)}" ${NS}/>`;
const line = (a0, b0, a1, b1, cls) => `<path class="${cls}" d="M${V(a0, b0)}L${V(a1, b1)}" ${NS}/>`;
const txt = (a, b, s, cls) => `<text class="${cls}" x="${n4(a)}" y="${n4(-b)}">${s}</text>`;
const plungerMM = (m) => { const p = m.probe().plunger; return (p == null ? PRE.free : p) / 1000; };

function toolFront(m, o) {
  const T = TOOL_INFO[m.tool];
  if (!T) return '';
  const tp = m.tip(), x = tp.x / 1000, z = tp.z / 1000, L = T.L / 1000;
  const R = (u0, h0, u1, h1, cls) => box(x + u0, z + h0, x + u1, z + h1, cls);
  const P = (pts, cls) => poly(pts.map(([u, h]) => [x + u, z + h]), cls);
  const fl = (u0, u1, h0, h1, n) => { let d = ''; for (let i = 0; i < n; i++) { const a = h0 + (h1 - h0) * i / n, b = a + (h1 - h0) / n * 1.4; d += `M${V(x + u0, a)}L${V(x + u1, Math.min(b, h1))}`; } return `<path class="op-flute" d="${d}" ${NS}/>`; };
  let s = '';
  if (!o.loupe) s += R(-48, L, 48, L + 160, 'op-spn') + txt(x - 9, z + L + 22, `T${p2(m.tool)}`, 'op-tl');
  s += R(-22, L - 45, 22, L - 8, 'op-hold') + R(-31.5, L - 8, 31.5, L, 'op-hold');
  if (T.kind === 'face') s += R(-16, 45, 16, L - 45, 'op-shank') + R(-39, 4, 39, 45, 'op-hold') + R(-40, 0, -30, 6, 'op-ins') + R(30, 0, 40, 6, 'op-ins');
  else if (T.kind === 'endmill') s += R(-5, 22, 5, L - 45, 'op-shank') + R(-5, 0, 5, 22, 'op-cut') + fl(-5, 5, 0, 22, 5);
  else if (T.kind === 'ref') s += R(-5, 0, 5, L - 45, 'op-shank') + R(-5, 0, 5, 1.2, 'op-cut');
  else if (T.kind === 'drill') s += R(-4, 40, 4, L - 45, 'op-shank') + P([[0, 0], [4, 2.4], [4, 40], [-4, 40], [-4, 2.4]], 'op-cut') + fl(-4, 4, 2.4, 40, 6);
  else if (T.kind === 'center') s += R(-5, 40, 5, L - 45, 'op-shank') + P([[0, 0], [1.5, 0.9], [1.5, 3], [5, 9.06], [5, 40], [-5, 40], [-5, 9.06], [-1.5, 3], [-1.5, 0.9]], 'op-cut');
  else if (T.kind === 'sensor') s += R(-10, 30, 10, L - 45, 'op-sbody') + R(-2, 6, 2, 30, 'op-stem') + circ(x, z + 3, 3, 'op-ball' + (o.led ? ' on' : '')) + circ(x, z + 38, 2.6, 'op-led' + (o.led ? ' on' : ''));
  return `<g class="op-tool">${s}</g>`;
}
function sceneFront(m, o) {
  const id = o.id, out = [];
  out.push(`<defs><linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--steel-1)"/><stop offset="1" stop-color="var(--steel-2)"/></linearGradient></defs>`);
  out.push(box(-200, -70, 260, -110, 'op-table'));
  out.push(box(0, -WP.t / 1000, WP.w / 1000, 0, 'op-wp', `fill="url(#${id}s)"`));
  out.push(box(-40, -70, 110, -10, 'op-jaw'));
  out.push(`<path class="op-hid" d="M${V(0, -10)}L${V(0, -20)}L${V(70, -20)}L${V(70, -10)}" ${NS}/>`);
  if (!o.loupe) out.push(txt(-36, -16, '바이스', 'op-lbl2'));
  if (m.preset) {
    const pl = plungerMM(m), v = m.dial();
    out.push(box(15, 0, 55, PRE.top / 1000, 'op-pre') + box(23, PRE.top / 1000, 47, pl, 'op-pad') + box(31, PRE.top / 1000 - 6, 39, PRE.top / 1000, 'op-pre'));
    if (!o.loupe) {
      const a = Math.max(-150, Math.min(150, (v == null ? 1000 : v) / 1000 * 150)) * Math.PI / 180;
      out.push(circ(35, 62, 12, 'op-pdial') + `<path class="op-pneedle" d="M${V(35, 62)}L${V(35 + 10 * Math.sin(a), 62 + 10 * Math.cos(a))}" ${NS}/>` + txt(29, 40, '100', 'op-lbl2'));
    }
  }
  // 상대 좌표 0 (지금 공구 기준) · G54 원점
  const T = TOOL_INFO[m.tool];
  if (!o.loupe && T) {
    const rx = (m.rel.x - MACH.x) / 1000, rz = (m.rel.z - MACH.z - T.L) / 1000;
    if (rx > -70 && rx < 150) out.push(line(rx, -60, rx, 420, 'op-ref') + txt(rx + 1, -56, '상대 X0', 'op-reft'));
    if (rz > -60 && rz < 420) out.push(line(-200, rz, 260, rz, 'op-ref') + txt(-68, rz + 1.5, '상대 Z0', 'op-reft'));
    const gx = (m.wk[1][0] - MACH.x) / 1000, gz = (m.wk[1][2] - MACH.z - TOOL_INFO[REF_T].L) / 1000;
    if (Math.abs(gx) < 120 && Math.abs(gz) < 120) out.push(`<g class="op-org">${circ(gx, gz, 2.2, '')}<path d="M${V(gx - 4, gz)}h8M${V(gx, gz - 4)}v-8" ${NS}/>${txt(gx + 3, gz + 3, 'G54 원점', '')}</g>`);
  }
  out.push(toolFront(m, o));
  if (o.cool && T) { const tp = m.tip(), x = tp.x / 1000, z = tp.z / 1000; out.push(`<g class="op-cool"><path class="op-noz" d="M${V(x + 60, z + 70)}L${V(x + 52, z + 58)}" ${NS}/><path class="op-jet" d="M${V(x + 52, z + 58)}Q${V(x + 28, z + 30)} ${V(x + 3, z + 2)}" ${NS}/></g>`); }
  return out.join('');
}
function sceneTop(m, o) {
  const id = o.id, out = [];
  out.push(`<defs><linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--steel-1)"/><stop offset="1" stop-color="var(--steel-2)"/></linearGradient></defs>`);
  out.push(box(-200, -60, 260, 140, 'op-table'));
  out.push(box(-40, -14, 110, 84, 'op-vbase') + box(-40, -14, 110, 0, 'op-jaw') + box(-40, 70, 110, 84, 'op-jaw'));
  out.push(box(0, 0, WP.w / 1000, WP.d / 1000, 'op-wp', `fill="url(#${id}s)"`));
  if (!o.loupe) out.push(txt(-6, -30, '▼ 앞 (작업자 쪽)', 'op-lbl2'));
  if (m.preset) out.push(circ(35, 35, 20, 'op-pre') + circ(35, 35, 12, 'op-pad') + box(31, 15, 39, 9, 'op-pre'));
  const T = TOOL_INFO[m.tool];
  if (!o.loupe && T) {
    const rx = (m.rel.x - MACH.x) / 1000, ry = (m.rel.y - MACH.y) / 1000;
    if (rx > -70 && rx < 150) out.push(line(rx, -60, rx, 140, 'op-ref') + txt(rx + 1, 104, '상대 X0', 'op-reft'));
    if (ry > -50 && ry < 120) out.push(line(-200, ry, 260, ry, 'op-ref') + txt(-68, ry + 1.5, '상대 Y0', 'op-reft'));
    const gx = (m.wk[1][0] - MACH.x) / 1000, gy = (m.wk[1][1] - MACH.y) / 1000;
    if (Math.abs(gx) < 120 && Math.abs(gy) < 120) out.push(`<g class="op-org">${circ(gx, gy, 2.2, '')}<path d="M${V(gx - 4, gy)}h8M${V(gx, gy - 4)}v-8" ${NS}/>${txt(gx + 3, gy - 6, 'G54 원점', '')}</g>`);
  }
  if (T) {
    const tp = m.tip(), x = tp.x / 1000, y = tp.y / 1000;
    let s = `<circle class="op-hring" cx="${n4(x)}" cy="${n4(-y)}" r="31.5" ${NS}/>`;
    if (T.kind === 'face') { s += circ(x, y, 40, 'op-tcir') + circ(x, y, 30, 'op-tin'); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; s += box(x + 35 * Math.cos(a) - 3, y + 35 * Math.sin(a) - 3, x + 35 * Math.cos(a) + 3, y + 35 * Math.sin(a) + 3, 'op-ins'); } }
    else if (T.kind === 'sensor') s += circ(x, y, 10, 'op-sbody') + circ(x, y, 3, 'op-ball' + (o.led ? ' on' : ''));
    else s += circ(x, y, T.R, 'op-tcir');
    s += `<path class="op-tcx" d="M${V(x - 6, y)}h12M${V(x, y - 6)}v-12" ${NS}/>`;
    out.push(`<g class="op-tool">${s}</g>`);
  }
  return out.join('');
}

// ======================================================================
// 조작반 HTML — 실제 머시닝센터 조작반 모양 (위: NC 화면 + MDI 키, 아래: 기계 조작반)
const IC = {
  edit: '<path d="M2.5 10.5l1-3.3 5.8-5.8 2.3 2.3-5.8 5.8z M8.2 2.5l2.3 2.3"/>',
  auto: '<path d="M1.5 2.5h6v7h-6z M6 6h6.5 M10.5 4l2 2-2 2"/>',
  mdi: '<path d="M3 1.5h5.5L11 4v6.5H3z M5 6h4 M5 8.3h2.5"/>',
  remote: '<path d="M1.5 2.5h11V9h-11z M5 11h4 M7 9v2"/>',
  wheel: '<circle cx="7" cy="6" r="4.6"/><circle cx="7" cy="6" r="1.3"/><path d="M7 1.4v2"/>',
  jog: '<path d="M1 8.5l3-4 3 4 3-4 3 4"/>',
  ref: '<circle cx="7" cy="6" r="3.6"/><path d="M7 .8v10.4 M1.8 6h10.4"/>',
  left: '<path d="M12.5 6h-11 M4.5 3l-3 3 3 3"/>',
  right: '<path d="M1.5 6h11 M9.5 3l3 3-3 3"/>',
  up: '<path d="M7 11V1.5 M4 4.5l3-3 3 3"/>',
  down: '<path d="M7 1v9.5 M4 7.5l3 3 3-3"/>',
  drop: '<path d="M7 1.3S3.6 5.6 3.6 7.7a3.4 3.4 0 0 0 6.8 0C10.4 5.6 7 1.3 7 1.3z"/>',
  door: '<path d="M2 1.5h10v9H2z M7 1.5v9"/>',
  mag: '<circle cx="7" cy="6" r="4.6"/><circle cx="7" cy="1.9" r="1"/><circle cx="10.6" cy="7.8" r="1"/><circle cx="3.4" cy="7.8" r="1"/>',
  tool: '<path d="M5 1h4v3l-1 1v6H6V5L5 4z"/>',
  cw: '<path d="M10.8 3.6A4.4 4.4 0 1 0 11.4 7.4 M11 .9v2.8H8.2"/>',
  ccw: '<path d="M3.2 3.6A4.4 4.4 0 1 1 2.6 7.4 M3 .9v2.8h2.8"/>',
  stop: '<circle cx="7" cy="6" r="4.6"/><path d="M4.6 6h4.8"/>',
  rapid: '<path d="M1 7.5c1.6-4 3.2-4 4.4 0s2.8 4 4.4 0 2.4-3 3.2-1.5"/>',
  light: '<path d="M4.5 7.5a3.5 3.5 0 1 1 5 0L9 9.5H5z M5.5 11h3"/>',
};
const ic = (k) => (k ? `<svg viewBox="0 0 14 12" aria-hidden="true">${IC[k]}</svg>` : '');
const plain = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const PB = (op, en, ko, i = '', c = '') => `<button type="button" class="op-pb${c ? ' ' + c : ''}${i ? '' : ' noi'}" data-op="${op}" aria-label="${plain(en)}${ko ? ' ' + plain(ko) : ''}"><i class="led"></i>${ic(i)}<b>${en}</b>${ko ? `<small>${ko}</small>` : ''}</button>`;
const GRP = (t, ko, n, body, c = '') => `<div class="op-grp${c ? ' ' + c : ''}" style="--n:${n}"><span class="op-gt">${t}${ko ? ` <em>${ko}</em>` : ''}</span><div class="op-btns">${body}</div></div>`;

// MDI 키: [조작 id, 글자, SHIFT 글자, 줄, 칸, 종류, 줄 수]
const KP_TOP = [
  ['key:RESET', 'RESET', '', 1, 1, 'f'], ['key:O', 'O', '(', 1, 2], ['key:N', 'N', ')', 1, 3], ['key:G', 'G', 'E', 1, 4], ['key:P', 'P', 'C', 1, 5],
  ['key:7', '7', '', 1, 7, 'n'], ['key:8', '8', '', 1, 8, 'n'], ['key:9', '9', '', 1, 9, 'n'], ['info:ALTER', 'CALC<br>ALTER', '', 1, 11, 'f'],
  ['info:HELP', 'HELP', '', 2, 1, 'f', 2], ['key:X', 'X', 'U', 2, 2], ['key:Y', 'Y', 'V', 2, 3], ['key:Z', 'Z', 'W', 2, 4], ['key:Q', 'Q', '?', 2, 5],
  ['key:4', '4', '', 2, 7, 'n'], ['key:5', '5', '', 2, 8, 'n'], ['key:6', '6', '', 2, 9, 'n'], ['key:INSERT', 'INSERT', '', 2, 11, 'f ins'],
  ['key:I', 'I', ',', 3, 2], ['key:J', 'J', 'A', 3, 3], ['key:K', 'K', '^', 3, 4], ['key:R', 'R', '%', 3, 5],
  ['key:1', '1', '', 3, 7, 'n'], ['key:2', '2', '', 3, 8, 'n'], ['key:3', '3', '', 3, 9, 'n'], ['info:DELETE', 'DELETE', '', 3, 11, 'f'],
  ['info:ABC', 'ABC<br>abc', '', 4, 1, 'f'], ['key:M', 'M', '#', 4, 2], ['key:S', 'S', '=', 4, 3], ['key:T', 'T', '*', 4, 4], ['key:L', 'L', '+', 4, 5],
  ['key:-', '−', '', 4, 7, 'n'], ['key:0', '0', '', 4, 8, 'n'], ['key:.', '·', '', 4, 9, 'n'], ['key:INPUT', 'INPUT', '', 4, 11, 'f inp', 2],
  ['key:SHIFT', 'SHIFT', '', 5, 1, 'f sh'], ['key:F', 'F', '[', 5, 2], ['key:D', 'D', ']', 5, 3], ['key:H', 'H', '&', 5, 4], ['key:B', 'B', 'SP', 5, 5],
  ['key:/', '/', '', 5, 7, 'n'], ['key:EOB', 'EOB', '', 5, 8, 'f'], ['key:CAN', 'CAN', '', 5, 9, 'f'],
];
const KP_BOT = [
  ['info:AUXK', 'CTRL', '1', 1], ['info:AUXK', 'AUX', '1', 2], ['info:PAGE', 'PAGE<br>▲', '1', 3],
  ['info:AUXK', 'ALT', '2', 1], ['info:AUXK', 'TAB', '2', 2], ['info:PAGE', 'PAGE<br>▼', '2', 3],
  ['key:LEFT', '◀', '1 / span 2', 5, 'ar mid'], ['key:UP', '▲', '1', 6, 'ar'], ['key:DOWN', '▼', '2', 6, 'ar'], ['key:RIGHT', '▶', '1 / span 2', 7, 'ar mid'],
  ['key:POS', 'POS', '1', 9], ['key:PROG', 'PROG', '1', 10], ['key:OFS', 'OFS<br>SET', '1', 11], ['info:CUSTOM', 'CUS-<br>TOM1', '1', 12],
  ['info:SYSTEM', 'SYS-<br>TEM', '2', 9], ['info:MESSAGE', 'MES-<br>SAGE', '2', 10], ['info:GRAPH', 'GRAPH', '2', 11], ['info:CUSTOM', 'CUS-<br>TOM2', '2', 12],
];
const SHIFTED = {};
for (const [op, , sh] of KP_TOP) if (sh) SHIFTED['key:' + (sh === 'SP' ? ' ' : sh)] = op;
const keyTop = ([op, l, sh, r, c, cls = '', rs = 1]) => `<button type="button" class="op-k${cls ? ' ' + cls : ''}" data-op="${op}"${sh ? ` data-sh="${sh}"` : ''} style="grid-row:${r} / span ${rs};grid-column:${c}" aria-label="${plain(l)}${sh ? ' (SHIFT ' + sh + ')' : ''}">${sh ? `<s>${sh}</s>` : ''}<b>${l}</b></button>`;
const keyBot = ([op, l, r, c, cls = '']) => `<button type="button" class="op-k f${cls ? ' ' + cls : ''}" data-op="${op}" style="grid-row:${r};grid-column:${c}" aria-label="${plain(l).replace('▲', '위').replace('▼', '아래').replace('◀', '왼쪽').replace('▶', '오른쪽')}"><b>${l}</b></button>`;

function dialSvg() {
  let t = '', nums = '';
  for (let i = 0; i < 100; i++) {
    const a = i * 3.6 * Math.PI / 180, r1 = i % 10 ? (i % 5 ? 43.5 : 42) : 40, r2 = 46.5;
    t += `M${n4(r1 * Math.sin(a))},${n4(-r1 * Math.cos(a))}L${n4(r2 * Math.sin(a))},${n4(-r2 * Math.cos(a))}`;
  }
  for (let i = 0; i < 10; i++) nums += `<text transform="rotate(${i * 36}) translate(0,-33)">${i * 10}</text>`;
  return `<svg viewBox="-50 -50 100 100" aria-hidden="true">
    <defs><radialGradient id="opkn" cx=".4" cy=".34" r=".75"><stop offset="0" stop-color="#55595f"/><stop offset=".55" stop-color="#1c1d20"/><stop offset="1" stop-color="#0a0a0b"/></radialGradient></defs>
    <circle r="49.5" fill="#101113"/><circle r="48" fill="#1e2024" stroke="#50545a" stroke-width="1"/>
    <path d="${t}" stroke="#eef1f4" stroke-width=".9"/>
    <g class="op-dnum">${nums}</g>
    <circle r="25.5" fill="url(#opkn)" stroke="#000" stroke-width="1.2"/>
    <circle cy="-14" r="6.6" fill="#060607" stroke="#3d4046" stroke-width="1"/><circle cx="-1.6" cy="-15.6" r="2.3" fill="#2e3136"/>
  </svg>`;
}

function cncHtml() {
  const skp = Array.from({ length: 10 }, (_, i) => `<button type="button" class="op-skp" data-op="info:SKE" aria-label="소프트 키 ${i + 1}"></button>`);
  const B = PB;
  return `<section class="op-cnc" aria-label="머시닝센터 조작반">
  <div class="op-upper">
    <div class="op-scr">
      <div class="op-brand"><b>CNC MACHINING CENTER</b><span>NC 화면 · MDI 키</span></div>
      <div class="op-lcd" aria-live="off"></div>
      <div class="op-skrow"><button type="button" class="op-ska" data-op="soft:BACK" aria-label="소프트 키 앞 메뉴로 돌아가기">◀</button>${skp.slice(0, 5).join('')}<i></i>${skp.slice(5).join('')}<button type="button" class="op-ska" data-op="info:SKM" aria-label="소프트 키 다음 메뉴">▶</button></div>
    </div>
    <div class="op-kp" role="group" aria-label="MDI 키">
      <div class="op-kp1">${KP_TOP.map(keyTop).join('')}</div>
      <div class="op-kp2">${KP_BOT.map(keyBot).join('')}</div>
    </div>
  </div>
  <div class="op-lower">
    <div class="op-colA">
      <div class="op-es"><span class="op-lbl">EMERGENCY STOP<em>비상 정지</em></span>
        <button type="button" class="op-estop" data-op="estop" aria-label="비상 정지"><i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.6 7.4A7.4 7.4 0 1 1 8.4 4.9"/><path d="M18 3v4.6h-4.6"/></svg></i></button></div>
      <div class="op-mpg"><span class="op-lbl">HANDLE<em>핸들</em></span>
        <div class="op-whl">
          <button type="button" class="op-jog" data-jog="-1" aria-label="핸들 − 방향으로 한 칸">−</button>
          <div class="op-wheel" data-op="hnd:wheel" tabindex="0" role="slider" aria-label="핸들 — 시계 방향으로 돌리면 +, 반대로 돌리면 − (화살표 키로도 돌아감)"><div class="op-dial">${dialSvg()}</div></div>
          <button type="button" class="op-jog" data-jog="1" aria-label="핸들 + 방향으로 한 칸">+</button>
        </div>
      </div>
      <div class="op-cs">
        <div><span class="op-lbl">CYCLE<br>START<em>자동 시작</em></span><button type="button" class="op-cyc" data-op="cycle" aria-label="사이클 스타트"><i class="op-lamp"></i></button></div>
        <div><span class="op-lbl">FEED<br>HOLD<em>이송 정지</em></span><button type="button" class="op-fh" data-op="ui:hold" aria-label="피드 홀드"><i class="op-lamp"></i></button></div>
      </div>
    </div>
    <div class="op-colB">
      ${GRP('MODE SELECT', '모드 선택', 7, B('mode:EDIT', 'EDIT', '편집', 'edit') + B('mode:MEM', 'AUTO', '자동 운전', 'auto') + B('mode:MDI', 'MDI', '수동 입력', 'mdi') + B('info:DNC', 'DNC', '원격', 'remote') + '<i></i>' + B('mode:HND', 'HANDLE', '핸들', 'wheel') + B('mode:JOG', 'JOG', '조그', 'jog') + B('mode:REF', 'ZRN', '원점 복귀', 'ref'), 'mode')}
      <div class="op-row">
        ${GRP('HANDLE AXIS', '핸들 축', 4, B('hnd:axis:X', 'X', '좌우', 'wheel') + B('hnd:axis:Y', 'Y', '앞뒤', 'wheel') + B('hnd:axis:Z', 'Z', '위아래', 'wheel') + B('info:AX4', '4', '4 축', 'wheel'))}
        ${GRP('ATC', '공구 매거진', 2, B('info:MAG', 'MAG<br>CW', '매거진', 'mag') + B('info:MAG', 'MAG<br>CCW', '매거진', 'mag'))}
      </div>
      <div class="op-row">
        ${GRP('MULTIPLY', '배율', 4, B('hnd:mult:1', 'X1', '0.001', 'wheel') + B('hnd:mult:10', 'X10', '0.01', 'wheel') + B('hnd:mult:100', 'X100', '0.1', 'wheel') + B('info:CHIP', 'CHIP<br>CONV', '칩 배출'))}
        ${GRP('SPINDLE TOOL', '주축 공구', 2, B('info:ATC', 'TOOL', '<span class="op-tno">T01</span>', 'tool', 'tur') + B('info:UNCL', 'TOOL<br>UNCLAMP', '공구 풀기'))}
      </div>
      <div class="op-row2">
        <div class="op-r2l">
          <div class="op-row">${GRP('COOLANT', '절삭유', 3, B('ui:cool:AUTO', 'AUTO', '자동', 'drop') + B('ui:cool:ON', 'ON', '켜기', 'drop') + B('ui:cool:OFF', 'OFF', '끄기', 'drop'))}</div>
          <div class="op-row">${GRP('DOOR', '', 2, B('info:DOOR', 'OPEN', '문 열기', 'door') + B('info:DOOR', 'CLOSE', '문 닫기', 'door'))}${GRP('LIGHT', '', 1, B('info:LIGHT', 'WORK<br>LIGHT', '조명', 'light'))}</div>
        </div>
        ${GRP('SPINDLE', '주축', 3, B('info:ORIENT', 'ORIENT', '정위치', '', 'blue') + '<i></i>' + B('info:SPJOG', 'SPDL<br>JOG', '촌동', '', 'blue') + B('sp:CW', 'CW', '정회전', 'cw') + B('sp:STOP', 'STOP', '정지', 'stop', 'red') + B('sp:CCW', 'CCW', '역회전', 'ccw'), 'spin')}
      </div>
    </div>
    <div class="op-colC">
      ${GRP('FUNCTION', '기능', 4, B('info:SBK', 'SINGLE<br>BLOCK', '한 줄씩') + B('info:OPT', 'OPT.<br>STOP', '선택 정지') + B('info:BDT', 'BLOCK<br>DELETE', '블록 스킵') + B('info:MLK', 'MC<br>LOCK', '기계 잠금') + B('info:DRN', 'DRY<br>RUN', '드라이 런') + B('info:ZNG', 'Z AXIS<br>NEGLECT', 'Z 무시') + B('info:PRS', 'PROG.<br>RESTART', '재개') + B('info:ALM', 'ALARM<br>RESET', '알람 해제', '', 'yel'))}
      ${GRP('RAPID OVERRIDE', '급속 속도', 4, B('ovr:0', 'F0', '최저', 'rapid') + B('ovr:25', '25', '%', 'rapid') + B('ovr:50', '50', '%', 'rapid') + B('ovr:100', '100', '%', 'rapid'))}
      ${GRP('JOG FEED', '조그 — 누르고 있기', 3, B('info:JOG4', '+4', '') + B('jog:Y:+', '+Y', '안쪽', 'up', 'blue') + B('jog:Z:+', '+Z', '위', 'up', 'blue') + B('jog:X:-', '−X', '왼쪽', 'left', 'blue') + B('jogrt', 'RAPID', '급속', 'rapid') + B('jog:X:+', '+X', '오른쪽', 'right', 'blue') + B('jog:Z:-', '−Z', '아래', 'down', 'blue') + B('jog:Y:-', '−Y', '앞쪽', 'down', 'blue') + B('info:JOG4', '−4', ''), 'jog')}
    </div>
  </div>
</section>`;
}

// 연습에 쓰지 않는 버튼·키: 누르면 실제 기계에서 하는 일을 알려 준다
const INFO = {
  DNC: 'DNC (원격 운전): 컴퓨터에서 프로그램을 보내면서 가공할 때 씁니다. 이 연습에서는 메모리 카드에서 불러와요.',
  AX4: '4 축: 회전 테이블 같은 추가 축을 핸들로 움직일 때 고릅니다. 이 기계에는 없어요 (X·Y·Z 3 축).',
  JOG4: '±4: 4 축(회전 테이블) 조그 버튼입니다. 이 기계에는 없어요.',
  MAG: 'MAG CW / CCW: 공구 매거진을 돌려 공구를 넣고 뺄 포트를 앞으로 가져옵니다. 공구 교환은 MDI 에서 "T□ M6" 으로 합니다.',
  ATC: '지금 주축에 물린 공구 번호입니다. 공구 교환은 MDI 에서 "T5 M6;" 처럼 써서 INSERT → CYCLE START.',
  UNCL: 'TOOL UNCLAMP: 주축에서 공구 홀더를 손으로 빼거나 끼울 때 누릅니다 (공구를 꼭 잡고!). 이 연습에서는 쓰지 않아요.',
  CHIP: 'CHIP CONV (칩 컨베이어): 기계 안에 쌓인 칩을 밖으로 실어 냅니다.',
  DOOR: 'DOOR: 기계 문을 열고 닫습니다. 자동 운전은 문이 닫혀 있어야 돌아갑니다. 프리세터·센서 작업은 문을 열고 핸들로 합니다.',
  LIGHT: 'WORK LIGHT: 기계 안 조명을 켜고 끕니다.',
  ORIENT: 'ORIENT (주축 정위치): 주축을 정해진 각도에 멈춥니다. 공구 교환(M6) 때 기계가 자동으로 합니다.',
  SPJOG: 'SPDL JOG: 누르는 동안만 주축을 천천히 돌립니다. 공구 세팅할 때는 쓰지 않아요.',
  SBK: 'SINGLE BLOCK (싱글 블록): 자동 운전에서 프로그램을 한 줄씩 실행합니다. 처음 돌리는 프로그램을 확인할 때 켜요.',
  OPT: 'OPT. STOP (옵셔널 스톱): 켜 두면 프로그램의 M01 에서 멈춥니다.',
  BDT: 'BLOCK DELETE (블록 스킵): 켜 두면 앞에 "/" 가 붙은 줄을 건너뜁니다.',
  MLK: 'MC LOCK (머신 록): 축은 움직이지 않고 화면 좌표만 바뀝니다. 프로그램 확인용.',
  DRN: 'DRY RUN (드라이 런): 프로그램의 F 대신 조그 속도로 움직입니다. 공작물 없이 경로를 확인할 때 씁니다.',
  ZNG: 'Z AXIS NEGLECT: Z 축은 움직이지 않고 X·Y 만 움직여 경로를 확인합니다.',
  PRS: 'PROG. RESTART (프로그램 재개): 멈춘 곳부터 프로그램을 다시 시작할 때 씁니다.',
  ALM: 'ALARM RESET: 기계 쪽 알람(유압·윤활 등)을 지웁니다. NC 알람과 비상 정지 알람은 MDI 키의 RESET 으로 지워요.',
  JOGRT: '조그(JOG) 모드에서 RAPID 를 켜고 축 버튼을 누르고 있으면 급속으로 움직입니다 (실제 기계는 RAPID 와 축 버튼을 함께 누르고 있어요). 프리세터·공작물 가까이에서는 끄세요.',
  JOGNEED: '조그 버튼은 JOG(조그) 모드에서, 누르고 있는 동안 움직입니다. 먼저 [JOG] 모드를 누르세요.',
  HOLD: 'FEED HOLD (이송 정지): 자동 운전 중 이송을 잠깐 멈춥니다. 다시 CYCLE START 를 누르면 이어서 움직여요.',
  COOL_AUTO: 'COOLANT AUTO: 프로그램의 M08(켜기)·M09(끄기)로 절삭유를 켜고 끕니다.',
  COOL_ON: '절삭유를 켰습니다. 가공할 때 공구와 공작물을 식히고 칩을 씻어 냅니다. 공구 세팅할 때는 끄고 해요.',
  COOL_OFF: '절삭유를 껐습니다.',
  RAPID: 'RAPID OVERRIDE (급속 속도): G00 급속과 조그 RAPID 를 F0(아주 느리게)·25·50·100 % 로 바꿉니다. 새 프로그램은 25 % 로 낮춰 확인하세요.',
  HELP: 'HELP: 알람 내용과 조작 방법 도움말 화면을 엽니다.',
  ALTER: 'CALC / ALTER: 편집(EDIT) 모드에서 커서 위치의 단어를 입력한 내용으로 바꿉니다.',
  DELETE: 'DELETE: 편집(EDIT) 모드에서 커서 위치의 단어(또는 프로그램)를 지웁니다.',
  ABC: 'ABC / abc: 영문 대문자·소문자 입력을 바꿉니다 (프로그램 주석 쓸 때).',
  AUXK: 'CTRL · ALT · AUX · TAB: 다른 키와 함께 눌러 쓰는 보조 키입니다. 이 연습에서는 쓰지 않아요.',
  PAGE: 'PAGE: 화면의 앞·다음 페이지로 넘깁니다. 이 연습의 화면은 한 페이지라 넘길 것이 없어요.',
  CUSTOM: 'CUSTOM: 기계 회사가 만든 전용 화면입니다.',
  SYSTEM: 'SYSTEM: 파라미터·진단 화면입니다. 함부로 바꾸면 기계가 잘못 움직일 수 있어요.',
  MESSAGE: 'MESSAGE: 알람·경고 메시지 목록 화면입니다.',
  GRAPH: 'GRAPH: 공구 경로를 그림으로 보여 주는 화면입니다.',
  SKM: '▶: 소프트 키 다음 메뉴로 넘깁니다. 이 연습에서 쓰는 소프트 키는 모두 첫 페이지에 있어요. (◀ 는 앞 메뉴로 돌아가기)',
  SKE: '이 화면에서는 이 소프트 키에 기능이 없어요. 화면 아래 글자가 있는 키를 누르세요.',
  HNDL: '[핸들]: 핸들로 움직인 양을 보여 주는 화면입니다. 이 연습에서는 [상대] 화면을 봐요.',
  OPRT: '[(조작)]: 이 화면의 조작용 소프트 키로 바꿉니다. 이 연습에서는 필요한 키를 처음부터 보여 줘요.',
  PRESET: '[프리셋]: 상대 좌표를 원하는 값으로 맞춥니다. 매뉴얼대로 [오리진] 으로 0 을 만드세요.',
  SETTING: '[셋팅]: 파라미터 쓰기 허가 같은 설정 화면입니다. 이 연습에서는 쓰지 않아요.',
  OSET: '[O 설정]: 불러올 때 프로그램 번호를 바꿉니다. 이 연습에서는 파일 이름의 번호 그대로 불러와요.',
  USB: '[USB 메모리]: USB 메모리에서 불러올 때 고릅니다. 매뉴얼대로 [메모리카드] 를 고르세요.',
  FOUT: '[파일 출력]: CNC 메모리의 프로그램을 메모리 카드로 내보냅니다.',
};

function lcdHtml(m, u) {
  const big = (k, v) => `<div class="op-lb"><span>${k}</span><b>${v}</b></div>`;
  const xyz = (f) => ['X', 'Y', 'Z'].map((a, i) => `<p>${a} <b>${f3(f(i))}</b></p>`).join('');
  let scr = 'POS', title = '', sub = '', b = '';
  if (m.screen === 'POS') {
    if (m.posTab === 'ABS') { title = '현재 위치 (절대 좌표)'; sub = 'G54'; b = ['X', 'Y', 'Z'].map((a, i) => big(a, f3(m.absOf(i)))).join(''); }
    else if (m.posTab === 'REL') { title = '현재 위치 (상대 좌표)'; sub = 'RELATIVE'; b = ['X', 'Y', 'Z'].map((a, i) => big(a + (m.pend && m.pend.axis === a ? '<em>◀</em>' : ''), f3(m.relOf(i)))).join(''); }
    else {
      title = '현재 위치 (종합)'; sub = 'ALL';
      b = `<div class="op-lall">
        <div><i>(상대 좌표)</i>${xyz((i) => m.relOf(i))}</div>
        <div><i>(절대 좌표)</i>${xyz((i) => m.absOf(i))}</div>
        <div><i>(기계 좌표)</i>${xyz((i) => m.pos()[i])}</div>
        <div><i>(잔여 이동량)</i>${xyz(() => 0)}</div></div>`;
    }
    if (m.pend) b += `<p class="op-lask">상대 ${m.pend.axis} 를 0 으로 합니까? → [실행]</p>`;
  } else if (m.screen === 'PROG') {
    scr = 'PROG';
    const P = m.prog;
    if (P.view === 'DIR') {
      const card = P.dev === 'CARD';
      title = card ? '프로그램 일람 — 메모리 카드' : '프로그램 일람 — CNC 메모리'; sub = card ? 'MEM CARD' : 'CNC_MEM';
      const rows = card ? CARD_FILES.map((f, i) => `<tr class="${i === P.cur ? 'cur' : ''}"><td>${f.name}</td><td>${f.note}</td><td>${(2100 + i * 380).toLocaleString()}</td></tr>`).join('')
        : m.progs.map((o, i) => `<tr class="${i === P.cur ? 'cur' : ''}"><td>${o}</td><td>${o === m.cur ? '(선택 중)' : ''}</td><td></td></tr>`).join('');
      b = `<table class="op-lt"><tr><th>${card ? '파일 이름' : '번호'}</th><th>설명</th><th>${card ? '크기' : ''}</th></tr>${rows}</table>`;
      if (P.fin) b += `<p class="op-lask">파일 입력 — 파일명: <b>${P.fget || '______'}</b>${P.fin === 2 ? ' → [실행]' : ' ([F GET] 으로 가져오기)'}</p>`;
      else if (card) b += '<p class="op-lnote">커서(↑↓)로 고른 뒤 [파일 입력] → [F GET] → [실행]</p>';
    } else if (m.mode === 'MDI') { title = 'MDI 프로그램'; sub = 'O0000'; b = `<pre class="op-lp">O0000;\n${m.mdi.map(esc).join('\n')}${m.mdi.length ? '\n' : ''}%</pre>`; }
    else {
      title = '프로그램'; sub = m.cur;
      const body = m.cur === 'O0003' ? 'O0003 (3번 도면);\nG40 G49 G80;\nG91 G28 Z0.;\nG28 X0. Y0.;\nT01 M06 (센터드릴);\nG90 G54 G00 X..' : `${m.cur};\n(연습용 빈 프로그램)\nM30;`;
      b = `<pre class="op-lp">${esc(body)}</pre><p class="op-lnote">${m.mode === 'EDIT' ? '[일람] → [(조작)] → [장치 변경] 으로 메모리 카드를 엽니다.' : 'MDI 모드에서 이 화면에 지령을 쓰고 INSERT 합니다.'}</p>`;
    }
  } else if (m.ofsTab === 'WORK') {
    scr = 'OFS/SET'; title = '워크 좌표계 설정'; sub = 'WORK COORD';
    const grp = (row) => `<table class="op-lt op-wk"><tr><th colspan="2">${WK_ROWS[row]}</th></tr>${['X', 'Y', 'Z'].map((a, i) => `<tr class="${row * 3 + i === m.wkCur ? 'cur' : ''}"><th>${a}</th><td>${f3(m.wk[row][i])}</td></tr>`).join('')}</table>`;
    b = `<div class="op-wkg">${grp(0)}${grp(1)}${grp(2)}${grp(3)}</div>
      <p class="op-lrel">(기계) X ${f3(m.mx)}  Y ${f3(m.my)}  Z ${f3(m.mz)}<br>(상대) X ${f3(m.relOf(0))}  Y ${f3(m.relOf(1))}  Z ${f3(m.relOf(2))}</p>`;
  } else {
    scr = 'OFS/SET'; title = '공구 보정'; sub = 'OFFSET';
    let rows = '';
    for (let i = 1; i <= 8; i++) rows += `<tr class="${i === m.ofsCur ? 'cur' : ''}"><th>${p3(i)}</th>${m.H[i].map((v, c) => `<td class="${i === m.ofsCur && c === m.ofsCol ? 'cc' : ''}">${f3(v)}</td>`).join('')}</tr>`;
    b = `<table class="op-lt"><tr><th>번호</th><th>형상(H)</th><th>마모(H)</th><th>형상(D)</th><th>마모(D)</th></tr>${rows}</table><p class="op-lrel">상대 좌표  X ${f3(m.relOf(0))}  Y ${f3(m.relOf(1))}  Z ${f3(m.relOf(2))}</p>`;
  }
  const sp = m.sp.dir ? `S${m.sp.s} ${m.sp.dir > 0 ? 'CW' : 'CCW'}` : 'S0';
  const sks = m.softkeys(), cell = [];
  for (let i = 0; i < 10; i++) {
    const [id, l] = sks[i] || [null, ''];
    cell.push(id ? `<button type="button" class="op-skl${id === u.act ? ' on' : ''}" data-op="${id}" tabindex="-1">${esc(l)}</button>` : '<span class="op-skl none"></span>');
  }
  return `<div class="op-lt1"><span>${MODE_EN[m.mode]} 모드</span><b>${m.screen === 'PROG' && m.mode === 'MDI' ? 'O0000' : m.cur} N00000</b></div>
    <div class="op-lt2"><span>${scr}</span><b>${title}</b><span>${sub}</span></div>
    <div class="op-lbody">${b}</div>
    <div class="op-lbuf"><i>A&gt;</i>${esc(m.buf)}<i class="op-caret"></i>${u.shift ? '<em>SHIFT</em>' : ''}</div>
    <div class="op-lst"><span>${m.mode}</span><span>${m.alarm ? '<em>ALM</em>' : '****'}</span><span>***</span><span>${sp}</span><span>T${p2(m.tool)}</span><span class="op-clock">${clock()}</span></div>
    <div class="op-lsk"><span>◀</span>${cell.slice(0, 5).join('')}<span></span>${cell.slice(5).join('')}<span>+</span></div>`;
}
const clock = () => new Date().toTimeString().slice(0, 8);

// 프리세터 다이얼 (±1 mm 가 ±150°)
function gaugeSvg(v) {
  let t = '';
  for (let i = -20; i <= 20; i++) {
    const a = i * 7.5 * Math.PI / 180, r1 = i % 10 ? (i % 5 ? 36 : 33) : 30;
    t += `M${n4(r1 * Math.sin(a))},${n4(-r1 * Math.cos(a))}L${n4(40 * Math.sin(a))},${n4(-40 * Math.cos(a))}`;
  }
  const a = Math.max(-158, Math.min(158, (v == null ? 1060 : v) / 1000 * 150));
  return `<svg viewBox="-46 -46 92 92" aria-hidden="true"><circle r="45" class="op-gface"/><path d="${t}" class="op-gtick"/>
    <text y="-20" class="op-gnum">0</text><text x="24" y="15" class="op-gnum">+1</text><text x="-24" y="15" class="op-gnum">−1</text>
    <g transform="rotate(${n4(a)})"><path d="M0,6L0,-37" class="op-gneedle"/></g><circle r="4" class="op-gcap"/></svg>`;
}

// ======================================================================
// 단계 화면
function pageStep(app, store, st, autoplay) {
  document.title = `${st.label}. ${st.title} · 머시닝센터 기계 조작`;
  app.className = 'op-app';
  const prev = STEPS[st.i - 1], next = STEPS[st.i + 1];
  let S0 = null, m = new Machine(), tr = new Tracker(st, m);
  let mode = 'load', msgs = [], uiWarn = null, hintOn = false, noProg = 0, celebrated = false;
  let speed = 1, tok = null, wheelAng = 0, leaving = false, rq = 0, triedCanon = false;
  let shift = false, cool = 'AUTO', holdT = -1e9, tipT = 0, lAxis = 'Z';   // 조작반에만 있는 상태
  const rate = [];
  const usesPreset = STEPS.slice(0, 9).includes(st);

  app.innerHTML = `<div class="op-wrap">
    <div class="op-bar">
      <a class="op-back" href="#/op">← 단계 목록</a>
      <span class="op-crumb">${GROUPS[st.grp]} · <b>${st.i + 1}</b> / ${STEPS.length}</span>
    </div>
    <div class="op-grid">
      <section class="op-guide">
        <div class="op-gtop"><span class="op-sno">${st.label}</span><h1>${esc(st.title)}</h1></div>
        <p class="op-manual"><b>매뉴얼</b><span>${esc(st.manual)}</span></p>
        <p class="op-text">${esc(st.text)}</p>
        <div class="op-acts"><button type="button" class="btn primary" data-ui="demo">▶ 모션 보기</button><button type="button" class="btn" data-ui="reset">↺ 처음부터</button><button type="button" class="btn" data-ui="hint">💡 힌트</button></div>
        <ol class="op-goals"></ol>
        <div class="op-msg" aria-live="polite"></div>
        <div class="op-done" hidden></div>
        <div class="op-pn">${prev ? `<a class="btn" href="#/op/${prev.id}">← ${prev.label}단계</a>` : '<a class="btn" href="#/op">← 목록</a>'}${next ? `<a class="btn" href="#/op/${next.id}" data-ui="next">${next.label}단계 →</a>` : '<a class="btn" href="#/op">목록 →</a>'}</div>
      </section>
      <section class="op-stage">
        <div class="op-view">
          <div class="op-pv op-pf"><svg class="op-svg" preserveAspectRatio="xMidYMid meet" role="img" aria-label="정면에서 본 모습: 공작물, 바이스, 공구"></svg><svg class="op-fx" preserveAspectRatio="xMidYMid meet" aria-hidden="true"></svg><span class="op-pvt">정면 <i>X·Z</i></span>
            <div class="op-loupe" aria-hidden="true" hidden><svg preserveAspectRatio="xMidYMid slice"></svg><span class="op-ll"><i></i><b></b></span><em>확대</em></div></div>
          <div class="op-pv op-pt"><svg class="op-svg" preserveAspectRatio="xMidYMid meet" role="img" aria-label="위에서 본 모습: 공작물, 바이스, 공구"></svg><svg class="op-fx" preserveAspectRatio="xMidYMid meet" aria-hidden="true"></svg><span class="op-pvt">위에서 <i>X·Y</i></span>
            <div class="op-gauge" hidden></div></div>
          <div class="op-hud"></div>
          <div class="op-alarm" hidden></div>
          <div class="op-now"></div>
          <div class="op-cap" hidden><span class="op-cap-t"></span><span class="op-cap-b"><button type="button" data-ui="speed">1×</button><button type="button" data-ui="stop">■ 멈춤</button></span></div>
          <div class="op-over" hidden></div>
        </div>
        <div class="op-handbar${usesPreset ? ' need' : ''}"><span>손으로 하는 일</span><button type="button" class="op-hb" data-op="preset">📏 하이트 프리세터 올려놓기</button></div>
      </section>
      <div class="op-cwrap">${cncHtml()}</div>
    </div>
    <div class="op-finger" hidden aria-hidden="true"></div>
    <div class="op-tipbox" hidden role="status"></div>
  </div>`;
  const root = $('.op-wrap', app);
  const view = $('.op-view', root), pvF = $('.op-pv.op-pf', root), pvT = $('.op-pv.op-pt', root);
  const svgF = $('.op-svg', pvF), fxF = $('.op-fx', pvF), svgT = $('.op-svg', pvT), fxT = $('.op-fx', pvT), lsvg = $('.op-loupe svg', root);
  const wheel = $('.op-wheel', root), dial = $('.op-dial', root), finger = $('.op-finger', root), tipEl = $('.op-tipbox', root);
  const cwrap = $('.op-cwrap', root), cnc = $('.op-cnc', root);
  const target = (id) => root.querySelector(`[data-op="${id}"]:not(.op-skl)`) || root.querySelector(`[data-op="${id}"]`);
  const hintEls = (id) => {
    const main = SHIFTED[id];
    if (main) return [target(shift ? main : 'key:SHIFT')];
    const els = $$(`[data-op="${id}"]`, root);
    return shift && els.some((el) => el.dataset.sh) ? [target('key:SHIFT')] : els;
  };
  const hdr = $('.top');
  if (hdr) root.style.setProperty('--ophdr', hdr.offsetHeight + 'px');

  // ---------- 조작반 크기
  const PANEL_W = 760;
  const fitPanel = () => {
    const w = cwrap.clientWidth;
    if (!w) return;
    const narrow = w < 620;
    cnc.classList.toggle('narrow', narrow);
    const s = narrow ? 1 : Math.min(1, w / PANEL_W);
    cnc.style.transform = s < 0.999 ? `scale(${n4(s)})` : '';
    cwrap.style.height = s < 0.999 ? Math.ceil(cnc.offsetHeight * s) + 'px' : '';
  };
  const ro2 = new ResizeObserver(fitPanel);
  ro2.observe(cwrap);
  const clk = setInterval(() => { const c = $('.op-clock', root); if (c) c.textContent = clock(); }, 1000);

  // ---------- 말풍선
  function showTip(text, el) {
    if (!text || !el) return;
    tipEl.textContent = text; tipEl.hidden = false;
    const r = el.getBoundingClientRect(), w = Math.min(320, innerWidth - 16);
    tipEl.style.width = w + 'px';
    const x = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    let y = r.top - tipEl.offsetHeight - 10;
    if (y < 8) y = r.bottom + 10;
    tipEl.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    clearTimeout(tipT); tipT = setTimeout(hideTip, 6500);
  }
  function hideTip() { tipEl.hidden = true; }
  window.addEventListener('scroll', hideTip, { passive: true });

  // ---------- 보기 크기: 정면은 공구 높이에 따라 위쪽을 넓힌다
  // padT·padB: 위 칩(HUD)·아래 '지금 할 일' 막대에 가리지 않도록 비워 둘 화면 높이 (px)
  function fitBox(el, x0, x1, y0, y1, bottom, padT = 0, padB = 0) {
    const w = el.clientWidth || 300, h0 = el.clientHeight || 300, h = Math.max(80, h0 - padT - padB), asp = w / h;
    let W = x1 - x0, H = y1 - y0, x = x0, y = y0;
    if (W / H < asp) { const nW = H * asp; x -= (nW - W) / 2; W = nW; }
    else { const nH = W / asp; y -= bottom ? 0 : (nH - H) / 2; H = nH; }
    const k = H / h;
    y -= padB * k; H += (padT + padB) * k;
    return `${n4(x)} ${n4(-(y + H))} ${n4(W)} ${n4(H)}`;
  }
  function fit() {
    const t = m.tip(), zt = t ? t.z / 1000 : 300;
    const top = Math.min(480, Math.max(170, zt + 135));
    const bar = Math.max($('.op-now', root).offsetHeight, $('.op-cap', root).offsetHeight);
    const padB = bar ? bar + 12 : 0, padT = ($('.op-hud', root).offsetHeight || 0) + 8;
    const vbF = fitBox(pvF, -72, 148, -82, top, true, padT, padB), vbT = fitBox(pvT, -72, 148, -44, 108, false, 0, padB);
    svgF.setAttribute('viewBox', vbF); fxF.setAttribute('viewBox', vbF);
    svgT.setAttribute('viewBox', vbT); fxT.setAttribute('viewBox', vbT);
  }
  const ro = new ResizeObserver(() => schedule());
  ro.observe(view);

  // ---------- 그리기
  function renderLoupe() {
    const lp = $('.op-loupe', root), T = TOOL_INFO[m.tool], t = m.tip();
    if (!T || !t || st.grp === 4) { lp.hidden = true; return; }   // 프로그램 불러오기 단계는 확대 필요 없음
    const ax = lAxis, dir = ax === 'Z' ? -1 : 1;
    const pr = m.probe(), touching = pr.plunger != null || pr.soft != null;
    const g = touching ? 0 : m.gap(ax, dir);
    if (g == null || g > 25000) { lp.hidden = true; return; }
    let w = Math.min(4, Math.max(0.03, g / 1000 * 1.8));
    if (touching) w = pr.plunger != null ? 0.8 : 0.08;
    const x = t.x / 1000, y = t.y / 1000, z = t.z / 1000;
    let cx, cy, top = false;
    if (ax === 'Y') { top = true; cx = x; cy = y + T.R; }
    else if (ax === 'X') { cx = x + T.R; cy = z + (T.kind === 'sensor' ? 3 : 1); }
    else { cx = T.kind === 'face' ? x - 35 * Math.sign(x - PRE.cx / 1000 || 1) : x; cy = z; }
    lsvg.setAttribute('viewBox', `${n4(cx - w)} ${n4(-cy - w)} ${n4(2 * w)} ${n4(2 * w)}`);
    lsvg.innerHTML = top ? sceneTop(m, { id: 'oplt', loupe: true, led: m.led() }) : sceneFront(m, { id: 'oplf', loupe: true, led: m.led() });
    const steps = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2];
    const s = steps.filter((v) => v <= w * 0.9).pop() || 0.001;
    $('.op-ll i', lp).style.width = (s / (2 * w) * 100) + '%';
    $('.op-ll b', lp).textContent = s + ' mm';
    $('em', lp).textContent = top ? '확대 (위에서)' : '확대';
    lp.hidden = false;
  }
  function renderView() {
    fit();
    const led = m.led();
    svgF.innerHTML = sceneFront(m, { id: 'opf', cool: cool === 'ON', led });
    svgT.innerHTML = sceneTop(m, { id: 'opt', led });
    renderLoupe();
    const gz = $('.op-gauge', root);
    if (m.preset) {
      const v = m.dial();
      gz.innerHTML = `${gaugeSvg(v)}<b class="${v != null && Math.abs(v) <= 10 ? 'ok' : ''}">${v == null ? '안 닿음' : sg3(v)}</b><small>하이트 프리세터</small>`;
      gz.hidden = false;
    } else if (m.tool === 6) {
      gz.innerHTML = `<i class="op-bigled${led ? ' on' : ''}"></i><b class="${led ? 'ok' : ''}">${led ? 'LED 켜짐' : 'LED 꺼짐'}</b><small>터치 센서</small>`;
      gz.hidden = false;
    } else gz.hidden = true;
    const T = TOOL_INFO[m.tool];
    const md = MODES.find(([k]) => k === m.mode)[1];
    const mv = m.mode === 'HND' ? ` · ${m.hnd.axis} ×${m.hnd.mult} (1칸 ${f3(m.hnd.mult)} mm)` : m.mode === 'JOG' ? (m.jrap ? ` · RAPID ${m.ovr ? m.ovr + ' %' : 'F0'}` : ' · 이송') : '';
    $('.op-hud', root).innerHTML = `<span><b>T${p2(m.tool)}</b> ${T ? T.name : ''}</span><span>${md} 모드${mv}</span>${m.sp.dir ? `<span><b class="spin">${m.sp.dir > 0 ? '↻' : '↺'}</b> 주축 ${m.sp.s} rpm</span>` : ''}${cool === 'ON' ? '<span>💧 절삭유</span>' : ''}`;
    const al = $('.op-alarm', root);
    al.hidden = !m.alarm;
    if (m.alarm) al.textContent = `⚠ 알람: ${m.alarm.text} → RESET`;
  }
  const skp = $$('.op-skp', root);
  function renderCtrl() {
    const act = m.screen === 'POS' ? 'soft:' + m.posTab : m.screen === 'OFS' ? 'soft:' + m.ofsTab : m.prog.view === 'DIR' && !m.prog.ops && !m.prog.fin ? 'soft:DIR' : m.prog.view === 'PRG' ? 'soft:PRG' : '';
    $('.op-lcd', root).innerHTML = lcdHtml(m, { shift, act });
    const sks = m.softkeys();
    skp.forEach((el, i) => { el.dataset.op = (sks[i] && sks[i][0]) || 'info:SKE'; });
    const on = (id) => {
      const [k, a, b] = id.split(':');
      if (k === 'mode') return m.mode === a;
      if (k === 'sp') return (a === 'CW' && m.sp.dir > 0) || (a === 'CCW' && m.sp.dir < 0) || (a === 'STOP' && !m.sp.dir);
      if (k === 'hnd') return a === 'axis' ? m.hnd.axis === b : a === 'mult' ? m.hnd.mult === +b : false;
      if (k === 'estop') return m.estop;
      if (k === 'cycle') return !!m.mdi.length && m.mode === 'MDI';
      if (k === 'soft') return id === act;
      if (k === 'key') return a === 'SHIFT' && shift;
      if (k === 'jogrt') return m.jrap;
      if (k === 'ovr') return m.ovr === +a;
      if (k === 'jog') return !!jogHold && jogHold.id === id;
      if (k === 'ui') return a === 'cool' ? cool === b : a === 'hold' ? performance.now() - holdT < 1200 : false;
      return false;
    };
    $$('.op-cnc [data-op]', root).forEach((el) => el.classList.toggle('on', on(el.dataset.op)));
    $('.op-tno', root).textContent = `T${p2(m.tool)}`;
    $('.op-hb', root).textContent = m.preset ? '📏 하이트 프리세터 치우기' : '📏 하이트 프리세터 0점 맞춰 올려놓기';
    dial.style.transform = `rotate(${wheelAng}deg)`;
  }
  function renderGuide() {
    $('.op-goals', root).innerHTML = st.goals.map((g, i) => `<li class="${i < tr.cur ? 'ok' : i === tr.cur ? 'now' : ''}"><i></i><span>${esc(g.t)}</span></li>`).join('');
    const items = [];
    if (mode !== 'demo') {
      if (tr.bad) items.push(['fix', tr.bad]);
      if (uiWarn) items.push(['warn', uiWarn]);
      for (const x of msgs) items.push([x.kind, x.text]);
    }
    $('.op-msg', root).innerHTML = items.map(([k, t]) => `<p class="op-m ${k}">${k === 'fix' ? '<b>고쳐 볼까요?</b> ' : ''}${esc(t)}</p>`).join('');
    const now = $('.op-now', root);
    now.hidden = mode === 'demo';
    now.innerHTML = tr.done ? '<b>✔ 이 단계 완료!</b>' : `<b>지금 할 일</b> ${esc(st.goals[tr.cur].t)}`;
    now.classList.toggle('done', tr.done);
    $$('.op-hint', root).forEach((el) => el.classList.remove('op-hint'));
    if (hintOn && mode === 'practice') for (const id of tr.hints()) for (const el of hintEls(id)) if (el) el.classList.add('op-hint');
  }
  function render() { renderView(); renderCtrl(); renderGuide(); }
  function schedule() { if (!rq) rq = setTimeout(() => { rq = 0; if (!leaving) render(); }, 16); }

  // ---------- 효과: 닿음 표시, 충돌, 공구 교환
  function spark(e) {
    const T = TOOL_INFO[m.tool], t = e.tip;
    if (!T || !t) return;
    const top = e.axis === 'Y', fx = top ? fxT : fxF;
    const x = t.x / 1000 + (e.axis === 'X' ? T.R : 0), b = top ? t.y / 1000 + T.R : t.z / 1000 + (e.axis === 'X' ? 3 : 0);
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('transform', `translate(${n4(x)},${n4(-b)})`);
    g.innerHTML = `<circle class="op-spark" r="5"/><text class="op-touch" x="4" y="-7">${e.what === 'pre' ? '닿음!' : 'LED!'}</text>`;
    fx.appendChild(g);
    setTimeout(() => g.remove(), 1100);
  }
  const pulse = (cls, ms) => { view.classList.remove(cls); void view.offsetWidth; view.classList.add(cls); setTimeout(() => view.classList.remove(cls), ms); };

  // ---------- 조작
  function doAct(id, arg) {
    const n0 = m.ev.length, t0 = m.tool;
    m.act(id, arg);
    const ne = m.ev.slice(n0);
    if (id.startsWith('jog:')) lAxis = id.split(':')[1];
    else if (id === 'hnd:turn' || id.startsWith('hnd:axis')) lAxis = m.hnd.axis === '4' ? lAxis : m.hnd.axis;
    const adv = tr.update();
    if (m.msgs.length) msgs = m.msgs.slice(); else if (id !== 'hnd:turn' && !id.startsWith('jog:')) msgs = [];
    for (const e of ne) if (e.type === 'touch') spark(e);
    if (ne.some((e) => e.type === 'crash' || e.type === 'estop')) pulse('op-shake', 500);
    if (m.tool !== t0) pulse('op-swap', 450);
    return adv;
  }
  function userAct(id, arg) {
    if (mode === 'demo' || mode === 'load') return;
    if (mode !== 'practice') { mode = 'practice'; overlay(null); }
    const mv = id === 'hnd:turn' || id.startsWith('jog:');
    const adv = doAct(id, arg);
    if (id === 'hnd:turn') speedCheck(arg); else if (!mv) uiWarn = null;
    if (adv) { noProg = 0; hintOn = false; } else if (!mv) noProg++;
    if (m.msgs.some((x) => x.kind !== 'info') || tr.bad || noProg >= 4) hintOn = true;
    if (tr.done && !celebrated) celebrate();
    schedule();
  }
  function speedCheck(clicks) {
    const now = performance.now();
    if (!m.touching()) { rate.length = 0; uiWarn = null; return; }
    rate.push([now, Math.abs(clicks) * m.hnd.mult]);
    while (rate.length && now - rate[0][0] > 600) rate.shift();
    if (rate.reduce((s, r) => s + r[1], 0) > 1500) uiWarn = '닿은 상태에서 핸들을 너무 빨리 돌리고 있어요. 천천히 돌리세요.';
  }
  function celebrate() {
    celebrated = true;
    const P = loadProg(store);
    if (!P.done.includes(st.id)) { P.done.push(st.id); store.set('op', P); }
    pulse('op-win', 1200);
    const box = $('.op-done', root);
    let extra = '';
    if (!next) {
      const row = (lbl, v, e, tol) => `<tr><th>${lbl}</th><td>${f3(v)}</td><td>${f3(e)}</td><td class="${Math.abs(v - e) <= tol ? 'ok' : 'ng'}">${Math.abs(v - e) <= tol ? '맞음' : '다시 확인'}</td></tr>`;
      extra = `<table class="kv op-sum"><thead><tr><th>항목</th><th>들어간 값</th><th>정답</th><th></th></tr></thead><tbody>
        ${['X', 'Y', 'Z'].map((a, i) => row('G54 ' + a, m.wk[1][i], EXPECT.g54[i], 12)).join('')}
        ${[4, 3, 2, 1].map((t) => row(`H ${p3(t)} (T${t})`, m.H[t][0], EXPECT.H(t), 20)).join('')}</tbody></table>
        <p class="muted">불러온 프로그램 ${m.loaded || '-'} — 이제 자동 운전(AUTO)으로 가공할 준비가 됐습니다.</p>`;
    }
    box.innerHTML = `<p>🎉 <b>${st.label}단계 완료!</b> ${next ? `다음: ${esc(next.title)}` : '모든 단계를 마쳤습니다!'}</p>${extra}
      <button type="button" class="btn primary" data-ui="next">${next ? '다음 단계로 →' : '단계 목록으로 →'}</button>`;
    box.hidden = false;
  }

  // ---------- 처음 상태
  function restore() {
    stopJog();
    m = Machine.from(S0); tr = new Tracker(st, m);
    msgs = []; uiWarn = null; hintOn = false; noProg = 0; celebrated = false; rate.length = 0;
    shift = false; cool = 'AUTO'; lAxis = m.mode === 'HND' ? m.hnd.axis : 'Z'; hideTip();
    $('.op-done', root).hidden = true;
    fxF.innerHTML = ''; fxT.innerHTML = '';
  }
  function overlay(kind) {
    const ov = $('.op-over', root);
    ov.hidden = !kind;
    if (kind === 'ready') {
      ov.innerHTML = `<div class="op-ov"><small>${GROUPS[st.grp]}</small><b>${st.label}. ${esc(st.title)}</b><p>먼저 모션으로 보고, 그다음 직접 따라 해 보세요.</p>
        <div><button type="button" class="btn primary lg" data-ui="demo">▶ 모션 보기</button><button type="button" class="btn lg" data-ui="follow">✋ 바로 따라 하기</button></div></div>`;
    } else if (kind === 'after') {
      ov.innerHTML = `<div class="op-ov"><b>이제 직접 해 보세요 ✋</b><p>목표를 위에서부터 하나씩 채우면 완료됩니다. 막히면 💡 힌트.</p>
        <div><button type="button" class="btn primary lg" data-ui="follow">✋ 따라 하기 시작</button><button type="button" class="btn lg" data-ui="demo">▶ 다시 보기</button></div></div>`;
    } else if (kind === 'fail') {
      ov.innerHTML = '<div class="op-ov"><b>모션을 보여 줄 수 없어요</b><p>[↺ 처음부터] 를 누른 뒤 다시 보세요.</p><div><button type="button" class="btn lg" data-ui="follow">닫기</button></div></div>';
    }
  }

  // ---------- 모션 보기
  function stickyBottom(r) {
    const s = $('.op-stage', root);
    if (getComputedStyle(s).position === 'sticky') { const q = s.getBoundingClientRect(); if (q.right > r.left && q.left < r.right) return q.bottom; }
    return hdr && getComputedStyle(hdr).position !== 'absolute' ? Math.max(0, hdr.getBoundingClientRect().bottom) : 0;
  }
  async function pointAt(el, k) {
    const chk = () => { if (k.stop) throw ABORT; };
    let r = el.getBoundingClientRect();
    const top = stickyBottom(r);
    if (r.top < top - 2 || r.bottom > innerHeight + 2) {
      window.scrollBy({ top: r.top - (top + (innerHeight - top) / 2) + r.height / 2, behavior: 'smooth' });
      await later(450 / speed); chk();
      r = el.getBoundingClientRect();
    }
    finger.hidden = false;
    finger.style.transform = `translate(${Math.round(r.left + r.width / 2)}px, ${Math.round(r.top + r.height / 2)}px)`;
    await later(280 / speed); chk();
  }
  function driver(k) {
    const chk = () => { if (k.stop || leaving) throw ABORT; };
    const wait = async (ms) => { await later(ms / speed); chk(); };
    const d = {
      get m() { return m; },
      async say(t) { chk(); $('.op-cap-t', root).textContent = t; $('.op-cap', root).hidden = false; await wait(Math.min(1800, 650 + t.length * 26)); },
      async press(id, fast) {
        chk();
        const main = SHIFTED[id];
        if (main && !shift) {
          const se = target('key:SHIFT');
          await pointAt(se, k); se.classList.add('op-pressing');
          await wait(fast ? 130 : 220);
          shift = true; render();
          await wait(fast ? 60 : 120); se.classList.remove('op-pressing'); await wait(fast ? 30 : 80);
        }
        const el = target(main || id);
        if (el) { await pointAt(el, k); el.classList.add('op-pressing'); }
        await wait(fast ? 130 : 280);
        if (id.startsWith('key:')) shift = false;
        doAct(id); render();
        await wait(fast ? 70 : 140);
        if (el) el.classList.remove('op-pressing');
        await wait(fast ? 30 : 110);
      },
      async type(s) { for (const ch of s) await d.press(keyId(ch), true); },
      async jog(axis, mult, clicks) {
        if (m.mode !== 'HND') await d.press('mode:HND');
        if (m.hnd.axis !== axis) await d.press('hnd:axis:' + axis);
        if (m.hnd.mult !== mult) await d.press('hnd:mult:' + mult);
        await pointAt(wheel, k);
        finger.classList.add('turning'); wheel.classList.add('op-pressing');
        const n = Math.abs(clicks), s = Math.sign(clicks);
        const dur = Math.min(2400, Math.max(380, n * (mult === 1 ? 45 : mult === 10 ? 24 : 14))) / speed;
        const frames = Math.max(1, Math.round(dur / 30));
        let done = 0;
        try {
          for (let f = 1; f <= frames; f++) {
            const want = Math.round(n * f / frames), c = want - done;
            if (c) { doAct('hnd:turn', s * c); wheelAng += s * c * 3.6; done = want; render(); }
            await later(30); chk();
          }
        } finally { finger.classList.remove('turning'); wheel.classList.remove('op-pressing'); }
        await wait(120);
      },
      async hold(axis, dir, um, rapid = false) {
        if (m.mode !== 'JOG') await d.press('mode:JOG');
        if (m.jrap !== rapid) await d.press('jogrt');
        const id = `jog:${axis}:${dir > 0 ? '+' : '-'}`, el = target(id);
        await pointAt(el, k); el.classList.add('op-pressing');
        jogHold = { id, demo: true };
        const dur = Math.min(2600, Math.max(450, um / jogSpeed(m))) / speed;
        const frames = Math.max(1, Math.round(dur / 30));
        let done = 0;
        try {
          for (let f = 1; f <= frames; f++) {
            const want = Math.round(um * f / frames), c = want - done;
            if (c) { doAct(id, c); done = want; render(); }
            await later(30); chk();
          }
        } finally { el.classList.remove('op-pressing'); jogHold = null; }
        await wait(140);
      },
    };
    return d;
  }
  function endDemoVisuals() {
    finger.hidden = true; finger.classList.remove('turning');
    $('.op-cap', root).hidden = true;
    $$('.op-pressing', root).forEach((el) => el.classList.remove('op-pressing'));
    root.classList.remove('op-demo');
  }
  async function playDemo() {
    if (mode === 'load') return;
    if (tok) tok.stop = true;
    const k = tok = { stop: false };
    mode = 'demo'; overlay(null); root.classList.add('op-demo');
    restore(); render();
    let failed = false;
    try {
      await st.demo(driver(k));
      await driver(k).say('끝! 이제 직접 해 보세요 ✋');
    } catch (e) {
      if (e !== ABORT) { console.error(e); failed = true; }
    }
    if (k !== tok || leaving) return;
    tok = null;
    if (failed && !triedCanon) {
      triedCanon = true; S0 = await startSnap(st.i); if (leaving) return;
      mode = 'after'; endDemoVisuals(); return playDemo();
    }
    endDemoVisuals();
    restore(); mode = 'after'; overlay(failed ? 'fail' : 'after'); render();
  }
  function stopDemo() {
    if (!tok) return;
    tok.stop = true; tok = null;
    endDemoVisuals(); restore(); mode = 'after'; overlay('after'); render();
  }

  // ---------- 입력 연결
  root.addEventListener('click', (e) => {
    const u = e.target.closest('[data-ui]');
    if (u) {
      const a = u.dataset.ui;
      if (a === 'demo') playDemo();
      else if (a === 'stop') stopDemo();
      else if (a === 'speed') { speed = speed === 1 ? 2 : 1; u.textContent = speed + '×'; }
      else if (a === 'follow') { if (mode !== 'demo') { mode = 'practice'; overlay(null); render(); } }
      else if (a === 'reset') { if (!S0) return; if (tok) { tok.stop = true; tok = null; endDemoVisuals(); } restore(); mode = 'practice'; overlay(null); render(); }
      else if (a === 'hint') { if (mode === 'demo') return; if (mode !== 'practice') { mode = 'practice'; overlay(null); } hintOn = true; render(); }
      else if (a === 'next') {
        e.preventDefault();
        if (tr.done && next) carry = { id: next.id, snap: m.snap() };
        location.hash = next ? '#/op/' + next.id : '#/op';
      }
      return;
    }
    const b = e.target.closest('[data-op]');
    if (!b || b.dataset.op === 'hnd:wheel' || b.dataset.op.startsWith('jog:') || mode === 'demo' || mode === 'load') return;
    panelPress(b.dataset.op, b);
  });
  function panelPress(op, el) {
    hideTip();
    if (op === 'key:SHIFT') { shift = !shift; schedule(); return; }
    if (op.startsWith('info:')) {
      const k = op.slice(5);
      if (el.classList.contains('op-k')) shift = false;
      showTip(INFO[k] + (k === 'ALM' && m.alarm ? ' → 지금 알람은 MDI 키의 RESET 을 누르세요.' : ''), el);
      schedule(); return;
    }
    if (op.startsWith('ui:')) {
      const [, k, v] = op.split(':');
      if (k === 'cool') { cool = v; showTip(INFO['COOL_' + v], el); }
      else if (k === 'hold') { holdT = performance.now(); setTimeout(schedule, 1250); showTip(INFO.HOLD, el); }
      schedule(); return;
    }
    if (op.startsWith('key:')) {
      if (shift && el.dataset.sh) op = 'key:' + (el.dataset.sh === 'SP' ? ' ' : el.dataset.sh);
      shift = false;
    }
    userAct(op);
    if (op === 'jogrt' && m.jrap) showTip(INFO.JOGRT, el);
    else if (op.startsWith('ovr:')) showTip(INFO.RAPID, el);
    const w = m.msgs.find((x) => x.kind === 'warn' || x.kind === 'alarm' || op.startsWith('mode:'));
    if (w) showTip(w.text, el);
  }
  // 조그 버튼: 누르고 있는 동안 움직인다
  let jogHold = null;
  function stopJog() { if (jogHold && !jogHold.demo) { cancelAnimationFrame(jogHold.raf); jogHold = null; schedule(); } }
  function startJog(id, el) {
    stopJog();
    hideTip();
    if (m.mode !== 'JOG') { userAct(id, 0); showTip(INFO.JOGNEED, el); return; }
    jogHold = { id, t: performance.now(), raf: 0 };
    const tick = (now) => {
      if (!jogHold || jogHold.id !== id) return;
      const dt = Math.min(60, now - jogHold.t); jogHold.t = now;
      const um = Math.round(jogSpeed(m) * dt);
      if (um) userAct(id, um);
      if (m.alarm || m.msgs.some((x) => /한계/.test(x.text))) { const w = m.msgs.find((x) => x.kind !== 'info'); if (w) showTip(w.text, el); stopJog(); return; }
      jogHold.raf = requestAnimationFrame(tick);
    };
    jogHold.raf = requestAnimationFrame(tick);
    schedule();
  }
  $$('.op-cnc [data-op^="jog:"]', root).forEach((b) => {
    b.addEventListener('pointerdown', (e) => { if (mode === 'demo' || mode === 'load') return; e.preventDefault(); b.setPointerCapture?.(e.pointerId); if (mode !== 'practice') { mode = 'practice'; overlay(null); } startJog(b.dataset.op, b); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => b.addEventListener(ev, stopJog));
    b.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && mode !== 'demo' && mode !== 'load') { e.preventDefault(); if (m.mode !== 'JOG') { userAct(b.dataset.op, 0); showTip(INFO.JOGNEED, b); } else userAct(b.dataset.op, m.jrap ? 10000 : 1000); } });
  });
  // 핸들
  let drag = null;
  const angOf = (e) => { const r = wheel.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180 / Math.PI; };
  const turnBy = (n) => { if (!n || mode === 'demo' || mode === 'load') return; wheelAng += n * 3.6; userAct('hnd:turn', n); };
  wheel.addEventListener('pointerdown', (e) => { if (mode === 'demo') return; e.preventDefault(); wheel.setPointerCapture(e.pointerId); drag = { a: angOf(e), acc: 0 }; wheel.focus({ preventScroll: true }); });
  wheel.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const a = angOf(e); let dd = a - drag.a;
    if (dd > 180) dd -= 360; if (dd < -180) dd += 360;
    drag.a = a; drag.acc += dd;
    const n = Math.trunc(drag.acc / 3.6);
    if (n) { drag.acc -= n * 3.6; turnBy(n); }
  });
  const endDrag = () => { drag = null; };
  wheel.addEventListener('pointerup', endDrag); wheel.addEventListener('pointercancel', endDrag);
  wheel.addEventListener('wheel', (e) => { if (mode === 'demo') return; e.preventDefault(); turnBy(e.deltaY < 0 ? 1 : -1); }, { passive: false });
  wheel.addEventListener('keydown', (e) => {
    const n = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (n) { e.preventDefault(); turnBy(n); }
  });
  let hold = null;
  const stopHold = () => { if (hold) { clearTimeout(hold.t); clearInterval(hold.i); hold = null; } };
  $$('[data-jog]', root).forEach((b) => {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault(); stopHold();
      const n = +b.dataset.jog; turnBy(n);
      hold = { t: setTimeout(() => { hold.i = setInterval(() => turnBy(n), 70); }, 380) };
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, stopHold));
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); turnBy(+b.dataset.jog); } });
  });
  // 키보드로 MDI 키
  const KEYSET = new Set('ONGXYZFSTMHDIJKR0123456789.-'.split(''));
  const onKey = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || mode === 'demo' || mode === 'load') return;
    const t = e.target;
    if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || (t.closest && t.closest('.op-wheel')))) return;
    if (!$('#modal').hidden) return;
    const k = e.key;
    let id = null;
    if (k.length === 1 && KEYSET.has(k.toUpperCase())) id = 'key:' + k.toUpperCase();
    else if (k === ';') id = 'key:EOB';
    else if (k === 'Enter' && !(t && t.closest && t.closest('button, a'))) id = m.screen === 'PROG' ? 'key:INSERT' : 'key:INPUT';
    else if (k === 'Backspace') id = 'key:CAN';
    if (!id) return;
    e.preventDefault();
    const el = target(SHIFTED[id] || id);
    if (el) { el.classList.add('op-pressing'); setTimeout(() => el.classList.remove('op-pressing'), 140); }
    shift = false;
    userAct(id);
  };
  document.addEventListener('keydown', onKey);

  // ---------- 시작
  (async () => {
    if (carry && carry.id === st.id) { S0 = carry.snap; carry = null; }
    else { carry = null; triedCanon = true; S0 = await startSnap(st.i); }
    if (leaving) return;
    restore(); mode = 'ready'; overlay('ready'); render();
    if (autoplay) playDemo();
  })();
  render();

  return () => {
    leaving = true;
    if (tok) tok.stop = true;
    stopJog();
    clearTimeout(rq); clearTimeout(tipT); clearInterval(clk); stopHold(); ro.disconnect(); ro2.disconnect();
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('scroll', hideTip);
  };
}
