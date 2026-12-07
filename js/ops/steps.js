// CNC 밀링(머시닝센터) 기계 조작 연습 — 단계 정의 (매뉴얼: 공작물 좌표계 설정 및 공구 길이 보정)
//   goals: 순서대로 보여 주는 할 일. ok(m, E, S) 가 참이 되면 체크 (m 지금 기계, E 이 단계 사건, S 단계 시작 때 기계)
//   hint(m): 힌트로 반짝일 조작 id 목록, bad(m, E, S): 잘못한 것이 보이면 안내 문장
//   demo(d): 모션 보기 대본 (같은 대본으로 '단계 시작 상태'도 만든다)
import { TOOL_INFO, PRE, EXPECT, WK_ROWS, CARD_FILES } from './model.js';

const p2 = (n) => String(n).padStart(2, '0');
const p3 = (n) => String(n).padStart(3, '0');
const f3 = (um) => (um / 1000).toFixed(3);
const sg3 = (um) => (um > 0 ? '+' : '') + f3(um);
const lastEv = (E, f, before = E.length) => { for (let i = Math.min(before, E.length) - 1; i >= 0; i--) if (f(E[i])) return { e: E[i], i }; return null; };
export const keyId = (ch) => (ch === ';' ? 'key:EOB' : 'key:' + ch);
const TARGET_FILE = 'O0003.NC';

// ---------- 힌트 도우미
const typeHint = (target) => (m) => {
  if (!target.startsWith(m.buf)) return ['key:CAN'];
  const ch = target[m.buf.length];
  return ch ? [keyId(ch)] : [];
};
const multFor = (rem) => (rem == null ? null : rem > 1000 ? 100 : rem > 60 ? 10 : 1);
function hndHint(m, axis, want) {
  if (m.mode !== 'HND') return ['mode:HND'];
  if (m.hnd.axis !== axis) return ['hnd:axis:' + axis];
  if (want && m.hnd.mult !== want) return ['hnd:mult:' + want];
  return ['hnd:wheel'];
}
function jogHint(m, axis, dir, rapid) {
  if (m.mode !== 'JOG') return ['mode:JOG'];
  if (rapid && !m.jrap) return ['jogrt'];
  return [`jog:${axis}:${dir > 0 ? '+' : '-'}`];
}
const mdiHint = (txt) => (m) => {
  if (m.mode !== 'MDI') return ['mode:MDI'];
  if (m.screen !== 'PROG') return ['key:PROG'];
  if (m.mdi.join('').replace(/\s/g, '').includes(txt.replace(';', ''))) return ['cycle'];
  if (m.buf === txt) return ['key:INSERT'];
  return typeHint(txt)(m);
};
const dialHint = (m) => { const r = m.toDial0(); return r != null && r < -10 ? hndHint(m, 'Z', r < -1000 ? 100 : r < -60 ? 10 : 1) : hndHint(m, 'Z', multFor(r)); };
const sideHint = (axis, dir) => (m) => hndHint(m, axis, multFor(m.gap(axis, dir)));
const posHint = (m) => (m.screen !== 'POS' ? ['key:POS'] : m.posTab === 'ABS' ? ['soft:REL'] : []);
const originHint = (ax) => (m) => { const h = posHint(m); if (h.length) return h; return m.pend ? [m.pend.axis === ax ? 'soft:EXEC' : 'soft:CANCEL'] : m.buf === ax ? ['soft:ORIGIN'] : [m.buf ? 'key:CAN' : 'key:' + ax]; };
const wkHint = (cur) => (m) => (m.screen !== 'OFS' ? ['key:OFS'] : m.ofsTab !== 'WORK' ? ['soft:WORK'] : m.wkCur !== cur ? [m.wkCur > cur ? 'key:UP' : 'key:DOWN'] : []);
const measHint = (cur, txt) => (m) => { const h = wkHint(cur)(m); return h.length ? h : m.buf === txt ? ['soft:MEAS'] : typeHint(txt)(m); };
const ofsHint = (row) => (m) => (m.screen !== 'OFS' ? ['key:OFS'] : m.ofsTab !== 'OFS' ? ['soft:OFS'] : m.ofsCol ? ['key:LEFT'] : m.ofsCur !== row ? [m.ofsCur > row ? 'key:UP' : 'key:DOWN'] : []);
const cinpHint = (row) => (m) => { const h = ofsHint(row)(m); return h.length ? h : m.buf === 'Z' ? ['soft:CINP'] : [m.buf ? 'key:CAN' : 'key:Z']; };
// 센서 높이 맞추기: 멀면 조그(급속), 가까우면 핸들 ×100
const zLevelHint = (m) => { const t = m.tip(); if (t.z > 15000) return jogHint(m, 'Z', -1, true); return hndHint(m, 'Z', 100); };

// ---------- 모션 대본 도우미
async function mdiRun(d, txt) {
  if (d.m.mode !== 'MDI') await d.press('mode:MDI');
  if (d.m.screen !== 'PROG') await d.press('key:PROG');
  await d.type(txt);
  await d.press('key:INSERT');
  await d.press('cycle');
}
async function moveBy(d, axis, um) {   // 핸들로 um 만큼 (×100 → ×10 → ×1)
  const s = Math.sign(um);
  let r = Math.abs(Math.round(um));
  for (const k of [100, 10, 1]) { const n = Math.floor(r / k); if (n) { await d.jog(axis, k, s * n); r -= n * k; } }
}
const tipOn = (m, axis) => m.tip()[axis.toLowerCase()];
async function jogTip(d, axis, mm, rapid = true) {   // 조그로 날끝(공구 중심)을 세계 좌표 mm 로
  const um = Math.round(mm * 1000) - tipOn(d.m, axis);
  if (um) await d.hold(axis, Math.sign(um), Math.abs(um), rapid);
}
async function rapidNear(d, mm = 15) {   // 프리세터 눈금 0 보다 mm 위까지 급속으로
  const r = d.m.toDial0();
  if (r == null) throw new Error('프리세터 위가 아닙니다');
  if (r > mm * 1000) await d.hold('Z', -1, r - mm * 1000, true);
}
async function toDial0(d) {
  let r = d.m.toDial0();
  if (r == null) throw new Error('프리세터 위가 아닙니다');
  if (r > 600) await d.jog('Z', 100, -Math.floor((r - 500) / 100));
  r = d.m.toDial0();
  if (r > 40) { await d.say('바늘이 움직이기 시작! ×10 으로'); await d.jog('Z', 10, -Math.floor((r - 30) / 10)); }
  r = d.m.toDial0();
  await d.say('0 바로 앞 — ×1 로 한 칸씩 (0.001 mm)');
  if (r > 0) await d.jog('Z', 1, -r);
}
async function touchSide(d, axis, dir) {
  let g = d.m.gap(axis, dir);
  if (g == null) throw new Error('닿을 곳이 없습니다');
  if (g > 600) await d.jog(axis, 100, dir * Math.floor((g - 500) / 100));
  g = d.m.gap(axis, dir);
  if (g > 40) await d.jog(axis, 10, dir * Math.floor((g - 30) / 10));
  g = d.m.gap(axis, dir);
  await d.say('닿기 직전 — ×1 로 한 칸씩, LED 가 켜지면 멈춤');
  if (g > 0) await d.jog(axis, 1, dir * g);
}
async function posOrigin(d, ax) {
  await d.press('key:POS');
  await d.press('soft:REL');
  await d.press('key:' + ax);
  await d.press('soft:ORIGIN');
  await d.press('soft:EXEC');
}
async function wkMeasure(d, cur, txt) {
  await d.press('key:OFS');
  await d.press('soft:WORK');
  for (let k = 0; k < 12 && d.m.wkCur !== cur; k++) await d.press(d.m.wkCur > cur ? 'key:UP' : 'key:DOWN');
  await d.type(txt);
  await d.press('soft:MEAS');
}
async function ofsCinp(d, row) {
  await d.press('key:OFS');
  await d.press('soft:OFS');
  for (let k = 0; k < 4 && d.m.ofsCol; k++) await d.press('key:LEFT');
  for (let k = 0; k < 8 && d.m.ofsCur !== row; k++) await d.press(d.m.ofsCur > row ? 'key:UP' : 'key:DOWN');
  await d.press('key:Z');
  await d.press('soft:CINP');
}

// ---------- 확인 도우미
const dialOk = (m) => { const v = m.dial(); return v != null && Math.abs(v) <= 10; };
const dialBad = (m) => { const v = m.dial(); return v != null && v < -10 ? `너무 눌렀어요 (눈금 ${sg3(v)}). 핸들을 + 쪽으로 살짝 돌려 0 에 맞추세요.` : null; };
const nearOk = (T) => (m) => { if (m.tool !== T) return false; const r = m.toDial0(); return r != null && r <= 25000; };
const insertOver = (m) => { const t = m.tip(); const d = Math.hypot(t.x - PRE.cx, t.y - PRE.cy); return m.tool === 1 && d >= 20000 && d <= 50000; };
const ledAt = (axis) => (m) => { if (!m.led()) return false; const v = m.tip()[axis.toLowerCase()]; return v >= -3000 && v <= -2990; };
function measBad(m, E, axis, val) {
  const c = lastEv(E, (e) => e.type === 'measure');
  if (!c) return null;
  const e = c.e;
  if (e.row !== 1) return `${WK_ROWS[e.row]} 에 넣었어요. 커서를 01 (G54) 의 ${axis} 로 옮겨 다시 ${axis}${f3(val).replace(/0+$/, '').replace(/\.$/, '.')} → [측정].`;
  if (e.axis !== axis) return `${e.axis} 에 넣었어요. 이번에는 ${axis} 입니다.`;
  if (e.value !== val) return `${axis}${f3(e.value)} 을 썼어요. ${axis === 'Z' ? '프리세터 높이 100 mm → Z100.' : `센서 반지름 3 mm → ${axis}-3.`} 입니다.`;
  if (axis === 'Z' && (e.dial == null || Math.abs(e.dial) > 10)) return '공구가 프리세터 눈금 0 자리가 아닐 때 [측정] 했어요. 눈금 0 에 다시 맞추고 [측정].';
  if (axis !== 'Z' && Math.abs(e.rel) > 10) return `상대 ${axis} 가 0 인 자리(LED 가 켜진 자리)에서 [측정] 해야 해요 (지금 상대 ${axis} ${f3(e.rel)}). 상대 ${axis} 0.000 으로 돌아가 다시.`;
  return null;
}
const g54Ok = (i) => (m) => Math.abs(m.wk[1][i] - EXPECT.g54[i]) <= 12;

// ---------- 단계 묶음
function stepLen(id, T) {
  const name = TOOL_INFO[T].name, face = T === 1;
  const goals = [
    { t: `MDI → PROG → "T${T} M6;" → INSERT → [CYCLE START]  (T${p2(T)} ${name})`, hint: mdiHint(`T${T}M6;`), ok: (m) => m.tool === T },
  ];
  if (face) goals.push({ t: '조그 +X 로 35 mm 쯤 — 인서트(날)가 프리세터 위에 오게', hint: (m) => jogHint(m, 'X', 1), ok: insertOver,
    bad: (m) => (m.tool === 1 && m.dial() != null && m.probe().part === 'body' ? '페이스 커터 가운데(몸체)가 프리세터에 닿았어요. 날(인서트) 끝이 기준이라 4 mm 틀립니다. Z(+) 로 올리고 X 를 옮겨 인서트가 프리세터 위에 오게 하세요.' : null) });
  goals.push(
    { t: '조그 [RAPID] + −Z 로 프리세터 위 10~20 mm 까지', hint: (m) => jogHint(m, 'Z', -1, true), ok: nearOk(T) },
    { t: '핸들 Z(−) 로 프리세터 눈금 0 (×100 → ×10 → ×1)', hint: dialHint, ok: (m) => m.tool === T && dialOk(m) && (!face || m.probe().part === 'insert'), bad: dialBad },
    { t: `OFS/SET → [옵셋] → 커서를 ${p3(T)}번 형상(H) 으로`, hint: ofsHint(T), ok: (m) => m.screen === 'OFS' && m.ofsTab === 'OFS' && m.ofsCur === T && m.ofsCol === 0 },
    { t: '"Z" → [C 입력]  (상대 Z 값이 들어감)', hint: cinpHint(T), ok: (m) => Math.abs(m.H[T][0] - EXPECT.H(T)) <= 20, bad: (m, E) => cinBad(m, E, T) },
  );
  return {
    id, label: id, grp: 2, title: `T${T} ${name} 길이 보정 → ${p3(T)}번`,
    manual: `MDI → PROG → "T${T} M6" EOB → INSERT → CYCLE START → HANDLE → 프리세터 상면에 접촉 → OFS/SET → [옵셋] → 커서 ${p3(T)}번 → Z → [C 입력]`,
    text: `${T}번 공구(${name})로 바꾸고 기준 공구처럼 프리세터 눈금을 0 에 맞추면, 상대 Z 값이 기준 공구(T5)와의 길이 차이가 됩니다. 이 값을 공구 보정 ${p3(T)}번 형상(H) 에 [C 입력] 으로 넣습니다. 상대 Z 를 다시 오리진하면 안 됩니다!` + (face ? ' 페이스 커터는 가운데가 움푹해서, X 를 옮겨 인서트(날)가 프리세터 위에 오게 한 뒤 내립니다.' : ''),
    goals,
    async demo(d) {
      await d.say(`MDI → PROG → T${T} M6 EOB → INSERT → CYCLE START`);
      await mdiRun(d, `T${T}M6;`);
      if (face) { await d.say('페이스 커터는 가운데가 움푹 — X 를 35 mm 옮겨 인서트를 프리세터 위로'); await jogTip(d, 'X', PRE.cx / 1000 + 35, false); }
      await d.say('조그: RAPID + −Z 로 프리세터 위 15 mm 까지 빠르게');
      await rapidNear(d);
      await d.say('핸들 Z ×100 으로 천천히 — 바늘이 움직이면 ×10 → ×1');
      await toDial0(d);
      await d.say(`눈금 0! → OFS/SET → [옵셋] → 커서 ${p3(T)}번 → Z → [C 입력]`);
      await ofsCinp(d, T);
    },
  };
}
function cinBad(m, E, T) {
  const c = lastEv(E, (e) => e.type === 'cinput');
  if (!c) return null;
  const e = c.e;
  if (e.row !== T) return `${p3(e.row)}번에 넣었어요. 커서를 ${p3(T)}번으로 옮겨 다시 Z → [C 입력].`;
  if (e.col !== 0) return '커서가 형상(H) 칸이 아니에요. ◀ 로 맨 왼쪽 형상(H) 칸으로 옮겨 다시.';
  if (e.tool !== T) return `지금 주축 공구가 T${p2(e.tool)} 이에요. T${T} M6 으로 바꾼 뒤에 하세요.`;
  if (e.dial == null) return '프리세터에 닿지 않은 상태에서 C 입력했어요. 눈금 0 에 맞춘 그 자리에서 Z → [C 입력].';
  if (T === 1 && e.part === 'body') return '페이스 커터 가운데(몸체)로 잰 값이라 4 mm 틀려요. 인서트(날)가 프리세터 위에 오게 옮겨 다시 재세요.';
  if (Math.abs(e.dial) > 10) return `눈금이 0 이 아닐 때(${sg3(e.dial)}) C 입력했어요. 눈금 0 에 맞추고 다시 Z → [C 입력].`;
  const diff = e.value - EXPECT.H(T);
  if (Math.abs(diff) > 20) return `값이 ${f3(Math.abs(diff))} mm 어긋나요. 기준 공구(T5)로 만든 상대 Z 0 을 그대로 두어야 합니다 — 중간에 Z 오리진을 다시 하면 안 돼요. [처음부터] 로 다시 해 보세요.`;
  return null;
}
function stepTouch(id, axis) {
  const X = axis === 'X', ax = axis.toLowerCase();
  return {
    id, label: id, grp: 3, title: `공작물 ${X ? '왼쪽' : '앞쪽'} 면 터치 → 상대 ${axis} 오리진`,
    manual: `마이크로 터치 센서를 공작물 ${X ? '왼쪽' : '앞쪽'}에 접촉 → POS → [상대] → ${axis} → [오리진] → [실행]`,
    text: `조그로 센서를 공작물 ${X ? '왼쪽' : '앞쪽'} 바깥으로 옮기고, 센서 끝(공)이 윗면보다 4~8 mm 아래에 오도록 내립니다. 그다음 핸들 ${axis}(+) 로 천천히 다가가 센서 LED 가 켜지는 순간 멈춥니다 (지나치면 ×1 로 되돌려 다시). 그 자리에서 상대 ${axis} 를 0 으로.`,
    goals: [
      X ? { t: '조그 −X 로 센서를 공작물 왼쪽 바깥으로 (왼쪽 면에서 5~20 mm)', hint: (m) => jogHint(m, 'X', -1),
        ok: (m) => { const t = m.tip(); return t.x <= -6000 && t.x >= -25000; } }
        : { t: '조그 +X 로 가운데 쯤, −Y 로 공작물 앞쪽 바깥으로 (앞면에서 5~20 mm)', hint: (m) => { const t = m.tip(); return t.x < 15000 || t.x > 55000 ? jogHint(m, 'X', t.x < 15000 ? 1 : -1) : jogHint(m, 'Y', -1); },
          ok: (m) => { const t = m.tip(); return t.x >= 15000 && t.x <= 55000 && t.y <= -6000 && t.y >= -25000; } },
      { t: 'Z(−) 로 센서 끝을 윗면보다 4~8 mm 아래로 (멀면 조그 RAPID, 가까우면 핸들)', hint: zLevelHint,
        ok: (m) => { const t = m.tip(); return t[ax] < -3000 && t.z <= -4000 && t.z >= -8000; } },
      { t: `핸들 ${axis}(+) 로 ${X ? '왼쪽' : '앞쪽'} 면에 다가가 LED 가 켜지는 순간 멈추기 (×100 → ×10 → ×1)`, hint: sideHint(axis, 1), ok: ledAt(axis),
        bad: (m) => { if (!m.led()) return null; const v = m.tip()[ax]; return v > -2990 ? `LED 가 켜진 뒤 ${f3(v + 3000)} mm 더 밀었어요. ×1 로 ${axis}(−) 쪽으로 살짝 되돌려, LED 가 꺼졌다가 막 다시 켜지는 곳에서 멈추세요.` : null; } },
      { t: 'POS → [상대] 화면', hint: posHint, ok: (m) => m.screen === 'POS' && m.posTab !== 'ABS' },
      { t: `"${axis}" → [오리진] → [실행]  (상대 ${axis} 0.000)`, hint: originHint(axis),
        ok: (m, E) => { const o = lastEv(E, (e) => e.type === 'origin' && e.axis === axis); return !!o && o.e.led && o.e.what === 'wp' && o.e.tip[ax] >= -3000 && o.e.tip[ax] <= -2990; },
        bad: (m, E) => { const o = lastEv(E, (e) => e.type === 'origin' && e.axis === axis); if (!o) return null; if (!o.e.led) return `LED 가 꺼진(닿지 않은) 상태에서 오리진했어요. ${X ? '왼쪽' : '앞쪽'} 면에 터치해 LED 가 켜진 자리에서 다시 ${axis} → [오리진] → [실행].`; if (o.e.tip[ax] > -2990) return `LED 가 켜진 뒤 ${f3(o.e.tip[ax] + 3000)} mm 더 민 자리에서 오리진했어요. ×1 로 되돌려 LED 가 막 켜지는 곳에서 다시.`; return null; } },
    ],
    async demo(d) {
      if (X) {
        await d.say('조그 −X: 센서를 공작물 왼쪽 바깥(10 mm)으로');
        await jogTip(d, 'X', -10);
      } else {
        await d.say('조그 +X 로 가운데쯤, −Y 로 공작물 앞쪽 바깥(10 mm)으로');
        await jogTip(d, 'X', 35);
        await jogTip(d, 'Y', -10);
      }
      await d.say('Z 를 내립니다 — 멀 때는 RAPID, 가까우면 핸들');
      if (tipOn(d.m, 'Z') > 12000) await jogTip(d, 'Z', 10);
      await moveBy(d, 'Z', -5000 - tipOn(d.m, 'Z'));
      await d.say(`핸들 ${axis}(+) 로 ${X ? '왼쪽' : '앞쪽'} 면에 다가갑니다 (×100 → ×10 → ×1)`);
      await touchSide(d, axis, 1);
      await d.say(`LED 켜짐! → POS → [상대] → ${axis} → [오리진] → [실행]`);
      await posOrigin(d, axis);
    },
  };
}
function stepMeasure(id, axis) {
  const i = axis === 'X' ? 0 : 1, cur = 3 + i, txt = `${axis}-3.`;
  return {
    id, label: id, grp: 3, title: `G54 ${axis} 측정 — "${txt}"`,
    manual: `OFS/SET → [좌표계] → 커서를 G54 ${axis} 로 → "${txt}" → [측정] → +Z 로 안전한 위치`,
    text: `센서 공의 지름이 6 mm 라서, LED 가 켜진 자리에서 센서 중심은 공작물 ${axis === 'X' ? '왼쪽' : '앞'} 면보다 3 mm 바깥(${axis}−3)입니다. G54 ${axis} 칸에 ${txt} 을 쓰고 [측정] 하면 기계 좌표에서 −3 을 뺀 값이 들어가 그 면이 ${axis}0 이 됩니다. 끝나면 Z(+) 로 안전한 높이까지 올립니다.`,
    goals: [
      { t: `OFS/SET → [좌표계] → 커서를 01 (G54) ${axis} 로 (↑↓)`, hint: wkHint(cur), ok: (m) => m.screen === 'OFS' && m.ofsTab === 'WORK' && m.wkCur === cur },
      { t: `"${txt}" 쓰고 [측정]`, hint: measHint(cur, txt), ok: g54Ok(i), bad: (m, E) => measBad(m, E, axis, -3000) },
      { t: 'Z(+) 로 공작물 윗면 위 10 mm 이상 올리기', hint: (m) => (m.mode === 'JOG' ? jogHint(m, 'Z', 1) : hndHint(m, 'Z', 100)), ok: (m) => m.tip().z >= 10000 },
    ],
    async demo(d) {
      await d.say(`OFS/SET → [좌표계] → 커서를 G54 ${axis} 로`);
      await wkMeasure(d, cur, txt);
      await d.say(`${txt} → [측정]: G54 ${axis} = 기계 좌표 − (−3)`);
      await d.say('Z(+) 로 안전한 높이까지 올립니다');
      await jogTip(d, 'Z', 10, false);
    },
  };
}

export const GROUPS = { 1: 'STEP 1 공작물 좌표계 Z (하이트 프리세터)', 2: 'STEP 2 공구 길이 보정 (C 입력)', 3: 'STEP 3 공작물 좌표계 X·Y (터치 센서)', 4: 'STEP 4 NC 프로그램 불러오기' };

export const STEPS = [
  {
    id: '1', label: '1', grp: 1, title: '하이트 프리세터 올리기 · T5 공구 교환', manual: '하이트 프리세터 "0"점 조정 → 공작물 상면에 → MDI → PROG → "T5 M6" EOB → INSERT → CYCLE START',
    text: '하이트 프리세터의 눈금을 "0" 에 맞추고(0점 조정) 공작물 윗면에 올려놓습니다. 그다음 MDI 에서 T5 M6 을 실행해 Z 기준 공구(5번)로 바꿉니다. M6 을 실행하면 주축이 맨 위(기계 Z0)로 올라가 공구를 바꿉니다.',
    goals: [
      { t: '[프리세터 올려놓기] (아래 "손으로 하는 일")', hint: () => ['preset'], ok: (m) => m.preset || m.tool === 5 },
      { t: '[MDI] 모드', hint: () => ['mode:MDI'], ok: (m) => m.mode === 'MDI' || m.tool === 5 },
      { t: 'PROG → "T5 M6;" 쓰기 (T · 5 · M · 6 · EOB)', hint: (m) => (m.screen !== 'PROG' ? ['key:PROG'] : typeHint('T5M6;')(m)),
        ok: (m, E) => (m.screen === 'PROG' && m.buf === 'T5M6;') || E.some((e) => e.type === 'mdiInput') || m.tool === 5 },
      { t: 'INSERT 로 넣기', hint: () => ['key:INSERT'], ok: (m, E) => E.some((e) => e.type === 'mdiInput' && /T5\b/.test(e.text) && /M0?6\b/.test(e.text)) || m.tool === 5 },
      { t: '[CYCLE START] → T05 로 교환', hint: () => ['cycle'], ok: (m) => m.tool === 5 && m.preset },
    ],
    async demo(d) {
      await d.say('프리세터 눈금을 0 에 맞추고 공작물 윗면에 올려놓습니다');
      await d.press('preset');
      await d.say('[MDI] 모드 → PROG');
      await d.press('mode:MDI');
      await d.press('key:PROG');
      await d.say('T 5 M 6 EOB 를 차례로');
      await d.type('T5M6;');
      await d.say('INSERT 로 넣고 [CYCLE START] — 주축이 올라가 5번 공구로 교환');
      await d.press('key:INSERT');
      await d.press('cycle');
    },
  },
  {
    id: '2', label: '2', grp: 1, title: 'T5 를 프리세터에 접촉 — 눈금 0', manual: 'HANDLE → 공구 끝을 하이트 프리세터 상면에 접촉 (눈금 0)',
    text: '조그(JOG) 모드에서 [RAPID] 를 켜고 −Z 를 누르고 있으면 빠르게 내려갑니다. 프리세터 위 10~20 mm 에서 멈추고, 핸들(HANDLE) 모드 Z 축으로 ×100 → ×10 → ×1 로 천천히 내려 프리세터 바늘이 0 을 가리키게 합니다. 바늘이 움직이기 시작하면(닿으면) 1 mm 더 누른 곳이 0 입니다.',
    goals: [
      { t: '[JOG] 모드 → [RAPID] 켜고 −Z 를 누르고 있기 → 프리세터 위 10~20 mm 에서 손 떼기', hint: (m) => jogHint(m, 'Z', -1, true), ok: nearOk(5) },
      { t: '[HANDLE] 모드 · 핸들 축 Z', hint: (m) => hndHint(m, 'Z'), ok: (m) => (m.mode === 'HND' && m.hnd.axis === 'Z') || dialOk(m) },
      { t: '핸들 Z(−) 로 프리세터 눈금 0 맞추기 (×100 → ×10 → ×1)', hint: dialHint, ok: (m) => m.tool === 5 && dialOk(m), bad: dialBad },
    ],
    async demo(d) {
      await d.say('[JOG] 모드 → [RAPID] 켜고 −Z 를 누르고 있기');
      await rapidNear(d);
      await d.say('프리세터 위 15 mm — 이제 [HANDLE] 모드, 축 Z');
      await toDial0(d);
      await d.say('바늘이 0! 공구 끝이 공작물 윗면에서 정확히 100 mm 위입니다');
    },
  },
  {
    id: '3', label: '3', grp: 1, title: 'POS 상대 Z 오리진', manual: 'POS → [상대] → Z → [오리진] → [실행]',
    text: '프리세터 눈금이 0 인 그 자리에서 상대 좌표 Z 를 0 으로 만듭니다. 이 자리(기준 공구 T5 의 끝)가 다른 공구의 길이를 재는 기준이 됩니다. Z 는 움직이지 마세요.',
    goals: [
      { t: 'POS → [상대] 화면', hint: posHint, ok: (m) => m.screen === 'POS' && m.posTab !== 'ABS' },
      { t: '"Z" → [오리진] → [실행]  (상대 Z 가 0.000)', hint: originHint('Z'),
        ok: (m, E) => { const o = lastEv(E, (e) => e.type === 'origin' && e.axis === 'Z'); return !!o && o.e.tool === 5 && o.e.dial != null && Math.abs(o.e.dial) <= 10; },
        bad: (m, E) => { const o = lastEv(E, (e) => e.type === 'origin' && e.axis === 'Z'); if (!o) return null; if (o.e.dial == null) return '프리세터에 닿지 않은 상태에서 오리진했어요. 눈금 0 에 맞춘 뒤 다시 Z → [오리진] → [실행].'; if (Math.abs(o.e.dial) > 10) return `눈금이 0 이 아닐 때(${sg3(o.e.dial)}) 오리진했어요. 눈금 0 에 맞추고 다시.`; return null; } },
    ],
    async demo(d) {
      await d.say('POS → [상대] → Z → [오리진] → [실행]');
      await posOrigin(d, 'Z');
      await d.say('상대 Z 가 0.000 — 기준 공구 T5 의 끝 위치');
    },
  },
  {
    id: '4', label: '4', grp: 1, title: 'G54 Z 측정 — "Z100."', manual: 'OFS/SET → [좌표계] → 커서를 G54 좌표계의 Z 로 이동 → "Z100." → [측정]',
    text: '프리세터 높이는 100 mm 입니다. 지금 공구 끝은 공작물 윗면보다 100 mm 위에 있으므로, G54 Z 칸에서 Z100. 을 쓰고 [측정] 을 누르면 공작물 윗면이 Z0 이 되도록 G54 Z 가 계산되어 들어갑니다.',
    goals: [
      { t: 'OFS/SET → [좌표계]', hint: (m) => (m.screen !== 'OFS' ? ['key:OFS'] : ['soft:WORK']), ok: (m) => m.screen === 'OFS' && m.ofsTab === 'WORK' },
      { t: '커서를 01 (G54) 의 Z 로 (↑↓)', hint: wkHint(5), ok: (m) => m.wkCur === 5 },
      { t: '"Z100." 쓰고 [측정]', hint: measHint(5, 'Z100.'), ok: g54Ok(2), bad: (m, E) => measBad(m, E, 'Z', 100000) },
    ],
    async demo(d) {
      await d.say('OFS/SET → [좌표계] → 커서를 G54 Z 로 (↓)');
      await wkMeasure(d, 5, 'Z100.');
      await d.say('G54 Z = 기계 좌표 Z − 100 → 공작물 윗면이 Z0');
    },
  },
  stepLen('5', 4), stepLen('6', 3), stepLen('7', 2), stepLen('8', 1),
  {
    id: '9', label: '9', grp: 3, title: '프리세터 치우기 · T6 터치 센서', manual: '+Z 방향으로 이동 → 하이트 프리세터 제거 → MDI → PROG → "T6 M6" EOB → INSERT → CYCLE START',
    text: '터치 센서(T6)로 바꾸면 하이트 프리세터와 부딪힐 수 있으므로, 먼저 Z(+) 로 공구를 올리고 프리세터를 치웁니다. 그다음 T6 M6 으로 마이크로 터치 센서(공 지름 6 mm)를 겁니다. 센서는 절대 회전시키지 않습니다.',
    goals: [
      { t: '조그 +Z 로 공구를 프리세터에서 20 mm 이상 올리기', hint: (m) => jogHint(m, 'Z', 1), ok: (m) => !m.preset || m.tip().z >= PRE.free + 20000 },
      { t: '[프리세터 치우기] (손으로 하는 일)', hint: () => ['preset'], ok: (m) => !m.preset },
      { t: 'MDI → PROG → "T6 M6;" → INSERT → [CYCLE START]', hint: mdiHint('T6M6;'), ok: (m) => m.tool === 6 && !m.preset },
    ],
    async demo(d) {
      await d.say('조그 +Z 로 25 mm 올리고');
      await d.hold('Z', 1, 25000, false);
      await d.say('하이트 프리세터를 치웁니다');
      await d.press('preset');
      await d.say('MDI → T6 M6 → INSERT → CYCLE START');
      await mdiRun(d, 'T6M6;');
    },
  },
  stepTouch('10', 'X'), stepMeasure('11', 'X'), stepTouch('12', 'Y'), stepMeasure('13', 'Y'),
  {
    id: '14', label: '14', grp: 4, title: '메모리 카드에서 프로그램 불러오기', manual: 'EDIT → PROG → [일람] → [(조작)] → [장치변경] → [메모리카드] → 커서로 프로그램 선택 → [파일입력] → [F GET] → [실행]',
    text: `편집(EDIT) 모드에서 메모리 카드에 저장해 온 NC 프로그램을 기계(CNC 메모리)로 불러옵니다. 이 연습에서는 ${TARGET_FILE} (3번 도면)을 불러옵니다.`,
    goals: [
      { t: '[EDIT] 모드 → PROG', hint: (m) => (m.mode !== 'EDIT' ? ['mode:EDIT'] : ['key:PROG']), ok: (m) => (m.mode === 'EDIT' && m.screen === 'PROG') || !!m.loaded },
      { t: '[일람] → [(조작)] → [장치 변경] → [메모리카드]', hint: (m) => { const P = m.prog; return P.view !== 'DIR' ? ['soft:DIR'] : P.devSel ? ['soft:CARD'] : !P.ops ? ['soft:OPRT'] : ['soft:DEV']; },
        ok: (m) => (m.prog.dev === 'CARD' && m.prog.view === 'DIR' && m.screen === 'PROG') || !!m.loaded },
      { t: `커서(↓)로 ${TARGET_FILE} 고르기`, hint: (m) => { const k = CARD_FILES.findIndex((f) => f.name === TARGET_FILE); return [m.prog.cur > k ? 'key:UP' : 'key:DOWN']; },
        ok: (m) => CARD_FILES[m.prog.cur].name === TARGET_FILE || !!m.loaded },
      { t: '[파일 입력] → [F GET] → [실행]', hint: (m) => { const P = m.prog; return !P.ops && !P.fin ? ['soft:OPRT'] : !P.fin ? ['soft:FIN'] : P.fin === 1 ? ['soft:FGET'] : ['soft:EXEC']; },
        ok: (m) => m.loaded === 'O0003', bad: (m) => (m.loaded && m.loaded !== 'O0003' ? `${m.loaded} 를 불러왔어요. 커서를 ${TARGET_FILE} 에 두고 다시 [파일 입력] → [F GET] → [실행].` : null) },
    ],
    async demo(d) {
      await d.say('[EDIT] 모드 → PROG → [일람]');
      await d.press('mode:EDIT');
      await d.press('key:PROG');
      await d.press('soft:DIR');
      await d.say('[(조작)] → [장치 변경] → [메모리카드]');
      await d.press('soft:OPRT');
      await d.press('soft:DEV');
      await d.press('soft:CARD');
      await d.say(`커서를 ${TARGET_FILE} 로`);
      const k = CARD_FILES.findIndex((f) => f.name === TARGET_FILE);
      for (let n = 0; n < 8 && d.m.prog.cur !== k; n++) await d.press(d.m.prog.cur > k ? 'key:UP' : 'key:DOWN');
      await d.say('[파일 입력] → [F GET] → [실행]');
      await d.press('soft:FIN');
      await d.press('soft:FGET');
      await d.press('soft:EXEC');
    },
  },
];
// 알람·비상 정지 중이면 힌트는 RESET (또는 비상 정지 풀기)
for (const s of STEPS) for (const g of s.goals) if (g.hint) { const h = g.hint; g.hint = (m) => (m.estop ? ['estop'] : m.alarm ? ['key:RESET'] : h(m)); }
STEPS.forEach((s, i) => { s.i = i; });
export const demoKit = { moveBy, jogTip, rapidNear, toDial0, touchSide, posOrigin, wkMeasure, ofsCinp, mdiRun };
export const stepById = (id) => STEPS.find((s) => s.id === id);
