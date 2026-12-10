// 检查结论的状态判定。报告、终端摘要、Web 三处共用，避免各写一套。
//
// 四种状态，不能只用"有没有 findings"来分：
//   pass      全部判定通过
//   partial   有结论，但还有项因缺参数未判定
//   unknown   有目标但一项都没判定（缺数据），**不等于通过**
//   na        这条检查在本工程没有可判对象（例如板上没有 I2C 总线），不是缺数据
//   issues    这一条检查报了问题
export function statusOf(result) {
  const findings = result.findings?.length ?? 0;
  const evaluated = result.stats?.evaluated ?? 0;
  const notEvaluated = result.stats?.notEvaluated ?? 0;
  if (findings > 0) return { key: 'issues', label: `${findings} 条问题` };
  if (evaluated === 0) {
    return notEvaluated > 0 ? { key: 'unknown', label: '未判定' } : { key: 'na', label: '不适用' };
  }
  if (notEvaluated > 0) return { key: 'partial', label: '部分未判定' };
  return { key: 'pass', label: '通过' };
}

export function summarizeResults(results) {
  const out = { pass: 0, partial: 0, unknown: 0, na: 0, issues: 0 };
  for (const r of results) out[statusOf(r).key] += 1;
  return out;
}

/** 最高严重度：error > warn > info > 无 */
export function worstSeverity(findings) {
  let worst = null;
  for (const f of findings) {
    if (f.severity === 'error') return 'error';
    if (f.severity === 'warn') worst = 'warn';
    else if (!worst) worst = 'info';
  }
  return worst;
}

/**
 * 退出码：0 通过 / 1 必须修或需确认 / 2 数据不足 / 3 环境错误。
 * 只有「提示」级时返回 0：BOM 里多出的位号在多图页工程里是正常现象，不该让 CI 失败。
 */
export function exitCodeFor(ctx) {
  const worst = worstSeverity(ctx.findings ?? []);
  if (worst === 'error' || worst === 'warn') return 1;
  if ((ctx.summary?.evaluated ?? 0) === 0) return 2;
  return 0;
}

/**
 * 覆盖率：本轮检查里有多少项真正给出了结论。
 * 报告顶部与 Web 都用它，避免用户把「未判定」读成「没问题」。
 */
export function coverageOf(results) {
  let evaluated = 0;
  let notEvaluated = 0;
  for (const r of results) {
    evaluated += r.stats?.evaluated ?? 0;
    notEvaluated += r.stats?.notEvaluated ?? 0;
  }
  const total = evaluated + notEvaluated;
  return { evaluated, notEvaluated, total, ratio: total === 0 ? 0 : evaluated / total };
}
