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
  const out = [];

  out.push('# 板手 BoardWrench 检查报告');
  out.push('');
  out.push(`- 生成时间：${generatedAt}`);
  out.push(`- 工具版本：${version}`);
  out.push(`- 输入：${inputs.map((i) => `\`${relPath(i.file)}\`（${i.components} 器件 / ${i.nets} 网络）`).join('、')}`);
  if (ctx.bomFile) out.push(`- BOM：\`${relPath(ctx.bomFile)}\`${ctx.bomPage ? `（匹配到「${ctx.bomPage}」）` : ''}`);
  out.push(`- 检查覆盖：${catalog.implemented.length}/${catalog.total} 条已实现；本轮 ${coverage.evaluated} 项有结论，${coverage.notEvaluated} 项因缺参数未判定`);
  out.push(`- 各检查状态：通过 ${tally.pass} · 部分未判定 ${tally.partial} · 未判定 ${tally.unknown} · 不适用 ${tally.na} · 有问题 ${tally.issues}`);
  out.push('');

  out.push('## 结论');
  out.push('');
  if (findings.length === 0) {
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

  if (findings.length > 0) {
    out.push('## 逐条问题');
    out.push('');
    for (const f of findings) {
      out.push(`### [${SEV_LABEL[f.severity] ?? f.severity}] ${f.checkId} · ${f.subject}`);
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
