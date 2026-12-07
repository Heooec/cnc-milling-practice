// 조작 연습 흐름: 단계 목표 추적, 즉시 실행 대본(시작 상태 만들기·자동 검증)
import { Machine } from './model.js';
import { STEPS, keyId } from './steps.js';

/** 한 단계의 목표를 차례로 확인한다 (한 번 체크된 목표는 그대로). */
export class Tracker {
  constructor(step, m) {
    this.step = step; this.m = m;
    this.S = Machine.from(m.snap());
    this.cur = 0; this.bad = null;
    this.update();
  }
  get done() { return this.cur >= this.step.goals.length; }
  /** 반환: 이번에 새로 체크된 목표 수 */
  update() {
    const g = this.step.goals, m = this.m, E = m.ev, before = this.cur;
    while (this.cur < g.length && g[this.cur].ok(m, E, this.S)) this.cur++;
    this.bad = null;
    for (let i = this.cur; i < g.length && !this.bad; i++) if (g[i].bad) this.bad = g[i].bad(m, E, this.S) || null;
    return this.cur - before;
  }
  hints() { return this.done ? [] : (this.step.goals[this.cur].hint ? this.step.goals[this.cur].hint(this.m) : []); }
}

/** 기다림 없이 바로 실행하는 대본 운전자 (after: 조작마다 불림) */
export function instantDriver(m, after) {
  const d = {
    m,
    async say() { /* */ },
    async press(id) { m.act(id); if (after) after(id); },
    async type(s) { for (const ch of s) await d.press(keyId(ch)); },
    async jog(axis, mult, clicks) {
      if (m.mode !== 'HND') await d.press('mode:HND');
      if (m.hnd.axis !== axis) await d.press('hnd:axis:' + axis);
      if (m.hnd.mult !== mult) await d.press('hnd:mult:' + mult);
      m.act('hnd:turn', clicks); if (after) after('hnd:turn');
    },
    // 조그 버튼을 누르고 있기 (rapid: RAPID 함께)
    async hold(axis, dir, um, rapid = false) {
      if (m.mode !== 'JOG') await d.press('mode:JOG');
      if (m.jrap !== rapid) await d.press('jogrt');
      const id = `jog:${axis}:${dir > 0 ? '+' : '-'}`;
      m.act(id, um); if (after) after(id);
    },
  };
  return d;
}

// 단계 시작 상태: 앞 단계들의 대본을 차례로 실행한 결과 (한 번만 계산)
const cache = [];
export async function startSnap(idx) {
  if (!cache.length) cache.push(new Machine().snap());
  while (cache.length <= idx) {
    const m = Machine.from(cache[cache.length - 1]);
    await STEPS[cache.length - 1].demo(instantDriver(m));
    cache.push(m.snap());
  }
  return cache[idx];
}
