// .eprj3 文件夹读取：把工程目录里的记录流拆成文档。
//
// 记录格式（实测）：每一行是 `<外层 JSON>||<内层 JSON>|`
//   外层 {type, id, ticket}：最终一致性的元数据
//   内层 原子数据；内层为空字符串表示这条记录被删除
// 合并规则：同 type+id 保留 ticket 更大者；ticket 相同保留文档头 client 更小者。
//
// 踩过的坑（见 docs/verification.md）：
//   - DOCHEAD 没有 id，内层必有 docType / uuid / client
//   - client 不恒为十六进制（`...#api-source`、`folder-recover` 都出现过），按字符串比
//   - .eprj3 清单文件是 {profile:{...}} 的普通 JSON，不是记录流
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname, basename, relative, sep } from 'node:path';

// 记录流文件的扩展名。`.eprj3` 是清单，故意不在列。
export const STREAM_EXTS = new Set(['.esch2', '.epcb2', '.epan2', '.ecfg', '.esym', '.efoo', '.edev', '.eblob', '.evar', '.epru']);

/**
 * 解析一段记录流。
 * @param {string} text
 * @param {string} file 仅用于错误信息
 */
export function parseRecords(text, file = '<memory>') {
  const docs = [];
  const problems = [];
  let current = null;

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].replace(/\r$/, '');
    if (!line.trim()) continue;
    const lineNo = i + 1;
    const core = line.endsWith('|') ? line.slice(0, -1) : line;
    const sep = core.indexOf('||');
    if (sep < 0) {
      problems.push({ file, line: lineNo, code: 'NO_SEPARATOR', message: '记录行里没有 || 分隔符' });
      continue;
    }
    let outer;
    let inner;
    try {
      outer = JSON.parse(core.slice(0, sep));
    } catch {
      problems.push({ file, line: lineNo, code: 'BAD_OUTER', message: '外层 JSON 解析失败' });
      continue;
    }
    const rest = core.slice(sep + 2);
    const isDeleted = rest.trim() === '';
    if (!isDeleted) {
      try {
        inner = JSON.parse(rest);
      } catch {
        problems.push({ file, line: lineNo, code: 'BAD_INNER', message: '内层 JSON 解析失败' });
        continue;
      }
    }

    if (outer.type === 'DOCHEAD') {
      if (!inner) {
        problems.push({ file, line: lineNo, code: 'DOCHEAD_DELETED', message: 'DOCHEAD 带删除标记' });
        current = null;
        continue;
      }
      current = {
        docType: inner.docType,
        uuid: inner.uuid,
        client: inner.client,
        file,
        line: lineNo,
        records: new Map(), // `${type}\u0000${id}` → { type, id, ticket, data, line }
      };
      docs.push(current);
      continue;
    }

    if (!current) {
      problems.push({ file, line: lineNo, code: 'ORPHAN', message: '记录出现在任何 DOCHEAD 之前' });
      continue;
    }

    const key = `${outer.type}\u0000${outer.id ?? ''}`;
    const existing = current.records.get(key);

    if (isDeleted) {
      current.records.delete(key);
      continue;
    }

    const ticket = Number(outer.ticket ?? 0);
    if (existing) {
      // 同 ticket 时保留 client 更小的（文档头的 client）
      if (ticket < existing.ticket) continue;
      if (ticket === existing.ticket && String(current.client) > String(existing.client)) continue;
    }
    current.records.set(key, {
      type: outer.type,
      id: outer.id,
      ticket,
      client: current.client,
      data: inner,
      file,
      line: lineNo,
    });
  }

  return { docs, problems };
}

/** 递归列出目录下的记录流文件 */
export function listStreamFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (STREAM_EXTS.has(extname(name).toLowerCase())) out.push(full);
    }
  };
  walk(dir);
  return out.sort();
}

/**
 * 读一个 .eprj3 工程目录。
 * @param {string} dir
 */
export function readProject(dir) {
  const files = listStreamFiles(dir);
  const docs = [];
  const problems = [];
  for (const file of files) {
    const parsed = parseRecords(readFileSync(file, 'utf8'), file);
    docs.push(...parsed.docs);
    problems.push(...parsed.problems);
  }

  // 同一 uuid 可能出现在多个文件里（导出碎片），按 docType 归并
  const byUuid = new Map();
  for (const doc of docs) {
    const prev = byUuid.get(doc.uuid);
    if (!prev) {
      byUuid.set(doc.uuid, doc);
      continue;
    }
    // 合并记录：仍然按 ticket/client 规则
    for (const [key, rec] of doc.records) {
      const old = prev.records.get(key);
      if (!old || rec.ticket > old.ticket || (rec.ticket === old.ticket && String(rec.client) < String(old.client))) {
        prev.records.set(key, rec);
      }
    }
  }

  const list = [...byUuid.values()];
  /** 取某类文档 */
  const byType = (type) => list.filter((d) => d.docType === type);

  /** 证据用的易于阅读的相对路径（Windows 反斜杠统一成正斜杠） */
  const relPathOf = (file) => {
    if (!file) return '';
    const rel = relative(dir, file);
    return (rel.startsWith('..') ? file : rel).split(sep).join('/');
  };

  return {
    dir,
    projectName: null,
    files,
    docs: list,
    byType,
    relPathOf,
    problems,
    /** 文档里所有记录（已合并） */
    recordsOf(doc) {
      return [...doc.records.values()];
    },
    /** 文档里的 META */
    metaOf(doc) {
      for (const rec of doc.records.values()) if (rec.type === 'META') return rec.data;
      return null;
    },
    /** 文档里的 META 记录（带文件与行号），器件属性都在这一行的 attributes 里 */
    metaRecordOf(doc) {
      for (const rec of doc.records.values()) {
        if (rec.type === 'META') return { data: rec.data, file: relPathOf(rec.file), line: rec.line };
      }
      return null;
    },
    /** 同 id 的属性表：{ parentId: { key: value } } */
    attrsByParent(doc) {
      const map = new Map();
      for (const rec of doc.records.values()) {
        if (rec.type !== 'ATTR' || !rec.data) continue;
        const pid = rec.data.parentId;
        if (!pid) continue;
        if (!map.has(pid)) map.set(pid, {});
        map.get(pid)[rec.data.key] = rec.data.value;
      }
      return map;
    },
    /** 属性的来源（文件 + 行号），给报告证据用。缺来源就不填，渲染时不会出现 undefined */
    attrSourcesByParent(doc) {
      const map = new Map();
      for (const rec of doc.records.values()) {
        if (rec.type !== 'ATTR' || !rec.data) continue;
        const pid = rec.data.parentId;
        if (!pid) continue;
        if (!map.has(pid)) map.set(pid, {});
        map.get(pid)[rec.data.key] = { file: relPathOf(rec.file), line: rec.line };
      }
      return map;
    },
    basename,
  };
}
