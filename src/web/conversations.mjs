// 对话/分析记录：每次 analyze 结束后存一份，侧边栏统一管理。
// 索引在 <home>/conversations.json；完整结果在 <home>/conversations/<id>.json。
// 只存展示需要的字段，不存资源管理器整棵树。
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const INDEX = 'conversations.json';
const MAX_RECORDS = 200;
const ID_RE = /^[a-z0-9][a-z0-9-]{5,63}$/;

const dirOf = (home) => join(home, 'conversations');
const fileOf = (home, id) => join(dirOf(home), `${id}.json`);

function readIndex(home) {
  const file = join(home, INDEX);
  if (!existsSync(file)) return [];
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(data) ? data.filter((x) => x && ID_RE.test(String(x.id))) : [];
  } catch {
    return [];
  }
}

function writeIndex(home, list) {
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, INDEX), `${JSON.stringify(list, null, 2)}\n`, 'utf8');
}

function metaOf(id, payload) {
  const findings = payload.findings ?? [];
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warns = findings.filter((f) => f.severity === 'warn').length;
  const summary =
    payload.agent?.summary ||
    (payload.empty
      ? '没有解析到任何原理图页'
      : findings[0]?.subject || (findings.length === 0 ? '没有发现问题' : `${findings.length} 条问题`));
  return {
    id,
    project: payload.project || '未命名',
    path: payload.path || payload.id || null,
    createdAt: payload.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    mode: payload.agent ? 'agent' : payload.empty ? 'empty' : 'baseline',
    model: payload.agent?.provider || null,
    summary: String(summary).slice(0, 200),
    errors,
    warns,
    findings: findings.length,
    pages: (payload.pages ?? []).length,
    messages: (payload.messages ?? []).length,
    reports: payload.reports ?? null,
    clientExport: payload.clientExport ? { source: payload.clientExport.source, pages: payload.clientExport.pages?.length ?? 0 } : null,
  };
}

/** 保存一次分析，返回索引条目（含 id） */
export function saveConversation(home, payload) {
  const id = `${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
  mkdirSync(dirOf(home), { recursive: true });
  const record = { ...payload, id, createdAt: payload.createdAt || new Date().toISOString(), messages: payload.messages ?? [] };
  writeFileSync(fileOf(home, id), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  const list = readIndex(home);
  const meta = metaOf(id, record);
  list.unshift(meta);
  // 超出上限时删掉最旧的记录文件
  for (const old of list.slice(MAX_RECORDS)) {
    try {
      rmSync(fileOf(home, old.id), { force: true });
    } catch {
      /* 忽略 */
    }
  }
  writeIndex(home, list.slice(0, MAX_RECORDS));
  return meta;
}

/** 列表（最新在前） */
export function listConversations(home) {
  return readIndex(home).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

/** 读一条完整记录 */
export function readConversation(home, id) {
  if (!ID_RE.test(String(id ?? ''))) return null;
  const file = fileOf(home, id);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** 追加对话消息，并更新索引 */
export function appendMessages(home, id, messages) {
  if (!ID_RE.test(String(id ?? '')) || !Array.isArray(messages) || messages.length === 0) return false;
  const rec = readConversation(home, id);
  if (!rec) return false;
  rec.messages = [...(rec.messages ?? []), ...messages];
  writeFileSync(fileOf(home, id), `${JSON.stringify(rec, null, 2)}\n`, 'utf8');
  const list = readIndex(home);
  const i = list.findIndex((x) => x.id === id);
  if (i >= 0) {
    list[i] = metaOf(id, rec);
    writeIndex(home, list);
  }
  return true;
}

/** 更新一次分析的结果（例如误报仲裁后重写） */
export function updateConversation(home, id, patch) {
  if (!ID_RE.test(String(id ?? ''))) return false;
  const rec = readConversation(home, id);
  if (!rec) return false;
  const next = { ...rec, ...patch, updatedAt: new Date().toISOString() };
  writeFileSync(fileOf(home, id), `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  const list = readIndex(home);
  const i = list.findIndex((x) => x.id === id);
  if (i >= 0) {
    list[i] = metaOf(id, next);
    writeIndex(home, list);
  }
  return true;
}

export function removeConversation(home, id) {
  if (!ID_RE.test(String(id ?? ''))) return false;
  const list = readIndex(home);
  const next = list.filter((x) => x.id !== id);
  if (next.length === list.length) return false;
  try {
    rmSync(fileOf(home, id), { force: true });
  } catch {
    /* 忽略 */
  }
  writeIndex(home, next);
  return true;
}

export function clearConversations(home) {
  for (const item of readIndex(home)) {
    try {
      rmSync(fileOf(home, item.id), { force: true });
    } catch {
      /* 忽略 */
    }
  }
  writeIndex(home, []);
  return true;
}
