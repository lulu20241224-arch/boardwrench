// 模型结论的落地闸门。
// 模型可以多说，但只有「证据能落到真实文件与行号上」的结论才会进入报告。
// 这是「零幻觉」唯一可验证的实现方式：不靠提示词自我约束，靠代码丢弃。
const SEVERITIES = new Set(['error', 'warn', 'info']);
const CONFIDENCE = new Set(['high', 'medium', 'low']);

const text = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const listText = (v, max = 240) => text(v, max).replace(/^\s*(\d+[.)、]|[-*•]|第[一二三四五六七八九十\d]+步[:：]?)\s*/, '');

/**
 * @param {object} final 模型给的 final JSON
 * @param {object} opts
 * @param {ReturnType<import('./env.mjs').createEnv>} opts.env
 * @param {Set<string>} opts.implementedIds
 * @returns {{summary:string, findings:object[], unknowns:string[], nextSteps:string[], rejected:{subject:string,reason:string}[]}}
 */
export function validateFinal(final, { env, implementedIds }) {
  const rejected = [];
  const findings = [];
  const seen = new Set();

  const raw = Array.isArray(final?.findings) ? final.findings.slice(0, 8) : [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      rejected.push({ subject: '（非对象）', reason: 'finding 不是对象' });
      continue;
    }
    const subject = text(item.subject, 160);
    const reason = text(item.reason, 400);
    if (!subject || !reason) {
      rejected.push({ subject: subject || '（无标题）', reason: '缺少 subject 或 reason' });
      continue;
    }
    // findings 只写「问题」。模型偶尔会把「某检查通过/没有断网」当成结论，
    // 这类正向陈述没有可执行的下一步，也会让人误以为我们做了全量保证。
    if (/(通过|正常|无异常)$|没有问题|没问题|未发现问题/.test(subject)) {
      rejected.push({ subject, reason: '这不是问题结论（正向陈述不进 findings）' });
      continue;
    }

    const evidence = [];
    const evReasons = [];
    const list = Array.isArray(item.evidence) ? item.evidence.slice(0, 4) : [];
    for (const e of list) {
      const checked = env.checkEvidence(e?.file, e?.line);
      if (checked.ok) evidence.push({ file: checked.file, line: checked.line, text: checked.text });
      else evReasons.push(checked.reason);
    }
    if (evidence.length === 0) {
      rejected.push({ subject, reason: evReasons[0] ?? '没有给出证据' });
      continue;
    }

    const key = `${subject}\u0000${evidence.map((e) => `${e.file}:${e.line}`).join('|')}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const checkId = implementedIds.has(String(item.checkId)) ? String(item.checkId) : 'AGENT';
    findings.push({
      checkId,
      origin: 'agent',
      severity: SEVERITIES.has(item.severity) ? item.severity : 'warn',
      title: 'Agent 分析',
      subject,
      reason,
      evidence,
      suggestion: text(item.suggestion, 400) || '先按证据所在位置核对，再决定改值还是补数据',
      possibleFalsePositive: text(item.possibleFalsePositive, 300) || '模型基于工具返回的上下文判断；若知道工具看不到的信息（跨页、手册、实物），以实际情况为准',
      confidence: CONFIDENCE.has(item.confidence) ? item.confidence : 'medium',
      modelText: text(item.reason, 400),
    });
  }

  return {
    summary: text(final?.summary, 800) || '（模型没有给出总结）',
    findings,
    unknowns: (Array.isArray(final?.unknowns) ? final.unknowns : []).map((x) => listText(x, 200)).filter(Boolean).slice(0, 10),
    nextSteps: (Array.isArray(final?.next_steps) ? final.next_steps : []).map((x) => listText(x, 240)).filter(Boolean).slice(0, 8),
    rejected,
  };
}

/**
 * 把 Agent 结论并进工具基线：
 *   · 基线结论永远保留（origin: tool）
 *   · 同一处证据的 Agent 结论标记为「确认」，不重复贴一遍
 *   · 其余追加（origin: agent）
 */
export function mergeFindings(baseline, agentFindings) {
  const out = baseline.map((f) => ({ ...f, origin: f.origin ?? 'tool' }));
  // 证据路径统一成 /：工具给的可能是反斜杠绝对路径，模型引用时可能是正斜杠，
  // 不统一会导致同一条证据被当成两条（该复核的变成新结论）。
  const evKey = (e) => `${String(e?.file ?? '').replace(/\\/g, '/')}:${e?.line}`;
  const byEvidence = new Map();
  for (const f of out) {
    for (const e of f.evidence ?? []) byEvidence.set(evKey(e), f);
  }
  const rank = { info: 0, warn: 1, error: 2 };
  for (const a of agentFindings) {
    // 只有「同一条检查 + 同一处证据」才算复核。
    // 不同 checkId（例如 AGENT 的版本歧义）即使引用同一行，也是一个新观点，不能吞掉。
    const candidates = (a.evidence ?? []).map((e) => byEvidence.get(evKey(e))).filter(Boolean);
    const hit = candidates.find((f) => f.checkId === a.checkId);
    if (hit) {
      hit.agentConfirmed = true;
      hit.agentReason = a.reason;
      hit.agentConfidence = a.confidence;
      // 模型可以「升级」严重度（有额外推理），但不能降级——降级只属于误报仲裁。
      if ((rank[a.severity] ?? 1) > (rank[hit.severity] ?? 1)) {
        hit.agentRaisedFrom = hit.severity;
        hit.severity = a.severity;
      }
      continue;
    }
    out.push({ origin: 'agent', ...a });
  }
  const order = { error: 0, warn: 1, info: 2 };
  out.sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3));
  return out;
}
