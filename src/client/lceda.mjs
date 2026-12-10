// 客户端导出：给「.eprj2 里没有 documents、但客户端能打开」的工程用。
//
// 背景：部分 .eprj2 是云工程/历史快照落盘，documents 表是空的，只有 history_data。
// 直接解析表结构只能得到 0 页；但嘉立创EDA客户端打开后能重建画布并导出 Protel2 网表。
// 这里用官方 CLI：open（副本，只读）→ invoke（逐页 openDocument + waitForAllDocsConsistent
// + getNetlistFile）→ 写成本地网表 → 交给同一套检查。导出完 close --destroy。
import { spawnSync } from 'node:child_process';
import { existsSync, statSync, mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';

const CANDIDATES = [
  process.env.LCEDA_PRO,
  'lceda-pro',
  'easyeda-pro',
  process.platform === 'win32' ? 'D:/lceda-pro/lceda-pro.exe' : null,
  process.platform === 'win32' ? 'C:/lceda-pro/lceda-pro.exe' : null,
].filter(Boolean);

let cached = undefined;

/** 找一个可用的客户端 CLI；找不到返回 null（结果缓存） */
export function findClient() {
  if (cached !== undefined) return cached;
  for (const bin of CANDIDATES) {
    const r = spawnSync(bin, ['--help'], { encoding: 'utf8', timeout: 15_000, windowsHide: true });
    if (!r.error && r.status === 0) {
      cached = bin;
      return cached;
    }
  }
  cached = null;
  return cached;
}

export function clientAvailable() {
  return Boolean(findClient());
}

function runCli(bin, args, { timeout = 120_000 } = {}) {
  const r = spawnSync(bin, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout, windowsHide: true });
  if (r.error) throw new Error(`客户端调用失败：${r.error.message}`);
  const text = String(r.stdout ?? '').trim();
  let env;
  try {
    env = JSON.parse(text);
  } catch {
    throw new Error(`客户端输出不是 JSON（${r.status}）：${text.slice(0, 200) || r.stderr?.slice(0, 200)}`);
  }
  if (!env.ok) throw new Error(env.error?.message ?? env.error?.code ?? '客户端返回 ok:false');
  return env.value;
}

// 在编辑器里执行：重建画布 → 逐页导网表 → 导 BOM。
// 不写工程；只读当前画布。
const EXPORT_CODE = `
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pages = [];
const seen = new Set();
const walk = (n, depth) => {
  if (!n || typeof n !== 'object' || depth > 8) return;
  if (Array.isArray(n)) { n.forEach((x) => walk(x, depth + 1)); return; }
  if (n.itemType === 'Schematic Page' && n.uuid && !seen.has(n.uuid)) {
    seen.add(n.uuid);
    pages.push(n);
  }
  for (const k of Object.keys(n)) {
    if (k === 'titleBlockData') continue;
    walk(n[k], depth + 1);
  }
};
// headless 打开后工程树是异步加载的：轮询到页面出现或超时。
for (let i = 0; i < 50 && pages.length === 0; i += 1) {
  const project = await eda.dmt_Project.getCurrentProjectInfo();
  walk(project, 0);
  if (pages.length === 0) {
    try {
      const g = await eda.dmt_Schematic.getAllSchematicPagesInfo();
      if (Array.isArray(g)) for (const p of g) if (p.uuid && !seen.has(p.uuid)) { seen.add(p.uuid); pages.push(p); }
    } catch (e) { /* 继续等 */ }
  }
  if (pages.length === 0) await sleep(400);
}
if (pages.length === 0) throw new Error('客户端打开后 20 秒内没有加载出原理图页');
const out = [];
for (const p of pages) {
  await eda.dmt_EditorControl.openDocument(p.uuid);
  await eda.sch_Document.waitForAllDocsConsistent();
  const f = await eda.sch_ManufactureData.getNetlistFile(p.name || 'page', 'Protel2');
  if (!f) throw new Error('网表导出为空：' + (p.name || p.uuid));
  out.push({ uuid: p.uuid, name: p.name || ('page' + (out.length + 1)), netlist: await f.text() });
}
let bom = null;
try {
  const b = await eda.sch_ManufactureData.getBomFile('BOM', 'xlsx');
  if (b) {
    const u8 = new Uint8Array(await b.arrayBuffer());
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    bom = { name: b.name, base64: btoa(s) };
  }
} catch (e) {
  // BOM 拿不到不影响网表检查
}
return { pages: out, bom };
`;

/**
 * 用客户端把工程导出成本地 Protel2 网表（+ BOM）。
 * @param {string} source .eprj2/.eprj 文件（.eprj3 目录不需要走这里）
 * @param {{outDir:string, timeout?:number, onEvent?:(ev:object)=>void}} opts
 */
export function exportWithClient(source, { outDir, timeout = 180_000, onEvent = () => {} } = {}) {
  const bin = findClient();
  if (!bin) throw new Error('未找到嘉立创EDA客户端（lceda-pro）');
  if (!outDir) throw new Error('缺少导出目录');

  // 命中缓存：provenance 存在且不比源文件旧
  const provFile = join(outDir, 'provenance.json');
  if (existsSync(provFile)) {
    try {
      const prov = JSON.parse(readFileSync(provFile, 'utf8'));
      const fresh = statSync(provFile).mtimeMs >= statSync(source).mtimeMs;
      const filesOk = (prov.pages ?? []).every((p) => existsSync(join(outDir, p.file)));
      if (fresh && filesOk && prov.source === source) {
        onEvent({ type: 'client_export_cached', source, outDir, pages: prov.pages.length });
        return { ...prov, outDir, cached: true };
      }
    } catch {
      // 缓存坏了就重导
    }
  }

  const work = mkdtempSync(join(tmpdir(), 'bw-client-'));
  const copy = join(work, basename(source));
  copyFileSync(source, copy);
  let session = null;
  try {
    onEvent({ type: 'client_export_start', source, client: bin });
    const opened = runCli(bin, ['open', '--path', copy, '--headless'], { timeout: 120_000 });
    session = opened.sessionId;
    const codeFile = join(work, 'export.js');
    writeFileSync(codeFile, EXPORT_CODE, 'utf8');
    const value = runCli(bin, ['invoke', '--session', session, '--code-file', codeFile, '--timeout', String(timeout)], { timeout: timeout + 30_000 });
    if (!Array.isArray(value.pages) || value.pages.length === 0) throw new Error('客户端没有返回任何原理图页');

    mkdirSync(outDir, { recursive: true });
    const pages = [];
    value.pages.forEach((p, i) => {
      const safe = String(p.name || `page${i + 1}`).replace(/[\\/:*?"<>|]+/g, '_').trim() || `page${i + 1}`;
      const file = join(outDir, `${String(i + 1).padStart(2, '0')}-${safe}.net`);
      writeFileSync(file, p.netlist, 'utf8');
      pages.push({ uuid: p.uuid, name: p.name, file: basename(file) });
    });
    let bomFile = null;
    if (value.bom?.base64) {
      bomFile = 'bom.xlsx';
      writeFileSync(join(outDir, bomFile), Buffer.from(value.bom.base64, 'base64'));
    }
    const prov = {
      source,
      client: bin,
      exportedAt: new Date().toISOString(),
      pages,
      bom: bomFile,
    };
    writeFileSync(provFile, `${JSON.stringify(prov, null, 2)}\n`, 'utf8');
    onEvent({ type: 'client_export_done', source, outDir, pages: pages.length, bom: Boolean(bomFile) });
    return { ...prov, outDir, cached: false };
  } finally {
    if (session) {
      try {
        runCli(bin, ['session', 'close', session, '--destroy'], { timeout: 30_000 });
      } catch {
        // 关不掉不影响结果
      }
    }
    // 客户端可能还持有副本文件（Windows 上会 EPERM）。清理失败不影响导出结果。
    try {
      rmSync(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch {
      // 留给系统临时目录清理
    }
  }
}

/** 导出目录：<base>/<basename>-<hash6> */
export function exportDirFor(source, baseDir) {
  const name = basename(source).replace(/\.[^.]+$/, '').replace(/[^\w\u4e00-\u9fa5-]+/g, '-');
  const hash = createHash('sha1').update(String(source)).digest('hex').slice(0, 6);
  return join(baseDir, `${name}-${hash}`);
}
