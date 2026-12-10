// 统一入口：给定一个目录，判断它是 .eprj3 文件夹、还是一堆 .eprj2/.eprj 文件，然后分析。
// CLI 与界面都走这里，保证两边结论一致。
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { analyzeProject } from '../cli/main.mjs';
import { readEprj2, inspectEprj2 } from '../format/eprj2.mjs';
import { buildGraphsFromEprj2 } from '../graph/from-eprj2.mjs';
import { runAll } from '../checks/index.mjs';

const EPRJ2 = /\.(eprj2|eprj)$/i;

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
    const r = analyzeProject(dir, ctx);
    return { ...r, kind: 'eprj3' };
  }
  if (kind.kind === 'none' || kind.kind === 'invalid') {
    throw new Error('这个目录里既没有 .eprj3 清单，也没有 .eprj2 工程文件');
  }
  if (kind.kind === 'epro2') {
    throw new Error('这个目录里是 .epro2 压缩包。先用 `node tools/extract-eprj3.mjs <文件> <输出目录>` 转成 .eprj3 文件夹再分析');
  }

  const out = emptyCtx({ kind: 'eprj2', skipped: [] });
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

    const graphs = buildGraphsFromEprj2(project);
    for (const graph of graphs) {
      graph.file = file; // 证据里要用真实文件名
      const run = runAll(graph, ctx);
      out.pages.push({
        file,
        label: `${project.projectName || name} / ${graph.pageTitle}`,
        components: graph.components.length,
        nets: graph.nets.length,
        pinCoverage: graph.pinCoverage,
        results: run.results,
      });
      out.inputs.push({ file, components: graph.components.length, nets: graph.nets.length });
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
