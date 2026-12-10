// .eprj2 / .eprj 读取（SQLite 单文件工程）。
//
// 结构（实测）：
//   documents  表     docType 1 = 原理图页(SCH)，docType 3 = PCB，dataStr = "base64" + gzip + 文本
//   components 表     库条目，docType 2 = 符号(SYMBOL)，docType 4 = 封装(FOOTPRINT)，同样是 base64+gzip
//   devices 表        器件（型号），属性在 attributes 表里按 device_uuid 挂
//   coppers / texts   早期版本存 PCB / 文本，同样 dataStr
//
// 解出来的文本是 **v2 的 JSON 行格式**（不是 .eprj3 的 `{outer}||{inner}|` 记录流）：
//   首行 ["DOCTYPE","SCH","1.1"]，之后每行一个 JSON 数组，第 0 个元素是类型。
//
// 依赖 Node 内置 node:sqlite（Node >= 22.5），不需要任何 npm 包。
import { gunzipSync } from 'node:zlib';
import { existsSync, statSync } from 'node:fs';

let sqliteModule = null;
async function loadSqlite() {
  if (sqliteModule) return sqliteModule;
  sqliteModule = await import('node:sqlite');
  return sqliteModule;
}

/** 解 dataStr：可选 "base64" 前缀 + base64 编码的 gzip */
export function decodeDataStr(dataStr) {
  if (dataStr == null) return null;
  let s = String(dataStr);
  if (s.startsWith('base64')) s = s.slice(6);
  let buf;
  try {
    buf = Buffer.from(s, 'base64');
  } catch {
    return null;
  }
  // gzip 魔数 1f 8b
  if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    try {
      return gunzipSync(buf).toString('utf8');
    } catch {
      return null;
    }
  }
  // 少数情况可能没压缩
  return buf.toString('utf8');
}

/** 把 v2 JSONL 文本解析成 [{type, args, line}] */
export function parseV2(text) {
  const rows = [];
  const problems = [];
  const lines = String(text).split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i].trim();
    if (!raw) continue;
    let arr;
    try {
      arr = JSON.parse(raw);
    } catch {
      problems.push({ line: i + 1, code: 'BAD_JSON', message: '这一行不是合法 JSON' });
      continue;
    }
    if (!Array.isArray(arr) || typeof arr[0] !== 'string') {
      problems.push({ line: i + 1, code: 'NOT_ARRAY', message: '这一行不是 [类型, ...] 形式' });
      continue;
    }
    rows.push({ type: arr[0], args: arr.slice(1), line: i + 1, raw: arr });
  }
  return { rows, problems, doctype: rows.find((r) => r.type === 'DOCTYPE')?.args?.[0] ?? null };
}

const SCH = 1;
const PCB = 3;
const SYMBOL = 2;
const FOOTPRINT = 4;

/**
 * 打开一个 .eprj2 / .eprj 文件，返回工程结构与诊断信息。
 * @param {string} path
 */
export async function readEprj2(path) {
  if (!existsSync(path)) throw new Error(`文件不存在：${path}`);
  const { DatabaseSync } = await loadSqlite();
  const db = new DatabaseSync(path, { readOnly: true });

  const tables = new Set(
    db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name),
  );
  const count = (t) => {
    if (!tables.has(t)) return 0;
    try {
      return db.prepare(`SELECT count(*) AS n FROM "${t}"`).get().n;
    } catch {
      return 0;
    }
  };

  const project = tables.has('projects') ? db.prepare('SELECT * FROM projects LIMIT 1').get() : null;

  /** documents：原理图页 / PCB */
  const pages = [];
  const pcbs = [];
  if (tables.has('documents')) {
    for (const row of db.prepare('SELECT uuid,title,docType,dataStr FROM documents').all()) {
      const text = decodeDataStr(row.dataStr);
      if (!text) continue;
      const parsed = parseV2(text);
      const item = { uuid: row.uuid, title: row.title, docType: Number(row.docType), text, ...parsed };
      if (item.docType === SCH) pages.push(item);
      else if (item.docType === PCB) pcbs.push(item);
    }
  }

  /** 库：符号与封装 */
  const symbols = new Map();
  const footprints = new Map();
  if (tables.has('components')) {
    for (const row of db.prepare('SELECT uuid,title,docType,dataStr FROM components').all()) {
      const type = Number(row.docType);
      if (type !== SYMBOL && type !== FOOTPRINT) continue;
      const text = decodeDataStr(row.dataStr);
      if (!text) continue;
      const item = { uuid: row.uuid, title: row.title, text, ...parseV2(text) };
      if (type === SYMBOL) symbols.set(row.uuid, item);
      else footprints.set(row.uuid, item);
    }
  }
  // 少数工程把符号放在 components_tmp
  if (tables.has('components_tmp')) {
    for (const row of db.prepare('SELECT uuid,title,docType,dataStr FROM components_tmp').all()) {
      if (Number(row.docType) !== SYMBOL) continue;
      if (symbols.has(row.uuid)) continue;
      const text = decodeDataStr(row.dataStr);
      if (!text) continue;
      symbols.set(row.uuid, { uuid: row.uuid, title: row.title, text, ...parseV2(text) });
    }
  }

  /** 器件（型号）及其属性 */
  const devices = new Map();
  if (tables.has('devices')) {
    for (const row of db.prepare('SELECT uuid,title FROM devices').all()) {
      devices.set(row.uuid, { uuid: row.uuid, title: row.title, attrs: {} });
    }
  }
  if (tables.has('attributes')) {
    for (const row of db.prepare('SELECT key,value,device_uuid FROM attributes').all()) {
      const d = devices.get(row.device_uuid);
      if (!d) continue;
      d.attrs[row.key] = row.value;
    }
  }

  const diagnostics = {
    path,
    size: statSync(path).size,
    projectName: project ? project.name || null : null,
    tables: {
      documents: count('documents'),
      components: count('components'),
      devices: count('devices'),
      attributes: count('attributes'),
      coppers: count('coppers'),
      texts: count('texts'),
      schematics: count('schematics'),
      history_data: count('history_data'),
    },
    schPages: pages.length,
    pcbs: pcbs.length,
    symbols: symbols.size,
    footprints: footprints.size,
  };

  db.close();

  return { ...diagnostics, pages, pcbs, symbols, footprints, devices, hasDesign: pages.length > 0 };
}

/** 只读诊断，不解库文档，快 */
export async function inspectEprj2(path) {
  const { DatabaseSync } = await loadSqlite();
  const db = new DatabaseSync(path, { readOnly: true });
  const tables = new Set(
    db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name),
  );
  const count = (t) => {
    if (!tables.has(t)) return 0;
    try {
      return db.prepare(`SELECT count(*) AS n FROM "${t}"`).get().n;
    } catch {
      return 0;
    }
  };
  const project = tables.has('projects') ? db.prepare('SELECT uuid,name FROM projects LIMIT 1').get() : null;
  const docTypes = {};
  if (tables.has('documents')) {
    for (const r of db.prepare('SELECT docType,count(*) n FROM documents GROUP BY docType').all()) {
      docTypes[r.docType] = r.n;
    }
  }
  const out = {
    path,
    size: statSync(path).size,
    projectName: project?.name ?? null,
    projectUuid: project?.uuid ?? null,
    documents: count('documents'),
    docTypes,
    components: count('components'),
    devices: count('devices'),
    attributes: count('attributes'),
    coppers: count('coppers'),
    texts: count('texts'),
    history: count('history_data'),
  };
  db.close();
  out.hasDesign = out.documents > 0 || out.coppers > 0 || out.texts > 0;
  return out;
}

export const DOC_TYPES = { SCH, PCB, SYMBOL, FOOTPRINT };
