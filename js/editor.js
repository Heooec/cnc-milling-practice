// NC 프로그램 편집기: 줄 번호, 구문 색상, 실행 줄 표시, 오류 표시, 모바일 NC 키패드
const LH = 20; // 줄 높이(px) — CSS 와 같아야 함

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function highlightNC(line) {
  let out = '';
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '(') {
      const j = line.indexOf(')', i);
      const k = j < 0 ? line.length : j + 1;
      out += `<span class="t-cm">${esc(line.slice(i, k))}</span>`;
      i = k;
      continue;
    }
    const m = /^([A-Za-z])(\s*[-+]?[0-9.]*)/.exec(line.slice(i));
    if (m) {
      const a = m[1].toUpperCase();
      const cls = a === 'G' ? 't-g' : a === 'M' ? 't-m' : a === 'T' ? 't-t' : a === 'N' || a === 'O' ? 't-n'
        : 'XYZ'.includes(a) ? 't-xz' : 'FS'.includes(a) ? 't-fs' : 'PQRIJKDHL'.includes(a) ? 't-pq' : 't-x';
      out += `<span class="${cls}">${esc(m[0])}</span>`;
      i += m[0].length;
      continue;
    }
    if (ch === ';') { out += '<span class="t-eob">;</span>'; i++; continue; }
    if (ch === '□') { out += '<span class="t-blank">□</span>'; i++; continue; }   // 기초 연습 빈칸
    out += esc(ch);
    i++;
  }
  return out;
}

export class NCEditor {
  constructor(host, { onChange } = {}) {
    this.onChange = onChange;
    host.innerHTML = `
      <div class="ed">
        <div class="ed-gutter"><div class="ed-gin"></div></div>
        <div class="ed-main">
          <div class="ed-layer"><div class="ed-cur"></div><pre class="ed-hl" aria-hidden="true"></pre></div>
          <textarea class="ed-ta" spellcheck="false" autocapitalize="characters" autocomplete="off" autocorrect="off" wrap="off" aria-label="NC 프로그램"></textarea>
        </div>
      </div>
      <div class="kp" hidden></div>`;
    this.ta = host.querySelector('.ed-ta');
    this.hl = host.querySelector('.ed-hl');
    this.layer = host.querySelector('.ed-layer');
    this.gin = host.querySelector('.ed-gin');
    this.cur = host.querySelector('.ed-cur');
    this.kp = host.querySelector('.kp');
    this.marks = new Map();
    this.curLine = -1;
    this.ta.addEventListener('input', () => { this.render(); this.onChange && this.onChange(this.ta.value); });
    this.ta.addEventListener('scroll', () => this.sync());
    this.ta.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') { e.preventDefault(); this.insert('  '); }
    });
    this.buildKeypad();
    this.render();
  }

  get value() { return this.ta.value; }
  set value(v) { this.ta.value = v; this.render(); }

  render() {
    const lines = this.ta.value.split('\n');
    this.hl.innerHTML = lines.map((l) => highlightNC(l)).join('\n') + '\n';
    let g = '';
    for (let i = 0; i < lines.length; i++) {
      const mk = this.marks.get(i);
      g += `<div class="ed-ln${mk ? ' mk-' + mk : ''}${i === this.curLine ? ' cur' : ''}">${i + 1}</div>`;
    }
    this.gin.innerHTML = g;
    this.sync();
  }

  sync() {
    const t = this.ta.scrollTop, l = this.ta.scrollLeft;
    this.layer.style.transform = `translate(${-l}px, ${-t}px)`;
    this.gin.style.transform = `translateY(${-t}px)`;
  }

  // 실행 중인 줄 표시 (-1 이면 해제)
  setCurrent(line, scroll = true) {
    if (line === this.curLine) return;
    this.curLine = line;
    if (line < 0) { this.cur.style.display = 'none'; this.render(); return; }
    this.cur.style.display = 'block';
    this.cur.style.top = `${8 + line * LH}px`;
    this.render();
    if (scroll) this.scrollTo(line);
  }

  scrollTo(line) {
    const top = 8 + line * LH;
    const h = this.ta.clientHeight;
    if (top < this.ta.scrollTop + LH || top > this.ta.scrollTop + h - 2 * LH) {
      this.ta.scrollTop = Math.max(0, top - h / 3);
    }
  }

  // 오류·경고 줄 표시: [{line, level}]
  setMarks(list) {
    this.marks = new Map();
    const rank = { error: 3, warn: 2, info: 1 };
    for (const m of list) {
      const old = this.marks.get(m.line);
      if (!old || rank[m.level] > rank[old]) this.marks.set(m.line, m.level);
    }
    this.render();
  }

  focusLine(line) {
    const lines = this.ta.value.split('\n');
    let pos = 0;
    for (let i = 0; i < line && i < lines.length; i++) pos += lines[i].length + 1;
    this.ta.focus({ preventScroll: true });
    this.ta.setSelectionRange(pos, pos + (lines[line] || '').length);
    this.scrollTo(line);
  }

  insert(text) {
    const ta = this.ta;
    const s = ta.selectionStart, e = ta.selectionEnd;
    ta.setRangeText(text, s, e, 'end');
    ta.dispatchEvent(new Event('input'));
    ta.focus();
  }

  backspace() {
    const ta = this.ta;
    let s = ta.selectionStart, e = ta.selectionEnd;
    if (s === e && s > 0) s--;
    ta.setRangeText('', s, e, 'end');
    ta.dispatchEvent(new Event('input'));
    ta.focus();
  }

  buildKeypad() {
    const rows = [
      ['G', 'M', 'T', 'S', 'F', 'D', 'H', '⌫'],
      ['X', 'Y', 'Z', 'R', 'I', 'J', 'Q', '( )'],
      ['7', '8', '9', '4', '5', '6', '-', 'EOB'],
      ['1', '2', '3', '0', '.', ' ', '←', '→'],
    ];
    this.kp.innerHTML = rows.map((r) => `<div class="kp-row">${r.map((k) => `<button type="button" class="kp-k${k.length > 1 ? ' kp-w' : ''}" data-k="${k}">${k === ' ' ? '␣' : k}</button>`).join('')}</div>`).join('');
    this.kp.addEventListener('pointerdown', (e) => e.preventDefault()); // 포커스 유지
    this.kp.addEventListener('click', (e) => {
      const b = e.target.closest('.kp-k');
      if (!b) return;
      const k = b.dataset.k;
      const ta = this.ta;
      if (k === '⌫') this.backspace();
      else if (k === 'EOB') this.insert(';\n');
      else if (k === '( )') { this.insert('()'); ta.setSelectionRange(ta.selectionStart - 1, ta.selectionStart - 1); }
      else if (k === '←') { const p = Math.max(0, ta.selectionStart - 1); ta.setSelectionRange(p, p); ta.focus(); }
      else if (k === '→') { const p = ta.selectionEnd + 1; ta.setSelectionRange(p, p); ta.focus(); }
      else this.insert(k);
    });
  }

  setKeypad(on) {
    this.kp.hidden = !on;
    this.ta.inputMode = on ? 'none' : 'text';
  }
}
