// Markdown 报告。给终端用户与 diff 看，HTML 版给演示和截图用。
import { statusOf, coverageOf, summarizeResults } from './status.mjs';
import { coverageReport } from '../checks/catalog.mjs';

const SEV_LABEL = { error: '必须修', warn: '需要确认', info: '提示' };

function relPath(p) {
  return String(p).replace(/\\/g, '/').split('/samples/').pop() ?? String(p);
}

export function renderMarkdown(ctx) {
  const { generatedAt, version, inputs, summary, results, findings } = ctx;
  const coverage = coverageOf(results);
  const catalog = coverageReport(results);
  const tally = summarizeResults(results);
  const empty = (inputs ?? []).length === 0;
  const out = [];

  out.push('# 板手 BoardWrench 检查报告');
  out.push('');
  out.push(`- 生成时间：${generatedAt}`);
  out.push(`- 工具版本：${version}`);
  out.push(`- 输入：${inputs.map((i) => `\`${relPath(i.file)}\`（${i.components} 器件 / ${i.nets} 网络）`).join('、')}`);
  if (ctx.clientExport) {
    out.push(`- 客户端导出：\`${ctx.clientExport.source}\`（${ctx.clientExport.pages.length} 页${ctx.clientExport.bom ? ' + BOM' : ''}；documents 为空时由客户端重建画布导出网表）`);
  }
  if (ctx.bomFile) out.push(`- BOM：\`${relPath(ctx.bomFile)}\`${ctx.bomPage ? `（匹配到「${ctx.bomPage}」）` : ''}`);
  out.push(`- 检查覆盖：${catalog.implemented.length}/${catalog.total} 条已实现；本轮 ${coverage.evaluated} 项有结论，${coverage.notEvaluated} 项因缺参数未判定`);
  out.push(`- 各检查状态：通过 ${tally.pass} · 部分未判定 ${tally.partial} · 未判定 ${tally.unknown} · 不适用 ${tally.na} · 有问题 ${tally.issues}`);
  out.push('');

  out.push('## 结论');
  out.push('');
  if (empty) {
    out.push('**没有解析到任何原理图页——这不代表没有问题。**');
    out.push('');
    for (const sk of ctx.skipped ?? []) out.push(`- ${sk.reason}`);
    out.push('');
    out.push('可以：① 确认工程是否已完整下载/保存；② 用嘉立创EDA客户端打开后另存为 .eprj3；③ 导出 Protel2 网表后直接分析 .net。');
  } else if (findings.length === 0) {
    out.push(`没有发现问题。共 ${summary.evaluated} 项判定通过，${summary.notEvaluated} 项因缺参数未判定。`);
  } else {
    const errs = findings.filter((f) => f.severity === 'error').length;
    const warns = findings.filter((f) => f.severity === 'warn').length;
    out.push(`发现 **${findings.length} 条**：必须修 ${errs} 条，需要确认 ${warns} 条。`);
    if (coverage.notEvaluated > 0) {
      out.push('');
      out.push(`> 注意：还有 ${coverage.notEvaluated} 项**未判定**，不是通过。缺的是数据，不是问题不存在。`);
    }
    out.push('');
    out.push('| 严重度 | 检查 | 对象 |');
    out.push('|---|---|---|');
    for (const f of findings) {
      out.push(`| ${SEV_LABEL[f.severity] ?? f.severity} | ${f.checkId} | ${f.subject} |`);
    }
  }
  out.push('');

  if (ctx.agent) {
    const a = ctx.agent;
    out.push('## Agent 分析');
    out.push('');
    out.push(`模型：\`${a.provider}\` · ${a.steps.length} 步 · 工具 ${a.toolCalls} 次 · 丢弃无证据结论 ${a.rejected.length} 条 · token ${a.tokens.total}`);
    out.push('');
    out.push(`> ${a.summary}`);
    out.push('');
    if (a.steps.length > 0) {
      out.push('**做了什么**');
      out.push('');
      for (const st of a.steps) {
        const args = st.args && Object.keys(st.args).length ? ` \`${JSON.stringify(st.args)}\`` : '';
        out.push(`${st.step}. \`${st.tool}\`${args} → ${st.ok ? st.note : `失败：${st.note}`}`);
      }
      out.push('');
    }
    if (a.unknowns.length > 0) {
      out.push('**还不能确定**');
      out.push('');
      for (const u of a.unknowns) out.push(`- ${u}`);
      out.push('');
    }
    if (a.nextSteps.length > 0) {
      out.push('**建议顺序**');
      out.push('');
      a.nextSteps.forEach((x, i) => out.push(`${i + 1}. ${x}`));
      out.push('');
    }
    if (a.rejected.length > 0) {
      out.push('**被丢弃的模型结论**（证据无法落到真实文件/行号）');
      out.push('');
      for (const r of a.rejected.slice(0, 8)) out.push(`- ${r.subject}：${r.reason}`);
      out.push('');
    }
  } else if (ctx.agentReason) {
    out.push('## Agent 分析');
    out.push('');
    out.push(`> Agent 未完成：${ctx.agentReason}。下面是确定性工具基线，**不等于 Agent 分析**。`);
    out.push('');
  }

  if (findings.length > 0) {
    out.push('## 逐条问题');
    out.push('');
    for (const f of findings) {
      const origin = f.origin === 'agent' && f.checkId !== 'AGENT' ? '（Agent）' : '';
      out.push(`### [${SEV_LABEL[f.severity] ?? f.severity}] ${f.checkId}${origin} · ${f.subject}`);
      out.push('');
      out.push(`**判据** ${f.reason}`);
      out.push('');
      out.push('**证据**');
      out.push('');
      out.push('```');
      for (const e of f.evidence) out.push(`${relPath(e.file)}:${e.line}  ${e.text}`);
      out.push('```');
      out.push('');
      if (f.suggestion) {
        out.push(`**建议** ${f.suggestion}`);
        out.push('');
      }
      if (f.possibleFalsePositive) {
        out.push(`**可能的误报** ${f.possibleFalsePositive}`);
        out.push('');
      }
      if (f.agentConfirmed) {
        const raised = f.agentRaisedFrom ? `，并把严重度从「${SEV_LABEL[f.agentRaisedFrom] ?? f.agentRaisedFrom}」升级` : '';
        out.push(`**Agent 复核** 与工具结论一致（${f.agentConfidence ?? 'medium'}）${raised} — ${f.agentReason ?? ''}`);
        out.push('');
      }
      if (f.ai) {
        const downgraded = f.aiDowngradedFrom ? `（由 ${f.aiDowngradedFrom} 降级为提示）` : '';
        out.push(`**模型仲裁** ${f.ai.verdict}${downgraded} — ${f.ai.reason}`);
        if (f.ai.evidence && f.ai.evidence.length) out.push(`　依据：${f.ai.evidence.join('；')}`);
        out.push('');
      }
    }
  }

  out.push('## 检查明细');
  out.push('');
  out.push('| 检查 | 说明 | 判定数 | 未判定 | 结论 |');
  out.push('|---|---|---|---|---|');
  for (const r of results) {
    const s = statusOf(r);
    out.push(
      `| ${r.meta.id} | ${r.meta.title} | ${r.stats.evaluated} | ${r.stats.notEvaluated} | ${s.label} |`,
    );
  }
  out.push('');

  if (catalog.missing.length > 0) {
    out.push('## 未实现的检查');
    out.push('');
    out.push(`本轮只跑了 ${catalog.implemented.length}/${catalog.total} 条。下面这些**没有运行**，它们的沉默不代表没问题：`);
    out.push('');
    for (const c of catalog.missing) out.push(`- ${c.id} ${c.name}（清单状态 ${c.status}）`);
    out.push('');
  }

  const notEval = results.filter((r) => r.stats.notEvaluated > 0);
  if (notEval.length > 0) {
    out.push('## 未判定');
    out.push('');
    for (const r of notEval) {
      out.push(`- ${r.meta.id} ${r.meta.title}：${r.stats.notEvaluated} 项缺少参数，无法判定。`);
    }
    out.push('');
    out.push('缺的是器件手册参数（耐压、Vceo 等）。补齐方式见 `docs/constraints.md`。');
    out.push('');
  }

  out.push('---');
  out.push('');
  out.push(`本报告只覆盖已实现的 ${catalog.implemented.length}/${catalog.total} 条检查（${catalog.implementedIds.join('、')}）。未实现的 ${catalog.missingIds.join('、') || '无'} 没有运行，它们沉默不代表问题不存在。`);
  return `${out.join('\n')}\n`;
}

export { SEV_LABEL, relPath };
