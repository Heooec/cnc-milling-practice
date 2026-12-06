// 가공 화면: 위에서 본 소재(깊이 색 + 음영) + 단면(Y 고정) 캔버스. 확대/이동/핀치, 공구·경로·도면 윤곽·채점 오류 표시
import { TOOLS, movePoint, arcSweep, HOME } from '../nc/interp.js';
import { traceLoop } from '../geom.js';
import { holesOf } from '../grade.js';

const css = (name, fb) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fb;

// 깊이 색 (0 = 윗면 → 1 = 바닥)
const RAMP = [[0, [222, 228, 234]], [0.12, [167, 214, 196]], [0.3, [96, 184, 170]], [0.55, [52, 132, 160]], [0.8, [40, 84, 132]], [1, [30, 50, 92]]];
function ramp(f) {
  if (f <= 0) return RAMP[0][1];
  for (let k = 1; k < RAMP.length; k++) {
    if (f <= RAMP[k][0]) {
      const [a, ca] = RAMP[k - 1], [b, cb] = RAMP[k], u = (f - a) / (b - a);
      return [ca[0] + (cb[0] - ca[0]) * u, ca[1] + (cb[1] - ca[1]) * u, ca[2] + (cb[2] - ca[2]) * u];
    }
  }
  return RAMP[RAMP.length - 1][1];
}
export function depthColor(z, t) { const c = ramp(-z / t); return `rgb(${c.map(Math.round).join(',')})`; }

export class SimView {
  constructor(canvas, secCanvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.cs = secCanvas;
    this.sctx = secCanvas ? secCanvas.getContext('2d') : null;
    this.job = null;
    this.scale = 5;        // px / mm
    this.ox = 0; this.oy = 0;
    this.showPath = true;
    this.showGhost = true;
    this.showProg = false;
    this.bad = null;       // 채점 오류 격자
    this.secY = null;      // 단면 위치 Y
    this.ptrs = new Map();
    this._bind();
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(canvas);
    if (secCanvas) this._ro.observe(secCanvas);
    this.resize();
  }

  destroy() { this._ro.disconnect(); }

  setJob(job, refit = true) {
    const same = this.job && job && this.job.d === job.d;
    this.job = job;
    this.bad = null;
    this._badImg = null;
    if (!same || this.secY === null) this.secY = job ? this.defaultSecY(job.d) : null;
    this._img = null;
    if (refit) this.fit();
    this.draw();
  }
  // 처음 단면 위치: 구멍이 있으면 구멍 중심 Y, 없으면 깎는 모양이 가장 잘 보이는 줄
  defaultSecY(d) {
    const h = holesOf(d);
    if (h.length) return h[0][1];
    const T = this.target;
    if (!T) return Math.round(d.H / 2);
    let best = Math.round(d.H / 2), bs = -1;
    for (let y = 1; y < d.H; y += 0.5) {
      const j = Math.floor(y / T.c);
      if (j < 0 || j >= T.ny) continue;
      let ch = 0, cut = 0, prev = null;
      for (let i = 0; i < T.nx; i++) {
        const z = T.tz[j * T.nx + i];
        if (z < -1e-3) cut++;
        const lv = Math.round(z * 100);
        if (prev !== null && lv !== prev) ch++;
        prev = lv;
      }
      const sc = ch * 1000 + cut - Math.abs(y - d.H / 2);
      if (sc > bs) { bs = sc; best = y; }
    }
    return best;
  }
  setErrors(bad) { this.bad = bad; this._badImg = null; this.draw(); }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    this.dpr = dpr;
    const r = this.cv.getBoundingClientRect();
    if (r.width && r.height) {
      this.w = r.width; this.h = r.height;
      this.cv.width = Math.round(r.width * dpr);
      this.cv.height = Math.round(r.height * dpr);
      if (!this._fitted || !this.userMoved) this.fit(this.fitMode || 'work');
    }
    if (this.cs) {
      const q = this.cs.getBoundingClientRect();
      if (q.width && q.height) {
        this.sw = q.width; this.sh = q.height;
        this.cs.width = Math.round(q.width * dpr);
        this.cs.height = Math.round(q.height * dpr);
      }
    }
    this.draw();
  }

  // 'work' = 소재 중심, 'all' = 원점 복귀 위치까지
  fit(mode = 'work') {
    if (!this.w) return;
    const d = this.job ? this.job.d : { W: 70, H: 70 };
    let x0 = -14, x1 = d.W + 14, y0 = -14, y1 = d.H + 14;
    if (mode === 'all') { x0 = -20; x1 = Math.max(d.W, HOME.x) + 15; y0 = -20; y1 = Math.max(d.H, HOME.y) + 15; }
    const s = Math.min(this.w / (x1 - x0), this.h / (y1 - y0));
    this.scale = s;
    this.ox = (this.w - (x1 - x0) * s) / 2 - x0 * s;
    this.oy = (this.h - (y1 - y0) * s) / 2 + y1 * s;
    this._fitted = true;
    this.userMoved = false;
    this.fitMode = mode;
    this.draw();
  }

  sx(x) { return this.ox + x * this.scale; }
  sy(y) { return this.oy - y * this.scale; }

  zoomAt(px, py, k) {
    const x = (px - this.ox) / this.scale, y = (this.oy - py) / this.scale;
    this.scale = Math.min(400, Math.max(0.5, this.scale * k));
    this.ox = px - x * this.scale;
    this.oy = py + y * this.scale;
    this.userMoved = true;
    this.draw();
  }

  _bind() {
    const cv = this.cv;
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const b = cv.getBoundingClientRect();
      this.zoomAt(e.clientX - b.left, e.clientY - b.top, Math.pow(1.0015, -e.deltaY));
    }, { passive: false });
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId);
      this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    });
    cv.addEventListener('pointermove', (e) => {
      const p = this.ptrs.get(e.pointerId);
      if (!p) return;
      const b = cv.getBoundingClientRect();
      if (this.ptrs.size === 1) {
        this.ox += e.clientX - p.x; this.oy += e.clientY - p.y;
        if (Math.abs(e.clientX - p.x0) + Math.abs(e.clientY - p.y0) > 3) this.userMoved = true;
        p.x = e.clientX; p.y = e.clientY;
        this.draw();
      } else if (this.ptrs.size === 2) {
        const [a, c] = [...this.ptrs.values()];
        const d0 = Math.hypot(a.x - c.x, a.y - c.y);
        const m0 = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
        p.x = e.clientX; p.y = e.clientY;
        const [a2, c2] = [...this.ptrs.values()];
        const d1 = Math.hypot(a2.x - c2.x, a2.y - c2.y);
        const m1 = { x: (a2.x + c2.x) / 2, y: (a2.y + c2.y) / 2 };
        this.ox += m1.x - m0.x; this.oy += m1.y - m0.y;
        if (d0 > 10) this.zoomAt(m1.x - b.left, m1.y - b.top, d1 / d0);
        else this.draw();
      }
    });
    const up = (e) => {
      const p = this.ptrs.get(e.pointerId);
      this.ptrs.delete(e.pointerId);
      // 짧게 누르면(이동 없음) 그 Y 로 단면 이동
      if (p && e.type === 'pointerup' && Math.abs(e.clientX - p.x0) + Math.abs(e.clientY - p.y0) < 4 && this.job && this.onPick) {
        const b = cv.getBoundingClientRect();
        const y = (this.oy - (e.clientY - b.top)) / this.scale;
        if (y >= 0 && y <= this.job.d.H) this.onPick(Math.round(y * 10) / 10);
      }
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('dblclick', () => this.fit());
  }

  colors() {
    return {
      bg: css('--sim-bg', '#f7f9fb'), grid: css('--sim-grid', '#e3e8ee'), axis: css('--sim-axis', '#8a96a3'),
      edge: css('--steel-edge', '#5d6b78'), ghost: css('--ghost', '#0ea5e9'), rapid: css('--rapid', '#e11d48'),
      feed: css('--feed', '#2563eb'), text: css('--text', '#1f2937'), err: css('--err', '#dc2626'),
      holder: css('--holder', '#374151'), insert: css('--insert', '#f2b705'),
    };
  }

  // 높이맵 → 이미지 (바뀐 곳만 다시 칠함)
  _heightImage() {
    const st = this.job.stock, { nx, ny, h, t, cell } = st;
    if (!this._img || this._img.width !== nx) {
      const c = document.createElement('canvas');
      c.width = nx; c.height = ny;
      this._img = c;
      this._imgCtx = c.getContext('2d');
      this._data = this._imgCtx.createImageData(nx, ny);
      st.dirty = [0, nx - 1, 0, ny - 1];
    }
    if (!st.dirty) return this._img;
    const [i0, i1, j0, j1] = st.dirty;
    const a0 = Math.max(0, i0 - 1), a1 = Math.min(nx - 1, i1 + 1), b0 = Math.max(0, j0 - 1), b1 = Math.min(ny - 1, j1 + 1);
    st.dirty = null;
    const D = this._data.data;
    const k2 = 1 / (2 * cell);
    for (let j = b0; j <= b1; j++) {
      const row = (ny - 1 - j) * nx;
      for (let i = a0; i <= a1; i++) {
        const z = h[j * nx + i];
        const p = (row + i) * 4;
        if (z <= -t + 0.01) { D[p] = 18; D[p + 1] = 26; D[p + 2] = 34; D[p + 3] = 255; continue; }   // 관통 구멍
        const c = ramp(-z / t);
        // 음영: 왼쪽 위에서 빛
        const zl = h[j * nx + Math.max(0, i - 1)], zr = h[j * nx + Math.min(nx - 1, i + 1)];
        const zd = h[Math.max(0, j - 1) * nx + i], zu = h[Math.min(ny - 1, j + 1) * nx + i];
        let g = ((zl - zr) - (zd - zu)) * k2;           // 빛 방향 (−1, +1) 쪽으로 높으면 밝음
        g = Math.max(-1, Math.min(1, g * 0.35));
        const sh = 1 + g * 0.45;
        D[p] = Math.min(255, c[0] * sh); D[p + 1] = Math.min(255, c[1] * sh); D[p + 2] = Math.min(255, c[2] * sh); D[p + 3] = 255;
      }
    }
    this._imgCtx.putImageData(this._data, 0, 0, a0, ny - 1 - b1, a1 - a0 + 1, b1 - b0 + 1);
    return this._img;
  }

  _badImage() {
    if (this._badImg) return this._badImg;
    const st = this.job.stock, { nx, ny } = st;
    const c = document.createElement('canvas');
    c.width = nx; c.height = ny;
    const cx = c.getContext('2d'), img = cx.createImageData(nx, ny), D = img.data;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const b = this.bad[j * nx + i];
      if (!b) continue;
      const p = ((ny - 1 - j) * nx + i) * 4;
      if (b === 1) { D[p] = 230; D[p + 1] = 30; D[p + 2] = 40; } else { D[p] = 250; D[p + 1] = 200; D[p + 2] = 20; }
      D[p + 3] = 210;
    }
    cx.putImageData(img, 0, 0);
    this._badImg = c;
    return c;
  }

  draw() {
    if (this.w) this.drawTop();
    if (this.sw) this.drawSection();
  }

  drawTop() {
    const ctx = this.ctx, C = this.colors();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, this.w, this.h);
    this.drawGrid(ctx, C);
    if (!this.job) return;
    const d = this.job.d, s = this.scale;
    // 소재
    const img = this._heightImage();
    ctx.save();
    ctx.imageSmoothingEnabled = s < 10;
    ctx.drawImage(img, this.sx(0), this.sy(d.H), d.W * s, d.H * s);
    if (this.bad) ctx.drawImage(this._badImage(), this.sx(0), this.sy(d.H), d.W * s, d.H * s);
    ctx.restore();
    ctx.strokeStyle = C.edge; ctx.lineWidth = 1;
    ctx.strokeRect(this.sx(0), this.sy(d.H), d.W * s, d.H * s);
    if (this.showGhost) this.drawGhost(ctx, C);
    // 단면 위치
    if (this.cs && this.secY !== null) {
      const Y = this.sy(this.secY);
      ctx.strokeStyle = 'rgba(234,88,12,.9)'; ctx.setLineDash([6, 3]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(this.sx(-8), Y); ctx.lineTo(this.sx(d.W + 8), Y); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(234,88,12,1)'; ctx.font = '11px system-ui, sans-serif';
      const lb = `단면 Y${this.secY}`, lw = ctx.measureText(lb).width;
      const lx = Math.min(this.sx(d.W + 9), this.w - lw - 4);
      ctx.fillText(lb, lx, lx < this.sx(d.W + 9) ? Y - 5 : Y + 4);
    }
    this.drawOrigin(ctx, C);
    if (this.showProg) this.drawProg(ctx, C);
    if (this.showPath) this.drawPath(ctx, C);
    this.drawTool(ctx, C);
  }

  drawGrid(ctx, C) {
    const s = this.scale;
    let step = 1;
    for (const k of [1, 2, 5, 10, 20, 50, 100]) { step = k; if (k * s >= 22) break; }
    const x0 = Math.floor((0 - this.ox) / s / step) * step, x1 = (this.w - this.ox) / s;
    const y0 = Math.floor((this.oy - this.h) / s / step) * step, y1 = this.oy / s;
    ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = x0; x <= x1; x += step) { const X = Math.round(this.sx(x)) + 0.5; ctx.moveTo(X, 0); ctx.lineTo(X, this.h); }
    for (let y = y0; y <= y1; y += step) { const Y = Math.round(this.sy(y)) + 0.5; ctx.moveTo(0, Y); ctx.lineTo(this.w, Y); }
    ctx.stroke();
  }

  drawOrigin(ctx, C) {
    const X = this.sx(0), Y = this.sy(0);
    ctx.strokeStyle = C.text; ctx.fillStyle = C.text; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(X, Y); ctx.lineTo(X + 26, Y); ctx.moveTo(X, Y); ctx.lineTo(X, Y - 26); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X + 30, Y); ctx.lineTo(X + 24, Y - 3); ctx.lineTo(X + 24, Y + 3); ctx.fill();
    ctx.beginPath(); ctx.moveTo(X, Y - 30); ctx.lineTo(X - 3, Y - 24); ctx.lineTo(X + 3, Y - 24); ctx.fill();
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.fillText('X', X + 32, Y + 4); ctx.fillText('Y', X - 4, Y - 33);
    ctx.beginPath(); ctx.arc(X, Y, 3, 0, Math.PI * 2); ctx.fill();
  }

  drawGhost(ctx, C) {
    const d = this.job.d, tf = (x, y) => [this.sx(x), this.sy(y)];
    ctx.lineWidth = 1.3; ctx.strokeStyle = C.ghost; ctx.setLineDash([5, 3]);
    for (const lp of d.islands) { ctx.beginPath(); traceLoop(ctx, lp, tf); ctx.stroke(); }
    ctx.setLineDash([2, 2]);
    for (const lp of d.pockets) { ctx.beginPath(); traceLoop(ctx, lp, tf); ctx.stroke(); }
    ctx.setLineDash([]);
    const holes = holesOf(d);
    holes.forEach(([dx, dy], k) => {
      ctx.beginPath(); ctx.arc(this.sx(dx), this.sy(dy), 4 * this.scale, 0, Math.PI * 2); ctx.stroke();
      if (d.cbore && k === 0) { ctx.setLineDash([2, 2]); ctx.beginPath(); ctx.arc(this.sx(dx), this.sy(dy), d.cbore[0] / 2 * this.scale, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
      // 드릴 중심 십자
      ctx.beginPath(); ctx.moveTo(this.sx(dx) - 6, this.sy(dy)); ctx.lineTo(this.sx(dx) + 6, this.sy(dy)); ctx.moveTo(this.sx(dx), this.sy(dy) - 6); ctx.lineTo(this.sx(dx), this.sy(dy) + 6); ctx.stroke();
    });
  }

  _seg(ctx, m, u1) {
    if (m.k === 'ARC') {
      const R = Math.hypot(m.a[0] - m.c[0], m.a[1] - m.c[1]);
      const n = Math.max(6, Math.ceil(arcSweep(m.c, m.a, m.b, m.cw, m.full) * R * this.scale / 3 * u1));
      for (let j = 0; j <= n; j++) {
        const p = movePoint(m, u1 * j / n);
        if (j) ctx.lineTo(this.sx(p[0]), this.sy(p[1])); else ctx.moveTo(this.sx(p[0]), this.sy(p[1]));
      }
    } else {
      const p = u1 >= 1 ? m.b : movePoint(m, u1);
      ctx.moveTo(this.sx(m.a[0]), this.sy(m.a[1]));
      ctx.lineTo(this.sx(p[0]), this.sy(p[1]));
    }
  }

  drawPath(ctx, C) {
    const job = this.job, moves = job.moves;
    const last = Math.min(job.mi, moves.length - 1);
    ctx.lineWidth = 1;
    ctx.strokeStyle = C.rapid; ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (let i = 0; i <= last; i++) {
      const m = moves[i];
      if (m.k !== 'G00' || (Math.abs(m.a[0] - m.b[0]) < 1e-9 && Math.abs(m.a[1] - m.b[1]) < 1e-9)) continue;
      this._seg(ctx, m, i < job.mi ? 1 : job.mu);
    }
    ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = C.feed; ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i <= last; i++) {
      const m = moves[i];
      if (m.k === 'G00' || m.k === 'WAIT') continue;
      this._seg(ctx, m, i < job.mi ? 1 : job.mu);
    }
    ctx.stroke();
  }

  // 지령 경로 (공구경 보정 전)
  drawProg(ctx) {
    const pp = this.job.res.progPath;
    ctx.strokeStyle = 'rgba(168,85,247,.95)'; ctx.lineWidth = 1.2; ctx.setLineDash([3, 2]);
    ctx.beginPath();
    for (const m of pp) {
      if (m.kind === 'G00') continue;
      const mm = { k: m.kind === 'ARC' ? 'ARC' : 'G01', a: [m.a[0], m.a[1], 0], b: [m.b[0], m.b[1], 0], c: m.c, cw: m.cw, full: m.full };
      if (mm.k !== 'ARC' && Math.hypot(mm.a[0] - mm.b[0], mm.a[1] - mm.b[1]) < 1e-9) continue;
      this._seg(ctx, mm, 1);
    }
    ctx.stroke(); ctx.setLineDash([]);
  }

  drawTool(ctx, C) {
    const st = this.job.state();
    const X = this.sx(st.x), Y = this.sy(st.y);
    const tool = TOOLS[st.tool];
    if (!tool) {
      ctx.strokeStyle = C.text; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(X - 7, Y); ctx.lineTo(X + 7, Y); ctx.moveTo(X, Y - 7); ctx.lineTo(X, Y + 7); ctx.stroke();
      return;
    }
    const r = tool.dia / 2 * this.scale;
    const below = st.z < 0.001;
    ctx.fillStyle = below ? 'rgba(242,183,5,.55)' : 'rgba(242,183,5,.28)';
    ctx.strokeStyle = below ? '#b45309' : 'rgba(180,83,9,.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(X, Y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (tool.kind === 'flat') {
      // 엔드밀 날 4개 표시
      ctx.beginPath();
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; ctx.moveTo(X, Y); ctx.lineTo(X + Math.cos(a) * r, Y + Math.sin(a) * r); }
      ctx.stroke();
    }
    ctx.fillStyle = C.err;
    ctx.beginPath(); ctx.arc(X, Y, 2.2, 0, Math.PI * 2); ctx.fill();
    // Z 표시
    ctx.fillStyle = C.text; ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(`Z${st.z.toFixed(2)}`, X + r + 4, Y - r - 2);
  }

  // ---------- 단면 (Y = secY 에서 자른 모습, 가로 X · 세로 Z)
  drawSection() {
    const ctx = this.sctx, C = this.colors();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, this.sw, this.sh);
    if (!this.job) return;
    const d = this.job.d, st = this.job.stock;
    // 가로 배율은 위 화면과 같게, 세로는 맞춤
    const s = this.scale;
    const zTop = 12, zBot = -(d.t + 6);
    const ks = Math.min(s * 1.6, (this.sh - 18) / (zTop - zBot));
    const X = (x) => this.ox + x * s;
    const Z = (z) => 8 + (zTop - z) * ks;
    const j = Math.max(0, Math.min(st.ny - 1, Math.floor(this.secY / st.cell)));
    // 바이스·테이블 느낌의 바닥선
    ctx.fillStyle = 'rgba(100,116,139,.25)';
    ctx.fillRect(0, Z(-d.t), this.sw, this.sh);
    // 소재 단면
    ctx.beginPath();
    ctx.moveTo(X(0), Z(-d.t));
    for (let i = 0; i < st.nx; i++) {
      const z = st.h[j * st.nx + i];
      ctx.lineTo(X(i * st.cell), Z(z)); ctx.lineTo(X((i + 1) * st.cell), Z(z));
    }
    ctx.lineTo(X(d.W), Z(-d.t));
    ctx.closePath();
    const g = ctx.createLinearGradient(0, Z(0), 0, Z(-d.t));
    g.addColorStop(0, '#dfe5eb'); g.addColorStop(1, '#9aa7b4');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = C.edge; ctx.lineWidth = 1; ctx.stroke();
    // 관통 구멍은 배경으로
    // 목표 단면 (도면)
    if (this.showGhost && this.target) {
      const T = this.target;
      ctx.strokeStyle = C.ghost; ctx.setLineDash([5, 3]); ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (let i = 0; i < T.nx; i++) {
        let z = T.tz[j * T.nx + i];
        if (T.zone[j * T.nx + i] === 1) z = -d.t;
        if (i) ctx.lineTo(X(i * T.c), Z(z)); else ctx.moveTo(X(0), Z(z));
        ctx.lineTo(X((i + 1) * T.c), Z(z));
      }
      ctx.stroke(); ctx.setLineDash([]);
    }
    // 오류 표시
    if (this.bad) {
      for (let i = 0; i < st.nx; i++) {
        const b = this.bad[j * st.nx + i];
        if (!b) continue;
        ctx.fillStyle = b === 1 ? 'rgba(230,30,40,.85)' : 'rgba(250,200,20,.9)';
        ctx.fillRect(X(i * st.cell), Z(st.h[j * st.nx + i]) - 3, Math.max(1, st.cell * s), 6);
      }
    }
    // Z0 선
    ctx.strokeStyle = C.axis; ctx.setLineDash([8, 3, 2, 3]);
    ctx.beginPath(); ctx.moveTo(0, Z(0)); ctx.lineTo(this.sw, Z(0)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = C.text; ctx.font = '11px system-ui, sans-serif';
    ctx.fillText('Z0', 4, Z(0) - 3);
    ctx.fillText(`단면 Y${this.secY} (위 화면을 누르면 위치 변경)`, 4, this.sh - 5);
    // 공구 (단면 근처면 실루엣)
    const p = this.job.state(), tool = TOOLS[p.tool];
    if (tool) {
      const R = tool.dia / 2, dy = Math.abs(p.y - this.secY);
      const near = dy < R;
      const hw = near ? Math.sqrt(R * R - dy * dy) : R;
      ctx.globalAlpha = near ? 1 : 0.35;
      ctx.fillStyle = tool.kind === 'flat' ? '#c7a43a' : '#d4a72c';
      ctx.strokeStyle = '#6b4f10';
      ctx.beginPath();
      const top = p.z + 40;
      if (tool.kind === 'flat') {
        ctx.rect(X(p.x - hw), Z(top), 2 * hw * s, Z(p.z) - Z(top));
      } else {
        const k = 1 / Math.tan((tool.angle / 2) * Math.PI / 180);
        ctx.moveTo(X(p.x), Z(p.z));
        ctx.lineTo(X(p.x + hw), Z(p.z + hw * k));
        ctx.lineTo(X(p.x + hw), Z(top));
        ctx.lineTo(X(p.x - hw), Z(top));
        ctx.lineTo(X(p.x - hw), Z(p.z + hw * k));
        ctx.closePath();
      }
      ctx.fill(); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}
