// CNC 밀링(머시닝센터) 기계 조작 연습 — 기계 상태 모델 (화면 없음, 자동 검증에서도 사용)
//   위치는 정수 µm. 기계 좌표 (mx, my, mz) = 주축 중심 · 게이지 라인 위치.
//   기계 원점은 +X·+Y 끝, Z 맨 위 (공구 교환 위치) → 움직이는 범위는 모두 − 값.
//   세계 좌표 (µm): 공작물 원점 = 소재 왼쪽·앞·윗면 모서리. x 오른쪽 +, y 안쪽 +, z 위 +.
//   매뉴얼(공작물 좌표계 설정 및 공구 길이 보정 — FANUC)의 순서·화면 이름을 따른다:
//   하이트 프리세터(높이 100)로 Z, 공구 길이 보정은 [C 입력], 마이크로 터치 센서(ø6)로 X·Y.

export const TOOL_INFO = {
  1: { name: '페이스 커터 ø80', kind: 'face', L: 95274, R: 40 },
  2: { name: '센터 드릴', kind: 'center', L: 121536, R: 5 },
  3: { name: '드릴 ø8', kind: 'drill', L: 148802, R: 4 },
  4: { name: '엔드밀 ø10', kind: 'endmill', L: 131418, R: 5 },
  5: { name: 'Z 기준 공구', kind: 'ref', L: 116250, R: 5 },
  6: { name: '터치 센서 ø6', kind: 'sensor', L: 104650, R: 3 },
};
export const REF_T = 5;                      // Z 기준 공구 (길이 보정 0)
export const MODES = [['EDIT', '편집'], ['MEM', '자동'], ['MDI', 'MDI'], ['HND', '핸들'], ['JOG', '조그'], ['REF', '원점복귀']];
export const MACH = { x: -352418, y: -198536, z: -431227 };   // 주축이 세계 (0, 0) · 게이지 라인이 z 0 일 때 기계 좌표
export const WP = { w: 70000, d: 70000, t: 20000 };          // 소재 70 × 70 × 20
export const PRE = { cx: 35000, cy: 35000, rb: 20000, top: 96000, rp: 12000, free: 101000, h: 100000, min: 98000 };
export const SENSOR_OVER = 1000;             // 터치 센서가 휘어도 되는 한계 (µm)
const LIM = { x: [-760000, 0], y: [-420000, 0], z: [-510000, 0] };
const SUB = 10;                              // 닿아 있을 때 한 번에 움직이는 양 (µm)
export const WK_ROWS = ['00 (EXT)', '01 (G54)', '02 (G55)', '03 (G56)'];
export const CARD_FILES = [
  { o: 'O0001', name: 'O0001.NC', note: '1번 도면' },
  { o: 'O0002', name: 'O0002.NC', note: '2번 도면' },
  { o: 'O0003', name: 'O0003.NC', note: '3번 도면' },
  { o: 'O0010', name: 'O0010.NC', note: '10번 도면' },
  { o: 'O0021', name: 'O0021.NC', note: '21번 도면' },
];
export const AX = ['X', 'Y', 'Z'];
const axIdx = (a) => ({ X: 0, Y: 1, Z: 2, U: 0, V: 1, W: 2 }[a]);

// 고정된 물체 (공작물·바이스): [x0, x1, y0, y1, z0, z1] µm
const OBST = [
  { k: 'wp', name: '공작물', box: [0, WP.w, 0, WP.d, -WP.t, 0] },
  { k: 'vise', name: '바이스(앞 조)', box: [-40000, 110000, -14000, 0, -70000, -10000] },
  { k: 'vise', name: '바이스(뒤 조)', box: [-40000, 110000, WP.d, WP.d + 14000, -70000, -10000] },
  { k: 'vise', name: '바이스', box: [-40000, 110000, -14000, WP.d + 14000, -70000, -WP.t] },
];
const PRE_BODY = { k: 'pre', name: '하이트 프리세터', cyl: [PRE.cx, PRE.cy, PRE.rb], z: [0, PRE.top] };

// 공구 모양: 날끝 기준 고리 {h0, h1, r0, r1} (µm) — 높이 h0~h1 에서 반지름 r0~r1 을 차지
function ringsOf(T) {
  const R = [], L = T.L / 1000;
  const add = (h0, h1, r0, r1, part, soft = false) => R.push({ h0: Math.round(h0 * 1000), h1: Math.round(h1 * 1000), r0: Math.round(r0 * 1000), r1: Math.round(r1 * 1000), part, soft });
  if (T.kind === 'face') { add(0, 6, 30, 40, 'insert'); add(4, 45, 0, 39, 'body'); add(45, L - 45, 0, 16, 'shank'); }
  else if (T.kind === 'endmill' || T.kind === 'ref') add(0, L - 45, 0, 5, 'tip');
  else if (T.kind === 'drill') { for (let i = 0; i < 8; i++) add(0.3 * i, 40, i * 0.5, i * 0.5 + 0.5, 'tip'); add(40, L - 45, 0, 4, 'shank'); }
  else if (T.kind === 'center') {
    for (let i = 0; i < 3; i++) add(0.3 * i, 3.2, i * 0.5, i * 0.5 + 0.5, 'tip');
    for (let i = 0; i < 7; i++) add(3 + 0.866 * i, 40, 1.5 + i * 0.5, 2 + i * 0.5, 'tip');
    add(40, L - 45, 0, 5, 'shank');
  } else if (T.kind === 'sensor') {
    add(0, 0.6, 0, 1.8, 'ball', true); add(0.6, 5.4, 0, 3, 'ball', true); add(5.4, 6, 0, 1.8, 'ball', true);
    add(6, 30, 0, 2, 'stem', true); add(30, L - 45, 0, 10, 'body');
  }
  add(L - 45, L - 8, 0, 22, 'holder'); add(L - 8, L, 0, 31.5, 'holder');
  return R;
}
export const RINGS = {};
for (const t of Object.keys(TOOL_INFO)) RINGS[t] = ringsOf(TOOL_INFO[t]);

// 축 방향 거리: 점에서 사각형·원까지 가장 가까운/먼 거리
function rectD(px, py, b) {
  const dx = Math.max(b[0] - px, 0, px - b[1]), dy = Math.max(b[2] - py, 0, py - b[3]);
  const fx = Math.max(Math.abs(px - b[0]), Math.abs(px - b[1])), fy = Math.max(Math.abs(py - b[2]), Math.abs(py - b[3]));
  return [dx && dy ? Math.hypot(dx, dy) : dx + dy, Math.hypot(fx, fy)];
}
function cylD(px, py, c) { const d = Math.hypot(px - c[0], py - c[1]); return [Math.max(0, d - c[2]), d + c[2]]; }
// 고리와 물체가 겹친 깊이 (음수면 떨어진 거리)
const depthOf = (g, tz, dmin, dmax, z0, z1) => Math.min(g.r1 - dmin, dmax - g.r0, z1 - (tz + g.h0), tz + g.h1 - z0);

const fmt3 = (um) => (um / 1000).toFixed(3);
const p2 = (n) => String(n).padStart(2, '0');
const p3 = (n) => String(n).padStart(3, '0');
export const EXPECT = {
  g54: [MACH.x, MACH.y, MACH.z + TOOL_INFO[REF_T].L],
  H: (t) => TOOL_INFO[t].L - TOOL_INFO[REF_T].L,
};

export class Machine {
  constructor() {
    this.mode = 'JOG'; this.screen = 'POS'; this.posTab = 'ABS';
    this.ofsTab = 'OFS'; this.ofsCur = 1; this.ofsCol = 0; this.wkCur = 0;
    this.pend = null;                                   // POS [오리진] 뒤 [실행] 기다림
    this.prog = { view: 'PRG', dev: 'CNC', ops: false, devSel: false, fin: 0, fget: null, cur: 0 };
    this.progs = ['O0100', 'O9001'];                    // CNC 메모리에 있는 프로그램
    this.cur = 'O0100';
    this.buf = ''; this.mdi = [];
    this.sp = { dir: 0, s: 0 }; this.sCmd = 0;
    this.tool = 1; this.nextT = null;
    this.mx = MACH.x + 35000; this.my = MACH.y + 35000; this.mz = 0;
    this.rel = { x: this.mx - 127305, y: this.my + 46218, z: -203774 };   // 이전 수업에서 남은 상대 좌표
    this.wk = [[0, 0, 0], [-341207, -201893, -318462], [0, 0, 0], [0, 0, 0]];   // 00 EXT, 01 G54, 02 G55, 03 G56
    this.H = {};
    const old = { 1: -20512, 2: 5873, 3: 33104, 4: 14906 };
    for (let i = 1; i <= 8; i++) this.H[i] = [old[i] || 0, 0, i === 4 ? 5000 : 0, 0];   // 형상(H) 마모(H) 형상(D) 마모(D)
    this.hnd = { axis: 'Z', mult: 100 };
    this.jrap = false; this.ovr = 25;                   // 조그 급속(RAPID) 켬, 급속 오버라이드 %
    this.preset = false;
    this.alarm = null; this.estop = false;
    this.loaded = null;
    this.ev = []; this.msgs = [];
  }

  // ---------- 저장/복원
  snap() {
    const o = {};
    for (const k of Object.keys(this)) if (!['ev', 'msgs'].includes(k)) o[k] = this[k];
    return JSON.parse(JSON.stringify(o));
  }
  static from(s) { const m = new Machine(); Object.assign(m, JSON.parse(JSON.stringify(s))); m.ev = []; m.msgs = []; return m; }

  // ---------- 읽기
  pos() { return [this.mx, this.my, this.mz]; }
  tipOf(t = this.tool, mx = this.mx, my = this.my, mz = this.mz) {
    const T = TOOL_INFO[t];
    return T ? { x: mx - MACH.x, y: my - MACH.y, z: mz - MACH.z - T.L } : null;
  }
  tip() { return this.tipOf(); }
  gaugeZ() { return this.mz - MACH.z; }
  relOf(i) { return this.pos()[i] - this.rel[AX[i].toLowerCase()]; }
  absOf(i) { return this.pos()[i] - this.wk[1][i] - this.wk[0][i]; }

  /** 지금 공구가 (mx, my, mz) 에 있을 때 닿는 것들 */
  probe(mx = this.mx, my = this.my, mz = this.mz, t = this.tool) {
    const out = { sep: Infinity, crash: null, soft: null, softWhat: null, plunger: null, part: null };
    const T = TOOL_INFO[t];
    if (!T) return out;
    const tx = mx - MACH.x, ty = my - MACH.y, tz = mz - MACH.z - T.L, rings = RINGS[t];
    const obs = this.preset ? OBST.concat([PRE_BODY]) : OBST;
    for (const o of obs) {
      const [dmin, dmax] = o.box ? rectD(tx, ty, o.box) : cylD(tx, ty, o.cyl);
      const z0 = o.box ? o.box[4] : o.z[0], z1 = o.box ? o.box[5] : o.z[1];
      for (const g of rings) {
        const d = depthOf(g, tz, dmin, dmax, z0, z1);
        if (d < -0.5) { out.sep = Math.min(out.sep, -d); continue; }
        out.sep = 0;
        if (g.soft) { if (out.soft == null || d > out.soft) { out.soft = d; out.softWhat = o; } }
        else if (d > 0.5 && !out.crash) out.crash = `공구(${g.part === 'holder' ? '홀더' : T.name})가 ${o.name}에 부딪혔습니다!`;
      }
    }
    if (out.soft != null && out.soft > SENSOR_OVER && !out.crash) out.crash = `터치 센서를 ${out.softWhat.name}에 너무 세게 밀어 부러졌습니다!`;
    if (this.preset) {   // 프리세터 위 누름판 (스프링)
      const [dmin, dmax] = cylD(tx, ty, [PRE.cx, PRE.cy, PRE.rp]);
      let low = Infinity, part = null;
      for (const g of rings) {
        const d = depthOf(g, tz, dmin, dmax, PRE.top, PRE.free);
        if (d < -0.5) { out.sep = Math.min(out.sep, -d); continue; }
        if (g.r1 - dmin > 0.5 && dmax - g.r0 > 0.5 && tz + g.h0 < low) { low = tz + g.h0; part = g.part; }
      }
      if (low <= PRE.free + 0.5) {
        out.sep = 0; out.plunger = Math.min(PRE.free, low); out.part = part;
        if (low < PRE.min && !out.crash) out.crash = '하이트 프리세터를 바닥까지 눌러 버렸습니다 (프리세터 고장)!';
      }
    }
    if (out.sep === Infinity) out.sep = 1e9;
    return out;
  }
  dial() { const p = this.probe(); return p.plunger == null ? null : p.plunger - PRE.h; }   // 눈금 (µm), 안 닿으면 null
  led() { return this.tool === 6 && this.probe().soft != null; }
  touching() { const p = this.probe(); return p.plunger != null || p.soft != null; }
  /** axis 의 dir 방향으로 움직일 때 처음 닿기까지 거리 (µm). 없으면 null */
  gap(axis, dir) {
    const i = axIdx(axis), P = this.pos();
    let d = 0;
    for (let n = 0; n < 3000; n++) {
      const Q = P.slice(); Q[i] += dir * d;
      const p = this.probe(Q[0], Q[1], Q[2]);
      if (p.sep <= 0.5) return d;
      d += Math.max(1, Math.floor(p.sep));
      if (d > 600000) return null;
    }
    return null;
  }
  /** 프리세터 눈금 0 까지 남은 거리 (µm, − 방향). 프리세터 위가 아니면 null */
  toDial0() {
    const v = this.dial();
    if (v != null) return v;
    const g = this.gap('Z', -1);
    if (g == null) return null;
    const P = this.pos(); const p = this.probe(P[0], P[1], P[2] - g);
    return p.plunger != null ? g + (p.plunger - PRE.h) : null;
  }

  softkeys() {
    const N = [null, ''];
    if (this.screen === 'POS') {
      const L = [['soft:ABS', '절대'], ['soft:REL', '상대'], ['soft:ALL', '종합'], ['info:HNDL', '핸들'], ['info:OPRT', '(조작)']];
      const Rr = this.pend ? [['soft:EXEC', '실행'], ['soft:CANCEL', '취소'], N, N, N] : [['soft:ORIGIN', '오리진'], ['info:PRESET', '프리셋'], N, N, N];
      return L.concat(Rr);
    }
    if (this.screen === 'OFS') {
      return [['soft:OFS', '옵셋'], ['info:SETTING', '셋팅'], ['soft:WORK', '좌표계'], N, ['info:OPRT', '(조작)'],
        ['soft:NOSRH', '번호 검색'], this.ofsTab === 'WORK' ? ['soft:MEAS', '측정'] : ['soft:CINP', 'C 입력'], ['soft:PINP', '+입력'], ['soft:INP', '입력'], N];
    }
    const P = this.prog;
    if (P.fin) return [['soft:FGET', 'F GET'], ['info:OSET', 'O 설정'], N, ['soft:STOP', '중지'], ['soft:EXEC', '실행'], N, N, N, N, N];
    if (P.devSel) return [['soft:CNCM', 'CNC 메모리'], ['soft:CARD', '메모리카드'], ['info:USB', 'USB 메모리'], N, N, N, N, N, N, N];
    if (P.ops) return [['soft:DEV', '장치 변경'], P.dev === 'CARD' ? ['soft:FIN', '파일 입력'] : N, P.dev === 'CARD' ? ['info:FOUT', '파일 출력'] : N, N, N, N, N, N, N, N];
    return [['soft:PRG', '프로그램'], ['soft:DIR', '일람'], N, N, ['soft:OPRT', '(조작)'], N, N, N, N, N];
  }

  // ---------- 메시지·사건
  say(kind, text) { this.msgs.push({ kind, text }); }
  crash(text) {
    this.alarm = { text }; this.sp = { dir: 0, s: 0 };
    this.ev.push({ type: 'crash', text });
    this.say('alarm', text + ' — RESET 을 누르고, [이 단계 처음부터]로 되돌리세요.');
  }
  blocked() {
    if (this.estop) { this.say('warn', '비상 정지 중입니다. 비상 정지 버튼을 다시 눌러 풀고 RESET 을 누르세요.'); return true; }
    if (this.alarm) { this.say('warn', '알람 상태입니다. MDI 키의 RESET 을 누르세요.'); return true; }
    return false;
  }

  /** 모든 조작: 'mode:MDI', 'key:Z', 'soft:REL', 'hnd:axis:Z', 'hnd:mult:10', 'hnd:turn'(클릭 수), 'jog:Z:-'(µm), 'jogrt', 'ovr:25', 'sp:CW', 'cycle', 'estop', 'preset' */
  act(id, arg) {
    this.msgs = [];
    const [k, a, b] = id.split(':');
    if (k === 'estop') return this.toggleEstop();
    if (k === 'key') return this.key(a);
    if (k === 'soft') return this.soft(a);
    if (k === 'hnd') {
      if (a === 'axis') { this.hnd.axis = b; this.ev.push({ type: 'hnd', axis: b }); return; }
      if (a === 'mult') { this.hnd.mult = +b; this.ev.push({ type: 'hnd', mult: +b }); return; }
      if (a === 'turn') return this.turn(arg | 0);
    }
    if (k === 'mode') {
      this.mode = a; this.ev.push({ type: 'mode', mode: a });
      if (a === 'REF') this.say('info', '원점 복귀(REF)는 전원을 켠 뒤 한 번 합니다. 이 연습에서는 이미 끝난 상태예요.');
      if (a === 'MEM') this.say('info', '자동 운전(AUTO)은 프로그램을 불러온 뒤 가공할 때 씁니다.');
      return;
    }
    if (k === 'jogrt') { this.jrap = !this.jrap; this.ev.push({ type: 'jrap', on: this.jrap }); return; }
    if (k === 'ovr') { this.ovr = +a; return; }
    if (this.blocked()) return;
    if (k === 'jog') return this.jog(a, b === '-' ? -1 : 1, arg);
    if (k === 'sp') return this.spindleBtn(a);
    if (k === 'cycle') return this.cycleStart();
    if (k === 'preset') return this.togglePreset();
  }

  toggleEstop() {
    this.estop = !this.estop;
    if (this.estop) {
      this.alarm = { text: '비상 정지' }; this.sp = { dir: 0, s: 0 };
      this.ev.push({ type: 'estop' });
      this.say('alarm', '비상 정지! 모든 동작이 멈췄습니다. 다시 누르면 풀리고, RESET 으로 알람을 지웁니다.');
    } else this.say('info', '비상 정지를 풀었습니다. RESET 을 누르세요.');
  }

  // ---------- MDI 키
  key(a) {
    if (a === 'RESET') {
      if (this.estop) return this.say('warn', '비상 정지 버튼을 먼저 풀어 주세요.');
      const had = !!this.alarm;
      this.alarm = null; this.mdi = []; this.pend = null; this.prog.fin = 0;
      this.ev.push({ type: 'reset' });
      return this.say('info', had ? '알람을 지웠습니다.' : 'RESET');
    }
    if (a === 'POS' || a === 'PROG' || a === 'OFS') {
      this.screen = a; this.pend = null;
      if (a === 'PROG') Object.assign(this.prog, { view: 'PRG', ops: false, devSel: false, fin: 0 });
      this.ev.push({ type: 'screen', screen: a }); return;
    }
    if (a === 'CAN') { this.buf = this.buf.slice(0, -1); return; }
    if (a === 'UP' || a === 'DOWN' || a === 'LEFT' || a === 'RIGHT') return this.cursor(a);
    if (a === 'INPUT') return this.input(false);
    if (a === 'INSERT') return this.input(true);
    const ch = a === 'EOB' ? ';' : a;
    if (ch.length === 1 && this.buf.length < 24) this.buf += ch;
  }
  cursor(a) {
    const d = a === 'UP' || a === 'LEFT' ? -1 : 1;
    if (this.screen === 'OFS' && this.ofsTab === 'WORK') {
      const n = WK_ROWS.length * 3;
      this.wkCur = Math.min(n - 1, Math.max(0, this.wkCur + (a === 'LEFT' || a === 'RIGHT' ? 3 * d : d)));
      this.ev.push({ type: 'wkCur', cur: this.wkCur }); return;
    }
    if (this.screen === 'OFS') {
      if (a === 'UP' || a === 'DOWN') this.ofsCur = Math.min(8, Math.max(1, this.ofsCur + d));
      else this.ofsCol = Math.min(3, Math.max(0, this.ofsCol + d));
      return;
    }
    if (this.screen === 'PROG' && this.prog.view === 'DIR' && (a === 'UP' || a === 'DOWN')) {
      const n = this.prog.dev === 'CARD' ? CARD_FILES.length : this.progs.length;
      this.prog.cur = Math.min(n - 1, Math.max(0, this.prog.cur + d));
    }
  }
  num(s) { const v = parseFloat(s); return Number.isFinite(v) ? Math.round(v * 1000) : null; }

  input(ins) {
    const b = this.buf;
    if (this.screen === 'PROG') {
      if (this.mode !== 'MDI') return this.say('warn', this.mode === 'EDIT' ? '이 연습에서는 프로그램을 메모리 카드에서 불러옵니다 (일람 → (조작) → 장치 변경).' : 'MDI 모드에서 지령을 쓰고 INSERT 로 넣습니다. 먼저 [MDI] 모드를 누르세요.');
      if (!b) return this.say('warn', '넣을 내용이 없습니다. 키로 먼저 쓰세요 (예: T5 M6;).');
      const words = b.replace(/;/g, '').match(/[A-Z][-+]?[\d.]*/g) || [];
      const block = words.join(' ') + ';';
      this.mdi.push(block); this.buf = '';
      this.ev.push({ type: 'mdiInput', text: block, ins });
      return;
    }
    if (this.screen === 'OFS') {
      const m = b.match(/^([XYZ])?(-?\d*\.?\d*)$/), v = m && this.num(m[2]);
      if (v == null) return this.say('warn', '값을 쓰고 누르세요 (예: 15.168).');
      if (this.ofsTab === 'WORK') {
        const row = Math.floor(this.wkCur / 3), ax = m[1] ? axIdx(m[1]) : this.wkCur % 3;
        this.wk[row][ax] = v; this.buf = '';
        this.ev.push({ type: 'wkInput', row, axis: AX[ax], value: v });
        return this.say('info', `${WK_ROWS[row]} ${AX[ax]} 에 ${fmt3(v)} 를 그대로 넣었습니다. (보통은 [측정] 으로 넣어요)`);
      }
      this.H[this.ofsCur][this.ofsCol] = v; this.buf = '';
      this.ev.push({ type: 'ofsInput', row: this.ofsCur, col: this.ofsCol, value: v });
      return;
    }
    this.say('warn', '이 화면에서는 INPUT 을 쓰지 않습니다.');
  }

  soft(a) {
    if (this.screen === 'POS') return this.softPos(a);
    if (this.screen === 'OFS') return this.softOfs(a);
    return this.softProg(a);
  }
  softPos(a) {
    if (a === 'ABS' || a === 'REL' || a === 'ALL') { this.posTab = a; this.pend = null; this.ev.push({ type: 'posTab', tab: a }); return; }
    if (a === 'ORIGIN') {
      if (this.posTab === 'ABS') return this.say('warn', '오리진은 [상대] 좌표 화면에서 합니다.');
      const ax = { X: 'X', Y: 'Y', Z: 'Z', U: 'X', V: 'Y', W: 'Z' }[this.buf];
      if (!ax) return this.say('warn', '먼저 축 키(X·Y·Z)를 누른 뒤 [오리진] 을 누르세요.');
      this.pend = { axis: ax }; this.buf = '';
      return this.say('info', `상대 ${ax} 를 0 으로 하려면 [실행] 을 누르세요.`);
    }
    if (a === 'CANCEL') { this.pend = null; return; }
    if (a === 'EXEC') {
      if (!this.pend) return;
      const ax = this.pend.axis, i = axIdx(ax), before = this.relOf(i);
      this.rel[ax.toLowerCase()] = this.pos()[i];
      this.pend = null;
      const p = this.probe();
      this.ev.push({ type: 'origin', axis: ax, before, tool: this.tool, pos: this.pos(), dial: p.plunger == null ? null : p.plunger - PRE.h, part: p.part, led: this.tool === 6 && p.soft != null, what: p.softWhat && p.softWhat.k, tip: this.tip() });
      return this.say('info', `상대 좌표 ${ax} 를 0 으로 맞췄습니다.`);
    }
  }
  softOfs(a) {
    if (a === 'OFS' || a === 'WORK') { this.ofsTab = a; this.ev.push({ type: 'ofsTab', tab: a }); return; }
    if (a === 'NOSRH') {
      const n = parseInt(this.buf, 10);
      if (!/^\d+$/.test(this.buf)) return this.say('warn', '찾을 번호를 숫자로 쓰고 [번호 검색] 을 누르세요 (예: 4).');
      if (this.ofsTab === 'WORK') { if (n > 3) return this.say('warn', '좌표계 번호는 0~3 (EXT·G54·G55·G56) 입니다.'); this.wkCur = n * 3 + this.wkCur % 3; }
      else { if (n < 1 || n > 8) return this.say('warn', '공구 보정 번호는 1~8 입니다.'); this.ofsCur = n; }
      this.buf = ''; return;
    }
    if (a === 'MEAS') {
      if (this.ofsTab !== 'WORK') return;
      const m = this.buf.match(/^([XYZUVW])?(-?\d*\.?\d*)$/), v = m && this.num(m[2]);
      if (v == null) return this.say('warn', '축과 값을 함께 쓰고 [측정] 을 누르세요 (예: Z100.).');
      const row = Math.floor(this.wkCur / 3), i = m[1] ? axIdx(m[1]) : this.wkCur % 3;
      const mach = this.pos()[i];
      this.wk[row][i] = mach - v - (row ? this.wk[0][i] : 0);
      this.buf = '';
      const p = this.probe();
      this.ev.push({ type: 'measure', row, axis: AX[i], value: v, mach, cur: this.wkCur, dial: p.plunger == null ? null : p.plunger - PRE.h, led: this.tool === 6 && p.soft != null, rel: this.relOf(i), tool: this.tool });
      return this.say('info', `${WK_ROWS[row]} ${AX[i]} = 기계 좌표 ${fmt3(mach)} − (${fmt3(v)}) = ${fmt3(this.wk[row][i])}`);
    }
    if (a === 'CINP') {
      if (this.ofsTab === 'WORK') return;
      const ax = { X: 'X', Y: 'Y', Z: 'Z', W: 'Z' }[this.buf];
      if (!ax) return this.say('warn', '먼저 축 키 Z 를 누른 뒤 [C 입력] 을 누르세요.');
      if (ax !== 'Z') { this.buf = ''; return this.say('warn', '공구 길이 보정은 Z 축 값입니다. Z 를 누르고 [C 입력].'); }
      const v = this.relOf(2), p = this.probe();
      this.H[this.ofsCur][this.ofsCol] = v; this.buf = '';
      this.ev.push({ type: 'cinput', row: this.ofsCur, col: this.ofsCol, value: v, tool: this.tool, dial: p.plunger == null ? null : p.plunger - PRE.h, part: p.part });
      return this.say('info', `공구 보정 ${p3(this.ofsCur)} ${['형상(H)', '마모(H)', '형상(D)', '마모(D)'][this.ofsCol]} 에 상대 Z ${fmt3(v)} 를 넣었습니다.`);
    }
    if (a === 'INP') return this.input(false);
    if (a === 'PINP') {
      const m = this.buf.match(/^([XYZ])?(-?\d*\.?\d*)$/), v = m && this.num(m[2]);
      if (v == null) return this.say('warn', '더할 값을 쓰고 [+입력] 을 누르세요 (예: 0.02).');
      if (this.ofsTab === 'WORK') { const row = Math.floor(this.wkCur / 3), i = m[1] ? axIdx(m[1]) : this.wkCur % 3; this.wk[row][i] += v; }
      else this.H[this.ofsCur][this.ofsCol] += v;
      this.buf = ''; this.ev.push({ type: 'pinput' });
    }
  }
  softProg(a) {
    const P = this.prog;
    if (a === 'BACK') {
      if (P.fin) P.fin = 0; else if (P.devSel) P.devSel = false; else if (P.ops) P.ops = false;
      return;
    }
    if (a === 'PRG') { Object.assign(P, { view: 'PRG', ops: false, devSel: false, fin: 0 }); return; }
    if (a === 'DIR') { Object.assign(P, { view: 'DIR', ops: false, devSel: false, fin: 0, cur: 0 }); this.ev.push({ type: 'dir' }); return; }
    if (a === 'OPRT') { P.ops = true; return; }
    if (a === 'DEV') { if (P.view !== 'DIR') { P.view = 'DIR'; } P.devSel = true; return; }
    if (a === 'CNCM' || a === 'CARD') {
      P.dev = a === 'CARD' ? 'CARD' : 'CNC'; P.devSel = false; P.cur = 0; P.view = 'DIR';
      this.ev.push({ type: 'dev', dev: P.dev });
      if (P.dev === 'CARD') this.say('info', '메모리 카드의 파일 목록입니다. 커서(↑↓)로 불러올 파일을 고르세요.');
      return;
    }
    if (a === 'FIN') { P.fin = 1; P.fget = null; return; }
    if (a === 'FGET') { const f = CARD_FILES[P.cur]; P.fget = f.name; P.fin = 2; this.ev.push({ type: 'fget', file: f.name }); return; }
    if (a === 'STOP') { P.fin = 0; return; }
    if (a === 'EXEC') {
      if (P.fin !== 2) return this.say('warn', '먼저 [F GET] 으로 커서가 가리키는 파일 이름을 가져오세요.');
      if (this.mode !== 'EDIT') return this.say('warn', '프로그램 불러오기는 편집(EDIT) 모드에서만 됩니다. [EDIT] 모드를 누르세요.');
      const f = CARD_FILES.find((x) => x.name === P.fget);
      if (!this.progs.includes(f.o)) this.progs.push(f.o);
      this.progs.sort(); this.cur = f.o; this.loaded = f.o;
      P.fin = 0; P.ops = false;
      this.ev.push({ type: 'load', file: f.name, o: f.o });
      return this.say('info', `${f.name} (${f.note}) 를 CNC 메모리로 불러왔습니다 → ${f.o}`);
    }
  }

  // ---------- 주축·운전·공구 교환
  spindleBtn(a) {
    if (a === 'STOP') { if (this.sp.dir) this.ev.push({ type: 'spindle', dir: 0 }); this.sp = { dir: 0, s: 0 }; return; }
    if (this.mode !== 'HND' && this.mode !== 'JOG') return this.say('warn', '주축 버튼은 수동 모드(핸들·조그)에서 씁니다. MDI 에서는 M03 으로 돌립니다.');
    if (this.tool === 6) return this.say('warn', '터치 센서는 절대 회전시키면 안 됩니다!');
    if (!this.sCmd) return this.say('warn', '회전수(S)가 정해지지 않았습니다. 이 연습(공구 세팅)에서는 주축을 돌리지 않아요.');
    const dir = a === 'CW' ? 1 : -1;
    this.sp = { dir, s: this.sCmd };
    this.ev.push({ type: 'spindle', dir, s: this.sCmd });
    this.say('warn', '공구 세팅(프리세터·터치 센서)할 때는 주축을 돌리지 않습니다. [STOP] 을 누르세요.');
  }
  cycleStart() {
    if (this.mode === 'MEM') return this.say('warn', '자동 운전할 프로그램을 아직 불러오지 않았어요. 이 단계는 MDI 모드에서 합니다.');
    if (this.mode !== 'MDI') return this.say('warn', '사이클 스타트는 MDI(또는 자동) 모드에서 프로그램을 실행합니다. 먼저 [MDI] 모드.');
    const txt = this.mdi.join('');
    if (!txt) return this.say('warn', 'MDI 프로그램이 비어 있습니다. 쓰고 INSERT 로 넣은 뒤 누르세요 (예: T5 M6;).');
    const words = txt.replace(/[;\s]/g, '').match(/[A-Z][-+]?[\d.]*/g) || [];
    const other = [];
    let t = null, m6 = false;
    const ms = [];
    for (const w of words) {
      const L = w[0], v = parseFloat(w.slice(1));
      if (L === 'T') t = v; else if (L === 'S') this.sCmd = Math.round(v); else if (L === 'M') { if (v === 6) m6 = true; else ms.push(v); } else if (L !== 'O' && L !== 'N') other.push(w);
    }
    this.mdi = [];
    if (t != null) {
      if (!TOOL_INFO[t]) { this.say('warn', `T${t} — 매거진 ${t}번 포트는 비어 있습니다 (공구 1~6).`); return; }
      this.nextT = t;
    }
    if (m6) {
      if (this.nextT == null) { this.say('warn', 'T 번호가 없습니다. "T5 M6;" 처럼 공구 번호와 함께 쓰세요.'); return; }
      this.toolChange(this.nextT);
    } else if (t != null) this.say('info', `T${p2(t)} 를 준비했습니다. 공구를 바꾸려면 M6 이 함께 있어야 합니다 (T${t} M6;).`);
    for (const v of ms) {
      if (v === 3 || v === 4) {
        if (this.tool === 6) { this.say('warn', '터치 센서는 회전시키면 안 됩니다!'); continue; }
        if (!this.sCmd) { this.say('warn', '회전수 S 가 없습니다.'); continue; }
        this.sp = { dir: v === 3 ? 1 : -1, s: this.sCmd }; this.ev.push({ type: 'spindle', dir: this.sp.dir });
        this.say('warn', '공구 세팅할 때는 주축을 돌리지 않습니다.');
      } else if (v === 5) { this.sp = { dir: 0, s: 0 }; this.ev.push({ type: 'spindle', dir: 0 }); }
    }
    if (other.length) this.say('info', `${other.join(' ')} — 이 연습에서는 T·M6 (공구 교환) 지령만 실행합니다.`);
    this.ev.push({ type: 'cycle', text: txt });
  }
  toolChange(t) {
    const before = this.mz;
    this.sp = { dir: 0, s: 0 };
    this.mz = 0;                        // 공구 교환 위치(기계 Z0)로 올라간 뒤 교환
    const from = this.tool;
    this.tool = t;
    const p = this.probe();
    if (p.crash) { this.tool = from; this.mz = before; return this.crash('공구 교환 중 ' + p.crash); }
    this.ev.push({ type: 'tool', t, from });
    this.say('info', `공구 교환: T${p2(t)} ${TOOL_INFO[t].name} (주축이 맨 위 Z0 까지 올라갔다가 바꿈)`);
  }
  togglePreset() {
    if (this.preset) {
      const p = this.probe(), tp = this.tip();
      const over = tp && Math.hypot(tp.x - PRE.cx, tp.y - PRE.cy) < PRE.rb + TOOL_INFO[this.tool].R * 1000 + 5000;
      if (p.plunger != null || (over && tp.z < PRE.free + 15000)) return this.say('warn', '공구가 프리세터 바로 위에 있어요. 먼저 Z(+) 로 충분히(20 mm 이상) 올린 뒤 치우세요.');
      this.preset = false; this.ev.push({ type: 'preset', on: false });
      return this.say('info', '하이트 프리세터를 치웠습니다.');
    }
    this.preset = true;
    const p = this.probe();
    if (p.crash || p.plunger != null) { this.preset = false; return this.say('warn', '공구가 공작물 가까이 있어 프리세터를 놓을 자리가 없어요. Z(+) 로 공구를 올린 뒤 올려놓으세요.'); }
    this.ev.push({ type: 'preset', on: true });
    this.say('info', '하이트 프리세터 눈금을 "0" 에 맞추고(0점 조정) 공작물 윗면 가운데에 올려놓았습니다. 높이 100.000 mm.');
  }

  // ---------- 이동 (핸들·조그 공통): 닿기 전까지는 크게, 닿아 있으면 10 µm 씩
  moveAxis(axis, total, how) {
    if (!total) return;
    const i = axIdx(axis), dir = Math.sign(total);
    let moved = 0;
    const p0 = this.probe();
    let was = p0.plunger != null || p0.soft != null, pl = p0.plunger, soft0 = p0.soft, warnOver = false;
    while (moved !== total) {
      const P = this.pos(), pr = moved ? this.probe() : p0;
      const step = pr.sep >= 1 ? Math.max(1, Math.floor(pr.sep)) : SUB;
      const inc = dir * Math.min(step, Math.abs(total - moved));
      const Q = P.slice(); Q[i] += inc;
      const lim = LIM[axis.toLowerCase()];
      if (Q[i] < lim[0] || Q[i] > lim[1]) { this.say('warn', `${axis} 축 이동 한계입니다 (기계 ${axis} ${fmt3(Q[i] < lim[0] ? lim[0] : lim[1])}).`); break; }
      const q = this.probe(Q[0], Q[1], Q[2]);
      if (q.crash) { this.crash(q.crash); break; }
      if (axis !== 'Z' && q.plunger != null && (pl == null ? PRE.free : pl) - q.plunger > 50) { this.crash('공구가 하이트 프리세터 옆을 들이받았습니다!'); break; }
      const now = q.plunger != null || q.soft != null;
      if (now && this.sp.dir) { this.crash('주축이 도는 중에 공구가 ' + (q.plunger != null ? '하이트 프리세터' : '공작물') + '에 닿았습니다!'); break; }
      if (now && !was) {
        const what = q.plunger != null ? 'pre' : q.softWhat.k;
        this.ev.push({ type: 'touch', axis, dir, how, mult: how === 'hnd' ? this.hnd.mult : 0, tool: this.tool, what, pos: Q, tip: this.tipOf(this.tool, Q[0], Q[1], Q[2]) });
        if (how === 'jog') this.say('warn', what === 'pre' ? '조그로 프리세터에 닿았어요! 닿기 전에 멈추고 핸들(×100 → ×10 → ×1)로 내리세요.' : '조그로 닿았어요! 가까워지면 핸들 ×10 → ×1 로 천천히 다가가세요.');
        else if (this.tool === 6 && this.hnd.mult >= 100) this.say('warn', '×100 으로 닿았어요. 센서는 LED 가 켜지는 순간에 멈춰야 하므로, 닿기 직전에는 ×10 → ×1 로 줄이세요.');
      }
      if (q.soft != null && soft0 != null && q.soft > soft0 + 50 && q.soft > 50) warnOver = true;
      if (q.soft != null && soft0 == null) soft0 = q.soft;
      was = now; pl = q.plunger;
      this.mx = Q[0]; this.my = Q[1]; this.mz = Q[2]; moved += inc;
    }
    if (warnOver) this.say('warn', 'LED 가 켜진 뒤에도 계속 밀고 있어요. 센서가 휘어 값이 틀어집니다 — LED 가 켜지는 순간에 멈추세요.');
    this.ev.push({ type: 'move', axis, how });
  }
  turn(clicks) {
    if (!clicks || this.blocked()) return;
    if (this.mode !== 'HND') return this.say('warn', '핸들은 HANDLE(핸들) 모드에서만 움직입니다.');
    if (this.hnd.axis === '4') return this.say('warn', '4 축은 이 기계에 없어요. 핸들 축을 X·Y·Z 중에서 고르세요.');
    this.moveAxis(this.hnd.axis, clicks * this.hnd.mult, 'hnd');
  }
  jog(axis, dir, um) {
    if (this.mode !== 'JOG') return this.say('warn', '조그 이송 버튼은 JOG(조그) 모드에서 씁니다. 먼저 [JOG] 모드를 누르세요.');
    if (axis === '4') return this.say('warn', '4 축은 이 기계에 없어요.');
    this.moveAxis(axis, dir * Math.max(1, Math.round(um || 0)), 'jog');
  }
}
