// FANUC 머시닝센터(밀링) NC 프로그램 파서
// 블록 = ';' 또는 줄바꿈으로 구분, ( ) 안은 주석, '%' 무시, '/' 블록 스킵(무시하지 않고 경고)

const LETTERS = new Set('ONGMTSFXYZRIJKPQDHL'.split(''));

export function parseProgram(text) {
  const blocks = [];
  const messages = [];
  const lines = (text || '').replace(/\r/g, '').split('\n');
  lines.forEach((raw, li) => {
    // 주석 제거
    let s = '';
    let comment = '';
    let depth = 0;
    for (const ch of raw) {
      if (ch === '(') { depth++; continue; }
      if (ch === ')') { if (depth > 0) depth--; continue; }
      if (depth > 0) comment += ch; else s += ch;
    }
    if (depth > 0) messages.push({ level: 'warn', line: li, text: '주석 괄호 ")" 가 닫히지 않았습니다.' });
    const parts = s.split(';');
    parts.forEach((part, pi) => {
      const t = part.trim().toUpperCase();
      if (!t || t === '%') {
        if (pi === 0 && comment.trim() && !t) blocks.push({ line: li, words: [], comment: comment.trim(), text: '' });
        return;
      }
      const blk = { line: li, words: [], comment: pi === 0 ? comment.trim() : '', text: t, errors: [] };
      let i = 0;
      const str = t.replace(/\s+/g, ' ');
      while (i < str.length) {
        const ch = str[i];
        if (ch === ' ' || ch === '%') { i++; continue; }
        if (ch === '/' && i === 0) { blk.skip = true; i++; continue; }
        if (ch === ',') {
          blk.errors.push(',C / ,R (모서리 자동 모따기·라운드) 지령은 지원하지 않습니다. 좌표로 직접 지령하세요.');
          i++;
          continue;
        }
        if (!/[A-Z]/.test(ch)) {
          blk.errors.push(`알 수 없는 문자 "${ch}"`);
          i++;
          continue;
        }
        let j = i + 1;
        while (j < str.length && str[j] === ' ') j++;
        let k = j;
        while (k < str.length && /[0-9.+\-]/.test(str[k])) k++;
        const num = str.slice(j, k);
        if (!LETTERS.has(ch)) blk.errors.push(`지원하지 않는 주소 "${ch}"`);
        if (!num || !/^[+-]?(\d+\.?\d*|\.\d+)$/.test(num)) {
          blk.errors.push(`"${ch}" 뒤에 숫자가 없거나 잘못되었습니다 ("${ch}${num}")`);
        } else {
          blk.words.push({ a: ch, raw: num, v: parseFloat(num), dot: num.includes('.') });
        }
        i = k;
      }
      const n = blk.words.find((w) => w.a === 'N');
      if (n) blk.N = Math.round(n.v);
      blocks.push(blk);
    });
  });
  return { blocks, messages };
}

// 블록에서 주소 값 꺼내기 (같은 주소 여러 개면 마지막)
export function word(blk, a) {
  let w = null;
  for (const x of blk.words) if (x.a === a) w = x;
  return w;
}

export function words(blk, a) {
  return blk.words.filter((x) => x.a === a);
}
