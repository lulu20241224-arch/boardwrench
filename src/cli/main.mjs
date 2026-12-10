// 命令行入口。
// 退出码：0 通过 / 1 发现问题 / 2 数据不足无法判定 / 3 环境错误
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseProtel2 } from '../format/netlist.mjs';
import { readBom, indexByDesignator } from '../format/bom.mjs';
import { readProject } from '../format/eprj3.mjs';
import { buildGraphsFromProject } from '../graph/from-eprj3.mjs';
import { analyzeTarget, inspectTarget } from '../analysis/target.mjs';
import { resolveProvider } from '../ai/config.mjs';
import { arbitrate } from '../ai/arbitrate.mjs';
import { buildGraph } from '../graph/build.mjs';
import { runAll } from '../checks/index.mjs';
import { renderMarkdown } from '../report/markdown.mjs';
import { renderHtml } from '../report/html.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const VERSION = (() => {
  try {
    return JSON.parse(readFileSync(join(HERE, '..', '..', 'package.json'), 'utf8')).version;
  } catch {
    return '0.0.0';
  }
})();

const HELP = `板手 BoardWrench v${VERSION}

用法
  boardwrench check <网表文件...> [--bom <文件>] [--ai] [--out <目录>] [--json]
  boardwrench check --project <工程目录>  [--bom <文件>] [--ai] [--out <目录>] [--json]
  boardwrench inspect <文件或目录>
  boardwrench --help
  boardwrench --version

说明
  check 支持三种输入，跑同一套检查，输出 REPORT.md 与 REPORT.html：
    · 网表文件：Protel2（嘉立创EDA 导出），不需要客户端
    · --project 指向 .eprj3 文件夹：直接解析记录流，不需要客户端
    · --project 指向装着 .eprj2 / .eprj 的目录：读 SQLite 里的 v2 格式
  inspect 只做诊断：报告每个工程文件里有没有设计数据、能不能分析

选项
  --project <目录>  .eprj3 工程文件夹，直接解析（免导出）
  --bom <文件>   BOM 文件（xlsx / csv / json），启用 CH-01 与 CH-03
  --out <目录>   报告输出目录，默认 ./out
  --ai           让模型对告警做误报仲裁（只能降级为提示，不会删除告警）
  --json         把结果打印成 JSON（不写文件）
  --help         显示本帮助
  --version      显示版本

退出码
  0  通过
  1  发现问题
  2  数据不足，无法判定
  3  环境错误
`;

/**
 * @param {string[]} argv
 * @returns {{cmd:string|null, files:string[], out:string, json:boolean, help:boolean, version:boolean}}
 */
export function parseArgs(argv) {
  const opts = { cmd: null, files: [], out: 'out', bom: null, project: null, ai: false, json: false, help: false, version: false };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--version' || a === '-v') opts.version = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--ai') opts.ai = true;
    else if (a === '--project') {
      opts.project = argv[i + 1] ?? null;
      i += 1;
    } else if (a === '--bom') {
      opts.bom = argv[i + 1] ?? null;
      i += 1;
    }
    else if (a === '--out') {
      opts.out = argv[i + 1] ?? 'out';
      i += 1;
    } else rest.push(a);
  }
  if (rest.length > 0) {
    opts.cmd = rest[0];
    opts.files = rest.slice(1);
  }
  return opts;
}

/**
 * @param {string[]} files
 */
export function analyze(files, ctx = {}) {
  const pages = [];
  const findings = [];
  let evaluated = 0;
  let notEvaluated = 0;

  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const parsed = parseProtel2(text);
    const graph = buildGraph(parsed, file);
    const run = runAll(graph, ctx);
    pages.push({ file, components: graph.components.length, nets: graph.nets.length, results: run.results });
    findings.push(...run.findings);
    for (const r of run.results) {
      evaluated += r.stats.evaluated;
      notEvaluated += r.stats.notEvaluated;
    }
  }

  const order = { error: 0, warn: 1, info: 2 };
  findings.sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3));

  return {
    pages,
    inputs: pages.map(({ file, components, nets }) => ({ file, components, nets })),
    results: pages.flatMap((p) => p.results),
    findings,
    summary: { evaluated, notEvaluated },
  };
}

/**
 * 直接读 .eprj3 工程目录。
 * @param {string} dir
 * @param {object} ctx
 */
export function analyzeProject(dir, ctx = {}) {
  const project = readProject(dir);
  const graphs = buildGraphsFromProject(project);
  if (graphs.length === 0) {
    return { pages: [], inputs: [], results: [], findings: [], summary: { evaluated: 0, notEvaluated: 0 }, empty: true };
  }

  // 一个 BOM 只可能属于其中一页。按位号重合度选最匹配的那页，
  // 其余页标为"未提供 BOM"，避免把别的页的位号报成缺失。
  let bomTarget = null;
  if (ctx.bom && graphs.length > 1) {
    const bomSet = new Set(indexByDesignator(ctx.bom).keys());
    let best = -1;
    for (const graph of graphs) {
      const hit = graph.components.filter((c) => c.inBom && bomSet.has(c.designator)).length;
      if (hit > best) {
        best = hit;
        bomTarget = graph;
      }
    }
  } else if (ctx.bom) {
    bomTarget = graphs[0];
  }

  const pages = [];
  const findings = [];
  let evaluated = 0;
  let notEvaluated = 0;

  for (const graph of graphs) {
    const pageCtx = bomTarget === graph ? ctx : { ...ctx, bom: null };
    const run = runAll(graph, pageCtx);
    pages.push({
      file: graph.file,
      label: graph.pageTitle || graph.pageUuid.slice(0, 8),
      components: graph.components.length,
      nets: graph.nets.length,
      results: run.results,
      bomMatched: bomTarget === graph,
    });
    findings.push(...run.findings);
    for (const r of run.results) {
      evaluated += r.stats.evaluated;
      notEvaluated += r.stats.notEvaluated;
    }
  }

  const order = { error: 0, warn: 1, info: 2 };
  findings.sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3));

  return {
    pages,
    inputs: pages.map(({ file, components, nets }) => ({ file, components, nets })),
    results: pages.flatMap((p) => p.results),
    findings,
    summary: { evaluated, notEvaluated },
    project,
    graphs,
    bomPage: bomTarget ? bomTarget.pageTitle : null,
  };
}

function consoleSummary(ctx) {
  const { pages, findings, summary } = ctx;
  const comps = pages.reduce((n, i) => n + i.components, 0);
  const nets = pages.reduce((n, i) => n + i.nets, 0);
  const lines = [];
  lines.push(`板手 BoardWrench v${VERSION}`);
  lines.push(`已解析 ${pages.length} 页 · ${comps} 个器件实例 · ${nets} 个网络`);
  if (ctx.bom) lines.push(`BOM：${basename(ctx.bom.file)}（${ctx.bom.items.length} 行）`);
  const multi = pages.length > 1;
  for (const p of pages) {
    if (multi) lines.push(`  ${p.label ?? basename(p.file)}（${p.components} 器件 / ${p.nets} 网络）`);
    for (const r of p.results) {
      const n = r.findings.length;
      const tail = r.stats.notEvaluated > 0 ? ` · 未判定 ${r.stats.notEvaluated} 项` : '';
      lines.push(`    ${r.meta.id} ${r.meta.title.padEnd(10, '　')} ${n === 0 ? '通过' : `${n} 条问题`} · 判定 ${r.stats.evaluated} 项${tail}`);
    }
  }
  if (ctx.skipped && ctx.skipped.length > 0) {
    lines.push(`跳过 ${ctx.skipped.length} 个文件：`);
    for (const s of ctx.skipped) lines.push(`  · ${basename(s.file)}：${s.reason}`);
  }
  const lowCoverage = pages.filter((p) => typeof p.pinCoverage === 'number' && p.pinCoverage < 0.95);
  if (lowCoverage.length > 0) {
    lines.push(`注意：${lowCoverage.map((p) => `${p.label} 引脚坐标覆盖率 ${(p.pinCoverage * 100).toFixed(0)}%`).join('；')}，几何还原不完整，结论按提示级处理`);
  }
  if (findings.length === 0) {
    lines.push(`结论：0 条问题，${summary.evaluated} 项判定通过，${summary.notEvaluated} 项因缺参数未判定`);
  } else {
    const errs = findings.filter((f) => f.severity === 'error').length;
    const warns = findings.filter((f) => f.severity === 'warn').length;
    lines.push(`结论：${findings.length} 条问题（必须修 ${errs} · 需确认 ${warns}）`);
    for (const f of findings) {
      const first = f.evidence[0];
      lines.push(`  · [${f.severity}] ${f.checkId} ${f.subject}（${basename(first.file)}:${first.line}）`);
    }
  }
  return lines.join('\n');
}

export function exitCodeFor(ctx) {
  if (ctx.findings.length > 0) return 1;
  if (ctx.summary.evaluated === 0) return 2;
  return 0;
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);

  if (opts.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (opts.version) {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }
  if (opts.cmd === 'inspect') {
    if (opts.files.length !== 1) {
      process.stderr.write('用法：boardwrench inspect <文件或目录>\n');
      return 3;
    }
    try {
      const rows = await inspectTarget(opts.files[0]);
      for (const r of rows) {
        if (r.error) {
          process.stdout.write(`${r.file}\n  读取失败：${r.error}\n`);
          continue;
        }
        if (r.kind === 'eprj3' || r.kind === 'epro2') {
          process.stdout.write(`${r.file}\n  ${r.note}\n`);
          continue;
        }
        const docs = Object.entries(r.docTypes || {}).map(([k, v]) => `${k === '1' ? '原理图' : k === '3' ? 'PCB' : `类型${k}`}×${v}`).join(' ') || '无';
        process.stdout.write(
          `${r.file}\n` +
            `  工程名 ${r.projectName ?? '（无）'}　大小 ${(r.size / 1024).toFixed(0)}K\n` +
            `  文档 ${r.documents}（${docs}）　库：器件 ${r.devices} 符号/封装 ${r.components}\n` +
            `  coppers ${r.coppers}　texts ${r.texts}　历史快照 ${r.history}\n` +
            `  结论 ${r.hasDesign ? '有设计数据，可以分析' : '没有设计数据（只剩历史快照），无法分析'}\n`,
        );
      }
      return 0;
    } catch (e) {
      process.stderr.write(`${e.message}\n`);
      return 3;
    }
  }

  if (opts.cmd !== 'check') {
    process.stderr.write(opts.cmd ? `未知命令：${opts.cmd}\n\n${HELP}` : HELP);
    return 3;
  }
  if (!opts.project && opts.files.length === 0) {
    process.stderr.write(`缺少输入。给网表文件，或用 --project 指向 .eprj3 目录。\n\n${HELP}`);
    return 3;
  }
  if (opts.project && !existsSync(opts.project)) {
    process.stderr.write(`找不到工程目录：${opts.project}\n`);
    return 3;
  }
  for (const f of opts.files) {
    if (!existsSync(f)) {
      process.stderr.write(`找不到文件：${f}\n`);
      return 3;
    }
  }

  let bom = null;
  if (opts.bom) {
    if (!existsSync(opts.bom)) {
      process.stderr.write(`找不到 BOM：${opts.bom}\n`);
      return 3;
    }
    try {
      bom = readBom(opts.bom);
    } catch (e) {
      process.stderr.write(`读取 BOM 失败：${e.message}\n`);
      return 3;
    }
    if (bom.problems && bom.problems.length > 0) {
      process.stderr.write(`BOM 结构有问题：${bom.problems[0].message}\n`);
      return 3;
    }
  }

  const ctx = opts.project ? await analyzeTarget(opts.project, { bom }) : analyze(opts.files, { bom });
  if (ctx.empty) {
    process.stderr.write(`工程里没有原理图页：${opts.project}\n`);
    return 3;
  }
  const generatedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);

  if (opts.ai && ctx.findings.length > 0) {
    const provider = resolveProvider();
    if (!provider) {
      process.stdout.write('未配置模型，跳过误报仲裁。\n');
    } else {
      process.stdout.write(`误报仲裁（${provider.label}）…\n`);
      const { findings, stats } = await arbitrate(ctx.findings, {
        graphs: ctx.graphs ?? [],
        provider,
        cacheDir: join(resolve(opts.out), 'ai-cache'),
        onEvent: (ev) => {
          if (ev.type === 'arbitrate_done') process.stdout.write(`  · ${ev.subject} → ${ev.verdict}\n`);
          if (ev.type === 'arbitrate_rejected') process.stdout.write(`  · ${ev.subject} → 输出不合法，保持原样\n`);
        },
      });
      ctx.findings = findings;
      ctx.aiStats = stats;
      process.stdout.write(`仲裁完成：送审 ${stats.tried} 条，降级 ${stats.downgraded} 条，缓存命中 ${stats.cached} 条，不合法 ${stats.rejected} 条\n`);
    }
  }

  if (opts.json) {
    process.stdout.write(`${JSON.stringify({ version: VERSION, generatedAt, ...ctx }, null, 2)}\n`);
    return exitCodeFor(ctx);
  }

  process.stdout.write(`${consoleSummary(ctx)}\n`);

  const outDir = resolve(opts.out);
  mkdirSync(outDir, { recursive: true });
  const md = renderMarkdown({ generatedAt, version: VERSION, ...ctx });
  const html = renderHtml({ generatedAt, version: VERSION, ...ctx });
  writeFileSync(join(outDir, 'REPORT.md'), md, 'utf8');
  writeFileSync(join(outDir, 'REPORT.html'), html, 'utf8');
  process.stdout.write(`→ ${join(outDir, 'REPORT.html')}\n`);

  return exitCodeFor(ctx);
}
