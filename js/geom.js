// 도면 형상 계산: 원시요소 → 점, 다각형 채우기(격자), 거리 변환
// 원시요소: ['L',x1,y1,x2,y2] ['A',x1,y1,x2,y2,cx,cy,r,ccw] ['C',cx,cy,r] ['E',x1,y1,x2,y2,cx,cy,rx,ry,ccw]
const TAU = Math.PI * 2;

function sweep(a0, a1, ccw) {
  let s = ccw ? a1 - a0 : a0 - a1;
  s %= TAU; if (s <= 1e-12) s += TAU;
  return ccw ? s : -s;
}

// 원시요소 하나 → 점 목록 (처음·끝 포함). step = 원호 위 간격(mm)
export function samplePrim(p, step = 0.05) {
  const t = p[0];
  if (t === 'L') return [[p[1], p[2]], [p[3], p[4]]];
  if (t === 'C') {
    const [, cx, cy, r] = p;
    const n = Math.max(24, Math.ceil(TAU * r / step));
    const out = [];
    for (let k = 0; k <= n; k++) out.push([cx + r * Math.cos(TAU * k / n), cy + r * Math.sin(TAU * k / n)]);
    return out;
  }
  if (t === 'A') {
    const [, x1, y1, x2, y2, cx, cy, r, ccw] = p;
    const a0 = Math.atan2(y1 - cy, x1 - cx), sw = sweep(a0, Math.atan2(y2 - cy, x2 - cx), !!ccw);
    const n = Math.max(2, Math.ceil(Math.abs(sw) * r / step));
    const out = [[x1, y1]];
    for (let k = 1; k < n; k++) out.push([cx + r * Math.cos(a0 + sw * k / n), cy + r * Math.sin(a0 + sw * k / n)]);
    out.push([x2, y2]);
    return out;
  }
  // 타원호 (축은 X·Y 방향)
  const [, x1, y1, x2, y2, cx, cy, rx, ry, ccw] = p;
  const t0 = Math.atan2((y1 - cy) / ry, (x1 - cx) / rx), sw = sweep(t0, Math.atan2((y2 - cy) / ry, (x2 - cx) / rx), !!ccw);
  const n = Math.max(8, Math.ceil(Math.abs(sw) * Math.max(rx, ry) / step));
  const out = [[x1, y1]];
  for (let k = 1; k < n; k++) out.push([cx + rx * Math.cos(t0 + sw * k / n), cy + ry * Math.sin(t0 + sw * k / n)]);
  out.push([x2, y2]);
  return out;
}

// 루프 → 닫힌 다각형 점 (마지막 점 = 처음 점은 빼고)
export function loopPoly(loop, step = 0.05) {
  const out = [];
  for (const p of loop) {
    const s = samplePrim(p, step);
    for (let k = 0; k < s.length - 1; k++) out.push(s[k]);
  }
  return out;
}

// 다각형들(짝홀 규칙)을 격자에 채움. 칸 중심 (x0 + (i+0.5)c, y0 + (j+0.5)c)
export function fillPolys(polys, nx, ny, c, x0 = 0, y0 = 0, out = null, val = 1) {
  const m = out || new Uint8Array(nx * ny);
  const edges = [];
  for (const P of polys) {
    for (let k = 0; k < P.length; k++) {
      const a = P[k], b = P[(k + 1) % P.length];
      if (a[1] === b[1]) continue;
      edges.push(a[1] < b[1] ? [a[0], a[1], b[0], b[1]] : [b[0], b[1], a[0], a[1]]);
    }
  }
  edges.sort((e, f) => e[1] - f[1]);
  const xs = [];
  for (let j = 0; j < ny; j++) {
    const y = y0 + (j + 0.5) * c;
    xs.length = 0;
    for (const e of edges) {
      if (e[1] > y) break;
      if (e[3] <= y) continue;
      xs.push(e[0] + (y - e[1]) * (e[2] - e[0]) / (e[3] - e[1]));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - x0) / c - 0.5)), i1 = Math.min(nx - 1, Math.ceil((xs[k + 1] - x0) / c - 0.5) - 1);
      for (let i = i0; i <= i1; i++) m[j * nx + i] = val;
    }
  }
  return m;
}

// 점이 다각형 안? (짝홀)
export function inPolys(polys, x, y) {
  let ins = false;
  for (const P of polys) {
    for (let k = 0, l = P.length - 1; k < P.length; l = k++) {
      const a = P[k], b = P[l];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) ins = !ins;
    }
  }
  return ins;
}

// 거리 변환 (Felzenszwalb): mask=1 인 칸까지의 거리(칸 단위). 반환 Float32Array
export function edt(mask, nx, ny) {
  const INF = 1e20;
  const n = Math.max(nx, ny);
  const f = new Float64Array(n), d = new Float64Array(n), z = new Float64Array(n + 1);
  const v = new Int32Array(n);
  const g = new Float64Array(nx * ny);
  for (let k = 0; k < nx * ny; k++) g[k] = mask[k] ? 0 : INF;
  const dt1 = (len) => {
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s;
      for (;;) {
        const p = v[k];
        s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p);
        if (s <= z[k] && k > 0) k--; else break;
      }
      if (s <= z[k]) { v[0] = q; z[0] = -INF; z[1] = INF; k = 0; continue; }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      const p = v[k];
      d[q] = (q - p) * (q - p) + f[p];
    }
  };
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) f[j] = g[j * nx + i];
    dt1(ny);
    for (let j = 0; j < ny; j++) g[j * nx + i] = d[j];
  }
  const out = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) f[i] = g[j * nx + i];
    dt1(nx);
    for (let i = 0; i < nx; i++) out[j * nx + i] = Math.sqrt(d[i]);
  }
  return out;
}

// 캔버스 경로 그리기: tf(x,y) → [px,py]
export function traceLoop(ctx, loop, tf, step = 0.2) {
  const P = loopPoly(loop, step);
  P.forEach((p, k) => { const q = tf(p[0], p[1]); if (k) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
  ctx.closePath();
}
