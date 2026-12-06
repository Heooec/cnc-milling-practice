// 도면 읽기 퀴즈 (밀링): 도면 데이터로 자동 출제 + G코드 공통 문제
const nf = (v) => String(parseFloat((+v).toFixed(3)));
const zf = (v) => { const s = nf(v); return s.includes('.') ? s : s + '.'; };
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];

function mc(q, correct, wrongs, explain, tag) {
  const seen = new Set([correct]);
  const ws = [];
  for (const w of wrongs) { if (!seen.has(w)) { seen.add(w); ws.push(w); } if (ws.length === 3) break; }
  const m = /-?\d+(\.\d+)?/.exec(correct);
  if (m) {
    const v = parseFloat(m[0]);
    const dec = (m[1] || '').length - 1;
    for (const dlt of [2, -2, 1, -1, 3, -3, 5, -5, 4, -4]) {
      if (ws.length >= 3) break;
      const nv = v + dlt;
      const s = correct.slice(0, m.index) + (dec > 0 ? nv.toFixed(dec) : String(nv)) + correct.slice(m.index + m[0].length);
      if (!seen.has(s)) { seen.add(s); ws.push(s); }
    }
  }
  const choices = shuffle([correct, ...ws]);
  return { q, choices, answer: choices.indexOf(correct), explain, tag };
}

function drawingQuestions(d) {
  const qs = [];
  const { W, H, t } = d;
  const [d0, d1] = d.depth;
  const [dx, dy] = d.drill;
  qs.push(mc('소재(공작물)의 크기 가로 × 세로 × 두께는?', `${W} × ${H} × ${t}`, [`${H} × ${W} × ${t}`, `${W} × ${H} × ${t + 5}`, `${W - 2} × ${H - 2} × ${t}`],
    `소재는 ${W} × ${H} × ${t} 입니다. 공작물 원점(X0 Y0 Z0)은 소재 왼쪽 아래 모서리의 윗면입니다.`, '치수'));
  qs.push(mc('섬(남기는 부분) 바깥을 깎는 윤곽 가공 깊이는?', `${nf(d0)} mm (Z-${zf(d0)})`, [`${nf(d1)} mm (Z-${zf(d1)})`, `${nf(d0 + 1)} mm (Z-${zf(d0 + 1)})`, `${nf(t)} mm (Z-${zf(t)})`],
    `단면도에서 윤곽 깊이는 ${nf(d0)} mm 입니다. 윗면이 Z0 이므로 Z-${zf(d0)} 까지 내려가 깎습니다.`, '치수'));
  qs.push(mc('ø8 드릴 구멍 중심의 좌표는? (원점 = 소재 왼쪽 아래)', `X${nf(dx)} Y${nf(dy)}`, [`X${nf(dy)} Y${nf(dx)}`, `X${nf(W - dx)} Y${nf(dy)}`, `X${nf(dx)} Y${nf(H - dy)}`, `X${nf(dx + 5)} Y${nf(dy)}`],
    `구멍 중심은 왼쪽 끝에서 ${nf(dx)}, 아래 끝에서 ${nf(dy)} 이므로 X${nf(dx)} Y${nf(dy)} 입니다. 센터드릴(G81)과 드릴(G83)을 이 위치에 지령합니다.`, '좌표'));
  if (d.pockets.length) {
    qs.push(mc('포켓(안쪽 오목한 부분)의 깊이는?', `${nf(d1)} mm (Z-${zf(d1)})`, [`${nf(d0)} mm (Z-${zf(d0)})`, `${nf(d1 + 1)} mm (Z-${zf(d1 + 1)})`, `${nf(d1 - 1)} mm (Z-${zf(d1 - 1)})`],
      `포켓 깊이는 ${nf(d1)} mm 입니다. 드릴 구멍에서 Z-${zf(d1)} 까지 내려간 뒤 G41 로 반시계 방향으로 돕니다.`, '치수'));
  }
  qs.push(mc(`두께 ${t} 소재를 ø8 드릴로 관통할 때 G83 의 Z 값으로 알맞은 것은? (드릴 끝 118°)`, `Z-${zf(t + 3)}`, [`Z-${zf(t)}`, `Z-${zf(d0)}`, `Z${zf(t + 3)}`],
    `드릴 끝이 원뿔이라 두께만큼만 들어가면 구멍이 덜 뚫립니다. 바닥보다 3mm 정도 더(Z-${zf(t + 3)}) 내려갑니다.`, '드릴'));
  if (d.cbore) {
    const [cd, cdp] = d.cbore;
    qs.push(mc(`자리파기(카운터보어) ø${nf(cd)} 의 바닥 Z 좌표는? (포켓 바닥에서 깊이 ${nf(cdp)})`, `Z-${zf(d1 + cdp)}`, [`Z-${zf(cdp)}`, `Z-${zf(d1)}`, `Z-${zf(d1 + cdp + 2)}`],
      `포켓 바닥 Z-${zf(d1)} 에서 ${nf(cdp)} 더 내려가므로 Z-${zf(d1 + cdp)} 입니다. ø10 엔드밀로 반지름 ${nf(cd / 2 - 5)} 원(G03 I)을 돌면 ø${nf(cd)} 이 됩니다.`, '드릴'));
  }
  // 섬 원호: 데이터는 반시계 루프 → G41 로 시계 방향으로 돌면 볼록(ccw)은 G02, 오목(cw)은 G03
  const iArcs = d.islands.flat().filter((p) => p[0] === 'A' && p[7] >= 3);
  if (iArcs.length) {
    const a = pick(iArcs);
    const g = a[8] ? 'G02' : 'G03';
    qs.push(mc(`섬 윤곽을 G41 로 <b>시계 방향</b>으로 돌 때, 중심 (${nf(a[5])}, ${nf(a[6])}) 인 R${nf(a[7])} 원호는?`, g === 'G02' ? 'G02 (시계 방향)' : 'G03 (반시계 방향)',
      [g === 'G02' ? 'G03 (반시계 방향)' : 'G02 (시계 방향)', 'G01 (직선)', 'G00 (급속)'],
      `섬을 시계 방향으로 돌면 ${a[8] ? '바깥으로 볼록한 모서리는 진행 방향과 같은 시계 방향 G02' : '안으로 오목한 원호는 반대인 반시계 방향 G03'} 입니다.`, '원호'));
  }
  const pArcs = d.pockets.flat().filter((p) => p[0] === 'A' && p[7] >= 3);
  if (pArcs.length) {
    const a = pick(pArcs);
    const g = a[8] ? 'G03' : 'G02';
    qs.push(mc(`포켓 윤곽을 G41 로 <b>반시계 방향</b>으로 돌 때, 중심 (${nf(a[5])}, ${nf(a[6])}) 인 R${nf(a[7])} 원호는?`, g === 'G03' ? 'G03 (반시계 방향)' : 'G02 (시계 방향)',
      [g === 'G03' ? 'G02 (시계 방향)' : 'G03 (반시계 방향)', 'G01 (직선)', 'G00 (급속)'],
      `포켓을 반시계 방향으로 돌면 ${a[8] ? '바깥쪽으로 둥근 모서리는 G03' : '안쪽으로 튀어나온 원호는 G02'} 입니다.`, '원호'));
  }
  if ([...d.islands, ...d.pockets].flat().some((p) => p[0] === 'E')) {
    qs.push(mc('도면의 타원 윤곽은 어떻게 프로그램합니까?', '짧은 G01 직선 여러 개로 나누어 (CAM 이용)', ['G02 하나로', 'G03 R 하나로', '가공할 수 없다'],
      'FANUC 기본 기능에는 타원 보간이 없어서, 오차가 작도록(예: 0.005mm 이하) 짧은 직선으로 나누어 G01 로 지령합니다. 모범 답안도 이렇게 만들었습니다.', '원호'));
  }
  return qs;
}

const GCODE_POOL = [
  ['G00 의 의미는?', '급속 위치 결정', ['직선 절삭', '원호 절삭', '일시 정지'], 'G00 은 깎지 않고 빠르게 이동합니다. 소재에 닿으면 충돌합니다.'],
  ['머시닝센터에서 G01 X30. F100 의 F100 단위(G94)는?', 'mm/min (분당 이송)', ['mm/rev (회전당 이송)', 'm/min (절삭속도)', 'rpm (회전수)'], '밀링(G94)에서 F 는 1분에 움직이는 거리(mm/min) 입니다.'],
  ['G17 평면에서 G02 와 G03 은? (위에서 내려다볼 때)', 'G02 시계 방향, G03 반시계 방향', ['G02 반시계, G03 시계', 'G02 직선, G03 원호', '차이 없음'], 'XY 평면(G17)을 +Z 쪽(위)에서 볼 때 G02 는 시계, G03 은 반시계 방향입니다.'],
  ['G41 의 의미는?', '공구경 보정 좌측 (진행 방향 왼쪽으로 비켜 감)', ['공구경 보정 우측', '공구 길이 보정', '보정 취소'], 'G41 은 진행 방향 왼쪽, G42 는 오른쪽, G40 은 취소입니다. 엔드밀 정회전(M03)에서 G41 은 하향 절삭이 됩니다.'],
  ['G41 D03 에서 D03 은?', '3번 공구 반지름 보정값 (여기서는 5.0)', ['공구 지름 3mm', '3번 공구 길이', '3mm 깊이'], 'D 는 공구 보정 화면의 반지름 값 번호입니다. ø10 엔드밀이면 5.0 을 넣어 둡니다.'],
  ['G43 Z50. H03 의 의미는?', '3번 공구 길이 보정을 하며 Z50. 으로 이동', ['Z 를 50mm 깎음', '3번 공구 반지름 보정', '원점 복귀'], 'G43 은 공구 길이 보정(+)입니다. H03 의 길이만큼 보정해 공구 끝이 Z50. 에 오게 합니다.'],
  ['공구경 보정(G41)을 시작·취소하는 블록에 쓸 수 있는 것은?', 'G00 또는 G01 직선 이동', ['G02/G03 원호', 'G04 휴지', 'G28 원점 복귀'], '보정의 시작(Start-up)과 취소는 직선 이동 블록에서 해야 합니다. 원호에서는 알람이 납니다.'],
  ['ø10 엔드밀(G41)로 깎을 수 있는 안쪽 모서리의 최소 반지름은?', 'R5 (공구 반지름)', ['R2', 'R10', '제한 없음'], '공구 반지름보다 작은 안쪽 R 은 공구가 들어갈 수 없어 보정 간섭 알람이 나거나 R5 로 남습니다.'],
  ['G81 G98 Z-13. R3. F80 에서 R3. 은?', 'R점: 급속으로 내려와 절삭을 시작하는 높이', ['구멍 반지름 3mm', '3번 반복', '드릴 끝 각도'], '고정 사이클은 처음 높이 → (급속) R점 → (절삭) Z → 복귀 순서로 움직입니다.'],
  ['G83 을 G81 대신 쓰는 이유는?', '깊은 구멍에서 칩을 빼며 조금씩(Q) 뚫으려고', ['구멍을 더 크게 뚫으려고', '나사를 내려고', '더 빨리 뚫으려고'], 'G83 (펙 드릴링)은 Q 만큼 들어가고 R점까지 빠지기를 반복해 칩이 막히지 않게 합니다.'],
  ['고정 사이클에서 G98 과 G99 의 차이는?', 'G98 처음 높이로, G99 R점으로 복귀', ['G98 R점으로, G99 처음 높이로', 'G98 절대, G99 증분', '차이 없음'], '구멍 사이에 장애물이 없으면 G99(R점 복귀)가 빠르고, 넘어가야 할 것이 있으면 G98 을 씁니다.'],
  ['G80 의 의미는?', '고정 사이클 취소', ['공구경 보정 취소', '프로그램 끝', '원점 복귀'], '고정 사이클은 모달이라 G80 으로 취소하지 않으면 다음 X Y 위치에서도 구멍을 뚫습니다.'],
  ['센터드릴을 먼저 쓰는 이유는?', '드릴이 미끄러지지 않도록 구멍 자리를 내려고', ['구멍을 크게 하려고', '모따기를 하려고', '공구 길이를 재려고'], '드릴 끝이 처음 닿을 때 휘거나 미끄러지지 않도록 센터드릴로 작은 원뿔 자리를 먼저 냅니다.'],
  ['T03 M06 의 의미는?', '3번 공구로 교환', ['3번 공구 보정', '3번 프로그램 호출', '주축 3번 회전'], '머시닝센터는 T 로 공구를 고르고 M06 으로 교환합니다. 교환 뒤 S_ M03 으로 주축을 다시 돌립니다.'],
  ['G91 G28 Z0. 의 의미는?', '현재 위치에서 바로 Z 기계 원점으로 복귀', ['Z0 으로 이동', '공작물 Z0 으로 복귀', '좌표계 설정'], 'G91(증분) 0 이므로 중간점이 현재 위치가 되어 바로 원점으로 올라갑니다. 공구 교환 전에 씁니다.'],
  ['G54 의 의미는?', '공작물 좌표계 1번 선택', ['공구 길이 보정', '인치 단위', '원점 복귀'], 'G54 에 소재 왼쪽 아래 윗면을 원점(X0 Y0 Z0)으로 설정해 두고 씁니다.'],
  ['360° 원(한 바퀴)을 지령하는 방법은?', 'G02 I_ J_ (R 은 쓸 수 없음)', ['G02 R_ 로', 'G01 로만', 'G03 R0. 으로'], '시작점과 끝점이 같으면 R 로는 원이 정해지지 않습니다. 시작점에서 중심까지 I(X), J(Y) 로 지령합니다.'],
  ['G02 X40. Y20. I10. J0. 에서 I10. 은?', '시작점에서 원호 중심까지 X 방향 거리', ['끝점의 X', '반지름 10 의 원을 10번', '중심의 절대 X 좌표'], 'I, J 는 시작점 기준 중심까지의 거리(증분)입니다.'],
  ['FANUC 에서 X30 처럼 소수점을 빠뜨리면?', '0.03mm 로 해석된다', ['30mm 로 해석된다', '알람이 난다', '무시된다'], '소수점이 없으면 최소 단위(0.001mm)로 읽혀 X30 = 0.03mm 입니다. 큰 사고의 원인입니다.'],
  ['엔드밀로 깎이지 않은 소재에 수직으로 들어갈 때 좋은 방법은?', '소재 밖이나 드릴 구멍에서 내려가거나, 느린 이송으로', ['G00 으로 빠르게', '주축을 멈추고', '항상 가능하므로 상관없음'], '엔드밀 바닥 날은 가운데가 약합니다. 미리 뚫은 구멍에서 내려가거나 소재 밖에서 내려간 뒤 옆으로 깎아 들어갑니다.'],
  ['M08 / M09 의 의미는?', '절삭유 ON / OFF', ['주축 ON / OFF', '프로그램 정지 / 선택 정지', '공구 교환 / 원점 복귀'], 'M08 절삭유 공급, M09 절삭유 정지.'],
];

// 도면 문제 앞 3개(소재·윤곽 깊이·드릴 위치) + 나머지 무작위 nD, G코드 nG
export function buildQuiz(d, nD = 6, nG = 4) {
  const all = drawingQuestions(d);
  const core = all.slice(0, 3);
  const rest = shuffle(all.slice(3)).slice(0, nD);
  const dq = [...core, ...all.slice(3).filter((q) => rest.includes(q))];
  const gq = shuffle(GCODE_POOL.slice()).slice(0, nG).map(([q, c, w, e]) => mc(q, c, w, e, 'G코드'));
  return [...dq, ...gq];
}

export function mountQuiz(host, d, { onFinish, onQuestion, simHref } = {}) {
  let qs = buildQuiz(d);
  let i = 0, score = 0, answered = false;
  const render = () => {
    onQuestion && onQuestion(i < qs.length ? qs[i] : null);
    if (i >= qs.length) {
      const pct = Math.round((100 * score) / qs.length);
      host.innerHTML = `<div class="quiz-end card">
        <h3>결과: ${score} / ${qs.length} (${pct}점)</h3>
        <p>${pct >= 80 ? '잘했습니다! 이제 프로그램을 작성해 보세요.' : '틀린 문제의 해설을 다시 읽고 도면을 확인해 보세요.'}</p>
        <div class="row"><button class="btn" data-a="again">다시 풀기</button><a class="btn primary" href="${simHref || '#/'}">프로그램 작성하러 가기 →</a></div></div>`;
      host.querySelector('[data-a=again]').onclick = () => { qs = buildQuiz(d); i = 0; score = 0; render(); };
      onFinish && onFinish(score, qs.length);
      return;
    }
    const q = qs[i];
    answered = false;
    host.innerHTML = `<div class="quiz card">
      <div class="quiz-top"><span class="tag">${q.tag}</span><span>${i + 1} / ${qs.length}</span><span>점수 ${score}</span></div>
      <div class="quiz-bar"><div style="width:${(100 * i) / qs.length}%"></div></div>
      <h3 class="quiz-q">${q.q}</h3>
      <div class="quiz-ch">${q.choices.map((c, k) => `<button class="choice" data-k="${k}"><b>${'①②③④'[k]}</b> ${c}</button>`).join('')}</div>
      <div class="quiz-ex" hidden></div>
      <div class="row end"><button class="btn primary" data-a="next" hidden>다음 →</button></div></div>`;
    host.querySelectorAll('.choice').forEach((b) => b.addEventListener('click', () => {
      if (answered) return;
      answered = true;
      const k = +b.dataset.k;
      const ok = k === q.answer;
      if (ok) score++;
      host.querySelector('.quiz-top span:last-child').textContent = `점수 ${score}`;
      host.querySelectorAll('.choice').forEach((x) => {
        const kk = +x.dataset.k;
        if (kk === q.answer) x.classList.add('right');
        else if (kk === k) x.classList.add('wrong');
        x.disabled = true;
      });
      const ex = host.querySelector('.quiz-ex');
      ex.hidden = false;
      ex.innerHTML = `<b>${ok ? '정답입니다 ✓' : '틀렸습니다 ✗'}</b> ${q.explain}`;
      ex.className = 'quiz-ex ' + (ok ? 'ok' : 'ng');
      const nx = host.querySelector('[data-a=next]');
      nx.hidden = false;
      nx.textContent = i + 1 < qs.length ? '다음 →' : '결과 보기';
      nx.onclick = () => { i++; render(); };
      nx.focus();
    }));
  };
  render();
}
