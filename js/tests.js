// 모범 프로그램 자동 검증: 30 도면의 모범 NC 를 끝까지 돌려 채점 → 모두 통과 + 경고 없음이어야 함
import { DRAWINGS } from './data/drawings.js';
import { Job } from './sim/runner.js';
import { gradeJob } from './grade.js';
import { DRILLS } from './data/drills.js';
import { Machine, EXPECT } from './ops/model.js';
import { STEPS, stepById, demoKit } from './ops/steps.js';
import { Tracker, instantDriver, startSnap } from './ops/flow.js';

const tbody = document.querySelector('#tbl tbody');
const sum = document.querySelector('#sum');
const results = [];
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

export function check(d, text) {
  const job = new Job(d, text);
  job.runToEnd();
  const g = gradeJob(d, job);
  return { job, g };
}

async function main() {
  const only = new URLSearchParams(location.search).get('d');
  const list = only ? DRAWINGS.filter((d) => only.split(',').includes(String(d.no))) : DRAWINGS;
  const t0 = performance.now();
  for (const d of list) {
    let row;
    try {
      const { job, g } = check(d, d.program);
      const msgs = job.messages().filter((m) => m.level !== 'info');
      const fails = g.items.filter((i) => !i.ok).map((i) => `✗ ${i.group} ${i.label}: 목표 ${i.target} / 측정 ${i.measured}`);
      const shape = g.shapeErrors.slice(0, 8).map((e) => `✗ ${e.where} ${e.kind} X${e.x.toFixed(1)} Y${e.y.toFixed(1)} 넓이 ${e.area.toFixed(2)}mm² 최대 ${e.err.toFixed(3)}`);
      const ms = msgs.map((m) => `[${m.level}] ${m.line + 1}행: ${m.text}`);
      row = { no: d.no, pass: g.pass && !msgs.length, score: g.score, time: mmss(job.total), cov: (g.coverage * 100).toFixed(2) + '%', detail: [...fails, ...shape, ...ms].join('\n'), warn: msgs.length };
    } catch (err) {
      row = { no: d.no, pass: false, score: 0, time: '-', cov: '-', detail: 'EXCEPTION ' + (err && err.stack || err), warn: 0 };
    }
    results.push(row);
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${row.no}</td><td class="${row.pass ? 'ok' : 'ng'}">${row.pass ? '통과' : '실패'}</td><td>${row.score}</td><td>${row.time}</td><td>${row.cov}</td><td><pre></pre></td>`;
    tr.querySelector('pre').textContent = row.detail;
    tbody.appendChild(tr);
    await new Promise((r) => setTimeout(r, 0));
  }
  // 친해지기 정답 + 빈칸 틀
  if (!only) for (const d of DRILLS) {
    let row;
    try {
      const { job, g } = check(d, d.answer);
      const msgs = job.messages().filter((m) => m.level !== 'info');
      const fails = g.items.filter((i) => !i.ok).map((i) => `✗ ${i.group} ${i.label}: 목표 ${i.target} / 측정 ${i.measured}`);
      const shape = g.shapeErrors.slice(0, 8).map((e) => `✗ ${e.where} ${e.kind} X${e.x.toFixed(1)} Y${e.y.toFixed(1)} 넓이 ${e.area.toFixed(2)}mm² 최대 ${e.err.toFixed(3)}`);
      const ms = job.messages().map((m) => `[${m.level}] ${m.line + 1}행: ${m.text}`);
      const nBlank = (d.template.match(/□/g) || []).length;
      const tpl = check(d, d.template);
      const tplOk = nBlank === d.blanks.length && !!tpl.job.alarm && !tpl.g.pass;
      row = { no: `친해지기 ${d.id}`, pass: g.pass && !msgs.length && tplOk, score: g.score, time: mmss(job.total), cov: (g.coverage * 100).toFixed(2) + '%',
        detail: [...fails, ...shape, ...ms, tplOk ? '' : '빈칸 틀 이상'].filter(Boolean).join('\n'), warn: msgs.length };
    } catch (err) {
      row = { no: `친해지기 ${d.id}`, pass: false, score: 0, time: '-', cov: '-', detail: 'EXCEPTION ' + (err && err.stack || err), warn: 0 };
    }
    results.push(row);
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${row.no}</td><td class="${row.pass ? 'ok' : 'ng'}">${row.pass ? '통과' : '실패'}</td><td>${row.score}</td><td>${row.time}</td><td>${row.cov}</td><td><pre></pre></td>`;
    tr.querySelector('pre').textContent = row.detail;
    tbody.appendChild(tr);
    await new Promise((r) => setTimeout(r, 0));
  }
  const nPass = results.filter((r) => r.pass).length;
  sum.textContent = `통과 ${nPass} / ${results.length} — ${((performance.now() - t0) / 1000).toFixed(1)}초`;
  const neg = only ? [] : negativeTests();
  const ops = only && !only.split(',').includes('op') ? null : await opsTests();
  window.__testResults = { pass: nPass, total: results.length, results, neg, ops };
}

// 기계 조작 연습: 단계마다 모션 대본을 돌려 목표가 다 채워지는지 + 일부러 틀린 조작을 잡아내는지
async function opsTests() {
  const tb = document.createElement('table');
  tb.innerHTML = '<caption style="text-align:left;font-weight:600;margin-top:20px">기계 조작 연습 — 모션 대본 검증</caption><thead><tr><th>단계</th><th>결과</th><th>내용</th></tr></thead><tbody></tbody>';
  document.body.appendChild(tb);
  const out = [];
  const put = (name, ok, info, okText = '통과', ngText = '실패') => {
    out.push({ name, ok, info });
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${name}</td><td class="${ok ? 'ok' : 'ng'}">${ok ? okText : ngText}</td><td><pre></pre></td>`;
    tr.querySelector('pre').textContent = info;
    tb.tBodies[0].appendChild(tr);
  };
  const f3 = (um) => (um / 1000).toFixed(3);
  let last = null;
  for (const st of STEPS) {
    let ok = false, info = '';
    try {
      const m = Machine.from(await startSnap(st.i));
      const tr = new Tracker(st, m);
      const warns = [];
      await st.demo(instantDriver(m, (id) => { tr.update(); for (const x of m.msgs) if (x.kind !== 'info') warns.push(`${id}: ${x.text}`); }));
      ok = tr.done && !m.alarm && !warns.length;
      info = (tr.done ? '' : `목표 ${tr.cur + 1} "${st.goals[tr.cur].t}" 미완료 ${tr.bad || ''} `) + warns.join(' / ');
      if (ok) info = `공구 T${m.tool} · G54 ${m.wk[1].map(f3).join(' ')}`;
      last = m;
    } catch (e) { info = 'EXCEPTION ' + (e && e.stack || e); }
    put(`${st.id}. ${st.title}`, ok, info);
  }
  // 마지막 상태 = 기대 G54 · H 값
  {
    let ok = false, info = '';
    try {
      const d = [0, 1, 2].map((i) => last.wk[1][i] - EXPECT.g54[i]);
      const dh = [1, 2, 3, 4].map((t) => last.H[t][0] - EXPECT.H(t));
      ok = d.every((v) => Math.abs(v) <= 12) && dh.every((v) => Math.abs(v) <= 20) && last.H[5][0] === 0;
      info = `G54 ${last.wk[1].map(f3).join(' ')} (기대 ${EXPECT.g54.map(f3).join(' ')}) · H ${[1, 2, 3, 4].map((t) => `${t}:${f3(last.H[t][0])}(${f3(EXPECT.H(t))})`).join(' ')}`;
    } catch (e) { info = 'EXCEPTION ' + (e && e.stack || e); }
    put('결과 값 (G54 · 공구 길이 H)', ok, info);
  }
  // 일부러 틀린 조작
  const { moveBy, jogTip, rapidNear, toDial0, touchSide, posOrigin, wkMeasure, ofsCinp, mdiRun } = demoKit;
  const at = async (id) => { const st = stepById(id); const m = Machine.from(await startSnap(st.i)); return { st, m, tr: new Tracker(st, m) }; };
  const toSide = async (d, axis) => {   // 터치 직전 자리까지 (대본 앞부분)
    if (axis === 'X') await jogTip(d, 'X', -10); else { await jogTip(d, 'X', 35); await jogTip(d, 'Y', -10); }
    if (d.m.tip().z > 12000) await jogTip(d, 'Z', 10);
    await moveBy(d, 'Z', -5000 - d.m.tip().z);
  };
  const lenTo0 = async (d, T) => { await mdiRun(d, `T${T}M6;`); await rapidNear(d); await toDial0(d); };
  const said = (d, re) => re.test(d.ws.join(' '));
  const cases = [
    { name: '2: 조그 RAPID 로 프리세터까지 → 경고', id: '2', run: async (d) => { await d.hold('Z', -1, d.m.toDial0() + 500, true); },
      expect: (m, tr, d) => said(d, /조그로 프리세터에 닿았어요/) },
    { name: '2: 프리세터를 바닥까지 누름 → 충돌', id: '2', run: async (d) => { await rapidNear(d); await moveBy(d, 'Z', -(d.m.toDial0() + 5000)); },
      expect: (m) => !!m.alarm && m.ev.some((e) => e.type === 'crash') },
    { name: '3: 프리세터에서 떨어진 채 Z 오리진', id: '3', run: async (d) => { await moveBy(d, 'Z', 2000); await posOrigin(d, 'Z'); },
      expect: (m, tr) => !tr.done && /닿지 않은/.test(tr.bad || '') },
    { name: '4: "Z10." 으로 측정', id: '4', run: async (d) => { await wkMeasure(d, 5, 'Z10.'); },
      expect: (m, tr) => !tr.done && /Z100\./.test(tr.bad || '') },
    { name: '4: G55 줄에 측정', id: '4', run: async (d) => { await wkMeasure(d, 8, 'Z100.'); },
      expect: (m, tr) => !tr.done && /01 \(G54\)/.test(tr.bad || '') },
    { name: '5: T4 값을 003번에 C 입력', id: '5', run: async (d) => { await lenTo0(d, 4); await ofsCinp(d, 3); },
      expect: (m, tr) => !tr.done && /004번으로/.test(tr.bad || '') },
    { name: '5: 중간에 Z 오리진을 다시 함', id: '5', run: async (d) => { await lenTo0(d, 4); await posOrigin(d, 'Z'); await ofsCinp(d, 4); },
      expect: (m, tr) => !tr.done && /오리진을 다시 하면 안/.test(tr.bad || '') },
    { name: '8: 페이스 커터 가운데(몸체)로 잼', id: '8', run: async (d) => { await lenTo0(d, 1); await ofsCinp(d, 1); },
      expect: (m, tr) => !tr.done && /몸체/.test(tr.bad || '') },
    { name: '9: 프리세터 위에서 바로 치우기 → 거부', id: '9', run: async (d) => { await d.press('preset'); },
      expect: (m, tr, d) => m.preset && said(d, /먼저 Z\(\+\)/) },
    { name: '10: 터치 센서 회전 → 경고', id: '10', run: async (d) => { await d.press('mode:JOG'); await d.press('sp:CW'); },
      expect: (m, tr, d) => !m.sp.dir && said(d, /터치 센서는 절대 회전/) },
    { name: '10: ×100 으로 그대로 터치 → 경고', id: '10', run: async (d) => { await toSide(d, 'X'); await d.jog('X', 100, Math.ceil(d.m.gap('X', 1) / 100)); },
      expect: (m, tr, d) => said(d, /×100 으로 닿았어요/) },
    { name: '10: LED 켜진 뒤 0.1 mm 더 밀고 오리진', id: '10', run: async (d) => { await toSide(d, 'X'); await touchSide(d, 'X', 1); await d.jog('X', 1, 100); await posOrigin(d, 'X'); },
      expect: (m, tr, d) => !tr.done && /더 민 자리에서 오리진/.test(tr.bad || '') && said(d, /LED 가 켜진 뒤에도/) },
    { name: '10: 센서를 2 mm 더 밀어 부러뜨림', id: '10', run: async (d) => { await toSide(d, 'X'); await touchSide(d, 'X', 1); await d.jog('X', 100, 20); },
      expect: (m) => !!m.alarm && m.ev.some((e) => e.type === 'crash' && /부러/.test(e.text)) },
    { name: '10: 닿기 전에 X 오리진', id: '10', run: async (d) => { await toSide(d, 'X'); await posOrigin(d, 'X'); },
      expect: (m, tr) => !tr.done && /LED 가 꺼진/.test(tr.bad || '') },
    { name: '11: "X3." (부호 틀림) 측정', id: '11', run: async (d) => { await wkMeasure(d, 3, 'X3.'); },
      expect: (m, tr) => !tr.done && /X-3\./.test(tr.bad || '') },
    { name: '14: O0001 을 불러옴', id: '14', run: async (d) => { for (const k of ['mode:EDIT', 'key:PROG', 'soft:DIR', 'soft:OPRT', 'soft:DEV', 'soft:CARD', 'soft:FIN', 'soft:FGET', 'soft:EXEC']) await d.press(k); },
      expect: (m, tr) => m.loaded === 'O0001' && !tr.done && /O0001 를 불러왔어요/.test(tr.bad || '') },
    { name: '14: MDI 모드에서 [실행] → 거부', id: '14', run: async (d) => { for (const k of ['mode:EDIT', 'key:PROG', 'soft:DIR', 'soft:OPRT', 'soft:DEV', 'soft:CARD', 'key:DOWN', 'key:DOWN', 'soft:FIN', 'soft:FGET', 'mode:MDI', 'soft:EXEC']) await d.press(k); },
      expect: (m, tr, d) => !m.loaded && said(d, /EDIT\) 모드에서만/) },
  ];
  for (const c of cases) {
    let ok = false, info = '';
    try {
      const { m, tr } = await at(c.id);
      const ws = [];
      const d = instantDriver(m, () => { tr.update(); for (const x of m.msgs) ws.push(x.text); });
      d.ws = ws;
      await c.run(d);
      tr.update();
      ok = !!c.expect(m, tr, d);
      info = `목표 ${tr.cur}/${tr.step.goals.length} ${tr.bad || ''} ${m.alarm ? '알람: ' + m.alarm.text : ''} ${ok ? '' : ws.slice(-3).join(' / ')}`;
    } catch (e) { info = 'EXCEPTION ' + (e && e.stack || e); }
    put('틀린 조작 ' + c.name, ok, info, '잡아냄', '놓침');
  }
  return { pass: out.filter((r) => r.ok).length, total: out.length, results: out };
}

// 일부러 틀린 프로그램 → 채점기·알람이 잡아내는지
function negativeTests() {
  const D = (n) => DRAWINGS[n - 1];
  const once = (re, to) => (p) => { if (!re.test(p)) throw new Error('바꿀 곳 없음: ' + re); return p.replace(re, to); };
  const err = (re) => (g, j) => !!j.alarm && re.test(j.alarm.text);
  const msg = (re) => (g, j) => j.messages().some((m) => re.test(m.text));
  const cases = [
    { name: '섬 윤곽을 G42 로 (반대쪽 보정)', n: 1, edit: once(/G41 G01 X66\. Y37\.5/, 'G42 G01 X66. Y37.5'), expect: (g) => !g.pass },
    { name: 'D03 빠짐 (보정량 0)', n: 1, edit: once(/G41 G01 X66\. Y37\.5 D03/, 'G41 G01 X66. Y37.5'), expect: (g, j) => !g.pass && msg(/D 번호/)(g, j) },
    { name: 'M03 빠짐', n: 1, edit: once(/S1100 M03;/, 'S1100;'), expect: err(/주축/) },
    { name: '드릴 깊이 부족 (Z-10)', n: 1, edit: once(/G83 G98 Z-[\d.]+/, 'G83 G98 Z-10.'), expect: (g) => g.items.some((i) => i.group === '드릴' && !i.ok) },
    { name: '윤곽을 G00 으로 깎음', n: 1, edit: once(/G01 X66\. Y14\.;/, 'G00 X66. Y14.;'), expect: err(/급속/) },
    { name: 'H03 대신 H01 (공구 길이 틀림)', n: 1, edit: once(/G43 Z50\. H03/, 'G43 Z50. H01'), expect: (g, j) => !g.pass && msg(/H01/)(g, j) },
    { name: '소수점 빠짐 (X66 Y14)', n: 1, edit: once(/G01 X66\. Y14\.;/, 'G01 X66 Y14;'), expect: (g, j) => !g.pass && msg(/소수점/)(g, j) },
    { name: '포켓 깊이 Z-3 (도면 4)', n: 1, edit: (p) => p.replace(/G01 Z-4\. F50;/g, 'G01 Z-3. F50;'), expect: (g) => g.items.some((i) => i.group === '포켓' && !i.ok) },
    { name: '윤곽 잔삭 생략', n: 1, edit: once(/\(윤곽 잔삭[^]*?\(포켓 정삭/, '(포켓 정삭'), expect: (g) => !g.pass && g.shapeErrors.some((e) => e.kind === '덜 깎임') },
    { name: '없는 공구 T04', n: 1, edit: once(/T03 M06;/, 'T04 M06;'), expect: err(/T04/) },
    { name: '자리파기 생략', n: 14, edit: once(/G03 I-3\.;/, ''), expect: (g) => g.items.some((i) => i.group === '자리파기' && !i.ok) },
    { name: '드릴로 옆으로 이동하며 절삭', n: 1, edit: once(/G83 G98 Z-[\d.]+ R3\. Q3\. F80;\nG80 G00 Z50\. M09;/, 'G80 G01 Z-5. F80;\nX45.;\nG00 Z50. M09;'), expect: err(/드릴/) },
    { name: '보정 중 공구 교환 (G40 빠짐)', n: 1, edit: once(/G40 G01 X75\. Y37\.5;/, 'G01 X75. Y37.5;'), expect: (g, j) => !!j.alarm },
  ];
  const tb = document.createElement('table');
  tb.innerHTML = '<thead><tr><th>틀린 프로그램</th><th>잡아냄?</th><th>내용</th></tr></thead><tbody></tbody>';
  document.body.append(Object.assign(document.createElement('h2'), { textContent: '채점기 확인 (틀린 프로그램을 잡아내야 함)' }), tb);
  const out = [];
  for (const c of cases) {
    let ok = false, info = '';
    try {
      const d = D(c.n);
      const { job, g } = check(d, c.edit(d.program));
      ok = !!c.expect(g, job);
      info = job.alarm ? `알람: ${job.alarm.text}` : `점수 ${g.score}, ${g.items.filter((i) => !i.ok).map((i) => i.label).join(', ')} ${g.shapeErrors.length ? '형상오류 ' + g.shapeErrors.length : ''}`;
    } catch (e) { info = 'EXCEPTION ' + e; }
    out.push({ name: c.name, ok, info });
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${c.name}</td><td class="${ok ? 'ok' : 'ng'}">${ok ? '잡아냄' : '놓침'}</td><td></td>`;
    tr.lastChild.textContent = info;
    tb.tBodies[0].appendChild(tr);
  }
  return out;
}
main();
