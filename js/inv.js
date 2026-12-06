// 인벤터 따라하기: 도면별 단계 넘기기 + 스케치가 그려지는 애니메이션 + 체적으로 확인
//   데이터 inv/NN.json 은 tools/gen_inventor_web.py 가 만든다 (설명서 PDF 와 같은 내용)
import { INV } from './data/inv_index.js';

const p2 = (n) => String(n).padStart(2, '0');
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const num = (v) => (+v).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const sgn = (v) => (v > 0 ? '+' : '') + (+v).toLocaleString('ko-KR', { maximumFractionDigits: 3 });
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

/** 체적 판정: 정답 · 거의 · 틀림 + 짐작되는 원인 */
export function judgeVolume(v, info) {
  const diff = v - info.exp;
  if (Math.abs(diff) <= 1) return ['ok', `정답! 체적이 같습니다. <span class="small">(차이 ${sgn(diff)} mm³)</span>`];
  if (Math.abs(diff) <= 30) return ['near', `거의 맞아요 — 차이 <b>${sgn(diff)} mm³</b>. 소수 셋째 자리 치수나 모깎기 반지름, 빠진 접선을 확인해 보세요.`];
  if (info.prev && Math.abs(v - info.prev) <= 1) return ['ng', '앞 단계 체적과 같습니다. 아직 잘라내지 않았거나, 돌출 방향이 블록 바깥쪽입니다(방향 반전).'];
  if (info.prev && v > info.prev + 1) return ['ng', '앞 단계보다 체적이 커졌어요. 부울이 <b>접합</b>으로 되어 있거나 방향이 바깥쪽입니다. <b>잘라내기</b>로 바꾸세요.'];
  if (info.depth) {
    const area = info.prev ? (info.prev - info.exp) / info.depth : info.exp / info.depth;
    const d2 = info.prev ? (info.prev - v) / area : v / area;
    if (d2 > 0 && Math.abs(d2 * 2 - Math.round(d2 * 2)) < 0.02 && Math.abs(d2 - info.depth) > 0.2) {
      return ['ng', `깊이(거리 A)를 <b>${Math.round(d2 * 2) / 2}</b>(으)로 넣은 것 같아요. 이 단계의 깊이는 <b>${info.depth}</b>입니다.`];
    }
  }
  if (info.prev && v < info.prev && v > info.exp) return ['ng', `덜 깎였어요(차이 ${sgn(diff)} mm³). 프로파일에서 <b>초록 영역을 모두</b> 골랐는지, 스케치 치수가 표와 같은지 확인하세요.`];
  return ['ng', `차이 ${sgn(diff)} mm³ — 스케치 치수(표)와 깊이, 프로파일을 다시 확인하세요.`];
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

const parseVol = (s) => parseFloat(String(s).replace(/mm.*$/i, '').replace(/[,\s]/g, ''));

/**
 * 도면 페이지의 '인벤터 따라하기' 탭
 * @param host 넣을 곳  @param d 도면  @param opt { store, links: { d3, sim, next } }
 */
export function mountInventor(host, d, { store, links = {}, start = 0 }) {
  const key = `inv:${d.key}`;
  let alive = true, data = null, cur = 0, auto = false, autoT = null, view = 'fig';
  const get = () => store.get(key, { done: {}, vols: {}, cur: 0 });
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

  function checkHtml(st, i) {
    if (st.check === 'none') return summary();
    if (st.check === 'vol') {
      const info = data.vols[st.vol];
      const s = get();
      const mine = (s.vols || {})[st.vol];
      const ok = isDone(st);
      return `<div class="inv-vol${ok ? ' ok' : ''}">
        <label for="invVol"><b>체적으로 확인</b> <span class="small muted">iProperties › 물리적 › 체적</span></label>
        <div class="row"><input id="invVol" inputmode="decimal" autocomplete="off" placeholder="예: ${num(info.exp + 0.004).replace(/\.\d+$/, '.xxx')}" value="${mine ?? ''}"><span>mm³</span>
        <button class="btn primary" data-a="vol">확인</button></div>
        <p class="inv-vres" aria-live="polite">${ok ? `<span class="ok">✔ 확인 완료</span> — 정답 ${num(info.exp)} mm³` : ''}</p>
        <details class="small"><summary>정답 체적 보기</summary>${num(info.exp)} mm³ <span class="muted">(${info.name} ${info.desc} 후)</span></details>
      </div>`;
    }
    return `<label class="inv-tick${isDone(st) ? ' ok' : ''}"><input type="checkbox" data-a="tick"${isDone(st) ? ' checked' : ''}>
      <span><b>했어요</b> — 인벤터에서 이 단계를 마쳤습니다</span></label>`;
  }

  function summary() {
    const s = get();
    const rows = data.vols.map((v, k) => {
      const st = data.steps.find((x) => x.check === 'vol' && x.vol === k);
      const ok = st && isDone(st);
      const i = data.steps.indexOf(st);
      return `<tr><td>${'①②③④⑤⑥'[k]}</td><td>${v.name} <span class="small muted">${v.desc}</span></td><td class="num">${num(v.exp)}</td>
        <td>${ok ? '<span class="tag ok">확인</span>' : `<button class="btn sm" data-go="${i}">확인하러 가기</button>`}</td></tr>`;
    }).join('');
    const all = data.steps.filter((x) => x.check !== 'none');
    const done = all.filter(isDone).length;
    const nextL = links.next ? `<a class="btn primary" href="${links.next}">다음 도면 따라하기 →</a>` : '';
    return `<table class="el vol"><tr><th></th><th>단계</th><th class="num">체적 (mm³)</th><th></th></tr>${rows}</table>
      <p class="inv-done">확인한 단계 <b>${done}</b> / ${all.length}${done === all.length ? ' — 모두 마쳤습니다! 🎉' : ''}</p>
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
          <div class="inv-check">${checkHtml(st, cur)}</div>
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

  const nextLabel = (st) => (st.check === 'tick' && !isDone(st) ? '했어요 · 다음 ▶' : '다음 ▶');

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
      else if (a === 'vol') checkVol();
    };
    const tick = $('input[data-a="tick"]', root);
    if (tick) tick.onchange = () => {
      const st = data.steps[cur];
      put((s) => { s.done = s.done || {}; if (tick.checked) s.done[st.id] = true; else delete s.done[st.id]; });
      tick.closest('label').classList.toggle('ok', tick.checked);
      $('[data-a="next"]', root).textContent = nextLabel(st);
      refreshMarks();
    };
    const inp = $('#invVol', root);
    if (inp) inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); checkVol(); } };
  }

  function replayRows(root) {
    $$('tr.kr', root).forEach((tr) => { tr.style.animation = 'none'; void tr.offsetWidth; tr.style.animation = ''; });
  }

  function refreshMarks() {
    $$('.idot', host).forEach((b, i) => b.classList.toggle('ok', isDone(data.steps[i])));
    $$('.ichip', host).forEach((b, i) => { b.classList.remove('ok', 'part'); const c = chipState(i); if (c) b.classList.add(c); });
  }

  function checkVol() {
    const st = data.steps[cur];
    const inp = $('#invVol', host);
    const v = parseVol(inp.value);
    const res = $('.inv-vres', host);
    if (!Number.isFinite(v)) { res.innerHTML = '<span class="ng">숫자로 넣어 주세요.</span> 예: 92,994.905'; inp.focus(); return; }
    const [k, msg] = judgeVolume(v, data.vols[st.vol]);
    res.innerHTML = `<span class="${k}">${k === 'ok' ? '✔ ' : k === 'near' ? '△ ' : '✗ '}</span>${msg}`;
    put((s) => {
      s.vols = s.vols || {}; s.vols[st.vol] = inp.value;
      s.done = s.done || {};
      if (k === 'ok') s.done[st.id] = true;
    });
    $('.inv-vol', host).classList.toggle('ok', k === 'ok');
    refreshMarks();
    if (k === 'ok' && st.img && st.fig) {
      // 정답이면 인벤터 화면을 보여 준다
      view = 'img';
      $('.inv-figbox', host).innerHTML = figHtml(st);
      $('.inv-figbox .inv-figbar span', host).innerHTML = `이렇게 보이면 됩니다 — ${st.cap || ''}`;
    }
  }

  function next() {
    const st = data.steps[cur];
    if (st.check === 'vol' && !isDone(st) && !confirm('아직 체적을 확인하지 않았어요. 그래도 다음 단계로 넘어갈까요?')) return;
    if (st.check === 'tick' && !isDone(st)) put((s) => { s.done = s.done || {}; s.done[st.id] = true; });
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
