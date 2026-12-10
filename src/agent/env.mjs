// Agent 能读的文件边界：只允许工程目录内（或 eprj2 的解码文本），
// 所有行号都按 1 起。证据校验与 read_lines 共用同一套，避免两处口径不同。
import { readFileSync, statSync, existsSync } from 'node:fs';
import { resolve, sep, isAbsolute, relative } from 'node:path';

const MAX_LINE = 400;

export function createEnv({ dir, files = [], virtualFiles = null }) {
  const root = resolve(dir);
  const cache = new Map();

  const display = (file) => {
    if (!file) return '';
    if (virtualFiles?.has(file)) {
      const [real] = String(file).split('#');
      return isAbsolute(real) ? relative(root, real).split(sep).join('/') + '#' + String(file).split('#')[1] : String(file).replace(/\\/g, '/');
    }
    const abs = isAbsolute(file) ? resolve(file) : resolve(root, file);
    return relative(root, abs).split(sep).join('/');
  };

  /** 把模型给的路径变成可读的 key：先直接试，再试相对路径，最后按唯一 basename 匹配 */
  const resolveFile = (file) => {
    if (!file) return null;
    const raw = String(file).trim().replace(/\\/g, '/');
    const tries = [raw, display(raw)];
    for (const t of tries) {
      if (t && linesOf(t)) return t;
    }
    // 模型有时只给文件名。只有在工程里唯一时才接受，重名就拒绝（宁可丢掉结论）。
    const base = raw.split('/').pop();
    const hits = knownNames.get(base) ?? [];
    if (hits.length === 1) return hits[0];
    return null;
  };

  function linesOf(file) {
    if (!file) return null;
    const key = String(file);
    if (virtualFiles?.has(key)) {
      if (!cache.has(key)) cache.set(key, String(virtualFiles.get(key)).split(/\r?\n/));
      return cache.get(key);
    }
    const abs = isAbsolute(key) ? resolve(key) : resolve(root, key);
    if (abs !== root && !abs.startsWith(root + sep)) return null;
    if (!existsSync(abs)) return null;
    try {
      if (!statSync(abs).isFile()) return null;
      if (!cache.has(abs)) cache.set(abs, readFileSync(abs, 'utf8').split(/\r?\n/));
      return cache.get(abs);
    } catch {
      return null;
    }
  }

  const knownNames = new Map();
  const addName = (path) => {
    const p = String(path).replace(/\\/g, '/');
    const base = p.split('/').pop().split('#')[0];
    if (!base) return;
    const list = knownNames.get(base) ?? [];
    if (!list.includes(p)) list.push(p);
    knownNames.set(base, list);
  };
  for (const f of files) addName(display(f));
  if (virtualFiles) for (const k of virtualFiles.keys()) addName(display(k));

  /** 取一段行，附带行号；超长截断 */
  const readRange = (file, start = 1, end = 40) => {
    const key = resolveFile(file);
    if (!key) return null;
    const lines = linesOf(key);
    if (!lines) return null;
    const s = Math.max(1, Math.min(Number(start) || 1, lines.length));
    const e = Math.max(s, Math.min(Number(end) || s + 39, s + 79, lines.length));
    const out = [];
    for (let n = s; n <= e; n += 1) {
      const text = lines[n - 1] ?? '';
      out.push({ n, text: text.length > MAX_LINE ? `${text.slice(0, MAX_LINE)}…` : text });
    }
    return { file: key, start: s, end: e, total: lines.length, lines: out };
  };

  return {
    dir: root,
    display,
    resolveFile,
    linesOf,
    readRange,
    /** 校验一条证据：文件可读、行号在范围内、该行不是空行 */
    checkEvidence(file, line) {
      const key = resolveFile(file);
      if (!key) return { ok: false, reason: `找不到文件或文件名不唯一：${file}` };
      const lines = linesOf(key);
      const n = Number(line);
      if (!Number.isInteger(n) || n < 1 || n > lines.length) return { ok: false, reason: `行号越界：${file}:${line}（共 ${lines.length} 行）` };
      const text = String(lines[n - 1] ?? '').trim();
      if (!text) return { ok: false, reason: `该行是空行：${file}:${n}` };
      return { ok: true, file: key, line: n, text: text.slice(0, 200) };
    },
  };
}
