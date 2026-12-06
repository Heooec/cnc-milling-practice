// 도면 이미지 보기: 드래그로 이동, 휠·두 손가락으로 확대, 영역 바로가기 버튼
// 좌표는 1587×2245 이미지 기준
// 밀링기능사 공개도면 30장 (위: 평면도, 아래: 단면 B-B, 맨 아래: 주서)
export const AREA_SETS = {
  mill: {
    both: { label: '평면+단면', r: [260, 380, 1440, 1820] },
    plan: { label: '평면도', r: [300, 400, 1400, 1380] },
    sec: { label: '단면도', r: [300, 1360, 1400, 1820] },
    all: { label: '전체', r: [0, 0, 1587, 2245] },
  },
};
export const DWG_AREAS = AREA_SETS.mill;
const BASE_W = 1587;

export function mountDwgViewer(host, src, { alt = '', areas = 'mill', area = 'both', foldable = false } = {}) {
  const AREAS = typeof areas === 'string' ? AREA_SETS[areas] : areas;
  if (!(area in AREAS)) area = Object.keys(AREAS)[0];
  host.innerHTML = `<div class="dv">
    <div class="dv-bar">
      ${Object.entries(AREAS).map(([k, a]) => `<button class="btn sm" data-area="${k}">${a.label}</button>`).join('')}
      <span class="dv-sp"></span>
      <button class="btn sm icon" data-zoom="-1" title="축소" aria-label="축소">−</button>
      <button class="btn sm icon" data-zoom="1" title="확대" aria-label="확대">+</button>
      <a class="btn sm icon" href="${src}" target="_blank" rel="noopener" title="새 창에서 열기" aria-label="새 창에서 열기">↗</a>
      ${foldable ? '<button class="btn sm dv-fold">접기</button>' : ''}
    </div>
    <div class="dv-port" tabindex="0" aria-label="${alt} (드래그로 이동, 휠로 확대)"><img src="${src}" alt="${alt}" draggable="false"></div>
    <div class="dv-hint">드래그: 이동 · 휠/두 손가락: 확대 · 두 번 클릭: 확대</div>
  </div>`;
  const root = host.firstElementChild;
  const port = root.querySelector('.dv-port');
  const img = port.querySelector('img');
  let nw = 1587, nh = 2245;            // 이미지 원래 크기
  let s = 0.3, tx = 0, ty = 0;         // 화면 = 이미지 × s + (tx, ty)
  let cur = area;                       // 마지막으로 고른 영역
  let moved = false;                    // 영역을 고른 뒤 사용자가 움직였는지

  const size = () => [port.clientWidth || 1, port.clientHeight || 1];
  const sMin = () => { const [pw, ph] = size(); return Math.min(pw / nw, ph / nh) * 0.8; };
  const sMax = () => 3 * nw / BASE_W;
  const clamp = () => {
    const [pw, ph] = size();
    s = Math.min(sMax(), Math.max(sMin(), s));
    const w = nw * s, h = nh * s;
    tx = w <= pw ? (pw - w) / 2 : Math.min(0, Math.max(pw - w, tx));
    ty = h <= ph ? (ph - h) / 2 : Math.min(0, Math.max(ph - h, ty));
  };
  const apply = (anim) => {
    clamp();
    img.style.transition = anim ? 'transform .3s ease' : 'none';
    img.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
  };
  const mark = () => root.querySelectorAll('[data-area]').forEach((b) => b.classList.toggle('on', b.dataset.area === cur && !moved));

  const show = (k, anim = true) => {
    const a = AREAS[k] || AREAS[Object.keys(AREAS)[0]];
    const f = nw / BASE_W;
    const [x0, y0, x1, y1] = a.r.map((v) => v * f);
    const [pw, ph] = size();
    const pad = 8;
    s = Math.min((pw - pad * 2) / (x1 - x0), (ph - pad * 2) / (y1 - y0));
    tx = pw / 2 - s * (x0 + x1) / 2;
    ty = ph / 2 - s * (y0 + y1) / 2;
    cur = k; moved = false;
    apply(anim); mark();
  };
  const zoomAt = (factor, cx, cy) => {
    const ns = Math.min(sMax(), Math.max(sMin(), s * factor));
    tx = cx - (cx - tx) * ns / s;
    ty = cy - (cy - ty) * ns / s;
    s = ns;
    moved = true;
    apply(false); mark();
  };
  const center = () => { const [pw, ph] = size(); return [pw / 2, ph / 2]; };
  const local = (e) => { const r = port.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

  // 확대·축소 버튼, 영역 버튼
  root.querySelectorAll('[data-area]').forEach((b) => b.onclick = () => show(b.dataset.area));
  root.querySelectorAll('[data-zoom]').forEach((b) => b.onclick = () => {
    const [cx, cy] = center();
    zoomAt(+b.dataset.zoom > 0 ? 1.4 : 1 / 1.4, cx, cy);
  });
  const fold = root.querySelector('.dv-fold');
  if (fold) fold.onclick = () => {
    const min = root.classList.toggle('min');
    host.classList.toggle('dv-min', min);
    fold.textContent = min ? '도면 펴기' : '접기';
    if (!min) requestAnimationFrame(() => (moved ? apply(false) : show(cur, false)));
  };

  // 휠: 커서 위치를 중심으로 확대
  port.addEventListener('wheel', (e) => {
    e.preventDefault();
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    const [cx, cy] = local(e);
    zoomAt(Math.exp(-dy * 0.0015), cx, cy);
  }, { passive: false });
  port.addEventListener('dblclick', (e) => { const [cx, cy] = local(e); zoomAt(2, cx, cy); });

  // 드래그(마우스·한 손가락)로 이동, 두 손가락으로 확대
  const pts = new Map();
  let pinch = null;
  const pinchState = () => {
    const [a, b] = [...pts.values()];
    return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
  };
  port.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    port.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, local(e));
    pinch = pts.size === 2 ? pinchState() : null;
    port.classList.add('drag');
  });
  port.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId);
    const p = local(e);
    pts.set(e.pointerId, p);
    if (pts.size === 1) {
      tx += p[0] - prev[0]; ty += p[1] - prev[1];
      moved = true;
      apply(false); mark();
    } else if (pts.size === 2 && pinch) {
      const n = pinchState();
      tx += n.m[0] - pinch.m[0]; ty += n.m[1] - pinch.m[1];
      zoomAt(n.d / pinch.d, n.m[0], n.m[1]);
      pinch = n;
    }
  });
  const up = (e) => {
    pts.delete(e.pointerId);
    pinch = pts.size === 2 ? pinchState() : null;
    if (!pts.size) port.classList.remove('drag');
  };
  port.addEventListener('pointerup', up);
  port.addEventListener('pointercancel', up);

  // 키보드: + − 확대, 화살표 이동, 0 영역 맞춤
  port.addEventListener('keydown', (e) => {
    const [cx, cy] = center();
    const step = 60;
    if (e.key === '+' || e.key === '=') zoomAt(1.25, cx, cy);
    else if (e.key === '-') zoomAt(0.8, cx, cy);
    else if (e.key === '0') show(cur);
    else if (e.key.startsWith('Arrow')) {
      tx += e.key === 'ArrowLeft' ? step : e.key === 'ArrowRight' ? -step : 0;
      ty += e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0;
      moved = true; apply(false); mark();
    } else return;
    e.preventDefault();
  });

  // 크기가 바뀌면 영역을 다시 맞춤(사용자가 움직였으면 위치만 보정)
  const ro = new ResizeObserver(() => (moved ? apply(false) : show(cur, false)));
  ro.observe(port);
  const ready = () => {
    nw = img.naturalWidth || nw; nh = img.naturalHeight || nh;
    img.style.width = nw + 'px'; img.style.height = nh + 'px';
    if (moved) apply(false); else show(cur, false);
  };
  img.style.width = nw + 'px'; img.style.height = nh + 'px';
  if (img.complete && img.naturalWidth) ready(); else img.addEventListener('load', ready, { once: true });
  show(cur, false);

  return {
    show,
    get area() { return cur; },
    // 보던 위치 저장·복원 (창 크기가 달라도 같은 곳이 가운데 오도록 이미지 기준으로 저장)
    getView() {
      const [pw, ph] = size();
      return { cur, moved, k: s * BASE_W / nw, cx: (pw / 2 - tx) / s / nw, cy: (ph / 2 - ty) / s / nh };
    },
    setView(v) {
      if (!v) return;
      cur = v.cur in AREAS ? v.cur : cur;
      if (!v.moved) { show(cur, false); return; }
      const [pw, ph] = size();
      s = v.k * nw / BASE_W;
      tx = pw / 2 - v.cx * nw * s;
      ty = ph / 2 - v.cy * nh * s;
      moved = true;
      apply(false); mark();
    },
    destroy() { ro.disconnect(); },
  };
}
