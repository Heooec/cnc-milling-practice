// 소재 높이맵: 0.1mm 칸마다 윗면 높이(z, 윗면 0 ~ 바닥 −t). 공구가 지나가면 낮아진다.
import { TOOLS, movePoint, arcSweep } from '../nc/interp.js';

export const CELL = 0.1;

export class Stock {
  constructor(W, H, t, cell = CELL) {
    this.W = W; this.H = H; this.t = t; this.cell = cell;
    this.nx = Math.round(W / cell); this.ny = Math.round(H / cell);
    this.h = new Float32Array(this.nx * this.ny);
    this.dirty = null;
  }
  clone() {
    const s = new Stock(this.W, this.H, this.t, this.cell);
    s.h.set(this.h);
    return s;
  }
  at(x, y) {
    const i = Math.floor(x / this.cell), j = Math.floor(y / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.ny) return null;
    return this.h[j * this.nx + i];
  }
  markDirty(i0, i1, j0, j1) {
    const d = this.dirty;
    if (!d) this.dirty = [i0, i1, j0, j1];
    else { d[0] = Math.min(d[0], i0); d[1] = Math.max(d[1], i1); d[2] = Math.min(d[2], j0); d[3] = Math.max(d[3], j1); }
  }

  // 평평한 공구(엔드밀): 높이 z 에서 선분 A→B 를 지나간 자리(캡슐)를 z 로 깎음. 반환: 깎은 부피 mm³
  capsule(ax, ay, bx, by, R, z) {
    const c = this.cell, nx = this.nx, h = this.h;
    const zz = Math.max(z, -this.t);
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - R) / c)), j1 = Math.min(this.ny - 1, Math.floor((Math.max(ay, by) + R) / c));
    if (j0 > j1) return 0;
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
    const ux = L > 1e-12 ? dx / L : 1, uy = L > 1e-12 ? dy / L : 0;
    let vol = 0, mi0 = nx, mi1 = -1;
    for (let j = j0; j <= j1; j++) {
      const y = (j + 0.5) * c;
      let lo = Infinity, hi = -Infinity;
      // 양 끝 원
      for (const [px, py] of [[ax, ay], [bx, by]]) {
        const ddy = y - py;
        if (Math.abs(ddy) <= R) { const w = Math.sqrt(R * R - ddy * ddy); lo = Math.min(lo, px - w); hi = Math.max(hi, px + w); }
      }
      // 가운데 띠: 0 ≤ (p−A)·u ≤ L, |(p−A)·n| ≤ R  (n = (−uy, ux))
      if (L > 1e-12) {
        let xl = -Infinity, xh = Infinity;
        const lim = (k, b, l2, h2) => {          // l2 ≤ k·x + b ≤ h2
          if (Math.abs(k) < 1e-12) { if (b < l2 || b > h2) { xl = Infinity; xh = -Infinity; } return; }
          let p = (l2 - b) / k, q = (h2 - b) / k;
          if (p > q) { const t = p; p = q; q = t; }
          xl = Math.max(xl, p); xh = Math.min(xh, q);
        };
        const ry = y - ay;
        lim(ux, -ax * ux + ry * uy, 0, L);
        lim(-uy, ax * uy + ry * ux, -R, R);
        if (xl <= xh) { lo = Math.min(lo, xl); hi = Math.max(hi, xh); }
      }
      if (!(lo <= hi)) continue;
      const i0 = Math.max(0, Math.ceil(lo / c - 0.5)), i1 = Math.min(nx - 1, Math.floor(hi / c - 0.5));
      if (i0 > i1) continue;
      const row = j * nx;
      for (let i = i0; i <= i1; i++) {
        const v = h[row + i];
        if (v > zz) { vol += v - zz; h[row + i] = zz; }
      }
      if (i0 < mi0) mi0 = i0;
      if (i1 > mi1) mi1 = i1;
    }
    if (vol > 0) this.markDirty(mi0, mi1, j0, j1);
    return vol * c * c;
  }

  // 원뿔 끝(드릴·센터드릴): 끝점 (x,y,z) 에 꽂힌 자리
  cone(x, y, z, R, k) {
    const c = this.cell, nx = this.nx, h = this.h, bot = -this.t;
    const j0 = Math.max(0, Math.floor((y - R) / c)), j1 = Math.min(this.ny - 1, Math.floor((y + R) / c));
    const i0 = Math.max(0, Math.floor((x - R) / c)), i1 = Math.min(nx - 1, Math.floor((x + R) / c));
    let vol = 0;
    for (let j = j0; j <= j1; j++) {
      const yy = (j + 0.5) * c - y;
      for (let i = i0; i <= i1; i++) {
        const xx = (i + 0.5) * c - x;
        const rho = Math.hypot(xx, yy);
        if (rho > R) continue;
        const zc = Math.max(bot, z + rho * k);
        const v = h[j * nx + i];
        if (v > zc) { vol += v - zc; h[j * nx + i] = zc; }
      }
    }
    if (vol > 0) this.markDirty(i0, i1, j0, j1);
    return vol * c * c;
  }

  // 이동 m 의 u0~u1 구간을 공구로 깎는다. 반환 { vol, lateral(옆으로 움직이며 깎은 부피), plunge(아래로 깎은 부피) }
  cutMove(m, u0, u1) {
    const tool = TOOLS[m.tool];
    const res = { vol: 0, lateral: 0, plunge: 0, deep: Infinity };
    if (!tool || m.k === 'WAIT') return res;
    const R = tool.dia / 2;
    const flat = tool.kind === 'flat';
    const k = flat ? 0 : 1 / Math.tan((tool.angle / 2) * Math.PI / 180);
    // 조각 나누기: 원호는 0.4mm, 기울어진 직선은 z 0.05mm 마다
    const pa = movePoint(m, u0), pb = movePoint(m, u1);
    let n = 1;
    if (m.k === 'ARC') {
      const Rr = Math.hypot(m.a[0] - m.c[0], m.a[1] - m.c[1]);
      n = Math.max(1, Math.ceil(arcSweep(m.c, m.a, m.b, m.cw, m.full) * Rr * (u1 - u0) / 0.4));
    }
    const dz = Math.abs(pb[2] - pa[2]);
    const dxy = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
    if (dz > 1e-9 && dxy > 1e-9) n = Math.max(n, Math.ceil(dz / 0.05));
    if (!flat && dxy > 1e-9) n = Math.max(n, Math.ceil(dxy / 0.2));
    let p = pa;
    for (let s = 1; s <= n; s++) {
      const q = s === n ? pb : movePoint(m, u0 + (u1 - u0) * s / n);
      const z = Math.min(p[2], q[2]);
      if (z < 0.001) {
        let v;
        if (flat) v = this.capsule(p[0], p[1], q[0], q[1], R, z);
        else { v = this.cone(q[0], q[1], q[2], R, k); if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-9) v += this.cone(p[0], p[1], p[2], R, k); }
        res.vol += v;
        if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-6) res.lateral += v; else res.plunge += v;
      }
      res.deep = Math.min(res.deep, q[2]);
      p = q;
    }
    return res;
  }
}
