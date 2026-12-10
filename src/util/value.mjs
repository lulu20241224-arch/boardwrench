// 器件值归一化。`0.1uF` 与 `100nF` 是同一个值，`10K` 与 `10k` 也是。
// 只有两边都能解析成数值时才做数值比较，否则退回字符串比较——不猜。

const MULT = { p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9 };

/**
 * @param {string} text
 * @returns {{kind:'resistance'|'capacitance'|'inductance'|'voltage'|'unknown', value:number}|null}
 */
export function parseValue(text) {
  if (!text) return null;
  const s = String(text).trim().replace(/\s+/g, '');
  if (!s) return null;

  // 4R7 / 1R0：R 当小数点（IPC 常见写法，BOM 与原理图常不一致）
  let m = s.match(/^(\d+)[Rr](\d+)(F|H|R|Ω)?$/);
  if (m) {
    const num = Number(`${m[1]}.${m[2]}`);
    const suffix = m[3];
    if (suffix === 'H') return { kind: 'inductance', value: num };
    if (suffix === 'F') return { kind: 'capacitance', value: num };
    return { kind: 'resistance', value: num };
  }

  // 4n7 / 2u2 / 4k7：字母当小数点。k/M 是电阻，p/n/u 是电容（后面接 H 则是电感）
  m = s.match(/^(\d+)([pnuµmkKM])(\d+)(F|H|R|Ω)?$/);
  if (m) {
    const mult = MULT[m[2]];
    const num = Number(`${m[1]}.${m[3]}`);
    const suffix = m[4];
    if (suffix === 'H') return { kind: 'inductance', value: num * mult };
    if (suffix === 'F') return { kind: 'capacitance', value: num * mult };
    if (suffix === 'R' || suffix === 'Ω') return { kind: 'resistance', value: num * mult };
    return { kind: /[kKM]/.test(m[2]) ? 'resistance' : 'capacitance', value: num * mult };
  }

  // 100nF / 0.1uF / 10uF / 10mH
  m = s.match(/^(\d+(?:\.\d+)?)([pnuµmkKM]?)(F|H)$/);
  if (m) {
    const mult = m[2] ? MULT[m[2]] : 1;
    return { kind: m[3] === 'F' ? 'capacitance' : 'inductance', value: Number(m[1]) * mult };
  }

  // 100u / 10n / 2p：省略 F 的电容写法（BOM 里常见）
  m = s.match(/^(\d+(?:\.\d+)?)([pnuµ])$/);
  if (m) return { kind: 'capacitance', value: Number(m[1]) * MULT[m[2]] };

  // 10K / 4.7k / 1M / 4700 / 0R（K/M 单独出现按电阻）
  m = s.match(/^(\d+(?:\.\d+)?)([kKmM]?)(?:R|Ω|OHM|OHMS)?$/i);
  if (m) {
    const mult = m[2] ? MULT[m[2]] : 1;
    return { kind: 'resistance', value: Number(m[1]) * mult };
  }

  // 3.3V / 12V
  m = s.match(/^(\d+(?:\.\d+)?)V$/i);
  if (m) return { kind: 'voltage', value: Number(m[1]) };

  return null;
}

/**
 * 两个值是否等价。都用字符串比会漏掉 0.1uF=100nF，都用数值比会漏掉型号字符串。
 * @param {string} a
 * @param {string} b
 * @returns {boolean|null} null 表示"无法比较"
 */
export function sameValue(a, b) {
  const na = String(a ?? '').trim();
  const nb = String(b ?? '').trim();
  if (!na || !nb) return null;
  if (na.toLowerCase() === nb.toLowerCase()) return true;

  const pa = parseValue(na);
  const pb = parseValue(nb);
  if (pa && pb && pa.kind === pb.kind) {
    const diff = Math.abs(pa.value - pb.value);
    const base = Math.max(Math.abs(pa.value), Math.abs(pb.value), Number.EPSILON);
    return diff / base < 0.01;
  }
  return false;
}

/** 料号/型号比较：去掉空格与大小写差异 */
export function sameCode(a, b) {
  const na = String(a ?? '').trim();
  const nb = String(b ?? '').trim();
  if (!na || !nb) return null;
  const norm = (s) => s.toLowerCase().replace(/\s+/g, '');
  if (norm(na) === norm(nb)) return true;
  // 一方是另一方的子串（例如 AMS1117-3.3V 与 AMS1117-3.3V_C5120765）
  const [short, long] = na.length <= nb.length ? [norm(na), norm(nb)] : [norm(nb), norm(na)];
  return short.length >= 4 && long.includes(short);
}
