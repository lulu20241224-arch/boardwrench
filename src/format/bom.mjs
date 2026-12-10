// BOM 读取：支持 xlsx（嘉立创导出）、csv（下单导出）、json（数组的数组）。
// 统一成 { designators[], quantity, footprint, value, mpn, supplierPart, comment }
import { readFileSync } from 'node:fs';
import { extname, basename } from 'node:path';
import { readSheet } from './xlsx.mjs';

const HEADER_ALIASES = {
  designator: ['designator', 'designators', 'reference', 'references', 'ref', '位号', '器件位号'],
  quantity: ['quantity', 'qty', '数量'],
  footprint: ['footprint', 'package', '封装'],
  value: ['value', 'comment', '值', '参数', '规格'],
  mpn: ['manufacturer part', 'mpn', '制造商型号', '厂家型号'],
  supplierPart: ['supplier part', 'lcsc', 'lcsc part', '立创料号', '商品编号'],
  manufacturer: ['manufacturer', '制造商', '厂家'],
};

function pick(headers, key) {
  const aliases = HEADER_ALIASES[key];
  const normalized = headers.map((h) => String(h ?? '').trim().toLowerCase());
  // 按别名优先级找，而不是按列顺序：
  // 有的 BOM 同时有 Comment 与 Value 两列（Comment 常是 "Inductor"、Value 是 "35mH"），
  // 按列顺序会把 Comment 当成值，CH-03 就会报一堆假「值不一致」。
  for (const alias of aliases) {
    const i = normalized.indexOf(alias);
    if (i >= 0) return i;
  }
  return -1;
}

/** 把 `C1,C4` / `R1-R4` / `C1、C4` 拆成位号数组 */
export function splitDesignators(cell) {
  if (!cell) return [];
  const out = [];
  for (const part of String(cell).split(/[,，;；、\s]+/)) {
    const token = part.trim();
    if (!token) continue;
    const range = token.match(/^([A-Za-z+]+)(\d+)-([A-Za-z+]*)(\d+)$/);
    if (range) {
      const [, p1, n1, p2, n2] = range;
      const prefix = p2 || p1;
      if (prefix === p1) {
        for (let i = Number(n1); i <= Number(n2); i += 1) out.push(`${p1}${i}`);
        continue;
      }
    }
    out.push(token);
  }
  return out;
}

/**
 * @param {string[][]} rows 原始二维表
 * @param {string} file
 */
function fromRows(rows, file) {
  // 表头行：第一行里能认出 Designator 的那行
  let headerIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 10); i += 1) {
    if (pick(rows[i], 'designator') >= 0) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) {
    return { file, rows: [], problems: [{ message: 'BOM 里找不到 Designator 列', line: 1 }] };
  }

  const headers = rows[headerIdx];
  const idx = {
    designator: pick(headers, 'designator'),
    quantity: pick(headers, 'quantity'),
    footprint: pick(headers, 'footprint'),
    value: pick(headers, 'value'),
    mpn: pick(headers, 'mpn'),
    supplierPart: pick(headers, 'supplierPart'),
    manufacturer: pick(headers, 'manufacturer'),
  };

  const items = [];
  for (let i = headerIdx + 1; i < rows.length; i += 1) {
    const row = rows[i];
    const cell = (k) => (idx[k] >= 0 ? String(row[idx[k]] ?? '').trim() : '');
    const designators = splitDesignators(cell('designator'));
    if (designators.length === 0) continue;
    items.push({
      line: i + 1,
      designators,
      quantity: cell('quantity') ? Number(cell('quantity')) : designators.length,
      footprint: cell('footprint'),
      value: cell('value'),
      mpn: cell('mpn'),
      supplierPart: cell('supplierPart'),
      manufacturer: cell('manufacturer'),
    });
  }
  return { file, items, problems: [] };
}

function fromCsv(text, file) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') cell += ch;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return fromRows(rows, file);
}

/**
 * 读一个 BOM 文件，自动识别格式。
 * @param {string} path
 */
export function readBom(path) {
  const ext = extname(path).toLowerCase();
  if (ext === '.xlsx') return fromRows(readSheet(readFileSync(path)), path);

  const text = readFileSync(path, 'utf8');
  if (ext === '.json') {
    const data = JSON.parse(text);
    if (!Array.isArray(data)) throw new Error(`${basename(path)} 不是数组形式的 BOM`);
    return fromRows(data.map((r) => (Array.isArray(r) ? r.map(String) : [String(r)])), path);
  }
  return fromCsv(text, path);
}

/** 位号 → BOM 行 */
export function indexByDesignator(bom) {
  const map = new Map();
  for (const item of bom.items ?? []) {
    for (const d of item.designators) {
      if (!map.has(d)) map.set(d, item);
    }
  }
  return map;
}
