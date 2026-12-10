// 单文件 HTML 报告：内联 CSS，无外链，双击就开，可直接截图。
import { SEV_LABEL, relPath } from './markdown.mjs';
import { statusOf, coverageOf, summarizeResults } from './status.mjs';
import { coverageReport } from '../checks/catalog.mjs';

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const CSS = `
:root{--fg:#1a1d21;--muted:#616a75;--line:#e3e6ea;--bg:#fff;--err:#c0392b;--errbg:#fdf1ef;--warn:#9a6b00;--warnbg:#fdf7e6;--ok:#1e7a46;--code:#f6f7f9}
*{box-sizing:border-box}
body{margin:0;background:#fafbfc;color:var(--fg);font:15px/1.65 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif}
.wrap{max-width:900px;margin:0 auto;padding:40px 24px 64px;background:var(--bg);min-height:100vh}
h1{font-size:24px;margin:0 0 6px}
h2{font-size:17px;margin:36px 0 12px;padding-bottom:8px;border-bottom:1px solid var(--line)}
.meta{color:var(--muted);font-size:13px;margin:0 0 4px}
.meta code{background:var(--code);padding:1px 5px;border-radius:4px;font-size:12px}
.chips{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0 8px}
.chip{border:1px solid var(--line);border-radius:999px;padding:5px 14px;font-size:13px;color:var(--muted)}
.chip b{color:var(--fg)}
.chip.err{border-color:#f0c4bd;background:var(--errbg);color:var(--err)}
.chip.warn{border-color:#f0e0b4;background:var(--warnbg);color:var(--warn)}
.chip.ok{border-color:#bfe3ce;color:var(--ok)}
.card{border:1px solid var(--line);border-left:3px solid var(--line);border-radius:8px;padding:16px 18px;margin:14px 0;background:#fff}
.card.error{border-left-color:var(--err)}
.card.warn{border-left-color:#d9a300}
.card h3{margin:0 0 4px;font-size:15px}
.card .tag{font-size:12px;color:var(--muted);font-weight:400;margin-left:8px}
.card .why{margin:8px 0 10px;font-size:14px}
.card .label{font-size:12px;color:var(--muted);margin:10px 0 4px;letter-spacing:.02em}
pre{margin:0;background:var(--code);border-radius:6px;padding:10px 12px;overflow-x:auto;font:12.5px/1.7 ui-monospace,Consolas,monospace}
.line{color:var(--muted)}
table{border-collapse:collapse;width:100%;font-size:13.5px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line)}
th{color:var(--muted);font-weight:500;font-size:12.5px}
td.num{font-variant-numeric:tabular-nums}
.pass{color:var(--ok)}
.muted{color:var(--muted)}
footer{margin-top:44px;padding-top:14px;border-top:1px solid var(--line);color:var(--muted);font-size:12.5px}
`;

function findingsHtml(findings, empty = false) {
  if (findings.length === 0) {
    return empty ? '<p class="muted">没有可分析的结论（未解析到设计图页）。</p>' : '<p class="pass">没有发现问题。</p>';
  }
  return findings
    .map(
      (f) => `
  <div class="card ${esc(f.severity)}">
    <h3>${esc(f.subject)}<span class="tag">${esc(f.checkId)}${f.origin === 'agent' && f.checkId !== 'AGENT' ? ' · AGENT' : ''} · ${esc(SEV_LABEL[f.severity] ?? f.severity)}</span></h3>
    <div class="why">${esc(f.reason)}</div>
    <div class="label">证据</div>
    <pre>${f.evidence
      .map((e) => `<span class="line">${esc(relPath(e.file))}:${e.line}</span>  ${esc(e.text)}`)
      .join('\n')}</pre>
    ${f.suggestion ? `<div class="label">建议</div><div>${esc(f.suggestion)}</div>` : ''}
    ${f.possibleFalsePositive ? `<div class="label">可能的误报</div><div>${esc(f.possibleFalsePositive)}</div>` : ''}
    ${f.agentConfirmed ? `<div class="label">Agent 复核</div><div>与工具结论一致（${esc(f.agentConfidence ?? 'medium')}）${f.agentRaisedFrom ? `，并把严重度从「${esc(SEV_LABEL[f.agentRaisedFrom] ?? f.agentRaisedFrom)}」升级` : ''} — ${esc(f.agentReason ?? '')}</div>` : ''}
    ${f.ai ? `<div class="label">模型仲裁</div><div><b>${esc(f.ai.verdict)}</b>${f.aiDowngradedFrom ? `（由 ${esc(f.aiDowngradedFrom)} 降级为提示）` : ''} — ${esc(f.ai.reason)}</div>` : ''}
  </div>`,
    )
    .join('\n');
}

export function renderHtml(ctx) {
  const { generatedAt, version, inputs, summary, results, findings } = ctx;
  const errs = findings.filter((f) => f.severity === 'error').length;
  const warns = findings.filter((f) => f.severity === 'warn').length;
  const coverage = coverageOf(results);
  const catalog = coverageReport(results);
  const tally = summarizeResults(results);
  const empty = (inputs ?? []).length === 0;

  const rows = results
    .map((r) => {
      const s = statusOf(r);
      return `<tr><td>${esc(r.meta.id)}</td><td>${esc(r.meta.title)}</td><td class="num">${r.stats.evaluated}</td><td class="num">${r.stats.notEvaluated}</td><td class="${s.key === 'pass' ? 'pass' : s.key === 'issues' ? '' : 'muted'}">${esc(s.label)}</td></tr>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>板手 BoardWrench · 检查报告</title>
<style>${CSS}</style></head>
<body><div class="wrap">
<h1>板手 BoardWrench 检查报告</h1>
<p class="meta">生成于 ${esc(generatedAt)} · 工具版本 ${esc(version)}</p>
<p class="meta">输入：${inputs.map((i) => `<code>${esc(relPath(i.file))}</code> ${i.components} 器件 / ${i.nets} 网络`).join('　')}</p>
${ctx.clientExport ? `<p class="meta">客户端导出：<code>${esc(ctx.clientExport.source)}</code>（${ctx.clientExport.pages.length} 页${ctx.clientExport.bom ? ' + BOM' : ''}；documents 为空时由客户端重建画布导出网表）</p>` : ''}
${ctx.bomFile ? `<p class="meta">BOM：<code>${esc(relPath(ctx.bomFile))}</code>${ctx.bomPage ? `（匹配到「${esc(ctx.bomPage)}」）` : ''}</p>` : ''}
<p class="meta">检查覆盖：${catalog.implemented.length}/${catalog.total} 条已实现 · 本轮 ${coverage.evaluated} 项有结论 · ${coverage.notEvaluated} 项未判定</p>
<p class="meta">各检查状态：通过 ${tally.pass} · 部分未判定 ${tally.partial} · 未判定 ${tally.unknown} · 不适用 ${tally.na} · 有问题 ${tally.issues}</p>

${empty ? `<div class="card error"><h3>没有解析到任何原理图页<span class="tag">不是「没有问题」</span></h3><div class="why">${(ctx.skipped ?? []).map((s) => esc(s.reason)).join('<br>') || '这个文件里没有可读取的设计数据。'}</div><div class="label">可以做什么</div><div>① 确认工程是否已完整下载/保存；② 用嘉立创EDA客户端打开后另存为 .eprj3；③ 导出 Protel2 网表后直接分析 .net。</div></div>` : ''}

<div class="chips">
  ${errs > 0 ? `<span class="chip err"><b>${errs}</b> 条必须修</span>` : '<span class="chip ok">没有必须修的问题</span>'}
  ${warns > 0 ? `<span class="chip warn"><b>${warns}</b> 条需要确认</span>` : ''}
  <span class="chip"><b>${summary.evaluated}</b> 项判定</span>
  <span class="chip ${coverage.notEvaluated > 0 ? 'warn' : ''}"><b>${summary.notEvaluated}</b> 项未判定（缺数据，不等于通过）</span>
</div>
${coverage.notEvaluated > 0 ? `<p class="meta">注意：未判定项占 ${(100 - coverage.ratio * 100).toFixed(0)}%，它们没有结论。补齐方式见 <code>docs/constraints.md</code>。</p>` : ''}

${ctx.agent ? `<h2>Agent 分析</h2>
<p class="meta">模型 <code>${esc(ctx.agent.provider)}</code> · ${ctx.agent.steps.length} 步 · 工具 ${ctx.agent.toolCalls} 次 · 丢弃无证据结论 ${ctx.agent.rejected.length} 条 · token ${ctx.agent.tokens.total}</p>
<div class="card"><div class="why">${esc(ctx.agent.summary)}</div>
${ctx.agent.steps.length ? `<div class="label">做了什么</div><ol>${ctx.agent.steps.map((st) => `<li><code>${esc(st.tool)}</code>${st.args && Object.keys(st.args).length ? ` ${esc(JSON.stringify(st.args))}` : ''} → ${esc(st.note ?? '')}</li>`).join('')}</ol>` : ''}
${ctx.agent.unknowns.length ? `<div class="label">还不能确定</div><ul>${ctx.agent.unknowns.map((u) => `<li>${esc(u)}</li>`).join('')}</ul>` : ''}
${ctx.agent.nextSteps.length ? `<div class="label">建议顺序</div><ol>${ctx.agent.nextSteps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}
${ctx.agent.rejected.length ? `<div class="label">被丢弃的模型结论</div><ul>${ctx.agent.rejected.slice(0, 8).map((r) => `<li>${esc(r.subject)}：${esc(r.reason)}</li>`).join('')}</ul>` : ''}
</div>` : ctx.agentReason ? `<h2>Agent 分析</h2><p class="meta">Agent 未完成：${esc(ctx.agentReason)}。下面是确定性工具基线，<b>不等于 Agent 分析</b>。</p>` : ''}

<h2>逐条问题</h2>
${findingsHtml(findings, empty)}

<h2>检查明细</h2>
<table>
<thead><tr><th>检查</th><th>说明</th><th>判定</th><th>未判定</th><th>结论</th></tr></thead>
<tbody>
${rows}
</tbody></table>

${catalog.missing.length > 0 ? `<h2>未实现的检查</h2>
<p class="meta">本轮只跑了 ${catalog.implemented.length}/${catalog.total} 条。下面这些没有运行，它们的沉默不代表没问题：</p>
<ul>${catalog.missing.map((c) => `<li>${esc(c.id)} ${esc(c.name)}<span class="tag">清单状态 ${esc(c.status)}</span></li>`).join('')}</ul>` : ''}

<footer>
本报告只覆盖已实现的 ${catalog.implemented.length}/${catalog.total} 条检查（${catalog.implementedIds.map(esc).join('、')}）。未实现的 ${catalog.missingIds.map(esc).join('、') || '无'} 没有运行。<br>
参数来自网表自带的立创器件属性与本地约束库；拿不到参数的项标为「未判定」，不做推测。
</footer>
</div></body></html>
`;
}
