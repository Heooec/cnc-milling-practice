// 모범 프로그램 자동 검증: 30 도면의 모범 NC 를 끝까지 돌려 채점 → 모두 통과 + 경고 없음이어야 함
import { DRAWINGS } from './data/drawings.js';
import { Job } from './sim/runner.js';
import { gradeJob } from './grade.js';
import { DRILLS } from './data/drills.js';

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
  window.__testResults = { pass: nPass, total: results.length, results, neg };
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
