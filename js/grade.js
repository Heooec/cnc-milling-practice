// 형상 자동 채점: 소재 높이맵을 도면(섬·포켓·드릴·자리파기)과 칸마다 비교
//  - 목표 높이: 섬 = 0, 바깥 = −윤곽 깊이, 포켓 = −포켓 깊이, 자리파기 = −(포켓 깊이+자리파기 깊이), 드릴 = 관통
//  - ø10 엔드밀이 닿을 수 없는 안쪽 모서리(R5 보다 작은 곳)는 남아도 됨 → "깎아야 할 곳" 에서 뺌
//  - 경계선 둘레 0.2mm 는 격자 오차라서 검사하지 않음
import { loopPoly, fillPolys, edt } from './geom.js';
import { CELL } from './sim/stock.js';

const RT = 5;            // 엔드밀 반지름
const MARGIN = 12;       // 소재 밖 여유 (공구 중심이 갈 수 있는 곳)
const TOL = 0.03;        // 깊이·형상 허용 (mm)
const BAND = 2;          // 경계 무시 칸 수 (0.2mm)
const MIN_CELLS = 6;     // 이보다 작은 덩어리(0.06mm²)는 무시
const DRILL_R = 4;

const cache = new WeakMap();
// 드릴 구멍 목록: 시험 도면은 drill 하나, 친해지기는 holes 여러 개
export const holesOf = (d) => d.holes || (d.drill ? [d.drill] : []);

function circlePoly(cx, cy, r) {
  const n = Math.max(48, Math.ceil(r * 2 * Math.PI / 0.05)), P = [];
  for (let k = 0; k < n; k++) P.push([cx + r * Math.cos(2 * Math.PI * k / n), cy + r * Math.sin(2 * Math.PI * k / n)]);
  return P;
}

// 도면 → 목표 격자 (소재 격자와 같은 칸)
export function makeTarget(d) {
  if (cache.has(d)) return cache.get(d);
  const c = CELL, off = Math.round(MARGIN / c);
  const nx = Math.round(d.W / c), ny = Math.round(d.H / c);
  const NX = nx + 2 * off, NY = ny + 2 * off, X0 = -off * c;
  const [d0, d1] = d.depth;
  const isl = fillPolys(d.islands.map((l) => loopPoly(l)), NX, NY, c, X0, X0);
  const pk = d.pockets.length ? fillPolys(d.pockets.map((l) => loopPoly(l)), NX, NY, c, X0, X0) : null;
  const cbz = d.cbore ? -(d1 + d.cbore[1]) : null;
  const H0 = holesOf(d)[0];
  const cb = d.cbore ? fillPolys([circlePoly(H0[0], H0[1], d.cbore[0] / 2)], NX, NY, c, X0, X0) : null;
  // 드릴 구멍을 뺀 목표 높이 (소재 밖 = −∞: 어디든 공구가 갈 수 있음)
  const base = new Float32Array(NX * NY).fill(-Infinity);
  for (let J = off; J < off + ny; J++) for (let I = off; I < off + nx; I++) {
    const k = J * NX + I;
    let z = isl[k] ? 0 : -d0;
    if (pk && pk[k]) z = Math.min(z, -d1);
    if (cb && cb[k]) z = Math.min(z, cbz);
    base[k] = z;
  }
  // 높이마다: 공구 중심이 갈 수 있는 곳(A) → 공구가 쓸고 지나갈 수 있는 곳
  const levels = [...new Set([-d0, ...(pk ? [-d1] : []), ...(cb ? [cbz] : [])])];
  const must = new Uint8Array(nx * ny);
  const Rc = RT / c;
  for (const L of levels) {
    const forb = new Uint8Array(NX * NY);
    let any = false;
    for (let k = 0; k < forb.length; k++) if (base[k] > L + 1e-6) { forb[k] = 1; any = true; }
    const dF = any ? edt(forb, NX, NY) : null;
    const A = new Uint8Array(NX * NY);
    for (let k = 0; k < A.length; k++) A[k] = !dF || dF[k] >= Rc - 0.6 ? 1 : 0;
    const dA = edt(A, NX, NY);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const K = (j + off) * NX + i + off;
      if (Math.abs(base[K] - L) < 1e-6 && dA[K] <= Rc - 1) must[j * nx + i] = 1;
    }
  }
  // 소재 격자로 옮김 + 영역 표시(0 섬 윗면, 1 윤곽 바닥, 2 포켓, 3 자리파기)
  const tz = new Float32Array(nx * ny), lab = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const K = (j + off) * NX + i + off, k = j * nx + i;
    tz[k] = base[K];
    lab[k] = cb && cb[K] ? 3 : pk && pk[K] ? 2 : isl[K] ? 0 : 1;
  }
  const zone = new Uint8Array(nx * ny);     // 1 = 드릴 관통 검사, 2 = 드릴 둘레(형상 검사 제외)
  const hid = new Int16Array(nx * ny).fill(-1);
  holesOf(d).forEach(([dx, dy], hi) => {
    const i0 = Math.max(0, Math.floor((dx - 5) / c)), i1 = Math.min(nx - 1, Math.ceil((dx + 5) / c));
    const j0 = Math.max(0, Math.floor((dy - 5) / c)), j1 = Math.min(ny - 1, Math.ceil((dy + 5) / c));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const r = Math.hypot((i + 0.5) * c - dx, (j + 0.5) * c - dy);
      if (r <= DRILL_R - BAND * c) { zone[j * nx + i] = 1; hid[j * nx + i] = hi; }
      else if (r <= DRILL_R + BAND * c && !zone[j * nx + i]) zone[j * nx + i] = 2;
    }
  });
  // 경계 띠: 둘레 BAND 칸 안에 목표 높이가 다른 칸이 있으면 제외
  const band = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const z = tz[j * nx + i];
    let b = 0;
    for (let q = -BAND; q <= BAND && !b; q++) {
      const jj = j + q; if (jj < 0 || jj >= ny) continue;
      for (let p = -BAND; p <= BAND; p++) {
        const ii = i + p; if (ii < 0 || ii >= nx) continue;
        if (tz[jj * nx + ii] !== z) { b = 1; break; }
      }
    }
    band[j * nx + i] = b;
  }
  const nLab = [0, 0, 0, 0];
  for (let k = 0; k < nx * ny; k++) if (must[k] && !band[k] && !zone[k]) nLab[lab[k]]++;
  const T = { nx, ny, c, tz, lab, must, zone, hid, band, levels, d0, d1, cbz, nLab };
  cache.set(d, T);
  return T;
}

const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2);

function median(arr) {
  if (!arr.length) return null;
  const a = Float32Array.from(arr).sort();
  return a[a.length >> 1];
}

export function gradeJob(d, job) {
  const T = makeTarget(d);
  const { nx, ny, c, tz, lab, must, zone, band, nLab } = T;
  const PN = d.pocketName || '포켓';
  const h = job.stock.h;
  const bad = new Uint8Array(nx * ny);   // 1 = 더 깎임, 2 = 덜 깎임
  let need = 0, got = 0;
  for (let k = 0; k < nx * ny; k++) {
    if (zone[k] || band[k]) continue;
    if (h[k] < tz[k] - TOL) bad[k] = 1;
    else if (must[k]) { need++; if (h[k] > tz[k] + TOL) bad[k] = 2; else got++; }
  }
  // 덩어리로 묶기
  const seen = new Uint8Array(nx * ny);
  const errs = [];
  const stack = [];
  for (let k0 = 0; k0 < nx * ny; k0++) {
    if (!bad[k0] || seen[k0]) continue;
    const kind = bad[k0];
    let n = 0, sx = 0, sy = 0, worst = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const lv = new Map();
    stack.push(k0); seen[k0] = 1;
    while (stack.length) {
      const k = stack.pop();
      const i = k % nx, j = (k - i) / nx;
      n++; sx += i; sy += j;
      x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j);
      const e = h[k] - tz[k];
      if (Math.abs(e) > Math.abs(worst)) worst = e;
      lv.set(lab[k], (lv.get(lab[k]) || 0) + 1);
      if (i > 0 && bad[k - 1] === kind && !seen[k - 1]) { seen[k - 1] = 1; stack.push(k - 1); }
      if (i < nx - 1 && bad[k + 1] === kind && !seen[k + 1]) { seen[k + 1] = 1; stack.push(k + 1); }
      if (j > 0 && bad[k - nx] === kind && !seen[k - nx]) { seen[k - nx] = 1; stack.push(k - nx); }
      if (j < ny - 1 && bad[k + nx] === kind && !seen[k + nx]) { seen[k + nx] = 1; stack.push(k + nx); }
    }
    if (n < MIN_CELLS) continue;
    let zl = 0, best = -1;
    for (const [z, m] of lv) if (m > best) { best = m; zl = z; }   // 가장 많은 영역
    errs.push({
      kind: kind === 1 ? '더 깎임' : '덜 깎임',
      where: WHERE[zl], lab: zl,
      x: (sx / n + 0.5) * c, y: (sy / n + 0.5) * c,
      box: [x0 * c, y0 * c, (x1 + 1) * c, (y1 + 1) * c],
      area: n * c * c, err: worst,
    });
  }
  errs.sort((a, b) => b.area - a.area);

  // 항목
  const items = [];
  items.push({ group: '프로그램', label: '알람 없이 끝까지 실행', target: 'M30', measured: job.alarm ? '알람' : job.done ? '완료' : '미완료', ok: !job.alarm && job.done });
  const depthItem = (label, L, group, lb) => {
    const vals = [];
    for (let k = 0; k < nx * ny; k++) if (must[k] && !band[k] && !zone[k] && lab[k] === lb && h[k] < -0.005) vals.push(h[k]);
    const m = median(vals);
    items.push({ group, label, target: `Z${f2(L)}`, measured: m === null ? '안 깎임' : `Z${f2(m)}`, ok: m !== null && Math.abs(m - L) <= TOL });
  };
  const shapeItem = (label, group, test) => {
    const list = errs.filter(test);
    const over = list.filter((e) => e.kind === '더 깎임').length, under = list.length - over;
    items.push({ group, label, target: '도면 형상', measured: list.length ? [over ? `더 깎임 ${over}곳` : '', under ? `덜 깎임 ${under}곳` : ''].filter(Boolean).join(', ') : '일치', ok: !list.length });
  };
  if (nLab[1]) {
    depthItem(`윤곽 깊이 ${T.d0}`, -T.d0, '윤곽', 1);
    shapeItem('윤곽(섬) 모양', '윤곽', (e) => e.lab <= 1);
  }
  if (d.pockets.length) {
    depthItem(`${PN} 깊이 ${T.d1}`, -T.d1, PN, 2);
    shapeItem(`${PN} 모양`, PN, (e) => e.lab === 2 || (!nLab[1] && e.lab === 0));
  }
  if (d.cbore) {
    depthItem(`자리파기 ø${d.cbore[0]} 깊이 ${d.cbore[1]} (Z${f2(T.cbz)})`, T.cbz, '자리파기', 3);
    shapeItem(`자리파기 ø${d.cbore[0]} 모양`, '자리파기', (e) => e.lab === 3);
  }
  if (!nLab[1] && !d.pockets.length) shapeItem('윗면 (깎으면 안 되는 곳)', '형상', () => true);
  // 드릴
  holesOf(d).forEach(([hx, hy], hi) => {
    let zmax = -Infinity, nz = 0;
    for (let k = 0; k < nx * ny; k++) if (T.hid[k] === hi) { nz++; zmax = Math.max(zmax, h[k]); }
    const through = nz > 0 && zmax <= -d.t + 0.01;
    items.push({ group: '드릴', label: `ø8 관통 구멍 (X${hx} Y${hy})`, target: '관통', measured: through ? '관통' : zmax >= -0.005 ? '구멍 없음' : `Z${f2(zmax)} 까지`, ok: through });
  });

  const passed = items.filter((i) => i.ok).length;
  return {
    items, shapeErrors: errs, shapeOk: !errs.length, bad,
    coverage: need ? got / need : 1,
    score: Math.round(100 * passed / items.length),
    pass: items.every((i) => i.ok),
  };
}

const WHERE = ['섬 윗면', '윤곽 바닥', '포켓', '자리파기'];
