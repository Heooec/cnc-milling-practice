// 가공 작업: NC 해석 결과(이동 목록)를 시간에 따라 진행하며 소재를 깎고, 충돌·잘못된 절삭을 알람으로 멈춘다
import { interpret, TOOLS, movePoint, HOME } from '../nc/interp.js';
import { Stock } from './stock.js';

const PLUNGE_FULL = 0.7;    // 엔드밀이 단면의 70% 이상을 아래로 깎으면 "수직 진입" 안내

export class Job {
  constructor(d, text) {
    this.d = d;
    this.text = text;
    this.res = interpret(text);
    this.moves = this.res.moves;
    this.stock = new Stock(d.W, d.H, d.t);
    this.extra = [];            // 실행 중 생긴 메시지 (충돌 등)
    this.alarm = this.res.alarm ? { ...this.res.alarm } : null;
    this.alarmAt = this.alarm ? this.moves.length : Infinity;   // 해석 알람: 이동은 그 전까지만 있음
    this.mi = 0; this.mu = 0; this.time = 0;
    this.done = false;
    this.stopped = false;       // 실행 중 알람으로 멈춤
    this.noted = new Set();
  }
  get total() { return this.res.total; }
  messages() { return [...this.res.messages, ...this.extra]; }

  note(level, line, text, key) {
    if (key && this.noted.has(key)) return;
    if (key) this.noted.add(key);
    this.extra.push({ level, line, text });
  }

  // 이동 m 의 u0~u1 을 깎고 검사. 알람이면 true
  cut(m, u0, u1) {
    if (m.k === 'WAIT') return false;
    const r = this.stock.cutMove(m, u0, u1);
    const tool = TOOLS[m.tool];
    if (r.vol > 0.002) {
      const tn = tool ? tool.name : '공구';
      if (m.k === 'G00') return this.stop(m, `급속 이동(G00) 중 ${tn}이(가) 소재와 부딪혔습니다. 깎는 이동은 G01 로, Z 높이와 공구 길이 보정(G43 H)을 확인하세요.`);
      if (!m.sp) return this.stop(m, '주축이 멈춘 상태(M05 또는 M03 없음)로 소재를 깎았습니다.');
      if (tool && tool.kind !== 'flat' && r.lateral > 0.05) return this.stop(m, `${tn}로 옆으로 움직이며 깎았습니다 — 드릴은 Z 방향으로만 깎을 수 있습니다 (공구 파손).`);
      if (tool && tool.kind === 'flat' && r.plunge > 0) {
        const dz = Math.abs(m.b[2] - m.a[2]) * (u1 - u0);
        if (dz > 0.2 && r.plunge / dz > Math.PI * 25 * PLUNGE_FULL && m.f > 80)
          this.note('info', m.line, `엔드밀로 소재에 수직으로 들어갈 때(F${m.f})는 이송을 느리게(F50 정도) 하세요. 소재 밖이나 드릴 구멍에서 내려가면 더 좋습니다.`, 'plunge' + m.line);
      }
    }
    if (tool && r.deep < -(this.d.t + 5)) return this.stop(m, `공구 끝이 Z${r.deep.toFixed(1)} 까지 내려가 바이스·테이블과 부딪힙니다.`);
    if (tool && tool.kind === 'flat' && r.vol > 0 && r.deep < -tool.flute) this.note('warn', m.line, `엔드밀 날 길이(${tool.flute}mm)보다 깊게 깎고 있습니다.`, 'flute');
    return false;
  }
  stop(m, text) {
    this.alarm = { line: m.line, text };
    this.extra.push({ level: 'error', line: m.line, text });
    this.stopped = true; this.done = true;
    return true;
  }

  // dt 초 진행. 반환: null(계속) | 'block'(단일 블록 끝) | 'stop'(M00/M01) | 'alarm' | 'done'
  run(dt, { singleBlock = false } = {}) {
    let left = dt;
    while (!this.done && left > 0) {
      if (this.mi >= this.moves.length) break;
      const m = this.moves[this.mi];
      const dur = Math.max(1e-9, m.t1 - m.t0);
      const remain = (1 - this.mu) * dur;
      if (remain <= left) {
        if (this.cut(m, this.mu, 1)) return 'alarm';
        left -= remain; this.time = m.t1;
        this.mi++; this.mu = 0;
        if (m.k === 'WAIT' && m.what === 'stop') return this.mi >= this.moves.length ? this.end() : 'stop';
        const nx = this.moves[this.mi];
        if (singleBlock && (!nx || nx.line !== m.line)) return nx ? 'block' : this.end();
      } else {
        const u = this.mu + left / dur;
        if (this.cut(m, this.mu, u)) return 'alarm';
        this.mu = u; this.time += left; left = 0;
      }
    }
    if (this.stopped) return 'alarm';
    if (this.mi >= this.moves.length) return this.end();
    return null;
  }
  end() { this.done = true; return this.alarm ? 'alarm' : 'done'; }
  // 끝까지 (M00 은 건너뜀)
  finish() {
    let ev = null;
    do { ev = this.run(1e9); } while (ev === 'stop' || ev === 'block');
    return ev || (this.alarm ? 'alarm' : 'done');
  }
  runToEnd() { return this.finish(); }

  // 현재 상태 (DRO)
  state() {
    const m = this.moves[Math.min(this.mi, this.moves.length - 1)];
    if (!m) return { x: HOME.x, y: HOME.y, z: HOME.mz, tool: 0, rpm: 0, sp: 0, f: 0, cool: false, line: null, time: 0, kind: '' };
    const p = this.mi >= this.moves.length ? m.b : movePoint(m, this.mu);
    return { x: p[0], y: p[1], z: p[2], tool: m.tool, rpm: m.rpm, sp: this.done ? 0 : m.sp, f: m.f ?? 0, cool: this.done ? false : m.cool, line: m.line, time: this.time, kind: m.k, comp: !!m.comp };
  }
}
