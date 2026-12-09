#!/usr/bin/env node
// 从 .epro2（zip）里抽出 .eprj3 文件夹。
// 只做格式转换，不做任何判断；脱敏掉 DOCHEAD 里的 user 字段。
//
// 用法：node tools/extract-eprj3.mjs <x.epro2> <输出目录>
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { unzip } from '../src/format/xlsx.mjs';

const [, , src, outDir, nameArg] = process.argv;
if (!src || !outDir) {
  console.error('用法：node tools/extract-eprj3.mjs <x.epro2> <输出目录>');
  process.exit(3);
}

const files = unzip(readFileSync(src));
const epruName = [...files.keys()].find((n) => n.endsWith('.epru'));
if (!epruName) {
  console.error('.epro2 里没有 .epru，可能不是 V3 工程');
  process.exit(3);
}

/** 逐行解析记录流，按 DOCHEAD 切文档 */
function splitDocs(text) {
  const docs = [];
  for (const line of text.split(/\r?\n/)) {
    const body = line.replace(/\r$/, '');
    if (!body.trim()) continue;
    const core = body.endsWith('|') ? body.slice(0, -1) : body;
    const sep = core.indexOf('||');
    if (sep < 0) continue;
    let outer;
    let inner;
    try {
      outer = JSON.parse(core.slice(0, sep));
      const rest = core.slice(sep + 2);
      inner = rest.trim() === '' ? null : JSON.parse(rest);
    } catch {
      continue;
    }
    if (outer.type === 'DOCHEAD') {
      docs.push({ hdr: inner ?? {}, recs: [] });
    } else if (docs.length > 0) {
      // inner 为 null 表示这条记录被删除。必须原样保留（墓碑），
      // 否则 LINE 会失去它的 WIRE 组，官方校验报 LINE_GROUP_DANGLING。
      docs[docs.length - 1].recs.push({ outer, inner });
    }
  }
  return docs;
}

function dump(doc) {
  const h = doc.hdr;
  // 客户端打开 3.x 工程时会把 SCH_PAGE 的 META.source 补成空串。
  // 不补的话官方 format validate 报 SCHEMA_REQUIRED，后面所有校验都被挡住。
  if (doc.hdr.docType === 'SCH_PAGE') {
    for (const rec of doc.recs) {
      if (rec.outer.type === 'META' && rec.inner && rec.inner.source === undefined) rec.inner.source = '';
    }
  }
  const head = { docType: h.docType, uuid: h.uuid, client: h.client };
  if (h.updateTime) head.updateTime = h.updateTime;
  // 不写 user：里面是原作者的账号信息
  const out = [`${JSON.stringify({ type: 'DOCHEAD', ticket: 1 })}||${JSON.stringify(head)}|`];
  for (const { outer, inner } of doc.recs) {
    const o = { type: outer.type, id: outer.id, ticket: outer.ticket };
    for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
    out.push(`${JSON.stringify(o)}||${inner === null ? '' : JSON.stringify(inner)}|`);
  }
  return `${out.join('\n')}\n`;
}

const safe = (s) => String(s || '').replace(/[\\/:*?"<>|]/g, '_').trim() || 'unnamed';
const metaOf = (doc) => {
  const m = doc.recs.find((r) => r.outer.type === 'META');
  return m ? m.inner : {};
};

const docs = splitDocs(files.get(epruName).toString('utf8'));

// 清掉死线：lineGroup 指向的 WIRE 组不在同一文档里。
// 原工程（3.2 时代导出）里就有这种残留，客户端打开时会自己重建画布，
// 但官方 format validate 会报 LINE_GROUP_DANGLING。它们的组已不存在，删掉不影响连接关系。
let droppedLines = 0;
for (const doc of docs) {
  const liveGroups = new Set(doc.recs.filter((r) => r.outer.type === 'WIRE' && r.inner).map((r) => r.outer.id));
  const before = doc.recs.length;
  doc.recs = doc.recs.filter((r) => {
    if (r.outer.type !== 'LINE' || !r.inner) return true;
    if (!r.inner.lineGroup) return true;
    return liveGroups.has(r.inner.lineGroup);
  });
  droppedLines += before - doc.recs.length;
}
const projectName = nameArg || basename(outDir);
if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const byType = (t) => docs.filter((d) => d.hdr.docType === t);
const profile = { boards: {}, schematics: {}, sheets: {}, pcbs: {}, panels: {}, blockSymbols: {}, owner: {}, simSchematics: {}, simulations: {} };
const v = '1';
const now = Date.now();

const used = new Set();
const uniquePath = (rel, uuid) => {
  if (!used.has(rel)) {
    used.add(rel);
    return rel;
  }
  // 同名文档（例如两个都叫「电阻」的符号）不能互相覆盖
  const i = rel.lastIndexOf('.');
  const alt = `${rel.slice(0, i)}_${uuid.slice(0, 6)}${rel.slice(i)}`;
  used.add(alt);
  return alt;
};

const write = (rel, doc) => {
  const full = join(outDir, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, dump(doc), 'utf8');
};

// 原理图页 + 原理图（.ecfg）
for (const sch of byType('SCH')) {
  const meta = metaOf(sch);
  const name = safe(meta.title || sch.hdr.uuid);
  profile.schematics[sch.hdr.uuid] = { uuid: sch.hdr.uuid, name, board: '', source: '', version: v, updateTime: now };
  write(uniquePath(join('sch', name, `${name}.ecfg`), sch.hdr.uuid), sch);
}
for (const page of byType('SCH_PAGE')) {
  const meta = metaOf(page);
  const title = safe(meta.title || page.hdr.uuid);
  const schUuid = meta.schematic ?? '';
  const schName = profile.schematics[schUuid]?.name ?? safe(schUuid || 'Sch');
  profile.sheets[page.hdr.uuid] = {
    uuid: page.hdr.uuid,
    title,
    schematic_uuid: schUuid,
    zIndex: meta.zIndex ?? null,
    source: '',
    version: v,
    updateTime: now,
  };
  write(join('sch', schName, `${title}.esch2`), page);
}

// 库文档：符号 / 封装 / 器件
for (const [type, folder, ext] of [
  ['SYMBOL', 'symbol', '.esym'],
  ['FOOTPRINT', 'footprint', '.efoo'],
  ['DEVICE', 'device', '.edev'],
]) {
  for (const doc of byType(type)) {
    const meta = metaOf(doc);
    write(uniquePath(join(folder, `${safe(meta.title || doc.hdr.uuid)}${ext}`), doc.hdr.uuid), doc);
  }
}

writeFileSync(join(outDir, `${projectName}.eprj3`), `${JSON.stringify({ profile }, null, 2)}\n`, 'utf8');

const counts = docs.reduce((acc, d) => ({ ...acc, [d.hdr.docType]: (acc[d.hdr.docType] ?? 0) + 1 }), {});
console.log(`写出 ${outDir}`);
console.log('文档类型统计：', counts);
if (droppedLines > 0) console.log(`清掉死线 ${droppedLines} 条（lineGroup 指向已不存在的导线组）`);
