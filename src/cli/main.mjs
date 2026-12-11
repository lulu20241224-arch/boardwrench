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
import { coverageReport } from '../checks/catalog.mjs';
import { runDoctor } from './doctor.mjs';
import { runAgent } from '../agent/run.mjs';
import { mergeFindings } from '../agent/validate.mjs';
import { renderMarkdown } from '../report/markdown.mjs';
import { renderHtml } from '../report/html.mjs';
import { statusOf, coverageOf, exitCodeFor } from '../report/status.mjs';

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
  boardwrench analyze --project <目录或文件> [--bom <文件>] [--steps 8] [--no-ai] [--out <目录>] [--json]
  boardwrench check   --project <目录或文件> [--bom <文件>] [--ai] [--out <目录>] [--json]
  boardwrench check   <网表文件...>        [--bom <文件>] [--ai] [--out <目录>] [--json]
  boardwrench inspect <文件或目录>
  boardwrench doctor
  boardwrench --help
  boardwrench --version

说明
  analyze 是 Agent 模式：先跑确定性基线，把工程交给模型，模型自己调用工具
          （查网络/器件/读行/跑检查）取证，最后给出结论与下一步。
          代码只保留「证据能落到真实文件与行号」的结论；没有模型时只输出基线并返回 2。
  check   是确定性基线模式（不推理），支持三种输入，输出 REPORT.md 与 REPORT.html：
    · 网表文件：Protel2（嘉立创EDA 导出），不需要客户端
    · --project 指向 .eprj3 文件夹：直接解析记录流，不需要客户端
    · --project 指向装着 .eprj2 / .eprj 的目录：读 SQLite 里的 v2 格式
  inspect 只做诊断：报告每个工程文件里有没有设计数据、能不能分析
  doctor  环境自检：Node、node:sqlite、模型、已实现检查、下一步命令

选项
  --project <路径>  工程文件夹，或单个 .eprj3 / .eprj2 / .eprj / .net 文件
  --bom <文件>   BOM 文件（xlsx / csv / json），启用 CH-01 与 CH-03
  --out <目录>   报告输出目录，默认 ./out
  --ai           让模型对告警做误报仲裁（只能降级为提示，不会删除告警）
  --no-ai        analyze 时禁用模型，只输出确定性基线
  --client       允许调用本机嘉立创EDA客户端（单文件 .eprj2 的 documents 为空时自动导出网表）
  --no-client    禁止调用客户端
  --provider <id>  模型服务：deepseek / qwen（默认读 .boardwrench/settings.json）
  --model <id>     模型：deepseek-chat / deepseek-reasoner / qwen-plus / qwen-max / ...
  --api-key <key>  临时 API Key（优先于设置文件；不要写进命令历史）
  --base-url <url> 自定义 OpenAI 兼容地址（一般不用填）
  --steps <N>    Agent 最大步数，默认 8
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
  const opts = { cmd: null, files: [], out: 'out', bom: null, project: null, ai: false, json: false, help: false, version: false, noAi: false, steps: 8, client: undefined, provider: null, model: null, apiKey: null, baseUrl: null };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--version' || a === '-v') opts.version = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--ai') opts.ai = true;
    else if (a === '--no-ai') opts.noAi = true;
    else if (a === '--client') opts.client = true;
    else if (a === '--no-client') opts.client = false;
    else if (a === '--provider') {
      opts.provider = argv[i + 1] ?? null;
      i += 1;
    } else if (a === '--model') {
      opts.model = argv[i + 1] ?? null;
      i += 1;
    } else if (a === '--api-key') {
      opts.apiKey = argv[i + 1] ?? null;
      i += 1;
    } else if (a === '--base-url') {
      opts.baseUrl = argv[i + 1] ?? null;
      i += 1;
    }
    else if (a.startsWith('--steps=')) opts.steps = Math.max(1, Math.min(20, Number(a.split('=')[1]) || 8));
    else if (a === '--steps') {
      opts.steps = Math.max(1, Math.min(20, Number(argv[i + 1]) || 8));
      i += 1;
    }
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
    pages.push({ file, label: basename(file), components: graph.components.length, nets: graph.nets.length, results: run.results });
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
    inputs: pages.map(({ file, label, components, nets }) => ({ file, label, components, nets })),
    results: pages.flatMap((p) => p.results),
    findings,
    summary: { evaluated, notEvaluated },
    bom: ctx.bom ?? null,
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

  // 一个 BOM 只可能属于其中一页。按位号重合度选最匹配的（页, BOM）组合，
  // 其余页标为"未提供 BOM"，避免把别的页的位号报成缺失。
  const boms = (ctx.boms ?? (ctx.bom ? [ctx.bom] : [])).filter(Boolean);
  let bomTarget = null;
  let bomUsed = null;
  if (boms.length > 0) {
    let best = 0; // 匹配不到位号就当作没给 BOM：宁可「未判定」也不报满屏假缺失
    for (const bom of boms) {
      const bomSet = new Set(indexByDesignator(bom).keys());
      for (const graph of graphs) {
        const hit = graph.components.filter((c) => c.inBom && bomSet.has(c.designator)).length;
        if (hit > best) {
          best = hit;
          bomTarget = graph;
          bomUsed = bom;
        }
      }
    }
  }
  const labelOf = (graph) =>
    graph.schematicName ? `${graph.schematicName} / ${graph.pageTitle || graph.pageUuid.slice(0, 8)}`
      : graph.pageTitle || graph.pageUuid.slice(0, 8);

  const pages = [];
  const findings = [];
  let evaluated = 0;
  let notEvaluated = 0;

  for (const graph of graphs) {
    const pageCtx = bomTarget === graph ? { ...ctx, bom: bomUsed } : { ...ctx, bom: null };
    const run = runAll(graph, pageCtx);
    pages.push({
      file: graph.file,
      label: labelOf(graph),
      components: graph.components.length,
      nets: graph.nets.length,
      results: run.results,
      bomMatched: bomTarget === graph,
      pinCoverage: graph.pinCoverage,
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
    dir,
    pages,
    inputs: pages.map(({ file, label, components, nets }) => ({ file, label, components, nets })),
    results: pages.flatMap((p) => p.results),
    findings,
    summary: { evaluated, notEvaluated },
    project,
    graphs,
    bom: bomUsed,
    bomPage: bomTarget ? labelOf(bomTarget) : null,
  };
}

/** 终端对齐用：CJK 字符占两列，padEnd 按字符数算会歪。 */
function widthOf(text) {
  let w = 0;
  for (const ch of String(text)) {
    const c = ch.codePointAt(0);
    w += (c >= 0x1100 && (c <= 0x115f || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) || (c >= 0x1f300 && c <= 0x1f64f) || (c >= 0x20000 && c <= 0x3fffd))) ? 2 : 1;
  }
  return w;
}
function pad(text, columns) {
  const s = String(text);
  return s + '　'.repeat(0) + ' '.repeat(Math.max(0, columns - widthOf(s)));
}

function consoleSummary(ctx) {
  const { pages, findings, results } = ctx;
  const comps = pages.reduce((n, i) => n + i.components, 0);
  const nets = pages.reduce((n, i) => n + i.nets, 0);
  const coverage = coverageOf(results);
  const catalog = coverageReport(results);
  const lines = [];
  lines.push(`板手 BoardWrench v${VERSION}`);
  lines.push(`已解析 ${pages.length} 页 · ${comps} 个器件实例 · ${nets} 个网络`);
  if (ctx.bom) lines.push(`BOM：${basename(ctx.bom.file)}（${ctx.bom.items.length} 行）`);
  if (ctx.bomPage) lines.push(`BOM 匹配到图页：${ctx.bomPage}`);
  lines.push(`检查覆盖：${catalog.implemented.length}/${catalog.total} 条已实现；本轮 ${coverage.evaluated} 项有结论，${coverage.notEvaluated} 项未判定`);
  const multi = pages.length > 1;
  for (const p of pages) {
    if (multi) lines.push(`  ${p.label ?? basename(p.file)}（${p.components} 器件 / ${p.nets} 网络）${p.bomMatched ? ' · 已配 BOM' : ''}`);
    for (const r of p.results) {
      const s = statusOf(r);
      const tail = r.stats.notEvaluated > 0 ? ` · 未判定 ${r.stats.notEvaluated} 项` : '';
      lines.push(`    ${r.meta.id} ${pad(r.meta.title, 22)} ${pad(s.label, 10)} · 判定 ${r.stats.evaluated} 项${tail}`);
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
  if (catalog.missing.length > 0) {
    lines.push(`未运行：${catalog.missing.map((c) => `${c.id} ${c.name}`).join('、')}（清单状态 ${catalog.missing.map((c) => c.status).join('/')}）`);
  }
  if (findings.length === 0) {
    lines.push(
      coverage.notEvaluated > 0
        ? `结论：0 条问题，但 ${coverage.notEvaluated} 项未判定（缺数据，不等于通过）`
        : `结论：0 条问题，${coverage.evaluated} 项判定通过`,
    );
  } else {
    const errs = findings.filter((f) => f.severity === 'error').length;
    const warns = findings.filter((f) => f.severity === 'warn').length;
    lines.push(`结论：${findings.length} 条问题（必须修 ${errs} · 需确认 ${warns}）`);
    for (const f of findings) {
      const first = f.evidence[0];
      lines.push(`  · [${f.severity}] ${f.checkId} ${f.subject}（${basename(first.file)}:${first.line}）`);
    }
  }
  if (ctx.agent) {
    const a = ctx.agent;
    lines.push('');
    lines.push(`Agent 结论（${a.findings.length} 条 · 拒绝无证据 ${a.rejected.length} 条 · ${a.steps.length} 步 / 工具 ${a.toolCalls} 次）`);
    lines.push(`  ${a.summary}`);
    for (const f of a.findings.slice(0, 6)) {
      const e = f.evidence[0];
      lines.push(`  · [${f.severity}] ${f.subject}（${e.file}:${e.line}）`);
    }
    if (a.rejected.length > 0) {
      for (const r of a.rejected.slice(0, 3)) lines.push(`  × 丢弃：${r.subject} —— ${r.reason}`);
    }
    if (a.unknowns.length > 0) lines.push(`  还不能确定：${a.unknowns.join('；')}`);
    if (a.nextSteps.length > 0) {
      lines.push('  下一步：');
      a.nextSteps.forEach((x, i) => lines.push(`    ${i + 1}. ${x}`));
    }
  } else if (ctx.agentReason) {
    lines.push('');
    lines.push(`Agent 未完成：${ctx.agentReason}`);
    lines.push('  下面是确定性工具基线，不等于 Agent 分析。');
  }
  return lines.join('\n');
}

export { exitCodeFor };

/** 供 --json 使用的稳定摘要。不塞图对象：2 页工程会从 20KB 变成 350KB。 */
export function jsonPayload(ctx, generatedAt) {
  const catalog = coverageReport(ctx.results);
  const coverage = coverageOf(ctx.results);
  return {
    version: VERSION,
    generatedAt,
    inputs: ctx.inputs,
    pages: (ctx.pages ?? []).map((p) => ({
      file: p.file,
      label: p.label ?? null,
      components: p.components,
      nets: p.nets,
      bomMatched: Boolean(p.bomMatched),
      coverage: coverageOf(p.results ?? []),
    })),
    results: (ctx.results ?? []).map((r) => ({
      id: r.meta.id,
      title: r.meta.title,
      status: statusOf(r).key,
      evaluated: r.stats.evaluated,
      notEvaluated: r.stats.notEvaluated,
      findings: r.findings.length,
    })),
    findings: ctx.findings,
    summary: ctx.summary,
    coverage: {
      implemented: catalog.implementedIds,
      missing: catalog.missingIds,
      evaluated: coverage.evaluated,
      notEvaluated: coverage.notEvaluated,
    },
    bomFile: ctx.bom?.file ?? null,
    bomPage: ctx.bomPage ?? null,
    clientExport: ctx.clientExport
      ? { source: ctx.clientExport.source, pages: ctx.clientExport.pages.length, bom: Boolean(ctx.clientExport.bom), cached: Boolean(ctx.clientExport.cached) }
      : null,
    agent: ctx.agent
      ? {
          provider: ctx.agent.provider,
          model: ctx.agent.model,
          summary: ctx.agent.summary,
          findings: ctx.agent.findings.length,
          rejected: ctx.agent.rejected,
          unknowns: ctx.agent.unknowns,
          nextSteps: ctx.agent.nextSteps,
          steps: ctx.agent.steps,
          toolCalls: ctx.agent.toolCalls,
          tokens: ctx.agent.tokens,
        }
      : null,
    agentReason: ctx.agentReason ?? null,
    skipped: ctx.skipped ?? [],
  };
}

function formatClientEvent(ev) {
  if (ev.type === 'client_export_start') return `客户端导出：${basename(ev.source)}（open + 逐页导网表）…`;
  if (ev.type === 'client_export_done') return `  已导出 ${ev.pages} 页${ev.bom ? ' + BOM' : ''} → ${ev.outDir}`;
  if (ev.type === 'client_export_cached') return `客户端导出缓存命中：${ev.pages} 页`;
  return '';
}

function formatAgentEvent(ev) {
  if (ev.type === 'agent_start') return `Agent（${ev.provider}）开始 · 最多 ${ev.maxSteps} 步`;
  if (ev.type === 'agent_step') {
    const args = ev.args && Object.keys(ev.args).length ? ` ${JSON.stringify(ev.args)}` : '';
    const note = ev.note ? `\n      ! ${String(ev.note).replace(/\s+/g, ' ').slice(0, 160)}` : '';
    return `  [${ev.step}] ${ev.tool}${args}${note}`;
  }
  if (ev.type === 'agent_tool') return `      ${ev.ok ? '→' : '×'} ${ev.note}`;
  if (ev.type === 'agent_final') return `  ✓ 给出 ${ev.findings} 条结论，丢弃 ${ev.rejected} 条无证据结论`;
  if (ev.type === 'agent_error') return `  × ${ev.reason}`;
  return '';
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
  if (opts.cmd === 'doctor') {
    const { lines } = await runDoctor(VERSION);
    process.stdout.write(`${lines.join('\n')}\n`);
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
            `  结论 ${
            r.hasDesign
              ? '有设计数据，可以直接分析'
              : r.history > 0
                ? '没有 documents（只剩历史快照）；单个文件会尝试用客户端导出，或先用客户端另存/导出网表'
                : '没有设计数据，无法分析'
          }\n`,
        );
      }
      return 0;
    } catch (e) {
      process.stderr.write(`${e.message}\n`);
      return 3;
    }
  }

  if (opts.cmd === 'analyze') {
    if (!opts.project) {
      process.stderr.write(`analyze 需要 --project <工程目录或文件>。\n\n${HELP}`);
      return 3;
    }
    if (!existsSync(opts.project)) {
      process.stderr.write(`找不到工程路径：${opts.project}\n`);
      return 3;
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
    }
    let ctx;
    try {
      ctx = await analyzeTarget(opts.project, {
        bom,
        client: opts.client,
        exportsDir: join(resolve(opts.out), 'exports'),
        onEvent: (ev) => {
          if (opts.json) return;
          const line = formatClientEvent(ev);
          if (line) process.stdout.write(`${line}\n`);
        },
      });
    } catch (e) {
      process.stderr.write(`无法分析：${e.message}\n`);
      return 3;
    }
    if (ctx.empty || ctx.pages.length === 0) {
      process.stderr.write(`没有解析到任何原理图页：${opts.project}\n`);
      for (const sk of ctx.skipped ?? []) process.stderr.write(`  · ${basename(sk.file)}：${sk.reason}\n`);
      return 2;
    }

    const generatedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const provider = opts.noAi
      ? null
      : resolveProvider({
          provider: opts.provider,
          model: opts.model,
          apiKey: opts.apiKey,
          baseUrl: opts.baseUrl,
          home: process.env.BOARDWRENCH_HOME || join(process.cwd(), '.boardwrench'),
        });
    const human = !opts.json;
    const say = (line) => {
      if (human) process.stdout.write(`${line}\n`);
    };
    if (human) {
      say(`板手 BoardWrench v${VERSION} · Agent 分析`);
      say(`工程：${opts.project}`);
      say(
        `基线：${ctx.pages.length} 页 / ${ctx.pages.reduce((n, p) => n + p.components, 0)} 器件 / ${ctx.pages.reduce((n, p) => n + p.nets, 0)} 网络；工具已报 ${ctx.findings.length} 条`,
      );
      if (ctx.bom) say(`BOM：${basename(ctx.bom.file)}（匹配到 ${ctx.bomPage ?? '?'}）`);
      say('');
    }

    let agent = null;
    let reason = null;
    if (!provider) {
      reason = opts.noAi ? '已指定 --no-ai' : '未配置模型（环境变量 / ~/.pi/agent 都没有可用 provider）';
      say(`${reason}：只输出确定性工具基线。`);
    } else {
      const r = await runAgent({
        ctx,
        provider,
        maxSteps: opts.steps,
        onEvent: (ev) => {
          if (!human) return;
          const line = formatAgentEvent(ev);
          if (line) process.stdout.write(`${line}\n`);
        },
      });
      agent = r.agent;
      reason = r.reason;
    }

    if (agent) ctx.findings = mergeFindings(ctx.findings, agent.findings);
    ctx.agent = agent;
    ctx.agentReason = agent ? null : reason;
    ctx.agentProvider = provider?.label ?? null;
    ctx.agentModel = agent?.model ?? null;

    if (opts.json) {
      process.stdout.write(`${JSON.stringify(jsonPayload(ctx, generatedAt), null, 2)}\n`);
      return agent ? exitCodeFor(ctx) : 2;
    }

    process.stdout.write(`\n${consoleSummary(ctx)}\n`);

    const outDir = resolve(opts.out);
    mkdirSync(outDir, { recursive: true });
    const reportCtx = { generatedAt, version: VERSION, ...ctx, bomFile: ctx.bom?.file ?? null, skipped: ctx.skipped ?? [] };
    writeFileSync(join(outDir, 'REPORT.md'), renderMarkdown(reportCtx), 'utf8');
    writeFileSync(join(outDir, 'REPORT.html'), renderHtml(reportCtx), 'utf8');
    process.stdout.write(`→ ${join(outDir, 'REPORT.html')}\n`);
    return agent ? exitCodeFor(ctx) : 2;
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

  let ctx;
  try {
    ctx = opts.project
      ? await analyzeTarget(opts.project, {
          bom,
          client: opts.client,
          exportsDir: join(resolve(opts.out), 'exports'),
          onEvent: (ev) => {
            if (opts.json) return;
            const line = formatClientEvent(ev);
            if (line) process.stdout.write(`${line}\n`);
          },
        })
      : analyze(opts.files, { bom });
  } catch (e) {
    process.stderr.write(`无法分析：${e.message}\n`);
    return 3;
  }
  if (ctx.empty || (ctx.pages ?? []).length === 0) {
    process.stderr.write(`没有解析到任何原理图页：${opts.project}\n`);
    for (const sk of ctx.skipped ?? []) process.stderr.write(`  · ${basename(sk.file)}：${sk.reason}\n`);
    return 2;
  }
  const generatedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);

  if (opts.ai && ctx.findings.length > 0) {
    const provider = resolveProvider({
      provider: opts.provider,
      model: opts.model,
      apiKey: opts.apiKey,
      baseUrl: opts.baseUrl,
      home: process.env.BOARDWRENCH_HOME || join(process.cwd(), '.boardwrench'),
    });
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
    process.stdout.write(`${JSON.stringify(jsonPayload(ctx, generatedAt), null, 2)}\n`);
    return exitCodeFor(ctx);
  }

  process.stdout.write(`${consoleSummary(ctx)}\n`);

  const outDir = resolve(opts.out);
  mkdirSync(outDir, { recursive: true });
  const reportCtx = { generatedAt, version: VERSION, ...ctx, bomFile: ctx.bom?.file ?? null, skipped: ctx.skipped ?? [] };
  const md = renderMarkdown(reportCtx);
  const html = renderHtml(reportCtx);
  writeFileSync(join(outDir, 'REPORT.md'), md, 'utf8');
  writeFileSync(join(outDir, 'REPORT.html'), html, 'utf8');
  process.stdout.write(`→ ${join(outDir, 'REPORT.html')}\n`);

  return exitCodeFor(ctx);
}
