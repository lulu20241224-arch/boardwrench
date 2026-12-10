// Agent 的工具箱。模型只能通过这些工具看工程，看什么、看多少都由代码控制。
// 每个工具返回 JSON；出错返回 {ok:false,error}，让模型自己换一种查法，而不是崩掉整轮。
import { basename } from 'node:path';
import { coverageReport } from '../checks/catalog.mjs';
import { statusOf, coverageOf } from '../report/status.mjs';

const TOOL_NAMES = ['overview', 'run_check', 'query_net', 'query_component', 'search', 'read_lines'];

const MAX_RESULT_CHARS = 6000;

function clip(value) {
  const text = JSON.stringify(value);
  if (text.length <= MAX_RESULT_CHARS) return { text, truncated: false };
  return { text: `${text.slice(0, MAX_RESULT_CHARS)}…（已截断）`, truncated: true };
}

const pinLine = (pin) => ({
  ref: pin.ref,
  pin: pin.pin,
  symbolPin: pin.symbolPin || '',
  file: pin.srcFile || null,
  line: pin.srcLine ?? pin.line ?? null,
});

const findingBrief = (f) => ({
  checkId: f.checkId,
  severity: f.severity,
  subject: f.subject,
  reason: f.reason,
  evidence: (f.evidence ?? []).map((e) => ({ file: e.file, line: e.line, text: String(e.text ?? '').slice(0, 120) })),
  suggestion: f.suggestion ?? '',
  possibleFalsePositive: f.possibleFalsePositive ?? '',
});

/**
 * @param {object} args
 * @param {object} args.ctx analyzeTarget 的结果
 * @param {object} args.env createEnv 的返回值
 */
export function createToolbox({ ctx, env }) {
  const graphs = ctx.graphs ?? [];
  const allFindings = ctx.findings ?? [];
  const coverage = coverageOf(ctx.results ?? []);
  const catalog = coverageReport(ctx.results ?? []);
  const implemented = new Set((ctx.results ?? []).map((r) => r.meta.id));

  const tools = {
    /** 工程概览：页、器件/网络数、BOM、检查状态、已知问题。Agent 第一步通常用它 */
    overview() {
      return {
        project: basename(env.dir),
        kind: ctx.kind ?? 'eprj3',
        pages: (ctx.pages ?? []).map((p) => ({
          label: p.label,
          file: p.file,
          components: p.components,
          nets: p.nets,
          bomMatched: Boolean(p.bomMatched),
        })),
        totals: {
          components: (ctx.pages ?? []).reduce((n, p) => n + p.components, 0),
          nets: (ctx.pages ?? []).reduce((n, p) => n + p.nets, 0),
        },
        bom: ctx.bom ? { file: ctx.bom.file, page: ctx.bomPage ?? null } : null,
        coverage: { evaluated: coverage.evaluated, notEvaluated: coverage.notEvaluated },
        checks: (ctx.results ?? []).map((r) => ({
          id: r.meta.id,
          title: r.meta.title,
          status: statusOf(r).key,
          evaluated: r.stats.evaluated,
          notEvaluated: r.stats.notEvaluated,
          findings: r.findings.length,
        })),
        notImplemented: catalog.missing.map((c) => c.id),
        knownFindings: allFindings.map(findingBrief),
        evidenceFiles: [...new Set(graphs.map((g) => g.file).filter(Boolean))],
      };
    },

    /** 跑确定性检查。args: {checks?: string[]}；不给=全部已实现 */
    run_check(args = {}) {
      const wanted = Array.isArray(args.checks) ? args.checks : args.check ? [args.check] : null;
      const results = (ctx.results ?? []).filter((r) => !wanted || wanted.includes(r.meta.id));
      if (results.length === 0) return { ok: false, error: `没有这些检查：${(wanted ?? []).join(', ')}` };
      return {
        checks: results.map((r) => ({
          id: r.meta.id,
          title: r.meta.title,
          status: statusOf(r).key,
          evaluated: r.stats.evaluated,
          notEvaluated: r.stats.notEvaluated,
          note: r.stats.note ?? null,
          findings: r.findings.map(findingBrief),
        })),
      };
    },

    /** 按名字查网络：别名、所在页、全部引脚（带可引用的文件与行号） */
    query_net(args = {}) {
      const q = String(args.name ?? '').trim();
      if (!q) return { ok: false, error: '缺少 name' };
      const hits = [];
      for (const g of graphs) {
        for (const n of g.nets ?? []) {
          if (!n.name) continue;
          if (n.name.toLowerCase() === q.toLowerCase() || n.name.toLowerCase().includes(q.toLowerCase())) {
            hits.push({
              name: n.name,
              page: g.pageTitle,
              schematic: g.schematicName ?? null,
              file: g.file,
              line: n.line,
              pins: n.pins.slice(0, 60).map(pinLine),
            });
          }
        }
      }
      if (hits.length === 0) return { ok: false, error: `没有网络名包含「${q}」` };
      return { matches: hits.slice(0, 4), total: hits.length };
    },

    /** 按位号查器件：关键属性、每个引脚接到哪、可引用的文件与行号 */
    query_component(args = {}) {
      const q = String(args.designator ?? args.ref ?? '').trim();
      if (!q) return { ok: false, error: '缺少 designator' };
      const hit = [];
      for (const g of graphs) {
        for (const c of g.components ?? []) {
          if (c.designator.toLowerCase() !== q.toLowerCase()) continue;
          const pins = [];
          for (const n of g.nets ?? []) {
            for (const p of n.pins ?? []) {
              if (p.ref !== c.designator) continue;
              pins.push({ net: n.name || '（未命名）', pin: p.pin, symbolPin: p.symbolPin || '', file: p.srcFile || g.file, line: p.srcLine ?? p.line });
            }
          }
          const attrs = {};
          for (const key of ['Value', 'Name', 'Manufacturer Part', 'Supplier Part', 'Maximum Input Voltage', 'Output Voltage', 'Vceo', 'Add into BOM', 'Device', 'Footprint']) {
            if (c.attrs?.[key]) attrs[key] = c.attrs[key];
          }
          hit.push({
            designator: c.designator,
            parttype: c.parttype,
            page: g.pageTitle,
            file: g.file,
            line: c.line,
            inBom: c.inBom,
            attrs,
            pins: pins.slice(0, 60),
          });
        }
      }
      if (hit.length === 0) return { ok: false, error: `没有位号 ${q}` };
      return { matches: hit.slice(0, 3), total: hit.length };
    },

    /** 按片段搜索位号/网络 */
    search(args = {}) {
      const q = String(args.q ?? '').trim().toLowerCase();
      if (!q) return { ok: false, error: '缺少 q' };
      const comps = [];
      const nets = [];
      for (const g of graphs) {
        for (const c of g.components ?? []) if (c.designator.toLowerCase().includes(q) || String(c.parttype).toLowerCase().includes(q)) comps.push({ designator: c.designator, parttype: c.parttype, page: g.pageTitle });
        for (const n of g.nets ?? []) if (n.name && n.name.toLowerCase().includes(q)) nets.push({ name: n.name, pins: n.pins.length, page: g.pageTitle });
      }
      return { components: comps.slice(0, 20), nets: nets.slice(0, 20), componentTotal: comps.length, netTotal: nets.length };
    },

    /** 读工程文件的一段行（带行号）。只能读工程目录内的文件 */
    read_lines(args = {}) {
      const r = env.readRange(args.file, args.start, args.end);
      if (!r) return { ok: false, error: `读不了文件：${args.file}（不在工程目录内或文件名不唯一）` };
      return r;
    },
  };

  return {
    names: TOOL_NAMES,
    call(name, args = {}) {
      const fn = tools[name];
      if (!fn) return { ok: false, error: `没有工具 ${name}。可用：${TOOL_NAMES.join(', ')}` };
      try {
        const data = fn(args ?? {});
        if (data && data.ok === false) return data;
        const { text, truncated } = clip(data);
        return { ok: true, data, text, truncated };
      } catch (e) {
        return { ok: false, error: String(e.message ?? e).slice(0, 200) };
      }
    },
    implemented,
  };
}

export const TOOL_HELP = `
可用工具（每轮只调用一个）：
1. overview {}  
   工程概览：页、器件/网络数、BOM、8 条检查的状态与已知问题、未实现检查。
2. run_check {"checks":["CH-11"]}  
   跑确定性检查，拿完整判据/证据。不传 checks 表示全部已实现项。
3. query_net {"name":"TXD"}  
   查网络：所在页、全部引脚（含可引用的 file/line）、同名网络。
4. query_component {"designator":"U2"}  
   查器件：关键属性、每个引脚接到哪、可引用的 file/line。
5. search {"q":"CH340"}  
   按片段搜索位号与网络名。
6. read_lines {"file":"sch/.../P1.esch2","start":120,"end":150}  
   读工程文件的一段（最多 80 行），用于核对上下文。只能读工具返回过的路径。
`;
