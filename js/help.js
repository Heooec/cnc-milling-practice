// G코드 도움말 화면 (머시닝센터 · 밀링)
import { TOOLS, OFFSET_H, OFFSET_D } from './nc/interp.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const p2 = (n) => String(n).padStart(2, '0');

export function helpHtml(sample) {
  const G = [
    ['G00', '급속 위치 결정', '<code>G00 X35. Y35.;</code> 깎지 않는 이동. 소재에 닿으면 충돌 알람.'],
    ['G01', '직선 절삭', '<code>G01 X45. Y20. F100;</code> F = 분당 이송(mm/min).'],
    ['G02 / G03', '원호 (시계 / 반시계)', '위(+Z)에서 내려다본 방향. <code>G02 X50. Y15. R20.;</code> 또는 <code>G02 X50. Y15. I20. J0.;</code> 한 바퀴는 <code>G02 I18.;</code> (R 불가). 180° 가 넘는 원호는 I, J 를 쓰거나 R 을 − 로.'],
    ['G04', '일시 정지', '<code>G04 P1000;</code> = 1초'],
    ['G17', 'XY 평면', '기본 평면. 원호는 G17 만 지원합니다.'],
    ['G28', '기계 원점 복귀', '<code>G91 G28 Z0.;</code> 현재 위치에서 바로 Z 원점으로. 공구 교환 전에 씁니다.'],
    ['G40 / G41 / G42', '공구경 보정 취소 / 좌측 / 우측', '<code>G41 G01 X5. Y0. D03;</code> 진행 방향 왼쪽으로 D03(=5.0)만큼 비켜 감. 시작·취소는 G00/G01 직선 블록에서.'],
    ['G43 / G49', '공구 길이 보정 / 취소', '<code>G43 Z50. H03;</code> H03 길이로 보정해 공구 끝이 Z50. 에 옵니다. H 번호 = 공구 번호.'],
    ['G54', '공작물 좌표계', '소재 왼쪽 아래 모서리 윗면 = X0 Y0 Z0 으로 설정되어 있습니다.'],
    ['G80', '고정 사이클 취소', '<code>G80 G00 Z50.;</code>'],
    ['G81', '드릴 사이클', '<code>G81 G98 Z-3. R3. F100;</code> R점까지 급속 → Z 까지 절삭 → 복귀. 센터드릴·얕은 구멍.'],
    ['G83', '펙 드릴 사이클', '<code>G83 G98 Z-24. R3. Q3. F80;</code> Q 만큼 들어갔다 R점으로 빠지기를 반복. 깊은 구멍.'],
    ['G73 / G82 / G85 / G86', '고속 펙 / 바닥 휴지 / 보링', 'G73 Q(짧게 후퇴), G82 P(바닥 정지 ms), G85 절삭 복귀, G86 급속 복귀.'],
    ['G90 / G91', '절대 / 증분', '보통 G90. <code>G91 G28 Z0.;</code> 처럼 원점 복귀 때만 G91.'],
    ['G98 / G99', '사이클 복귀 높이', 'G98 = 처음 높이로, G99 = R점으로.'],
  ];
  const M = [
    ['M03 / M04 / M05', '주축 정회전 / 역회전 / 정지 (공구 교환 M06 뒤에는 다시 M03)'],
    ['M06', '공구 교환 <code>T03 M06;</code> (Z 가 원점이 아니면 시뮬레이터가 자동으로 올림)'],
    ['M08 / M09', '절삭유 ON / OFF'],
    ['M00 / M01', '프로그램 정지 / 선택 정지 (시뮬레이터: 멈춤)'],
    ['M98 / M99', '보조 프로그램 호출 / 복귀 <code>M98 P1000 L2;</code>'],
    ['M30', '프로그램 끝'],
  ];
  const prog = sample.program.replace(/\n$/, '');
  return `<div class="help">
  <nav aria-label="도움말 목차">
    <a href="#/help" data-j="h-coord">좌표계와 원점</a>
    <a href="#/help" data-j="h-tool">공구와 보정</a>
    <a href="#/help" data-j="h-flow">프로그램 순서</a>
    <a href="#/help" data-j="h-g">G코드</a>
    <a href="#/help" data-j="h-m">M코드 · T · S · F</a>
    <a href="#/help" data-j="h-comp">G41 공구경 보정</a>
    <a href="#/help" data-j="h-cyc">드릴 사이클</a>
    <a href="#/help" data-j="h-sim">시뮬레이터 사용법</a>
    <a href="#/help" data-j="h-grade">채점 기준</a>
    <a href="#/help" data-j="h-err">자주 하는 실수</a>
  </nav>
  <div>
  <section class="card" id="h-coord"><h2>좌표계와 원점</h2>
    <ul>
      <li>원점 <b>X0 Y0 Z0 = 소재 왼쪽 아래 모서리의 윗면</b> (G54). 오른쪽이 +X, 위쪽(도면 위)이 +Y, 위로 올라가는 쪽이 +Z.</li>
      <li>소재 윗면이 Z0 이므로 깊이 5 를 깎으려면 <code>Z-5.</code>. 소재 바닥은 Z−(두께).</li>
      <li>도면의 치수는 대부분 소재 왼쪽 끝·아래 끝에서 잰 값 그대로 X, Y 좌표가 됩니다.</li>
      <li>소재 크기는 도면 바깥 치수(가로 × 세로 × 두께)입니다. 바깥 둘레는 이미 다듬어져 있다고 가정합니다.</li>
    </ul></section>

  <section class="card" id="h-tool"><h2>공구와 보정 (이 사이트 기준)</h2>
    <table class="gtable"><tbody>${Object.entries(TOOLS).map(([n, t]) => `<tr><td>T${p2(n)}</td><td><b>${t.name}</b> — 길이 보정 H${p2(n)} = ${OFFSET_H[n]}, 반지름 보정 D${p2(n)} = ${OFFSET_D[n].toFixed(1)}${t.kind === 'flat' ? `, 날 길이 ${t.flute}` : `, 끝 각도 ${t.angle}°`}</td></tr>`).join('')}</tbody></table>
    <p class="small">권장 조건: 센터드릴 S1500 F100 · 드릴 S1000 F80 (Q3) · 엔드밀 S1100 F100, 내려갈 때 F50.</p></section>

  <section class="card" id="h-flow"><h2>프로그램 순서 (모범 답안: 도면 ${sample.no})</h2>
    <p class="small muted">센터드릴(G81) → 드릴 관통(G83) → 엔드밀: 섬 윤곽 G41 정삭(시계 방향) → 남은 곳 직선 잔삭 → 포켓(드릴 구멍으로 내려가 G41 반시계 방향) 순서입니다.</p>
    <pre>${esc(prog)}</pre></section>

  <section class="card" id="h-g"><h2>G코드 (시뮬레이터 지원)</h2>
    <table class="gtable"><tbody>${G.map(([c, n, e]) => `<tr><td>${c}</td><td><b>${n}</b><br><span class="small">${e}</span></td></tr>`).join('')}</tbody></table>
    <p class="small muted">G18·G19 원호, G84 태핑, G20(인치), ,C / ,R 자동 모서리는 지원하지 않습니다.</p></section>

  <section class="card" id="h-m"><h2>M코드 · T · S · F</h2>
    <table class="gtable"><tbody>${M.map(([c, n]) => `<tr><td>${c}</td><td>${n}</td></tr>`).join('')}
      <tr><td>S</td><td>주축 회전수 (rpm)</td></tr>
      <tr><td>F</td><td>분당 이송 (mm/min)</td></tr>
      <tr><td>소수점</td><td><b>X35</b> 처럼 소수점이 없으면 0.035mm 로 해석됩니다! 좌표·깊이·R·Q 에는 반드시 <b>X35.</b> 처럼 소수점. G04 의 P 는 소수점 없이 ms.</td></tr>
    </tbody></table></section>

  <section class="card" id="h-comp"><h2>G41 공구경 보정</h2>
<pre>G00 X75. Y37.5;           (소재 밖)
G01 Z-5. F50;              (소재 밖에서 내려감)
G41 G01 X66. Y37.5 D03 F100; (보정 시작: 첫 변 위의 점으로)
G01 X66. Y14.;             (도면 좌표 그대로 섬 둘레를 시계 방향으로)
 …
G01 X66. Y37.5;            (한 바퀴 돌아 처음 점)
G40 G01 X75. Y37.5;        (보정 취소하며 빠져나옴)</pre>
    <ul>
      <li><b>섬(남기는 곳) 바깥</b>은 <b>시계 방향</b>, <b>포켓(안쪽)</b>은 <b>반시계 방향</b>으로 돌면 G41(왼쪽)이 깎는 쪽이 됩니다.</li>
      <li>공구 반지름(5)보다 작은 안쪽 R, 공구 지름(10)보다 좁은 홈·계단은 깎을 수 없어 <b>보정 간섭</b> 알람이 납니다.</li>
      <li>보정을 시작·취소하는 블록은 G00/G01 직선. 보정 중에는 고정 사이클·공구 교환·G28 을 쓸 수 없습니다.</li>
      <li>윤곽 한 바퀴로 다 깎이지 않는 넓은 곳은 <b>보정 없이(공구 중심 좌표)</b> 직선으로 더 깎습니다 (모범 답안의 "잔삭").</li>
      <li>CAM 으로 만든 공구 중심 좌표 프로그램(G41 없이)도 그대로 돌아갑니다.</li>
    </ul></section>

  <section class="card" id="h-cyc"><h2>드릴 사이클</h2>
<pre>T01 M06;                       (센터드릴)
G90 G54 G00 X35. Y35.;
S1500 M03;
G43 Z50. H01 M08;
G81 G98 Z-3. R3. F100;          (자리 내기)
G80 G00 Z50. M09;
G91 G28 Z0.;
T02 M06;                       (ø8 드릴)
G90 G54 G00 X35. Y35.;
S1000 M03;
G43 Z50. H02 M08;
G83 G98 Z-24. R3. Q3. F80;      (두께 21 + 3 관통, 3mm 씩)
G80 G00 Z50. M09;</pre>
    <p class="small">드릴 끝은 118° 원뿔이라 끝에서 약 2.4mm 위부터 ø8 이 됩니다. 관통하려면 바닥보다 3mm 정도 더 내려갑니다. 구멍이 여러 개면 사이클 다음 줄에 위치만(<code>X38.;</code>) 쓰면 됩니다.</p></section>

  <section class="card" id="h-sim"><h2>시뮬레이터 사용법</h2>
    <ul>
      <li><b>▶ 실행</b>(또는 Ctrl+Enter): 애니메이션. <b>⏭ 한 블록</b>: 한 줄씩. <b>⏩ 끝까지</b>: 바로 끝내고 채점.</li>
      <li>위 화면: 위에서 본 소재. 색이 진할수록 깊습니다. 파란 점선 = 도면 윤곽, 보라 점선(지령 경로) = 보정 전 프로그램 좌표.</li>
      <li>아래 화면: <b>단면</b>(주황 선 위치에서 자른 모습). 위 화면을 짧게 누르면 그 Y 위치로 바뀝니다.</li>
      <li>마우스 휠/두 손가락으로 확대, 드래그로 이동, 더블클릭으로 맞춤. 메시지를 누르면 해당 줄로 이동합니다.</li>
      <li>채점 뒤 빨강 = 더 깎임(도면보다 깊게), 노랑 = 덜 깎임(남아 있음).</li>
    </ul></section>

  <section class="card" id="h-grade"><h2>채점 기준</h2>
    <ul>
      <li>알람 없이 M30 까지 실행.</li>
      <li>윤곽·포켓 바닥 깊이 ±0.03, 형상은 0.1mm 칸마다 도면과 비교 (경계선 0.2mm 는 제외).</li>
      <li>ø10 엔드밀이 들어갈 수 없는 안쪽 모서리(R5 보다 작은 곳)는 남아도 됩니다.</li>
      <li>ø8 구멍은 관통, 자리파기는 깊이와 모양을 봅니다. 점수 = 통과 항목 비율.</li>
    </ul></section>

  <section class="card" id="h-err"><h2>자주 하는 실수</h2>
    <ul>
      <li>소수점 누락 (<code>Z-5</code> → −0.005mm).</li>
      <li>공구 교환 뒤 M03 을 다시 안 씀, G43 H 번호와 공구 번호가 다름.</li>
      <li>G00 으로 소재 안을 지나감 → 충돌. 내려가기 전에 Z 를 올리고, 깎는 이동은 G01.</li>
      <li>G41/G42 를 반대로, 섬을 반시계 방향으로 돌아 공구가 섬 안쪽을 깎음.</li>
      <li>G02/G03 반대로, 180° 넘는 원호를 R(+)로.</li>
      <li>G80 없이 다음 이동 → 사이클이 계속되어 엉뚱한 곳에 구멍.</li>
    </ul></section>
  </div></div>`;
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-j]');
  if (!a) return;
  e.preventDefault();
  const el = document.getElementById(a.dataset.j);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
