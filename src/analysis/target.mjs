// 统一入口：给定一个目录，判断它是 .eprj3 文件夹、还是一堆 .eprj2/.eprj 文件，然后分析。
// CLI 与界面都走这里，保证两边结论一致。
import { readdirSync, statSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';

import { analyzeProject } from '../cli/main.mjs';
import { readEprj2, inspectEprj2 } from '../format/eprj2.mjs';
import { buildGraphsFromEprj2 } from '../graph/from-eprj2.mjs';
import { runAll } from '../checks/index.mjs';
import { readBom, indexByDesignator } from '../format/bom.mjs';

const EPRJ2 = /\.(eprj2|eprj)$/i;
const BOM_EXT = /\.(xlsx|csv|json)$/i;

/**
 * 扫工程目录里现成的 BOM（最多两层，名字含 bom）。
 * 界面上「只有一个输入框」，所以不能强迫用户再填一次 BOM 路径。
 * @param {string} dir
 * @returns {string[]} 绝对路径，按名字排序
 */
export function findBomFiles(dir) {
  const out = new Set();
  const walk = (d, depth) => {
    let names = [];
    try {
      names = readdirSync(d);
    } catch {
      return;
    }
    for (const name of names) {
      if (name.startsWith('.') || name === 'node_modules') continue;
      const full = join(d, name);
      let st;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (depth < 2) walk(full, depth + 1);
      } else if (BOM_EXT.test(name) && /bom/i.test(name)) {
        out.add(full);
      }
    }
  };
  walk(dir, 0);

  // 很多人在工程文件夹旁边放一个 bom/ 目录（例如 real-01/eprj3 与 real-01/bom）。
  // 只在工程目录自己没找到时才看一上级，避免把无关工程的 BOM 拉进来。
  if (out.size === 0) {
    const parent = dirname(dir);
    if (parent && parent !== dir && basename(parent) !== '') {
      walk(join(parent, 'bom'), 0);
      for (const name of (() => { try { return readdirSync(parent); } catch { return []; } })()) {
        if (BOM_EXT.test(name) && /bom/i.test(name)) out.add(join(parent, name));
      }
    }
  }
  return [...out].sort();
}

/** 读一批 BOM，读不了的直接跳过（不因为一个坏文件让整次检查失败） */
export function readBomFiles(files) {
  const out = [];
  for (const file of files) {
    try {
      const bom = readBom(file);
      if (!bom.problems || bom.problems.length === 0) out.push(bom);
    } catch {
      // 跳过
    }
  }
  return out;
}

/** 目录里有哪些可分析的工程文件 */
export function detectKind(dir) {
  let names = [];
  try {
    names = readdirSync(dir);
  } catch {
    return { kind: 'invalid', reason: '目录读不了' };
  }
  if (names.some((n) => n.endsWith('.eprj3'))) return { kind: 'eprj3' };
  const eprj2 = names.filter((n) => EPRJ2.test(n));
  if (eprj2.length > 0) return { kind: 'eprj2', files: eprj2.sort() };
  const epro2 = names.filter((n) => /\.(epro2|epro)$/i.test(n));
  if (epro2.length > 0) return { kind: 'epro2', files: epro2.sort() };
  return { kind: 'none' };
}

function emptyCtx(extra = {}) {
  return { pages: [], inputs: [], results: [], findings: [], summary: { evaluated: 0, notEvaluated: 0 }, graphs: [], ...extra };
}

/**
 * 分析一个目录（eprj3 文件夹，或装着 .eprj2/.eprj 的目录）。
 * @param {string} dir
 * @param {object} ctx 传给检查的上下文（例如 {bom}）
 */
export async function analyzeTarget(dir, ctx = {}) {
  const kind = detectKind(dir);
  if (kind.kind === 'eprj3') {
    // 界面上只有一个输入框：工程目录里（或旁边 bom/ 目录）有 BOM 就自动用上，
    // 但只在至少匹配到一个位号时才算数，避免把别的工程的 BOM 拉进来造成满屏假缺失。
    const explicit = ctx.boms ?? (ctx.bom ? [ctx.bom] : []);
    const auto = explicit.length === 0 ? readBomFiles(findBomFiles(dir)) : [];
    const r = analyzeProject(dir, { ...ctx, boms: explicit.length ? explicit : auto });
    return { ...r, kind: 'eprj3', autoBoms: auto.map((b) => b.file) };
  }
  if (kind.kind === 'none' || kind.kind === 'invalid') {
    throw new Error('这个目录里既没有 .eprj3 清单，也没有 .eprj2 工程文件');
  }
  if (kind.kind === 'epro2') {
    throw new Error('这个目录里是 .epro2 压缩包。先用 `node tools/extract-eprj3.mjs <文件> <输出目录>` 转成 .eprj3 文件夹再分析');
  }

  const out = emptyCtx({ kind: 'eprj2', skipped: [], dir });
  // v2 的文档是 SQLite 里的 gzip JSONL，没有独立文件。
  // Agent 的 read_lines 仍要能读它们，所以把解码后的文本挂在 `文件#uuid` 这个虚拟路径上。
  out.virtualFiles = new Map();
  const boms = (ctx.boms ?? (ctx.bom ? [ctx.bom] : [])).filter(Boolean);
  for (const name of kind.files) {
    const file = join(dir, name);
    let project;
    try {
      project = await readEprj2(file);
    } catch (e) {
      out.skipped.push({ file, reason: `读不了：${String(e.message ?? e).slice(0, 80)}` });
      continue;
    }
    if (!project.hasDesign) {
      out.skipped.push({ file, reason: '文件里没有设计数据（documents / coppers / texts 都是空的，只剩历史快照）' });
      continue;
    }

    for (const page of project.pages) out.virtualFiles.set(`${file}#${page.uuid}`, page.text);
    const graphs = buildGraphsFromEprj2(project);
    for (const graph of graphs) {
      // 证据里的 file 保持 `真实文件#文档 uuid`（对应解码后的 JSONL 行号），
      // 这样 read_lines / 证据校验都能落到同一段文本上。
      graph.realFile = file;
      // 多份 BOM 时按位号重合度选最匹配的那份，其余页不配 BOM
      let bom = null;
      let best = 0; // 一个位号都匹配不上就不配 BOM，宁可「未判定」也不报满屏缺失
      for (const candidate of boms) {
        const set = new Set(indexByDesignator(candidate).keys());
        const hit = graph.components.filter((c) => c.inBom && set.has(c.designator)).length;
        if (hit > best) {
          best = hit;
          bom = candidate;
        }
      }
      const run = runAll(graph, { ...ctx, bom });
      out.pages.push({
        file,
        label: `${project.projectName || basename(file)} / ${graph.pageTitle}`,
        components: graph.components.length,
        nets: graph.nets.length,
        pinCoverage: graph.pinCoverage,
        results: run.results,
        bomMatched: Boolean(bom),
      });
      out.inputs.push({ file, label: `${project.projectName || basename(file)} / ${graph.pageTitle}`, components: graph.components.length, nets: graph.nets.length });
      if (bom) {
        out.bom = out.bom ?? bom;
        out.bomPage = out.bomPage ?? `${project.projectName || basename(file)} / ${graph.pageTitle}`;
      }
      out.results.push(...run.results);
      out.findings.push(...run.findings);
      out.graphs.push(graph);
      for (const r of run.results) {
        out.summary.evaluated += r.stats.evaluated;
        out.summary.notEvaluated += r.stats.notEvaluated;
      }
    }
  }

  const order = { error: 0, warn: 1, info: 2 };
  out.findings.sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3));
  return out;
}

/**
 * 只做诊断，不建图：给 `boardwrench inspect` 用。
 * @param {string} target 文件或目录
 */
export async function inspectTarget(target) {
  const st = statSync(target);
  if (st.isFile()) {
    if (!EPRJ2.test(target)) throw new Error('只能诊断 .eprj2 / .eprj 文件，或包含它们的目录');
    return [{ ...(await inspectEprj2(target)), file: target }];
  }
  const kind = detectKind(target);
  if (kind.kind === 'eprj3') return [{ file: target, kind: 'eprj3', hasDesign: true, note: '.eprj3 文件夹，可直接分析' }];
  if (kind.kind === 'eprj2') {
    const rows = [];
    for (const name of kind.files) {
      const file = join(target, name);
      try {
        rows.push({ ...(await inspectEprj2(file)), file });
      } catch (e) {
        rows.push({ file, error: String(e.message ?? e).slice(0, 100) });
      }
    }
    return rows;
  }
  if (kind.kind === 'epro2') return [{ file: target, kind: 'epro2', note: '.epro2 压缩包，需要先用 tools/extract-eprj3.mjs 转换' }];
  throw new Error('这个目录里没有可识别的工程');
}
