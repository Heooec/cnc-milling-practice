// FANUC 머시닝센터(밀링) NC 해석기
//  1단계: 블록을 실행해 "지령 경로"(공구경 보정 전, 도면 좌표) 를 만든다 — 보조 프로그램(M98/M99), 고정 사이클 포함
//  2단계: G41/G42 구간의 공구 중심 경로를 계산한다 (시작/취소 A형, 안쪽 모서리 = 교점, 바깥 모서리 = 원호 삽입)
// 좌표: X Y = 작업 좌표(G54, 소재 왼쪽 아래 = 0), Z0 = 소재 윗면. 결과 이동은 공구 끝 중심 좌표.
import { parseProgram, word, words } from './parser.js';

export const TOOLS = {
  1: { name: '센터드릴', kind: 'spot', dia: 6, angle: 90, len: 100 },
  2: { name: 'ø8 드릴', kind: 'drill', dia: 8, angle: 118, len: 130 },
  3: { name: 'ø10 엔드밀', kind: 'flat', dia: 10, flute: 25, len: 110 },
};
// 공구 보정 화면 (H = 공구 길이, D = 공구 반지름)
export const OFFSET_H = { 1: 100, 2: 130, 3: 110 };
export const OFFSET_D = { 1: 0, 2: 4, 3: 5 };
export const HOME = { x: 160, y: 120, mz: 350 };   // G28 기준점 (작업 좌표, mz = 주축 끝 높이)
export const RAPID = 12000;                         // 급속 mm/min
const PECK_D = 1.0, G73_D = 0.5;                    // G83 다시 내려갈 여유, G73 후퇴량
const EPS = 1e-9;

// ---------- 작은 벡터 함수
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const len = (a) => Math.hypot(a[0], a[1]);
const unit = (a) => { const l = len(a); return l < EPS ? [0, 0] : [a[0] / l, a[1] / l]; };
const lnorm = (d) => [-d[1], d[0]];   // 진행 방향 왼쪽
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const ang = (c, p) => Math.atan2(p[1] - c[1], p[0] - c[0]);
const TAU = Math.PI * 2;
export function arcSweep(c, a, b, cw, full) {
  // 시작→끝 회전각(양수), cw 면 시계 방향
  if (full) return TAU;
  let s = cw ? ang(c, a) - ang(c, b) : ang(c, b) - ang(c, a);
  s %= TAU; if (s < 0) s += TAU;
  return s < 1e-12 ? TAU : s;
}
export const fmt = (v) => String(parseFloat((+v).toFixed(3)));

// 엔티티 접선
function tanStart(e) {
  if (e.kind === 'L') return unit(sub(e.b, e.a));
  const r = sub(e.a, e.c); return e.cw ? unit([r[1], -r[0]]) : unit([-r[1], r[0]]);
}
function tanEnd(e) {
  if (e.kind === 'L') return unit(sub(e.b, e.a));
  const r = sub(e.b, e.c); return e.cw ? unit([r[1], -r[0]]) : unit([-r[1], r[0]]);
}

// 보정된 엔티티(무한 직선 또는 원)의 교점
function interLL(p1, d1, p2, d2) {
  const den = cross(d1, d2);
  if (Math.abs(den) < 1e-12) return [];
  const t = cross(sub(p2, p1), d2) / den;
  return [add(p1, mul(d1, t))];
}
function interLC(p, d, c, r) {
  const f = sub(p, c);
  const b = dot(f, d);
  const dp = Math.sqrt(Math.max(0, dot(f, f) - b * b));   // 원 중심 ~ 직선 거리
  if (dp > r + 0.01) return [];
  const s = Math.sqrt(Math.max(0, r * r - dp * dp));
  return [add(p, mul(d, -b - s)), add(p, mul(d, -b + s))];
}
function interCC(c1, r1, c2, r2) {
  const d = dist(c1, c2);
  if (d < 1e-12) return [];
  if (d > r1 + r2 + 0.01 || d < Math.abs(r1 - r2) - 0.01) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const u = mul(sub(c2, c1), 1 / d), m = add(c1, mul(u, a));
  return [add(m, mul(lnorm(u), h)), add(m, mul(lnorm(u), -h))];
}

// ---------- 해석
export function interpret(text, { maxBlocks = 40000 } = {}) {
  const { blocks, messages } = parseProgram(text);
  const msgs = messages.slice();
  const msg = (level, line, t) => msgs.push({ level, line, text: t });
  let alarm = null;
  const doAlarm = (line, t) => { if (!alarm) { alarm = { line, text: t }; msg('error', line, t); } };

  // 프로그램 번호 → 블록 위치 (보조 프로그램)
  const progAt = {};
  blocks.forEach((b, i) => { const o = word(b, 'O'); if (o) progAt[Math.round(o.v)] = i; });

  // 상태
  const st = {
    x: HOME.x, y: HOME.y, mz: HOME.mz,          // mz: 주축(게이지 라인) 높이
    abs: true, motion: 0, plane: 17,
    f: 0, s: 0, sp: 0, cool: false, tool: 0, nextT: 0,
    h: 0, hLen: 0, g43: false,
    side: 0, dNo: 0, r: 0, compPending: 0, cancelPending: false,
    cyc: null, ret98: true, cycInit: null,
    t: 0,
  };
  const compOn = () => st.side && !st.cancelPending;
  const tLen = () => (TOOLS[st.tool] ? TOOLS[st.tool].len : 0);
  const tipZ = () => st.mz - tLen();
  const progZ = () => st.mz - (st.g43 ? st.hLen : 0);
  const intents = [];
  const snap = () => ({ tool: st.tool, rpm: st.s, sp: st.sp, cool: st.cool, f: st.f });

  // 이동 의도 (지령 경로, 공구 끝 높이)
  function emitMove(kind, to, line, extra = {}) {
    const from = { x: st.x, y: st.y, z: tipZ() };
    const t = { x: to.x, y: to.y };
    // G40 뒤 첫 XY 직선 이동 = 보정 취소 블록
    if (st.cancelPending && kind !== 'ARC' && (Math.abs(to.x - st.x) > 1e-9 || Math.abs(to.y - st.y) > 1e-9)) {
      extra = { ...extra, cancel: true }; st.cancelPending = false; st.side = 0;
    }
    st.x = to.x; st.y = to.y; st.mz = to.mz;
    const it = { type: 'move', kind, a: [from.x, from.y], b: [t.x, t.y], za: from.z, zb: tipZ(), line, side: st.side, r: st.r, ...snap(), ...extra };
    intents.push(it);
    return it;
  }
  const waitIntent = (t, line, what) => intents.push({ type: 'wait', t, line, what, ...snap() });

  // 소수점 없는 좌표: FANUC 기본 = 0.001mm 단위
  const val = (blk, a, li, { coord = true } = {}) => {
    const w = word(blk, a);
    if (!w) return null;
    if (coord && !w.dot && w.v !== 0) {
      msg('warn', li, `${a}${w.raw} 에 소수점이 없습니다 — ${a}${fmt(w.v / 1000)} (0.001mm 단위)로 읽힙니다. 예: ${a}${w.raw}.`);
      return w.v / 1000;
    }
    return w.v;
  };

  const callStack = [];
  let pc = 0, executed = 0, ended = false;
  // 첫 O 앞이나 첫 O 부터 시작 (주 프로그램 = 처음 블록)
  while (pc < blocks.length && !alarm && !ended) {
    if (++executed > maxBlocks) { doAlarm(blocks[pc].line, '블록 실행 수가 너무 많습니다 (M99 반복/무한 루프?)'); break; }
    const blk = blocks[pc];
    const li = blk.line;
    pc++;
    if (!blk.words.length) continue;
    if (blk.errors && blk.errors.length) { doAlarm(li, blk.errors[0]); break; }
    if (blk.skip) msg('warn', li, '"/" 블록 스킵 표시는 무시하고 실행합니다.');
    // 보조 프로그램 O 번호를 만나면(주 프로그램이 M30 없이 흘러들어감) 경고
    const o = word(blk, 'O');
    if (o && executed > 1 && !callStack.length) {
      msg('warn', li, `O${Math.round(o.v)} 에 도달했습니다 — 주 프로그램 끝에 M30 이 없습니다.`);
      break;
    }
    const gs = words(blk, 'G').map((w) => w.v);
    const ms = words(blk, 'M').map((w) => Math.round(w.v));
    const has = (a) => !!word(blk, a);

    // ---- 모달 G
    let motionCmd = null, g28 = false, g04 = false, newSide = null, g43 = null, g49 = false, cancelCyc = false;
    for (const g of gs) {
      switch (g) {
        case 0: case 1: case 2: case 3: motionCmd = g; break;
        case 4: g04 = true; break;
        case 17: st.plane = 17; break;
        case 18: case 19: st.plane = g; msg('warn', li, `G${g} 평면은 이 시뮬레이터에서 원호를 지원하지 않습니다 (G17 XY 평면만).`); break;
        case 20: doAlarm(li, 'G20(인치)은 지원하지 않습니다. G21(mm)을 쓰세요.'); break;
        case 21: break;
        case 28: g28 = true; break;
        case 40: newSide = 0; break;
        case 41: newSide = 1; break;
        case 42: newSide = -1; break;
        case 43: g43 = 1; break;
        case 44: doAlarm(li, 'G44(길이 보정 -)는 쓰지 않습니다. G43 을 쓰세요.'); break;
        case 49: g49 = true; break;
        case 54: break;
        case 55: case 56: case 57: case 58: case 59: msg('warn', li, `G${g} 대신 G54 좌표계로 계산합니다.`); break;
        case 80: cancelCyc = true; break;
        case 73: case 81: case 82: case 83: case 85: case 86: motionCmd = g; break;
        case 84: doAlarm(li, 'G84(태핑)는 지원하지 않습니다.'); break;
        case 90: st.abs = true; break;
        case 91: st.abs = false; break;
        case 94: break;
        case 98: st.ret98 = true; break;
        case 99: st.ret98 = false; break;
        default: msg('warn', li, `G${fmt(g)} 는 이 시뮬레이터에서 지원하지 않아 무시합니다.`);
      }
    }
    if (alarm) break;
    // ---- F S T D H
    if (has('F')) st.f = word(blk, 'F').v;
    if (has('S')) st.s = Math.round(word(blk, 'S').v);
    if (has('T')) st.nextT = Math.round(word(blk, 'T').v);
    if (has('D')) {
      st.dNo = Math.round(word(blk, 'D').v);
      if (!(st.dNo in OFFSET_D)) msg('warn', li, `D${st.dNo} 보정값이 없습니다 (0 으로 계산). 엔드밀은 D03 = 5.0`);
    }
    // ---- 시작 M (주축·절삭유)
    for (const m of ms) {
      if (m === 3 || m === 4) { st.sp = m === 3 ? 1 : -1; if (!st.s) msg('warn', li, '회전수 S 없이 주축을 돌렸습니다.'); if (m === 4) msg('warn', li, 'M04(역회전) — 엔드밀·드릴은 보통 M03(정회전)입니다.'); }
      if (m === 8) st.cool = true;
    }
    // ---- 공구 교환
    if (ms.includes(6)) {
      if (compOn()) { doAlarm(li, '공구경 보정(G41/G42) 중에는 공구를 바꿀 수 없습니다. 먼저 G40.'); break; }
      if (!(st.nextT in TOOLS)) { doAlarm(li, `T${String(st.nextT).padStart(2, '0')} 공구가 없습니다 (T01 센터드릴, T02 ø8 드릴, T03 ø10 엔드밀).`); break; }
      if (st.mz < HOME.mz - 1e-6) emitMove('G00', { x: st.x, y: st.y, mz: HOME.mz }, li, { what: 'atc' });
      st.tool = st.nextT;
      st.sp = 0;      // 공구 교환 때 주축이 멈춤 → 다시 M03 필요
      waitIntent(3, li, 'tool');
    }
    // ---- 길이 보정
    if (g49) { st.g43 = false; st.hLen = 0; }
    if (g43) {
      const hw = word(blk, 'H');
      if (!hw) { doAlarm(li, 'G43 에 H 번호가 없습니다 (예: G43 Z50. H03).'); break; }
      st.h = Math.round(hw.v);
      st.hLen = OFFSET_H[st.h] ?? 0;
      if (!(st.h in OFFSET_H)) msg('warn', li, `H${st.h} 보정값이 없습니다 (0).`);
      else if (st.h !== st.tool) msg('warn', li, `H${String(st.h).padStart(2, '0')} 가 현재 공구 T${String(st.tool).padStart(2, '0')} 와 다릅니다 — 공구 길이가 틀려 깊이가 달라집니다.`);
      st.g43 = true;
    } else if (has('H') && !g49) msg('warn', li, 'H 는 G43 과 함께 써야 적용됩니다.');

    // ---- 공구경 보정 상태
    if (newSide !== null) {
      if (newSide && st.cancelPending) { st.cancelPending = false; st.side = 0; msg('warn', li, 'G40 취소 이동 없이 다시 G41/G42 를 지령했습니다.'); }
      if (newSide && st.cyc) { doAlarm(li, '고정 사이클 중에는 공구경 보정을 시작할 수 없습니다. G80 먼저.'); break; }
      if (newSide && !st.side) {
        st.side = newSide;
        st.r = OFFSET_D[st.dNo] ?? 0;
        if (!st.dNo) msg('warn', li, `G4${newSide > 0 ? 1 : 2} 에 D 번호가 없습니다 (예: G41 D03). 보정량 0.`);
        st.compPending = 1;   // 다음 XY 이동이 시작 블록
      } else if (newSide && st.side && newSide !== st.side) {
        msg('warn', li, 'G41↔G42 를 바로 바꿨습니다. G40 으로 취소한 뒤 바꾸는 것이 안전합니다.');
        st.side = newSide;
      } else if (newSide && has('D')) st.r = OFFSET_D[st.dNo] ?? 0;
      if (!newSide && st.side) st.cancelPending = true;
    }

    // ---- 좌표 값
    const X = val(blk, 'X', li), Y = val(blk, 'Y', li), Z = val(blk, 'Z', li);
    const R = val(blk, 'R', li), I = val(blk, 'I', li), J = val(blk, 'J', li);
    if (alarm) break;

    // ---- 비모달: G04, G28
    if (g04) {
      const p = word(blk, 'P'), x = word(blk, 'X');
      const sec = p ? p.v / 1000 : x ? x.v : 0;
      waitIntent(sec, li, 'dwell');
    } else if (g28) {
      if (compOn()) { doAlarm(li, '공구경 보정 중 G28 — 먼저 G40 으로 취소하세요.'); break; }
      // 중간점 경유 후 기준점 복귀
      const mid = { x: st.x, y: st.y, mz: st.mz };
      if (X !== null) mid.x = st.abs ? X : st.x + X;
      if (Y !== null) mid.y = st.abs ? Y : st.y + Y;
      if (Z !== null) mid.mz = (st.abs ? Z + (st.g43 ? st.hLen : 0) : st.mz + Z);
      if (st.abs && (X !== null || Y !== null || Z !== null)) msg('info', li, 'G90 G28 은 지령한 좌표(중간점)를 지나서 복귀합니다. 보통 G91 G28 Z0. 처럼 씁니다.');
      if (mid.x !== st.x || mid.y !== st.y || mid.mz !== st.mz) emitMove('G00', mid, li);
      const home = { x: X !== null ? HOME.x : st.x, y: Y !== null ? HOME.y : st.y, mz: Z !== null ? HOME.mz : st.mz };
      emitMove('G00', home, li, { what: 'home' });
    } else {
      // ---- 이동 / 고정 사이클
      if (motionCmd !== null && motionCmd <= 3) { st.motion = motionCmd; if (st.cyc) { st.cyc = null; } }
      if (motionCmd !== null && motionCmd >= 73) {
        if (compOn()) { doAlarm(li, '공구경 보정(G41/G42) 중에는 고정 사이클을 쓸 수 없습니다. G40 먼저.'); break; }
        const first = !st.cyc;
        st.cyc = { g: motionCmd, z: null, r: null, q: null, p: 0, ...(st.cyc && st.cyc.g === motionCmd ? st.cyc : {}) };
        st.cyc.g = motionCmd;
        if (first) st.cycInit = progZ();
      }
      if (cancelCyc) { st.cyc = null; st.motion = st.motion >= 73 ? 0 : st.motion; }
      const hasXY = X !== null || Y !== null;
      if (st.cyc) {
        if (Z !== null) st.cyc.z = Z;
        if (R !== null) st.cyc.r = R;
        if (has('Q')) st.cyc.q = val(blk, 'Q', li);
        if (has('P')) st.cyc.p = word(blk, 'P').v / 1000;
        if (hasXY || motionCmd >= 73 || Z !== null) {
          const tx = X !== null ? (st.abs ? X : st.x + X) : st.x;
          const ty = Y !== null ? (st.abs ? Y : st.y + Y) : st.y;
          runCycle(tx, ty, li);
        }
      } else if (hasXY || Z !== null || ((st.motion === 2 || st.motion === 3) && (I !== null || J !== null))) {
        const tx = X !== null ? (st.abs ? X : st.x + X) : st.x;
        const ty = Y !== null ? (st.abs ? Y : st.y + Y) : st.y;
        const tmz = Z !== null ? (st.abs ? Z + (st.g43 ? st.hLen : 0) : st.mz + Z) : (g43 && st.abs ? st.mz : st.mz);
        const mode = st.motion;
        if (mode !== 0 && !st.f) { doAlarm(li, '이송 속도 F 가 지정되지 않았습니다 (예: F100).'); break; }
        const xyMove = Math.abs(tx - st.x) > 1e-9 || Math.abs(ty - st.y) > 1e-9;
        const extra = {};
        if (st.compPending && xyMove) {
          if (mode >= 2) { doAlarm(li, '공구경 보정은 원호(G02/G03) 블록에서 시작할 수 없습니다. G00/G01 로 시작하세요.'); break; }
          extra.startup = true; st.compPending = 0;
        }
        if (st.cancelPending && xyMove && mode >= 2) { doAlarm(li, '공구경 보정 취소(G40)는 원호 블록에서 할 수 없습니다. G00/G01 로 취소하세요.'); break; }
        if (mode === 2 || mode === 3) {
          const a = [st.x, st.y], b = [tx, ty];
          let c = null, full = false;
          if (st.plane !== 17) { doAlarm(li, '원호는 G17(XY 평면)에서만 지원합니다.'); break; }
          if (I !== null || J !== null) {
            c = [st.x + (I || 0), st.y + (J || 0)];
            const r1 = dist(a, c), r2 = dist(b, c);
            if (Math.abs(r1 - r2) > 0.01) { doAlarm(li, `원호 끝점이 반지름에 맞지 않습니다 (시작 R${fmt(r1)}, 끝 R${fmt(r2)}).`); break; }
            full = dist(a, b) < 1e-6;
          } else if (R !== null) {
            const ch = dist(a, b);
            if (ch < 1e-6) { doAlarm(li, '시작점과 끝점이 같은 원(360°)은 R 로 지령할 수 없습니다. I, J 를 쓰세요.'); break; }
            const rr = Math.abs(R);
            if (ch > 2 * rr + 0.01) { doAlarm(li, `R${fmt(rr)} 로는 두 점(거리 ${fmt(ch)})을 이을 수 없습니다.`); break; }
            const h = Math.sqrt(Math.max(0, rr * rr - ch * ch / 4));
            const m = mul(add(a, b), 0.5), u = unit(sub(b, a));
            // G02(시계)·R>0(180° 이하) → 중심은 진행 방향 오른쪽
            const cwm = mode === 2;
            const leftSide = (cwm ? -1 : 1) * (R >= 0 ? 1 : -1);
            c = add(m, mul(lnorm(u), h * leftSide));
          } else { doAlarm(li, `G0${mode} 에 R 또는 I, J 가 없습니다.`); break; }
          emitMove('ARC', { x: tx, y: ty, mz: tmz }, li, { c, cw: mode === 2, full, ...extra });
        } else {
          emitMove(mode === 0 ? 'G00' : 'G01', { x: tx, y: ty, mz: tmz }, li, extra);
        }
      }
    }
    if (alarm) break;
    // ---- 끝 M
    for (const m of ms) {
      if (m === 5) st.sp = 0;
      if (m === 9) st.cool = false;
      if (m === 0 || m === 1) waitIntent(0, li, 'stop');
      if (m === 98) {
        const p = word(blk, 'P');
        if (!p) { doAlarm(li, 'M98 에 P(프로그램 번호)가 없습니다.'); break; }
        let pn = Math.round(p.v), rep = word(blk, 'L') ? Math.round(word(blk, 'L').v) : 1;
        if (!(pn in progAt) && pn > 9999) { rep = Math.floor(pn / 10000); pn %= 10000; }
        if (!(pn in progAt)) { doAlarm(li, `보조 프로그램 O${String(pn).padStart(4, '0')} 이 없습니다.`); break; }
        if (callStack.length > 4) { doAlarm(li, '보조 프로그램 호출이 너무 깊습니다.'); break; }
        callStack.push({ ret: pc, rep: rep - 1, start: progAt[pn] + 1 });
        pc = progAt[pn] + 1;
      }
      if (m === 99) {
        if (!callStack.length) { msg('warn', li, 'M99 — 주 프로그램에서는 처음으로 되돌아가지 않고 끝냅니다.'); ended = true; break; }
        const top = callStack[callStack.length - 1];
        if (top.rep > 0) { top.rep--; pc = top.start; } else { callStack.pop(); pc = top.ret; }
      }
      if (m === 30 || m === 2) { ended = true; }
    }
  }
  if (!alarm && !ended) msg('warn', blocks.length ? blocks[blocks.length - 1].line : 0, '프로그램 끝에 M30 이 없습니다.');
  if (!alarm && compOn()) msg('warn', blocks.length ? blocks[blocks.length - 1].line : 0, '공구경 보정(G41/G42)을 G40 으로 취소하지 않았습니다.');

  // ---- 고정 사이클 실행
  function runCycle(tx, ty, li) {
    const c = st.cyc;
    if (c.z === null || c.r === null) { doAlarm(li, `G${c.g} 에 Z(구멍 깊이)와 R(R점)이 필요합니다.`); return; }
    if (!st.f) { doAlarm(li, '고정 사이클에 이송 속도 F 가 없습니다.'); return; }
    if ((c.g === 83 || c.g === 73) && !(c.q > 0)) { doAlarm(li, `G${c.g} 에는 1회 절입량 Q 가 필요합니다 (예: Q3.).`); return; }
    const hOff = st.g43 ? st.hLen : 0;
    const init = st.cycInit;
    let zr, zb;
    if (st.abs) { zr = c.r; zb = c.z; } else { zr = init + c.r; zb = zr + c.z; }
    if (zb >= zr - 1e-9) { doAlarm(li, `구멍 바닥 Z${fmt(zb)} 가 R점(${fmt(zr)})보다 위에 있습니다.`); return; }
    if (zr > init + 1e-9 && st.ret98) msg('warn', li, `R점(${fmt(zr)})이 처음 높이(${fmt(init)})보다 높습니다.`);
    const MZ = (z) => z + hOff;
    // 구멍 위치로 (현재 높이에서 급속)
    if (Math.abs(tx - st.x) > 1e-9 || Math.abs(ty - st.y) > 1e-9) emitMove('G00', { x: tx, y: ty, mz: st.mz }, li);
    emitMove('G00', { x: tx, y: ty, mz: MZ(zr) }, li);
    if (c.g === 83 || c.g === 73) {
      let depth = zr;
      while (depth > zb + 1e-9) {
        const next = Math.max(zb, depth - c.q);
        if (depth < zr - 1e-9) emitMove('G00', { x: tx, y: ty, mz: MZ(c.g === 83 ? depth + PECK_D : depth + G73_D) }, li);
        emitMove('G01', { x: tx, y: ty, mz: MZ(next) }, li);
        depth = next;
        if (depth > zb + 1e-9) emitMove('G00', { x: tx, y: ty, mz: MZ(c.g === 83 ? zr : depth + G73_D) }, li);
      }
    } else {
      emitMove('G01', { x: tx, y: ty, mz: MZ(zb) }, li);
      if (c.g === 82 && c.p) waitIntent(c.p, li, 'dwell');
    }
    const back = st.ret98 ? init : zr;
    if (c.g === 85) emitMove('G01', { x: tx, y: ty, mz: MZ(zr) }, li);
    emitMove('G00', { x: tx, y: ty, mz: MZ(back) }, li);
  }

  // ---------- 2단계: 공구경 보정
  const moves = [];
  const progPath = [];   // 지령 경로 (보정 전, 화면 표시용)
  for (const it of intents) if (it.type === 'move') progPath.push({ kind: it.kind, a: it.a, b: it.b, c: it.c, cw: it.cw, full: it.full, za: it.za, zb: it.zb, line: it.line });

  let cur = intents.length ? [intents[0].type === 'move' ? intents[0].a[0] : HOME.x, intents[0].type === 'move' ? intents[0].a[1] : HOME.y] : [HOME.x, HOME.y];
  const pushMove = (it, a, b, za, zb, extra = {}) => {
    moves.push({ k: it.kind === 'ARC' ? 'ARC' : it.kind, a: [a[0], a[1], za], b: [b[0], b[1], zb], line: it.line, tool: it.tool, rpm: it.rpm, sp: it.sp, cool: it.cool, f: it.f, what: it.what, ...extra });
  };
  const xyOf = (it) => it.type === 'move' && dist(it.a, it.b) > 1e-9 || (it.type === 'move' && it.full);

  let i = 0;
  while (i < intents.length) {
    const it = intents[i];
    if (it.type === 'wait') { moves.push({ k: 'WAIT', t: it.t, line: it.line, tool: it.tool, rpm: it.rpm, sp: it.sp, cool: it.cool, what: it.what, a: [cur[0], cur[1], lastZ()], b: [cur[0], cur[1], lastZ()] }); i++; continue; }
    if (!it.startup) {
      // 보정 없음 (또는 보정 중 XY 없는 이동)
      const a = cur, b = it.side && !xyOf(it) ? cur : it.b;
      if (it.kind === 'ARC') pushMove(it, a, b, it.za, it.zb, { c: it.c, cw: it.cw, full: it.full });
      else pushMove(it, a, b, it.za, it.zb);
      cur = b; i++;
      continue;
    }
    // ---- 보정 구간: i(시작) ~ 취소 블록
    let j = i + 1;
    while (j < intents.length && !(intents[j].type === 'move' && intents[j].cancel)) j++;
    const run = intents.slice(i, Math.min(j + 1, intents.length));
    const res = compRun(run, cur);
    if (res.alarm) { doAlarm(res.alarm.line, res.alarm.text); }
    for (const m of res.out) moves.push(m);
    if (res.cur) cur = res.cur;
    if (res.alarm) break;
    i = j + 1;
  }
  function lastZ() { return moves.length ? moves[moves.length - 1].b[2] : HOME.mz; }

  // 보정 구간 계산
  function compRun(run, start) {
    const out = [];
    const st0 = run[0];
    const s = st0.side, r = st0.r;
    const ents = [];   // XY 엔티티 (지령), 시작 블록 제외
    run.forEach((it, k) => {
      if (k === 0 || it.type !== 'move') return;
      if (!xyOf(it)) return;
      if (it.cancel) return;
      ents.push({ it, k, kind: it.kind === 'ARC' ? 'A' : 'L', a: it.a, b: it.b, c: it.c, cw: it.cw, full: it.full });
    });
    const cancelIt = run[run.length - 1].cancel ? run[run.length - 1] : null;
    const off = (e) => {
      if (e.kind === 'L') { const d = tanStart(e); const n = mul(lnorm(d), s * r); return { kind: 'L', p: add(e.a, n), d, sa: add(e.a, n), sb: add(e.b, n) }; }
      const R = dist(e.a, e.c);
      const R2 = R + s * r * (e.cw ? 1 : -1);
      return { kind: 'A', c: e.c, R: R2, R0: R, sa: add(e.c, mul(unit(sub(e.a, e.c)), R2)), sb: add(e.c, mul(unit(sub(e.b, e.c)), R2)) };
    };
    const O = [];
    for (const e of ents) {
      const o = off(e);
      if (o.kind === 'A' && o.R < 1e-6 && o.R > -1e-6) { o.R = 0; o.zero = true; o.sa = e.c.slice(); o.sb = e.c.slice(); }
      if (o.kind === 'A' && o.R < 0) return { out, alarm: { line: e.it.line, text: `공구경 보정 간섭: 원호 R${fmt(dist(e.a, e.c))} 가 공구 반지름 ${fmt(r)} 보다 작아 안쪽을 깎을 수 없습니다.` } };
      O.push(o);
    }
    // 이음점: 각 엔티티의 실제 시작·끝, 사이에 넣을 원호
    const S = O.map((o) => o.sa.slice()), E = O.map((o) => o.sb.slice()), joins = [];
    for (let k = 0; k + 1 < ents.length; k++) {
      const e1 = ents[k], e2 = ents[k + 1];
      const C = e1.b;
      const d1 = tanEnd(e1), d2 = tanStart(e2);
      const cr = cross(d1, d2), dt = dot(d1, d2);
      const o1 = O[k], o2 = O[k + 1];
      if (Math.abs(cr) < 2e-3 && dt > 0) {      // 접선으로 이어짐 (좌표 반올림 오차 허용)
        const m = mul(add(E[k], S[k + 1]), 0.5);
        E[k] = m; S[k + 1] = m.slice();
        joins.push(null); continue;
      }
      if (s * cr > 1e-7) {
        // 안쪽 모서리: 교점
        let pts;
        if (o1.kind === 'L' && o2.kind === 'L') pts = interLL(o1.p, o1.d, o2.p, o2.d);
        else if (o1.kind === 'L') pts = interLC(o1.p, o1.d, o2.c, o2.R);
        else if (o2.kind === 'L') pts = interLC(o2.p, o2.d, o1.c, o1.R);
        else pts = interCC(o1.c, o1.R, o2.c, o2.R);
        if (!pts.length) return { out, alarm: { line: e2.it.line, text: `공구경 보정 간섭: ${e1.it.line + 1}행과 ${e2.it.line + 1}행 사이 안쪽 모서리를 공구(R${fmt(r)})가 지나갈 수 없습니다.` } };
        pts.sort((p, q) => dist(p, C) - dist(q, C));
        E[k] = pts[0].slice(); S[k + 1] = pts[0].slice();
        joins.push(null);
      } else {
        // 바깥 모서리: 모서리점 중심 원호
        joins.push({ c: C, a: E[k].slice(), b: S[k + 1].slice(), cw: s > 0 });
      }
    }
    // 시작 블록: 현재 위치 → 첫 엔티티 시작 보정점 (A형)
    const p0 = st0.b;
    let startPt;
    if (ents.length) startPt = S[0];
    else {
      const d = unit(sub(st0.b, st0.a));
      startPt = add(p0, mul(lnorm(d), s * r));
    }
    // 뒤집힘(과절삭) 검사
    for (let k = 0; k < ents.length; k++) {
      const e = ents[k], o = O[k];
      if (e.kind === 'L') {
        const d = sub(e.b, e.a);
        if (dot(sub(E[k], S[k]), d) < -1e-6) return { out, alarm: { line: e.it.line, text: `공구경 보정 간섭: ${e.it.line + 1}행의 직선이 공구 지름보다 짧아 경로가 거꾸로 됩니다 (홈·계단이 공구보다 좁음).` } };
      } else if (!e.full && !o.zero) {
        const sw0 = arcSweep(e.c, e.a, e.b, e.cw, false);
        const sw1 = arcSweep(e.c, S[k], E[k], e.cw, false);
        if (sw1 > sw0 + 0.05 && sw1 > Math.PI && sw0 < TAU - 1e-3) return { out, alarm: { line: e.it.line, text: `공구경 보정 간섭: ${e.it.line + 1}행 원호가 공구보다 작아 경로가 거꾸로 됩니다.` } };
      }
    }
    // 출력: 시작 블록
    let curp = start;
    const mv = (it, a, b, za, zb, extra) => { out.push({ k: it.kind === 'ARC' ? 'ARC' : it.kind, a: [a[0], a[1], za], b: [b[0], b[1], zb], line: it.line, tool: it.tool, rpm: it.rpm, sp: it.sp, cool: it.cool, f: it.f, comp: true, ...extra }); };
    mv(st0, curp, startPt, st0.za, st0.zb, { startup: true });
    curp = startPt;
    let ei = 0;
    for (let k = 1; k < run.length; k++) {
      const it = run[k];
      if (it.type === 'wait') { out.push({ k: 'WAIT', t: it.t, line: it.line, tool: it.tool, rpm: it.rpm, sp: it.sp, cool: it.cool, what: it.what, a: [curp[0], curp[1], out[out.length - 1].b[2]], b: [curp[0], curp[1], out[out.length - 1].b[2]] }); continue; }
      if (it.cancel) {
        // 취소: 마지막 보정점 → 지령 끝점
        mv(it, curp, it.b, it.za, it.zb, { cancel: true });
        curp = it.b;
        continue;
      }
      if (!xyOf(it)) { mv(it, curp, curp, it.za, it.zb); continue; }
      const e = ents[ei], o = O[ei];
      if (e.kind === 'L') mv(it, S[ei], E[ei], it.za, it.zb);
      else if (o.zero) mv({ ...it, kind: 'G01' }, S[ei], E[ei], it.za, it.zb);
      else mv(it, S[ei], E[ei], it.za, it.zb, { c: o.c, cw: e.cw, full: e.full && dist(S[ei], E[ei]) < 1e-9 });
      curp = E[ei];
      const jn = joins[ei];
      if (jn) { mv({ ...it, kind: 'ARC' }, jn.a, jn.b, it.zb, it.zb, { c: jn.c, cw: jn.cw, corner: true }); curp = jn.b; }
      ei++;
    }
    return { out, cur: curp };
  }

  // 시간
  let T = 0;
  for (const m of moves) {
    if (m.k === 'WAIT') { m.t0 = T; T += m.t; m.t1 = T; continue; }
    const L = moveLength(m);
    const sp = m.k === 'G00' ? RAPID : Math.max(1, m.f || 1);
    m.len = L;
    m.t0 = T; T += L / sp * 60; m.t1 = T;
  }
  msgs.sort((a, b) => a.line - b.line);
  return { moves, progPath, messages: msgs, alarm, total: T, blocks };
}

export function moveLength(m) {
  if (m.k === 'ARC') {
    const R = dist(m.a, m.c);
    const sw = arcSweep(m.c, m.a, m.b, m.cw, m.full);
    return Math.hypot(R * sw, m.b[2] - m.a[2]);
  }
  return Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]);
}

// 이동 m 의 비율 u(0~1) 위치 [x,y,z]
export function movePoint(m, u) {
  if (m.k === 'ARC') {
    const R = dist(m.a, m.c);
    const sw = arcSweep(m.c, m.a, m.b, m.cw, m.full);
    const a0 = ang(m.c, m.a) + (m.cw ? -1 : 1) * sw * u;
    return [m.c[0] + R * Math.cos(a0), m.c[1] + R * Math.sin(a0), m.a[2] + (m.b[2] - m.a[2]) * u];
  }
  return [m.a[0] + (m.b[0] - m.a[0]) * u, m.a[1] + (m.b[1] - m.a[1]) * u, m.a[2] + (m.b[2] - m.a[2]) * u];
}
