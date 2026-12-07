// 인벤터 따라하기: 도면별 단계 넘기기 + 스케치가 그려지는 애니메이션 + 단계마다 '했어요' 체크
//   데이터 inv/NN.json 은 tools/gen_inventor_web.py 가 만든다 (설명서 PDF 와 같은 내용)
import { INV } from './data/inv_index.js';

const p2 = (n) => String(n).padStart(2, '0');
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const cache = new Map();

export const invInfo = (no) => INV[no] || null;

/** 진행: 확인한 단계 수 / 확인할 단계 수 */
export function invProgress(store, d) {
  const info = INV[d.no];
  if (!info) return null;
  const s = store.get(`inv:${d.key}`, null);
  const done = s ? Object.keys(s.done || {}).length : 0;
  return { done: Math.min(done, info.n), n: info.n, started: !!s };
}

function load(no) {
  if (!cache.has(no)) {
    cache.set(no, fetch(`inv/${p2(no)}.json?v=${INV[no].v}`).then((r) => {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).catch((e) => { cache.delete(no); throw e; }));
  }
  return cache.get(no);
}

/** 첫 화면 소개: '선 그리기' 그림이 되풀이해서 그려진다 */
export function mountInvDemo(host, no) {
  if (!host || !INV[no]) return null;
  let alive = true, timer = null;
  load(no).then((j) => {
    if (!alive) return;
    const st = j.steps.find((x) => x.title === '선 그리기') || j.steps.find((x) => x.fig);
    if (!st) return;
    const ks = [...st.fig.matchAll(/--k:(\d+)/g)].map((m) => +m[1]);
    const T = ((ks.length ? Math.max(...ks) + 1 : 1) * st.dt + st.dt * 2.2 + 3.5) * 1000;
    const draw = () => { host.innerHTML = `<div class="invfig" style="--dt:${st.dt}">${st.fig}</div><p class="small muted" style="margin:4px 6px 0">도면 ${no} · ${st.kicker} · ${st.title}</p>`; };
    draw();
    if (!reduced()) timer = setInterval(() => { if (document.visibilityState === 'visible') draw(); }, T);
  }).catch(() => {});
  return () => { alive = false; clearInterval(timer); };
}

/**
 * 도면 페이지의 '인벤터 따라하기' 탭
 * @param host 넣을 곳  @param d 도면  @param opt { store, links: { d3, sim, next } }
 */
export function mountInventor(host, d, { store, links = {}, start = 0 }) {
  const key = `inv:${d.key}`;
  let alive = true, data = null, cur = 0, auto = false, autoT = null, view = 'fig';
  const get = () => store.get(key, { done: {}, cur: 0 });
  const put = (f) => { const s = get(); f(s); store.set(key, s); };

  if (!INV[d.no]) { host.innerHTML = '<div class="card">이 도면의 인벤터 설명이 아직 없습니다.</div>'; return () => {}; }
  host.innerHTML = '<div class="card inv-loading">설명 불러오는 중…</div>';
  load(d.no).then((j) => {
    if (!alive) return;
    data = j;
    cur = Math.min(Math.max(0, start ? start - 1 : (get().cur || 0)), j.steps.length - 1);
    if (start) put((s) => { s.cur = cur; });
    setHash();
    render(false);
  }).catch(() => {
    if (alive) host.innerHTML = '<div class="card">설명을 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 열어 주세요.</div>';
  });

  const isDone = (st) => !!(get().done || {})[st.id];
  const stepState = (i) => (isDone(data.steps[i]) ? 'ok' : '');
  const chipState = (c) => {
    const ss = data.steps.filter((s) => s.chip === c && s.check !== 'none');
    if (!ss.length) return '';
    return ss.every(isDone) ? 'ok' : (ss.some(isDone) ? 'part' : '');
  };

  function figHtml(st) {
    const hasFig = !!st.fig, hasImg = !!st.img;
    const v = hasFig && hasImg ? view : (hasFig ? 'fig' : 'img');
    const tabs = hasFig && hasImg ? `<div class="inv-vtabs" role="tablist">
        <button role="tab" data-v="fig" class="${v === 'fig' ? 'on' : ''}">스케치 그림</button>
        <button role="tab" data-v="img" class="${v === 'img' ? 'on' : ''}">인벤터 화면</button></div>` : '';
    const body = v === 'fig'
      ? `<div class="invfig">${st.fig}</div>`
      : `<div class="invimg"><img src="${st.img.src}" width="${st.img.w}" height="${st.img.h}" alt="${st.cap || ''}"></div>`;
    const bar = v === 'fig'
      ? `<div class="inv-figbar"><button class="btn sm" data-a="replay" title="그림을 처음부터 다시 그립니다">↻ 다시 보기</button><span class="small muted">${legend(st)}</span></div>`
      : `<div class="inv-figbar"><span class="small muted">${st.cap || ''}</span></div>`;
    return tabs + body + bar;
  }
  function legend(st) {
    if (/자르기|모깎기/.test(st.title)) return '<i class="ilg del"></i>지울 부분 <i class="ilg fm"></i>모깎기';
    if (/잘라내기/.test(st.title)) return '<i class="ilg cut"></i>프로파일(깎는 곳)';
    return '<i class="ilg new"></i>이번에 그릴 것 <i class="ilg old"></i>앞에서 그린 것';
  }

  function checkHtml(st) {
    if (st.check === 'none') return summary();
    return `<label class="inv-tick${isDone(st) ? ' ok' : ''}"><input type="checkbox" data-a="tick"${isDone(st) ? ' checked' : ''}>
      <span><b>했어요</b> — 인벤터에서 이 단계를 마쳤습니다</span></label>`;
  }

  /** 마지막 '완성' 단계: 마친 단계 수 + 아직 안 한 단계로 가는 버튼 */
  function summary() {
    const all = data.steps.map((x, i) => [x, i]).filter(([x]) => x.check !== 'none');
    const left = all.filter(([x]) => !isDone(x));
    const nextL = links.next ? `<a class="btn primary" href="${links.next}">다음 도면 따라하기 →</a>` : '';
    return `<p class="inv-done">마친 단계 <b>${all.length - left.length}</b> / ${all.length}${left.length ? '' : ' — 모두 마쳤습니다! 🎉'}</p>
      ${left.length ? `<div class="inv-left"><span class="small muted">아직 체크 안 한 단계</span>${left.map(([x, i]) => `<button class="btn sm" data-go="${i}">${i + 1}. ${x.title}</button>`).join('')}</div>` : ''}
      <div class="row">${nextL}${links.d3 ? `<a class="btn" href="${links.d3}">3D 모델과 비교</a>` : ''}${links.sim ? `<a class="btn" href="${links.sim}">NC 프로그램 · 시뮬레이션 →</a>` : ''}
      <a class="btn" href="${data.pdf}" download="${data.pdfName}">PDF 설명서 내려받기</a></div>`;
  }

  function render(scroll = true) {
    if (!alive || !data) return;
    const st = data.steps[cur];
    const n = data.steps.length;
    host.innerHTML = `<div class="inv">
      <div class="inv-top">
        <div class="inv-chips">${data.chips.map((c, i) => `<button class="ichip ${chipState(i)}${st.chip === i ? ' on' : ''}" data-c="${i}">${c}</button>`).join('<i class="ich-sep" aria-hidden="true"></i>')}</div>
        <a class="btn sm" href="${data.pdf}" download="${data.pdfName}" title="같은 내용의 인쇄용 설명서 (A4)">PDF ⬇</a>
      </div>
      <div class="inv-dots" aria-label="단계 ${cur + 1} / ${n}">${data.steps.map((x, i) => `<button class="idot ${stepState(i)}${i === cur ? ' on' : ''}" data-i="${i}" title="${i + 1}. ${x.title}" aria-label="${i + 1}단계 ${x.title}"></button>`).join('')}</div>
      <div class="inv-main" style="--dt:${st.dt || 0.4}">
        <div class="inv-figbox">${figHtml(st)}</div>
        <div class="inv-text">
          <small class="inv-kick">${st.kicker}</small>
          <h2>${st.title}<span class="inv-count">${cur + 1} / ${n}</span></h2>
          <div class="inv-html">${st.html}</div>
          <div class="inv-check">${checkHtml(st)}</div>
        </div>
      </div>
      <div class="inv-nav">
        <button class="btn" data-a="prev"${cur ? '' : ' disabled'}>◀ 이전</button>
        <button class="btn${auto ? ' on' : ''}" data-a="auto" title="그림이 그려지는 모습을 차례로 자동으로 넘겨 봅니다">${auto ? '⏸ 멈춤' : '⏵ 자동 재생'}</button>
        <button class="btn primary" data-a="next"${cur < n - 1 ? '' : ' disabled'}>${nextLabel(st)}</button>
      </div>
    </div>`;
    if (scroll) {
      const top = $('.inv', host).getBoundingClientRect().top;
      if (top < 0 || top > innerHeight * 0.6) $('.inv', host).scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' });
    }
    bind();
    if (auto) scheduleAuto();
  }

  const nextLabel = (st) => (st.check !== 'none' && !isDone(st) ? '했어요 · 다음 ▶' : '다음 ▶');

  function setHash() {
    // 주소에 단계 번호: #/d/7/inv/5 (선생님이 단계 주소를 나눠 줄 수 있게)
    if (/^#\/d\/\d+\/inv/.test(location.hash)) history.replaceState(null, '', `#/d/${d.no}/inv/${cur + 1}`);
  }

  function go(i, keepView = false) {
    if (!data) return;
    cur = Math.max(0, Math.min(data.steps.length - 1, i));
    if (!keepView) view = 'fig';
    put((s) => { s.cur = cur; });
    setHash();
    render();
  }

  function animTime(st) {
    if (!st.fig) return 0.8;
    const ks = [...st.fig.matchAll(/--k:(\d+)/g)].map((m) => +m[1]);
    const nk = ks.length ? Math.max(...ks) + 1 : 1;
    return nk * (st.dt || 0.4) + (st.dt || 0.4) * 2.2 + 0.4;
  }
  function scheduleAuto() {
    clearTimeout(autoT);
    const st = data.steps[cur];
    const read = 3.2 + Math.min(6, st.html.replace(/<[^>]+>/g, '').length / 90);
    autoT = setTimeout(() => {
      if (!alive || !auto) return;
      if (cur < data.steps.length - 1) go(cur + 1);
      else { auto = false; render(false); }
    }, (animTime(st) + read) * 1000);
  }
  function stopAuto() { auto = false; clearTimeout(autoT); }

  function bind() {
    const root = $('.inv', host);
    root.onclick = (e) => {
      const b = e.target.closest('button, a');
      if (!b || !root.contains(b)) return;
      if (b.dataset.i != null) { stopAuto(); go(+b.dataset.i); return; }
      if (b.dataset.go != null) { stopAuto(); go(+b.dataset.go); return; }
      if (b.dataset.c != null) { stopAuto(); go(data.steps.findIndex((x) => x.chip === +b.dataset.c)); return; }
      if (b.dataset.v) { view = b.dataset.v; render(false); return; }
      const a = b.dataset.a;
      if (a === 'prev') { stopAuto(); go(cur - 1); }
      else if (a === 'next') { stopAuto(); next(); }
      else if (a === 'auto') { auto = !auto; if (!auto) clearTimeout(autoT); render(false); }
      else if (a === 'replay') { const f = $('.invfig', root); if (f) { const h = f.innerHTML; f.innerHTML = ''; void f.offsetWidth; f.innerHTML = h; } replayRows(root); }
    };
    const tick = $('input[data-a="tick"]', root);
    if (tick) tick.onchange = () => {
      const st = data.steps[cur];
      put((s) => { s.done = s.done || {}; if (tick.checked) s.done[st.id] = true; else delete s.done[st.id]; });
      tick.closest('label').classList.toggle('ok', tick.checked);
      $('[data-a="next"]', root).textContent = nextLabel(st);
      refreshMarks();
    };
  }

  function replayRows(root) {
    $$('tr.kr', root).forEach((tr) => { tr.style.animation = 'none'; void tr.offsetWidth; tr.style.animation = ''; });
  }

  function refreshMarks() {
    $$('.idot', host).forEach((b, i) => b.classList.toggle('ok', isDone(data.steps[i])));
    $$('.ichip', host).forEach((b, i) => { b.classList.remove('ok', 'part'); const c = chipState(i); if (c) b.classList.add(c); });
  }

  function next() {
    const st = data.steps[cur];
    if (st.check !== 'none' && !isDone(st)) put((s) => { s.done = s.done || {}; s.done[st.id] = true; });
    go(cur + 1);
  }

  const onKey = (e) => {
    if (!data || e.altKey || e.ctrlKey || e.metaKey) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
    if (e.key === 'ArrowRight') { stopAuto(); next(); }
    else if (e.key === 'ArrowLeft') { stopAuto(); go(cur - 1); }
  };
  document.addEventListener('keydown', onKey);
  return () => { alive = false; stopAuto(); document.removeEventListener('keydown', onKey); };
}
