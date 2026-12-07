// 앱: 라우터 + 화면 (첫 화면·목록 / 친해지기 / 도면 / 시뮬레이터 / 도움말)
import { DRAWINGS } from './data/drawings.js';
import { NCEditor } from './editor.js';
import { Job } from './sim/runner.js';
import { SimView } from './sim/view.js';
import { gradeJob, makeTarget, holesOf } from './grade.js';
import { DRILLS, KINDS, KIND_ORDER, LEVEL, drillById, drillHref, drillsOf, drillSketch, drillsGrid, partSvg } from './drills.js';
import { mountQuiz } from './quiz.js';
import { mountDwgViewer } from './dwgview.js';
import { TOOLS, OFFSET_H, OFFSET_D } from './nc/interp.js';
import { helpHtml } from './help.js';
import { mountInventor, mountInvDemo, invProgress, invInfo } from './inv.js';
import { pageOps, opsCard } from './ops/ui.js';

const LATHE_URL = 'https://heooec.github.io/cnc-lathe-practice/';
const app = document.getElementById('app');
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const nf = (v) => String(parseFloat((+v).toFixed(3)));
const zf = (v) => { const s = nf(v); return s.includes('.') ? s : s + '.'; };
const p2 = (n) => String(n).padStart(2, '0');
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

DRAWINGS.forEach((d) => { d.key = 'mill' + d.no; d.name = `도면 ${d.no}`; d.img = `img/dwg/mill${p2(d.no)}.png`; });
const dHref = (d, tab) => `#/d/${d.no}${tab && tab !== 'dwg' ? '/' + tab : ''}`;
const simHref = (d) => (d.isDrill ? drillHref(d) : `#/sim/${d.no}`);

// ---------- 저장소 (선반 사이트와 같은 주소(github.io)를 쓰므로 접두사를 따로)
const store = {
  get(k, d) { try { const v = localStorage.getItem('mct:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('mct:' + k, JSON.stringify(v)); } catch { /* 저장 불가 */ } },
};

// ---------- 공통 UI
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, ms);
}
function openModal(html, onMount, { wide = false, onClose } = {}) {
  const m = $('#modal');
  $('.modal-body', m).innerHTML = html;
  $('.modal-box', m).classList.toggle('wide', wide);
  m.hidden = false;
  const close = () => {
    if (m.hidden) return;
    if (onClose) onClose();
    m.hidden = true; $('.modal-body', m).innerHTML = ''; document.removeEventListener('keydown', key);
  };
  const key = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  $('.modal-x', m).onclick = close;
  m.onclick = (e) => { if (e.target === m) close(); };
  if (onMount) onMount($('.modal-body', m), close);
  return close;
}
function fillHeight(el, min = 380) {
  const fit = () => {
    if (!el.isConnected) return;
    const top = el.getBoundingClientRect().top + scrollY;
    el.style.setProperty('--fillh', Math.max(min, innerHeight - top - 20) + 'px');
    el.style.setProperty('--qtop', ($('.top')?.offsetHeight || 0) + 'px');
  };
  fit();
  addEventListener('resize', fit);
  return () => removeEventListener('resize', fit);
}

function progressBadges(d) {
  const best = store.get(`best:${d.key}`, null);
  const qz = store.get(`quiz:${d.key}`, null);
  let h = '';
  if (qz) h += `<span class="tag${qz.score / qz.total >= 0.8 ? ' ok' : ''}">퀴즈 ${qz.score}/${qz.total}</span>`;
  if (best) h += `<span class="tag ${best.pass ? 'ok' : 'ng'}">가공 ${best.pass ? '정답' : best.score + '점'}</span>`;
  const iv = invProgress(store, d);
  if (iv && iv.started) h += `<span class="tag${iv.done >= iv.n ? ' ok' : ''}">인벤터 ${iv.done >= iv.n ? '완료' : `${iv.done}/${iv.n}`}</span>`;
  return h || '<span class="tag">시작 전</span>';
}

// ---------- 라우터: #/ 첫 화면 · #/d/7 도면 · #/sim/7 시뮬레이터 · #/basic 친해지기 · #/basic/l1 문제 · #/help
let cleanup = null;
function route() {
  if (cleanup) { try { cleanup(); } catch { /* */ } cleanup = null; }
  $('#modal').hidden = true;
  const h = location.hash || '#/';
  const m = h.match(/^#\/(d|sim)\/(\d+)(?:\/(\w+))?/);
  const hb = h.match(/^#\/basic(?:\/(\w+))?/);
  const ho = h.match(/^#\/op(?:\/([\w-]+))?(\/play)?\/?$/);
  app.className = '';
  let nav = '';
  if (/^#\/help/.test(h)) { nav = 'help'; cleanup = pageHelp(); }
  else if (ho) { nav = 'op'; cleanup = pageOps(app, store, ho[1], { wave: WAVE, leaves: LEAVES, play: !!ho[2] }); }
  else if (hb && hb[1] && drillById(hb[1])) { nav = 'basic'; cleanup = pageSim(drillById(hb[1])); }
  else if (hb) { nav = 'basic'; cleanup = pageBasic(); }
  else if (/^#\/list/.test(h)) { cleanup = pageHome(); markNav('list'); requestAnimationFrame(() => $('#list')?.scrollIntoView()); app.focus({ preventScroll: true }); return; }
  else if (m && DRAWINGS[+m[2] - 1]) {
    const d = DRAWINGS[+m[2] - 1];
    nav = 'list';
    const sm = h.match(/^#\/d\/\d+\/inv\/(\d+)/);
    cleanup = m[1] === 'd' ? pageDrawing(d, m[3], sm ? +sm[1] : 0) : pageSim(d);
  } else cleanup = pageHome();
  markNav(nav);
  if (!h.includes('/sim/') && !hb?.[1]) window.scrollTo(0, 0);
  app.focus({ preventScroll: true });
}
function markNav(nav) { $$('.nav a').forEach((a) => a.classList.toggle('on', !!nav && a.dataset.nav === nav)); }
window.addEventListener('hashchange', route);

const WAVE = `<svg class="wave" viewBox="0 0 1440 150" preserveAspectRatio="none" aria-hidden="true"><path d="M0,70 C220,140 430,30 720,62 C1010,94 1190,150 1440,48 L1440,150 L0,150 Z" style="fill:var(--bg)"/></svg>`;
const LEAVES = '<i class="leaf l1" aria-hidden="true"></i><i class="leaf l2" aria-hidden="true"></i><i class="leaf l3" aria-hidden="true"></i>';
const STEPS = `<div class="steps">
        <div class="step dark"><span class="rule"></span><small>STEP 01</small><h3>도면 보기</h3><p>평면도·단면도와 3D 모델로 형상을 이해합니다.</p></div>
        <div class="step"><span class="rule"></span><small>STEP 02</small><h3>퀴즈</h3><p>좌표·깊이·원호 방향·G코드를 확인합니다.</p></div>
        <div class="step"><span class="rule"></span><small>STEP 03</small><h3>프로그램 작성</h3><p>센터드릴 → 드릴 → 엔드밀(G41) 순서로 씁니다.</p></div>
        <div class="step"><span class="rule"></span><small>STEP 04</small><h3>시뮬레이션·채점</h3><p>깎이는 모습을 보고 도면과 비교합니다.</p></div>
      </div>`;
const passedN = () => DRAWINGS.filter((d) => (store.get(`best:${d.key}`, null) || {}).pass).length;
const invDone = (d) => { const p = invProgress(store, d); return !!p && p.done >= p.n; };
const drillsPassed = () => DRILLS.filter((d) => (store.get(`best:${d.key}`, null) || {}).pass).length;
const ALL_DRILLS = KIND_ORDER.flatMap((k) => drillsOf(k));
const nextDrill = () => ALL_DRILLS.find((d) => !(store.get(`best:${d.key}`, null) || {}).pass) || ALL_DRILLS[0];

// ---------- 첫 화면 (목록)
function pageHome() {
  document.title = '컴퓨터응용밀링기능사 실기 연습실';
  app.className = 'home';
  const passed = passedN();
  const quizzed = DRAWINGS.filter((d) => store.get(`quiz:${d.key}`, null)).length;
  const next = DRAWINGS.find((d) => !(store.get(`best:${d.key}`, null) || {}).pass) || DRAWINGS[0];
  const invN = DRAWINGS.filter(invDone).length;
  const invNext = DRAWINGS.find((d) => invInfo(d.no) && !invDone(d)) || DRAWINGS[0];
  app.innerHTML = `
  <section class="hx">
    <div class="hx-in">
      <div class="hx-txt">
        <span class="rule"></span>
        <h1>컴퓨터응용밀링기능사<br>실기 연습실</h1>
        <p class="hx-lead">공개도면 30개로 <b>도면 읽기 → NC 프로그램 작성 → 머시닝센터(FANUC) 시뮬레이션 → 자동 채점</b>까지 한 곳에서 연습합니다. 작성한 프로그램은 이 기기의 브라우저에 자동 저장됩니다.</p>
        <div class="hx-cta">
          <button class="btn primary lg" id="goList">도면 고르기</button>
          <a class="btn ghost lg" href="#/basic">밀링과 친해지기</a>
        </div>
        <p class="hx-prog">진행: 가공 정답 <b>${passed}</b> / ${DRAWINGS.length} 도면 · 친해지기 <b>${drillsPassed()}</b> / ${DRILLS.length}</p>
      </div>
      <a class="hx-art mill" href="${dHref(next)}" aria-label="다음 도전: 도면 ${next.no} 열기">
        <span class="capsule mill">${partSvg(next, { pad: 2, cls: 'hero' })}<span class="cap-lbl"><small>다음 도전</small>도면 ${next.no} →</span></span>
      </a>
    </div>
    ${LEAVES}
  </section>
  ${WAVE}
  <div class="wrap">
    <section class="sec">
      <div class="sec-h"><span class="rule"></span><h2>이렇게 연습해요</h2></div>
      ${STEPS}
    </section>
    <section class="sec" id="opSec">
      <div class="sec-h"><span class="rule"></span><h2>머시닝센터 기계 조작</h2><p class="muted">시험장 기계 앞에서 — 하이트 프리세터로 Z 맞추기, 공구 길이 보정, 터치 센서로 X·Y, 프로그램 불러오기를 실제 조작반으로 따라 합니다.</p></div>
      ${opsCard(store)}
    </section>
    <section class="sec" id="basicSec">
      <div class="sec-h"><span class="rule"></span><h2>밀링과 친해지기</h2><p class="muted">처음 배우는 학생은 여기부터 — G01 · G02/G03 · G41 · 드릴 사이클을 하나씩, 프로그램 빈칸(□)을 채우고 시뮬레이션으로 확인합니다.</p></div>
      ${drillsGrid(store, { compact: true })}
      <p class="sec-more"><a href="#/basic">친해지기 전체 보기 →</a></p>
    </section>
    <section class="sec" id="invSec">
      <div class="sec-h"><span class="rule"></span><h2>인벤터로 따라 그리기</h2><p class="muted">도면을 Autodesk Inventor 2026(한국어판)으로 직접 3D 모델링합니다. 스케치가 그려지는 순서를 보면서 한 단계씩 따라 하고, 마친 단계는 '했어요'로 체크합니다.</p></div>
      <div class="invsec">
        <div class="inv-demo" id="invDemo" aria-hidden="true"></div>
        <div>
          <ol>
            <li>스케치마다 <b>원 → 선(번호 순서) → 자르기 → 모깎기</b></li>
            <li>치수는 모두 <b>원점</b>(소재 왼쪽 아래 윗면)에서 — 표대로 넣기</li>
            <li>돌출한 뒤에는 <b>인벤터 화면</b> 그림과 내 모델을 비교하고 <b>했어요</b> 체크</li>
            <li>같은 내용의 <b>PDF 설명서</b>도 도면마다 내려받을 수 있어요</li>
          </ol>
          <p class="muted">진행: 인벤터 완료 <b>${invN}</b> / ${DRAWINGS.length} 도면</p>
          <div class="row"><a class="btn primary" href="${dHref(invNext, 'inv')}">도면 ${invNext.no} 따라 그리기 →</a>
            <a class="btn" href="inv/pdf/mill_inventor_01.pdf" download="밀링도면01_인벤터_따라하기.pdf" title="처음이면 — 화면 그림과 함께 자세히">1번 PDF (기초 자세히)</a></div>
        </div>
      </div>
    </section>
    <section class="panel">
      <div class="panel-txt">
        <span class="rule"></span>
        <h2>가공 조건 <small>(이 사이트 기준)</small></h2>
        <ul class="facts">
          <li>소재: 도면의 바깥 치수 그대로(가로 × 세로 × 두께), 평평한 블록 — 머시닝센터 가공 부분만 연습</li>
          <li>공구: T01 센터드릴 · T02 ø8 드릴 · T03 ø10 엔드밀 (H01~03 길이, D03 = 5.0)</li>
          <li>원점: 소재 <b>왼쪽 아래 모서리 윗면</b> = <code>X0 Y0 Z0</code> (G54)</li>
          <li>순서: 센터드릴 G81 → 드릴 G83 관통 → 엔드밀 윤곽(G41) · 포켓</li>
        </ul>
      </div>
      <div class="arches">
        <div class="arch"><b>${passed}<span> / ${DRAWINGS.length}</span></b><small>가공 정답</small></div>
        <div class="arch"><b>${quizzed}<span> / ${DRAWINGS.length}</span></b><small>퀴즈 완료</small></div>
      </div>
    </section>
    <section class="sec" id="list">
      <div class="sec-h"><span class="rule"></span><h2>기능사 도전하기!</h2><p class="muted">공개도면 ${DRAWINGS.length}개 — 도면을 누르면 도면 보기 · 3D · 퀴즈 · 시뮬레이터로 들어갑니다.</p></div>
      <div class="grid">${DRAWINGS.map((d) => `<a class="dcard mcard" href="${dHref(d)}">
          <h3>도면 ${d.no}<span class="meta">${d.W}×${d.H}×${d.t}</span></h3>
          ${partSvg(d, { pad: 1.5, cls: 'thumb' })}
          <div class="meta">윤곽 ${nf(d.depth[0])}${d.pockets.length ? ` · 포켓 ${nf(d.depth[1])}` : ''}${d.cbore ? ` · 자리파기 ø${d.cbore[0]}` : ''}</div>
          <div class="badges">${progressBadges(d)}</div></a>`).join('')}</div>
    </section>
    <section class="sec">
      <div class="card basic-end"><b>CNC 선반도 연습하나요?</b> 컴퓨터응용선반기능사·가공산업기사 연습실로 가 보세요.
        <a class="btn" href="${LATHE_URL}" target="_blank" rel="noopener">CNC 선반 실기 연습실 ↗</a></div>
    </section>
  </div>`;
  $('#goList').onclick = () => $('#list').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  return mountInvDemo($('#invDemo'), invNext.no);
}

// ---------- 밀링과 친해지기 (목록)
function pageBasic() {
  document.title = '밀링과 친해지기 · 컴퓨터응용밀링기능사 실기 연습실';
  app.className = 'home';
  const nx = nextDrill();
  const card = (d) => {
    const b = store.get(`best:${d.key}`, null);
    return `<a class="drcard" href="${drillHref(d)}">
      <div class="drc-h"><span class="lvb l${d.level}">${d.level}단계 · ${LEVEL[d.level]}</span>${b ? `<span class="tag ${b.pass ? 'ok' : 'ng'}">${b.pass ? '통과' : b.score + '점'}</span>` : ''}</div>
      <h3>${esc(d.title)}</h3>
      ${drillSketch(d)}
      <div class="meta">빈칸 ${d.blanks.length}개</div></a>`;
  };
  app.innerHTML = `
  <section class="hx basic">
    <div class="hx-in">
      <div class="hx-txt">
        <a class="hx-back" href="#/">← 첫 화면</a>
        <span class="rule"></span>
        <h1>밀링과<br>친해지기</h1>
        <p class="hx-lead">처음 배우는 학생을 위한 기초 연습입니다. <b>직선 → 원호 → 공구경 보정 → 드릴 사이클</b> 순서로, 프로그램의 빈칸(□)을 채우고 시뮬레이션으로 확인합니다.</p>
        <div class="hx-cta"><a class="btn primary lg" href="${drillHref(nx)}">${nx.name} 시작 →</a><a class="btn ghost lg" href="#/help">G코드 도움말</a></div>
        <p class="hx-prog">진행: 통과 <b>${drillsPassed()}</b> / ${DRILLS.length} 문제</p>
      </div>
      <ol class="hx-how">
        <li><b>그림 보기</b><span>문제 그림의 좌표(X, Y)와 깊이를 읽습니다. 원점은 소재 왼쪽 아래 윗면.</span></li>
        <li><b>빈칸 채우기</b><span>[다음 빈칸 ▶] 을 누르면 □ 가 선택됩니다. 바로 숫자를 입력하세요.</span></li>
        <li><b>힌트</b><span>막히면 [힌트 보기] — 하나씩 열립니다.</span></li>
        <li><b>▶ 실행 · 채점</b><span>깎이는 모습을 보고, 통과하면 다음 단계로!</span></li>
      </ol>
    </div>
    ${LEAVES}
  </section>
  ${WAVE}
  <div class="wrap">
    ${KIND_ORDER.map((k, i) => `
    <section class="sec">
      <div class="sec-h"><span class="rule"></span><h2><span class="kcode">${KINDS[k].code}</span>${i + 1}. ${KINDS[k].name}</h2><p class="muted">${KINDS[k].desc} 공구: ${KINDS[k].tool}</p></div>
      <div class="dgrid">${drillsOf(k).map(card).join('')}</div>
    </section>`).join('')}
    <section class="sec">
      <div class="card basic-end"><b>다 익혔다면?</b> 실제 시험 공개도면에 도전해 보세요.
        <a class="btn primary" href="#/list">기능사 도면 도전하기 →</a></div>
    </section>
  </div>`;
  return null;
}

// ---------- 도면
function machiningInfo(d) {
  const [d0, d1] = d.depth;
  const [dx, dy] = d.drill;
  return `<table class="kv">
    <tr><th>소재</th><td>${d.W} × ${d.H} × ${d.t} (가로 × 세로 × 두께)</td></tr>
    <tr><th>원점</th><td>소재 왼쪽 아래 모서리 윗면 = <code>X0 Y0 Z0</code></td></tr>
    <tr><th>윤곽 깊이</th><td>${nf(d0)} mm → <code>Z-${zf(d0)}</code> (섬 바깥)</td></tr>
    ${d.pockets.length ? `<tr><th>포켓 깊이</th><td>${nf(d1)} mm → <code>Z-${zf(d1)}</code></td></tr>` : ''}
    <tr><th>드릴</th><td>ø8 관통, 중심 <code>X${zf(dx)} Y${zf(dy)}</code> → 센터드릴 <code>G81 Z-3.</code>, 드릴 <code>G83 Z-${zf(d.t + 3)} Q3.</code></td></tr>
    ${d.cbore ? `<tr><th>자리파기</th><td>ø${nf(d.cbore[0])} 깊이 ${nf(d.cbore[1])} (포켓 바닥에서) → <code>Z-${zf(d1 + d.cbore[1])}</code>, 엔드밀로 반지름 ${nf(d.cbore[0] / 2 - 5)} 원 <code>G03 I-${zf(d.cbore[0] / 2 - 5)}</code></td></tr>` : ''}
    <tr><th>모범 답안</th><td>센터드릴 → 드릴 → 엔드밀: 섬 윤곽 G41 시계 방향 정삭 → 남은 곳 직선 잔삭${d.pockets.length ? ' → 포켓(드릴 구멍으로 진입, G41 반시계)' : ''}</td></tr>
  </table>
  <p class="small muted">도면 치수 가운데 공차가 있는 치수(예: 63<sup>+0.05</sup>)는 기준 치수로 계산했습니다. 도시되고 지시 없는 R 은 도면 주서를 따릅니다.</p>`;
}

function toolTable() {
  return `<table class="kv">${Object.entries(TOOLS).map(([n, t]) => `<tr><th>T${p2(n)}</th><td>${t.name} — H${p2(n)} = ${OFFSET_H[n]}${OFFSET_D[n] ? `, D${p2(n)} = ${OFFSET_D[n].toFixed(1)}` : ''}</td></tr>`).join('')}</table>`;
}

function pageDrawing(d, tab0, invStep = 0) {
  document.title = `도면 ${d.no} · 컴퓨터응용밀링기능사 실기 연습실`;
  const tabs = [['dwg', '도면'], ['3d', '3D 모델'], ['inv', '인벤터 따라하기'], ['quiz', '도면 읽기 퀴즈'], ['info', '가공 정보']];
  let tab = tabs.some((t) => t[0] === tab0) ? tab0 : 'dwg';
  let unmount3d = null, cl = null;
  const prev = DRAWINGS[d.no - 2], next = DRAWINGS[d.no];
  app.innerHTML = `
    <div class="dhead">
      <a class="btn sm" href="#/list">← 목록</a>
      <h1>도면 ${d.no}</h1>
      <span class="row">${prev ? `<a class="btn sm" id="dPrev" href="${dHref(prev, tab)}">◀ 이전</a>` : ''}${next ? `<a class="btn sm" id="dNext" href="${dHref(next, tab)}">다음 ▶</a>` : ''}</span>
      <a class="btn primary" href="${simHref(d)}">NC 프로그램 · 시뮬레이션 →</a>
    </div>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-t="${k}">${l}</button>`).join('')}</div>
    <div id="tabbody"></div>`;
  const body = $('#tabbody');
  const show = (k) => {
    tab = k;
    if (unmount3d) { unmount3d(); unmount3d = null; }
    if (cl) { cl(); cl = null; }
    $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === k));
    history.replaceState(null, '', dHref(d, k));
    if ($('#dPrev')) $('#dPrev').href = dHref(prev, k);
    if ($('#dNext')) $('#dNext').href = dHref(next, k);
    if (k === 'dwg') {
      body.innerHTML = `<p class="small muted dwg-note">위: 평면도(위에서 본 모습), 아래: 단면 B-B. 소재 ${d.W}×${d.H}×${d.t}, 원점은 왼쪽 아래 모서리 윗면입니다. [평면도]·[단면도] 버튼으로 크게 볼 수 있습니다.</p>
        <div class="dwgfull" id="dwgv"></div>`;
      const host = $('#dwgv');
      const unfit = fillHeight(host, 420);
      const dv = mountDwgViewer(host, d.img, { alt: `밀링 도면 ${d.no}`, areas: 'mill', area: 'both' });
      cl = () => { dv.destroy(); unfit(); };
    } else if (k === '3d') {
      body.innerHTML = `<div id="v3host"><div class="v3d" style="display:flex;align-items:center;justify-content:center"><span class="muted">3D 모델 불러오는 중…</span></div></div>
        <div class="card" style="margin-top:12px"><h3>위에서 본 모습 (깊이 색)</h3><div class="topview">${partSvg(d, { pad: 2 })}</div>
        <p class="small muted">밝은 색 = 윗면(Z0, 섬), 청록 = 윤곽 바닥(Z-${zf(d.depth[0])})${d.pockets.length ? `, 파랑 = 포켓 바닥(Z-${zf(d.depth[1])})` : ''}, 검정 = ø8 관통 구멍</p></div>`;
      import('./viewer3d.js').then((m) => {
        if (tab !== '3d') return;
        unmount3d = m.mountViewer($('#v3host'), d);
      }).catch(() => {
        const h = $('#v3host');
        if (h) h.innerHTML = '<div class="card">3D 보기를 불러오지 못했습니다. (three.js 를 인터넷에서 불러옵니다 — 연결을 확인하세요.) 아래 그림을 참고하세요.</div>';
      });
    } else if (k === 'inv') {
      body.innerHTML = '<div id="invhost"></div>';
      cl = mountInventor($('#invhost'), d, { store, start: invStep, links: { d3: dHref(d, '3d'), sim: simHref(d), next: next ? dHref(next, 'inv') : null } });
      invStep = 0;
    } else if (k === 'quiz') {
      body.innerHTML = `<div class="qsplit"><div id="qhost"></div><div class="qdwg" id="qdwg"></div></div>`;
      const unfit = fillHeight($('.qsplit', body));
      const dv = mountDwgViewer($('#qdwg'), d.img, { alt: `밀링 도면 ${d.no}`, areas: 'mill', area: 'both', foldable: true });
      mountQuiz($('#qhost'), d, {
        simHref: simHref(d),
        onFinish: (score, total) => {
          const old = store.get(`quiz:${d.key}`, null);
          if (!old || score / total > old.score / old.total) store.set(`quiz:${d.key}`, { score, total });
        },
      });
      cl = () => { dv.destroy(); unfit(); };
    } else {
      body.innerHTML = `<div class="two"><div class="card">${machiningInfo(d)}</div>
        <div class="card"><h3>공구 (공구 보정 화면)</h3>${toolTable()}
        <p class="small muted">엔드밀은 바닥 날이 있는 ø10. 공구경 보정 G41 D03 을 쓰면 도면 좌표 그대로 프로그램할 수 있습니다.</p></div></div>`;
    }
  };
  $$('.tabs button').forEach((b) => b.onclick = () => show(b.dataset.t));
  show(tab);
  return () => { if (unmount3d) unmount3d(); if (cl) cl(); };
}

// ---------- 시뮬레이터
function template(d) {
  return [
    '%',
    `O${p2(d.no).padStart(4, '0')} (도면 ${d.no});`,
    `(소재 ${d.W}x${d.H}x${d.t}, 원점 X0 Y0 Z0 = 소재 왼쪽 아래 윗면)`,
    'G40 G49 G80;',
    'G91 G28 Z0.;',
    'G28 X0. Y0.;',
    '',
    '(여기에 T01 센터드릴 G81 - T02 드릴 G83 - T03 엔드밀 윤곽 G41 · 포켓 순서로 작성하세요)',
    '',
    'G91 G28 Z0.;',
    'G28 X0. Y0.;',
    'M05;',
    'M30;',
    '%',
  ].join('\n');
}

function normLine(s) { return s.replace(/\([^)]*\)/g, '').replace(/\s+/g, '').replace(/;+$/, '').toUpperCase(); }
function diffLines(a, b) {
  const A = a.split('\n'), B = b.split('\n');
  const na = A.map(normLine), nb = B.map(normLine);
  const n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = na[i] === nb[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && na[i] === nb[j]) { out.push(['same', B[j]]); i++; j++; }
    else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { out.push(['add', B[j]]); j++; }
    else { out.push(['del', A[i]]); i++; }
  }
  return out.filter(([k, t]) => !(k !== 'same' && !t.trim()));
}

function pageSim(d) {
  const isDrill = !!d.isDrill;
  document.title = isDrill ? `${d.name} · 밀링과 친해지기` : `도면 ${d.no} 시뮬레이터 · 컴퓨터응용밀링기능사`;
  app.className = 'wide';
  const pkey = `prog:${d.key}`;
  const blank = isDrill ? d.template : template(d);
  const getText = () => store.get(pkey, null) ?? blank;
  const nextD = isDrill ? ALL_DRILLS[ALL_DRILLS.indexOf(d) + 1] : null;
  let speed = store.get('speed', 10);

  app.innerHTML = `
    <div class="simbar">
      <h1>${isDrill ? `${d.name} · ${esc(d.title)}` : `도면 ${d.no} · 머시닝센터 시뮬레이터`}</h1>
      <button class="btn sm" id="bDwg">${isDrill ? '문제 그림' : '도면 보기'}</button>
      ${isDrill ? `<a class="btn sm" href="#/basic">← 친해지기 목록</a>${nextD ? `<a class="btn sm" href="${drillHref(nextD)}">다음 문제 →</a>` : ''}` : `<a class="btn sm" href="${dHref(d, 'quiz')}">퀴즈</a><a class="btn sm" href="${dHref(d, 'info')}">가공 정보</a>`}
      <a class="btn sm" href="#/help" target="_blank" rel="noopener">G코드 도움말</a>
    </div>
    <div class="mobile-tabs"><button data-mt="code" class="on">코드 작성</button><button data-mt="view">가공 화면 · 결과</button></div>
    <div class="sim">
      <section class="pane" id="pCode">
        <div class="pane-h">
          <b class="pane-t">NC 프로그램</b>
          <span style="flex:1"></span>
          <button class="btn sm" id="bModel">${isDrill ? '정답 보기' : '모범 답안'}</button>
          <button class="btn sm" id="bReset" title="빈 틀로 되돌리기">새로</button>
          <button class="btn sm kp-toggle" id="bKp">NC 키패드</button>
        </div>
        ${isDrill ? `<div class="dtask" id="dtask">
          <div class="dt-h"><span class="dt-code">${d.code}</span><b>${d.level}단계 · ${esc(d.title)}</b><span style="flex:1"></span><button class="btn sm" id="bFold" aria-expanded="true">접기</button></div>
          <div class="dt-body"><p class="dt-goal">${d.goal}</p>${drillSketch(d)}<ol class="dt-hints" id="hints"></ol></div>
          <div class="dt-bar"><span id="blankCnt" class="dt-cnt"></span><span style="flex:1"></span><button class="btn sm" id="bHint">힌트 보기</button><button class="btn sm primary" id="bNextBlank">다음 빈칸 ▶</button></div>
        </div>` : ''}
        <div class="edhost" id="edhost"></div>
        <div class="msgs" id="msgs"></div>
      </section>
      <section class="pane hide-m" id="pView">
        <div class="viewwrap"><canvas id="cv" aria-label="위에서 본 가공 화면"></canvas>
          <div class="dro" id="dro"></div>
          <div class="legend"><i style="border-color:var(--feed)"></i>절삭 <i style="border-color:var(--rapid);border-top-style:dashed"></i>급속 <i style="border-color:var(--ghost);border-top-style:dashed"></i>도면</div>
          <div class="banner" id="banner" hidden></div>
        </div>
        <div class="secwrap"><canvas id="cs" aria-label="단면 화면"></canvas></div>
        <div class="ctrl">
          <button class="btn primary" id="bPlay" title="실행 / 일시정지">▶ 실행</button>
          <button class="btn icon" id="bStep" title="단일 블록 실행">⏭ 한 블록</button>
          <button class="btn icon" id="bEnd" title="끝까지 바로 실행하고 채점">⏩ 끝까지</button>
          <button class="btn icon" id="bRew" title="처음으로">↺</button>
          <label>속도 <select id="speed">${[1, 2, 5, 10, 30, 100].map((v) => `<option value="${v}">×${v}</option>`).join('')}</select></label>
          <span class="sp"></span>
          <label><input type="checkbox" id="cPath" checked> 경로</label>
          <label><input type="checkbox" id="cGhost" checked> 도면</label>
          <label title="공구경 보정 전, 프로그램에 쓴 좌표"><input type="checkbox" id="cProg"> 지령 경로</label>
          <button class="btn sm" id="b3d">3D</button>
          <button class="btn sm" id="bFit">맞춤</button>
        </div>
        <div class="result" id="result"></div>
      </section>
    </div>`;

  const ed = new NCEditor($('#edhost'), { onChange: () => { dirty = true; saveSoon(); updateBlanks(); } });
  const view = new SimView($('#cv'), $('#cs'));
  view.target = makeTarget(d);
  view.onPick = (y) => { view.secY = y; view.draw(); };
  let job = null, playing = false, single = false, dirty = true, raf = 0, last = 0, saveT = 0;
  $('#speed').value = String(speed);

  const save = () => { clearTimeout(saveT); store.set(pkey, ed.value); };
  const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(save, 400); };

  // 친해지기: 빈칸(□)·힌트
  let hintN = 0;
  const blankCount = () => (ed.value.match(/□/g) || []).length;
  function updateBlanks() {
    if (!isDrill) return;
    const n = blankCount(), el = $('#blankCnt');
    el.textContent = n ? `빈칸 ${n}개 남음` : '빈칸을 모두 채웠습니다 ✓ ▶ 실행!';
    el.classList.toggle('ok', !n);
  }
  function renderHints() {
    if (!isDrill) return;
    $('#hints').innerHTML = d.hints.slice(0, hintN).map((h) => `<li>${h}</li>`).join('');
    $('#bHint').textContent = hintN < d.hints.length ? `힌트 보기 (${hintN}/${d.hints.length})` : '힌트 모두 열림';
    $('#bHint').disabled = hintN >= d.hints.length;
  }
  function nextBlank(fromStart = false) {
    const ta = ed.ta, v = ta.value;
    let i = fromStart ? -1 : v.indexOf('□', ta.selectionEnd);
    if (i < 0) i = v.indexOf('□');
    if (i < 0) { toast('빈칸을 모두 채웠습니다'); return; }
    mobileTab('code');
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(i, i + 1);
    ed.scrollTo(v.slice(0, i).split('\n').length - 1);
  }
  function blanksReady() {
    if (!isDrill || !blankCount()) return true;
    nextBlank(true);
    toast(`빈칸(□)이 ${blankCount()}개 남아 있습니다 — 모두 채운 뒤 실행하세요`, 3500);
    return false;
  }

  // 메시지
  const lvName = { error: '알람', warn: '경고', info: '참고' };
  let blankBuild = false;
  const allMsgs = () => (job && !blankBuild ? job.messages() : []);
  function showMsgs() {
    if (blankBuild) {
      $('#msgs').innerHTML = `<div class="msg info"><span class="lv">안내</span><span class="ln"></span><span>빈칸(□)을 모두 채우고 ▶ 실행하면 문법 검사 결과가 여기에 나옵니다.</span></div>`;
      ed.setMarks([]);
      return;
    }
    const rank = { error: 0, warn: 1, info: 2 };
    const ms = allMsgs().slice().sort((a, b) => rank[a.level] - rank[b.level] || a.line - b.line);
    $('#msgs').innerHTML = ms.map((m, k) => `<div class="msg ${m.level}" data-k="${k}"><span class="lv">${lvName[m.level]}</span><span class="ln">${m.line + 1}행</span><span>${esc(m.text)}</span></div>`).join('');
    $$('#msgs .msg').forEach((el) => el.onclick = () => { mobileTab('code'); ed.focusLine(ms[+el.dataset.k].line); });
    ed.setMarks(ms);
  }

  function banner(text, kind = 'info', ms = 0) {
    const b = $('#banner');
    b.textContent = text;
    b.className = 'banner ' + kind;
    b.hidden = false;
    clearTimeout(banner._t);
    if (ms) banner._t = setTimeout(() => { b.hidden = true; }, ms);
  }
  const hideBanner = () => { $('#banner').hidden = true; };
  function updateDro() {
    if (!job) { $('#dro').innerHTML = '프로그램을 작성하고 <b>▶ 실행</b>'; return; }
    const s = job.state();
    const tool = TOOLS[s.tool];
    $('#dro').innerHTML = `<div class="big">X <b>${s.x.toFixed(3)}</b> Y <b>${s.y.toFixed(3)}</b></div>
      <div class="big">Z <b>${s.z.toFixed(3)}</b> <small>(공구 끝)</small></div>
      <div>${s.tool ? `T${p2(s.tool)} ${tool ? tool.name : ''}` : '공구 없음'}${s.comp ? ' · G41/42 보정' : ''}</div>
      <div>S ${s.sp ? s.rpm + ' rpm' : '정지'}  F ${s.kind === 'G00' ? '급속' : s.f}${s.cool ? '  절삭유' : ''}</div>
      <div>${s.line != null ? (s.line + 1) + '행' : ''}  ${mmss(s.time)} / ${mmss(job.total)}</div>`;
  }

  // 실행
  function build() {
    save();
    blankBuild = !!(isDrill && blankCount());
    job = new Job(d, blankBuild ? '' : ed.value);
    dirty = false;
    view.setJob(job, false);
    $('#result').classList.remove('show');
    hideBanner();
    showMsgs();
    if (job.res.alarm) banner('프로그램에 알람이 있습니다 — 알람 위치까지만 가공합니다', 'error', 4000);
  }
  function setPlayBtn() { $('#bPlay').textContent = playing ? '⏸ 일시정지' : '▶ 실행'; }
  function stop() { playing = false; cancelAnimationFrame(raf); setPlayBtn(); }
  function frame(t) {
    if (!playing) return;
    const dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
    last = t;
    const ev = job.run(dt * speed, { singleBlock: single });
    afterRun(ev);
    if (playing) raf = requestAnimationFrame(frame);
  }
  function afterRun(ev) {
    const s = job.state();
    ed.setCurrent(job.done ? -1 : (s.line ?? -1), playing || single);
    view.draw();
    updateDro();
    if (ev === 'block') stop();
    else if (ev === 'stop') { stop(); banner('M00 프로그램 정지 — ▶ 실행 으로 계속', 'info', 3000); }
    else if (ev === 'alarm') { stop(); showMsgs(); showAlarm(); }
    else if (ev === 'done') { stop(); showMsgs(); finishGrade(); }
  }
  function play() {
    if (playing) { stop(); return; }
    if (!blanksReady()) return;
    if (!job || dirty || job.done) build();
    single = false; playing = true; last = 0;
    setPlayBtn();
    mobileTab('view');
    raf = requestAnimationFrame(frame);
  }
  function stepBlock() {
    if (playing) stop();
    if (!blanksReady()) return;
    if (!job || dirty || job.done) build();
    single = true; playing = true; last = 0;
    mobileTab('view');
    setPlayBtn();
    raf = requestAnimationFrame(frame);
  }
  function toEnd() {
    stop();
    if (!blanksReady()) return;
    if (!job || dirty || job.done) build();
    afterRun(job.finish());
    mobileTab('view');
  }
  function showAlarm() {
    const a = job.alarm;
    banner(`알람 (${a.line + 1}행): ${a.text}`, 'error');
    ed.setCurrent(a.line, true);
    $('#result').classList.add('show');
    $('#result').innerHTML = `<div class="score"><div class="num ng">알람</div><div><b>${esc(a.text)}</b><div class="muted small">프로그램 ${a.line + 1}행. 메시지 목록(코드 작성 화면)을 눌러 위치를 확인하고 고친 뒤 다시 실행하세요.</div></div></div>`;
  }
  function finishGrade() {
    const g = gradeJob(d, job);
    view.setErrors(g.bad);
    const best = store.get(`best:${d.key}`, null);
    if (!best || g.score > best.score || (g.pass && !best.pass)) store.set(`best:${d.key}`, { score: g.score, pass: g.pass, at: Date.now() });
    const nWarn = job.messages().filter((m) => m.level === 'warn').length;
    const left = isDrill ? DRILLS.length - drillsPassed() : 0;
    const after = !isDrill ? '' : g.pass
      ? (nextD ? `<p class="drill-next"><a class="btn primary" href="${drillHref(nextD)}">다음 문제: ${nextD.name} →</a></p>`
        : left ? `<p class="drill-next">마지막 문제까지 왔습니다. 아직 통과하지 못한 문제가 ${left}개 있어요. <a class="btn primary" href="${drillHref(nextDrill())}">${nextDrill().name} 풀러 가기 →</a></p>`
        : `<p class="drill-next">친해지기 ${DRILLS.length}문제를 모두 마쳤습니다! <a class="btn primary" href="#/list">시험 도면에 도전하기 →</a></p>`)
      : '<p class="drill-next small muted">힌트를 열어 보거나, 빨강·노랑 부분의 위치를 확인해 고친 뒤 다시 실행하세요.</p>';
    $('#result').classList.add('show');
    $('#result').innerHTML = `
      <div class="score"><div class="num ${g.pass ? 'ok' : 'ng'}">${g.score}점</div>
        <div><b>${g.pass ? (isDrill ? '통과! 잘했습니다 🎉' : '정답! 도면과 일치합니다 🎉') : '도면과 다른 곳이 있습니다'}</b>
        <div class="muted small">깎아야 할 곳 ${(g.coverage * 100).toFixed(1)}% 깎음 · 가공 시간 ${mmss(job.total)}${nWarn ? ` · 경고 ${nWarn}건 (메시지 확인)` : ''}</div></div></div>
      ${g.shapeErrors.length ? `<div class="small errlist"><b>형상 오류</b> (화면의 <span class="sw red"></span>빨강 = 더 깎임, <span class="sw yel"></span>노랑 = 덜 깎임) — 누르면 그 위치 단면을 봅니다:<br>${g.shapeErrors.slice(0, 8).map((e, k) => `<a href="#" data-e="${k}">· ${e.where} <b>${e.kind}</b> X${e.x.toFixed(1)} Y${e.y.toFixed(1)} 부근, 넓이 ${e.area.toFixed(1)}mm², 최대 ${e.err > 0 ? '+' : ''}${e.err.toFixed(2)}mm</a>`).join('<br>')}${g.shapeErrors.length > 8 ? '<br>…' : ''}</div>` : ''}
      <table class="rtable"><thead><tr><th>항목</th><th>목표</th><th>측정</th><th></th></tr></thead><tbody>
      ${g.items.map((i) => `<tr class="${i.ok ? '' : 'ngrow'}"><td>${esc(i.label)}<span class="pos">${esc(i.group)}</span></td><td>${esc(i.target)}</td><td>${esc(i.measured)}</td><td class="${i.ok ? 'ok' : 'ng'}">${i.ok ? '✓' : '✗'}</td></tr>`).join('')}
      </tbody></table>
      ${after}
      <p class="small muted">허용: 깊이 ±0.03, 형상은 0.1mm 칸마다 비교(경계 0.2mm 제외). ø10 엔드밀이 들어갈 수 없는 안쪽 모서리(R5 미만)는 남아도 됩니다.</p>`;
    $$('#result [data-e]').forEach((a) => a.onclick = (ev) => {
      ev.preventDefault();
      const e = g.shapeErrors[+a.dataset.e];
      view.secY = Math.round(e.y * 10) / 10;
      view.draw();
    });
    if (g.pass) banner(isDrill ? '통과! 다음 단계로 가 보세요' : '정답입니다! 도면과 일치합니다', 'ok', 4000);
    else banner(`채점 ${g.score}점 — 결과표와 빨강·노랑 영역을 확인하세요`, 'error', 4000);
  }

  function mobileTab(k) {
    $$('.mobile-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.mt === k));
    $('#pCode').classList.toggle('hide-m', k !== 'code');
    $('#pView').classList.toggle('hide-m', k !== 'view');
    if (k === 'view') requestAnimationFrame(() => view.resize());
  }
  $$('.mobile-tabs button').forEach((b) => b.onclick = () => mobileTab(b.dataset.mt));

  $('#speed').onchange = (e) => { speed = +e.target.value; store.set('speed', speed); };
  $('#bPlay').onclick = play;
  $('#bStep').onclick = stepBlock;
  $('#bEnd').onclick = toEnd;
  $('#bRew').onclick = () => { stop(); build(); view.fit(); updateDro(); ed.setCurrent(-1); };
  $('#cPath').onchange = (e) => { view.showPath = e.target.checked; view.draw(); };
  $('#cGhost').onchange = (e) => { view.showGhost = e.target.checked; view.draw(); };
  $('#cProg').onchange = (e) => { view.showProg = e.target.checked; view.draw(); };
  $('#bFit').onclick = () => view.fit('work');
  $('#b3d').onclick = () => {
    let un = null;
    openModal(`<h2>3D 보기 · ${isDrill ? d.name : '도면 ' + d.no}</h2><div id="v3m"><div class="v3d" style="display:flex;align-items:center;justify-content:center"><span class="muted">불러오는 중…</span></div></div>
      <p class="small muted">[내 가공 결과] = 지금 시뮬레이션 화면의 소재, [도면 형상] = 목표 모양.</p>`, (b) => {
      import('./viewer3d.js').then((m) => { if ($('#v3m', b)) un = m.mountViewer($('#v3m', b), d, { stock: job ? job.stock : null }); })
        .catch(() => { const h = $('#v3m', b); if (h) h.innerHTML = '<div class="card">3D 보기를 불러오지 못했습니다 (인터넷 연결 확인).</div>'; });
    }, { wide: true, onClose: () => { if (un) un(); } });
  };
  let kp = false;
  $('#bKp').onclick = () => { kp = !kp; ed.setKeypad(kp); $('#bKp').classList.toggle('on', kp); };
  $('#bReset').onclick = () => {
    if (!confirm(isDrill ? '프로그램을 처음 빈칸 상태로 되돌릴까요?' : '프로그램을 지우고 빈 틀로 되돌릴까요?')) return;
    ed.value = blank;
    dirty = true; save();
    hintN = 0; renderHints(); updateBlanks();
  };
  let dwgView = null;
  $('#bDwg').onclick = () => {
    if (isDrill) {
      openModal(`<h2>${d.name} · ${esc(d.title)}</h2><p>${d.goal}</p><div class="sketch-big">${drillSketch(d, { big: true })}</div>
        <p class="small muted">원점 X0 Y0 Z0 = 소재 왼쪽 아래 윗면. 점 옆의 숫자가 프로그램에 쓰는 (X, Y) 좌표입니다.</p>`, () => {}, { wide: true });
      return;
    }
    let dv = null;
    openModal(`<h2>도면 ${d.no}</h2><div class="dwgmodal"></div>`, (b) => {
      dv = mountDwgViewer($('.dwgmodal', b), d.img, { alt: `밀링 도면 ${d.no}`, areas: 'mill', area: 'both' });
      dv.setView(dwgView);
    }, { wide: true, onClose: () => { if (dv) { dwgView = dv.getView(); dv.destroy(); } } });
  };
  $('#bModel').onclick = () => openModel();
  if (isDrill) {
    $('#bNextBlank').onclick = () => nextBlank();
    $('#bHint').onclick = () => { hintN = Math.min(d.hints.length, hintN + 1); renderHints(); };
    $('#bFold').onclick = () => {
      const f = $('#dtask').classList.toggle('fold');
      $('#bFold').textContent = f ? '펼치기' : '접기';
      $('#bFold').setAttribute('aria-expanded', String(!f));
    };
  }

  function openModel() {
    save();
    const gate = !store.get(`seenModel:${d.key}`, false);
    const model = (isDrill ? d.answer : d.program).replace(/\n$/, '');
    openModal(`<h2>${isDrill ? `정답 · ${d.name}` : `모범 답안 · 도면 ${d.no}`}</h2>
      <div id="mgate" ${gate ? '' : 'hidden'}><p>${isDrill ? '먼저 힌트를 보면서 스스로 채워 보세요. 정답을 바로 보면 연습 효과가 줄어듭니다.' : '먼저 스스로 작성해 보세요. 모범 답안을 보면 학습 효과가 줄어듭니다.'}</p><button class="btn primary" id="mShow">그래도 보기</button></div>
      <div id="mbody" ${gate ? 'hidden' : ''}>
        <div class="row" style="margin-bottom:8px">
          <label class="small"><input type="radio" name="mv" value="diff" checked> 내 프로그램과 비교</label>
          <label class="small"><input type="radio" name="mv" value="full"> 모범 답안만</label>
          <span style="flex:1"></span><button class="btn sm" id="mCopy">편집기에 넣기</button></div>
        <div id="mview"></div>
        <p class="small muted">비교: <span style="color:var(--ok)">+ 초록</span> = 모범 답안에만 있는 줄, <span style="color:var(--ng)">− 빨강</span> = 내 프로그램에만 있는 줄 (공백·주석은 무시). 모범 답안 말고도 정답이 되는 방법은 여러 가지입니다.${isDrill ? '' : ' 잔삭 부분은 컴퓨터가 계산한 공구 중심 좌표라 숫자가 복잡합니다 — 직접 쓸 때는 더 단순하게 나누어도 됩니다.'}</p>
      </div>`, (box) => {
      const render = () => {
        const mode = $('input[name=mv]:checked', box).value;
        if (mode === 'full') $('#mview', box).innerHTML = `<div class="diff">${model.split('\n').map((l) => `<div class="same" style="color:var(--text)">${esc(l)}</div>`).join('')}</div>`;
        else $('#mview', box).innerHTML = `<div class="diff">${diffLines(ed.value, model).map(([k, t]) => `<div class="${k}">${esc(t) || ' '}</div>`).join('')}</div>`;
      };
      $$('input[name=mv]', box).forEach((r) => r.onchange = render);
      const ms = $('#mShow', box);
      if (ms) ms.onclick = () => { store.set(`seenModel:${d.key}`, true); $('#mgate', box).hidden = true; $('#mbody', box).hidden = false; };
      $('#mCopy', box).onclick = () => {
        if (!confirm('편집기 내용을 모범 답안으로 바꿀까요? (지금 내용은 사라집니다)')) return;
        ed.value = model;
        store.set(pkey, model);
        updateBlanks();
        dirty = true;
        render();
        toast('모범 답안을 편집기에 넣었습니다');
      };
      render();
    });
  }

  ed.value = getText();
  updateBlanks();
  renderHints();
  build();
  view.fit();
  updateDro();
  const onKey = (e) => {
    if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) { e.preventDefault(); play(); }
  };
  document.addEventListener('keydown', onKey);
  window.addEventListener('pagehide', save);
  return () => { save(); stop(); view.destroy(); document.removeEventListener('keydown', onKey); window.removeEventListener('pagehide', save); };
}

// ---------- 도움말
function pageHelp() {
  document.title = 'G코드 도움말 · 컴퓨터응용밀링기능사 실기 연습실';
  app.innerHTML = helpHtml(DRAWINGS[0]);
  return null;
}

route();
