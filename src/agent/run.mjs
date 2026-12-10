// Agent 主循环：模型决定下一步 → 代码执行工具 → 结果回喂 → 直到 final。
// 控制权在代码：步数、工具白名单、证据校验、预算。
import { chat } from '../ai/client.mjs';
import { createEnv } from './env.mjs';
import { createToolbox } from './tools.mjs';
import { SYSTEM, buildUserMessage, parseAction } from './protocol.mjs';
import { validateFinal } from './validate.mjs';

const DEFAULTS = { maxSteps: 7, maxToolCalls: 7, timeoutMs: 70_000 };

/**
 * @param {object} opts
 * @param {object} opts.ctx analyzeTarget 的结果（含 dir / graphs / results / findings）
 * @param {object} opts.provider resolveProvider 的返回值；null 表示不跑 Agent
 * @param {number} [opts.maxSteps]
 * @param {number} [opts.maxToolCalls]
 * @param {typeof fetch} [opts.fetchImpl]
 * @param {(ev:object)=>void} [opts.onEvent]
 */
export async function runAgent({ ctx, provider, maxSteps = DEFAULTS.maxSteps, maxToolCalls = DEFAULTS.maxToolCalls, fetchImpl = fetch, onEvent = () => {} }) {
  if (!provider) return { agent: null, reason: 'no_provider' };

  const started = Date.now();
  const env = createEnv({ dir: ctx.dir, files: ctx.project?.files ?? [], virtualFiles: ctx.virtualFiles ?? null });
  const toolbox = createToolbox({ ctx, env });
  const implementedIds = new Set((ctx.results ?? []).map((r) => r.meta.id));

  const messages = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: buildUserMessage(ctx, { maxSteps }) },
  ];
  const steps = [];
  const tokens = { prompt: 0, completion: 0, total: 0 };
  let toolCalls = 0;
  let invalid = 0;
  let nudged = false;

  onEvent({ type: 'agent_start', provider: provider.label, maxSteps, model: provider.model });

  for (let step = 1; step <= maxSteps; step += 1) {
    let res;
    try {
      res = await chat({ provider, messages, json: true, timeoutMs: DEFAULTS.timeoutMs, fetchImpl, temperature: 0.2 });
    } catch (e) {
      const reason = `模型调用失败：${String(e.message ?? e).slice(0, 200)}`;
      onEvent({ type: 'agent_error', reason });
      return { agent: null, reason, steps, tokens };
    }

    if (res.usage) {
      tokens.prompt += res.usage.prompt_tokens ?? 0;
      tokens.completion += res.usage.completion_tokens ?? 0;
      tokens.total += res.usage.total_tokens ?? 0;
    }
    const raw = String(res.text ?? '').trim();
    const action = parseAction(raw);

    if (!action) {
      invalid += 1;
      steps.push({ step, tool: '（非法输出）', ok: false, note: raw.slice(0, 160) });
      onEvent({ type: 'agent_step', step, tool: '（非法输出）', args: {}, note: raw.slice(0, 200) });
      if (invalid >= 3) {
        const reason = '模型连续三次没有输出合法 JSON';
        onEvent({ type: 'agent_error', reason });
        return { agent: null, reason, steps, tokens };
      }
      messages.push({ role: 'assistant', content: raw.slice(0, 1000) });
      messages.push({ role: 'user', content: '上一条不是合法 JSON。只输出一个 JSON 对象，不要解释：调用工具用 {"tool":"...","args":{...}}，结束用 {"final":{...}}。' });
      continue;
    }
    invalid = 0;

    if (action.final) {
      const checked = validateFinal(action.final, { env, implementedIds });
      const agent = {
        provider: provider.label,
        model: res.model ?? provider.model,
        summary: checked.summary,
        findings: checked.findings,
        unknowns: checked.unknowns,
        nextSteps: checked.nextSteps,
        rejected: checked.rejected,
        steps,
        toolCalls,
        tokens,
        durationMs: Date.now() - started,
        stopped: 'final',
      };
      onEvent({ type: 'agent_final', summary: agent.summary, findings: agent.findings.length, rejected: agent.rejected.length });
      onEvent({ type: 'agent_done', steps: steps.length, toolCalls, tokens });
      return { agent, reason: null };
    }

    if (typeof action.tool !== 'string' || !action.tool.trim()) {
      invalid += 1;
      steps.push({ step, tool: '（缺 tool）', ok: false, note: raw.slice(0, 120) });
      onEvent({ type: 'agent_step', step, tool: '（缺 tool）', args: {} });
      messages.push({ role: 'assistant', content: raw.slice(0, 1000) });
      messages.push({ role: 'user', content: '缺少 tool。格式：{"tool":"工具名","args":{...}} 或 {"final":{...}}。' });
      if (invalid >= 2) {
        const reason = '模型没有给出 tool/final';
        onEvent({ type: 'agent_error', reason });
        return { agent: null, reason, steps, tokens };
      }
      continue;
    }

    const name = action.tool.trim();
    const args = action.args && typeof action.args === 'object' ? action.args : {};
    onEvent({ type: 'agent_step', step, tool: name, args });

    if (toolCalls >= maxToolCalls) {
      steps.push({ step, tool: name, ok: false, note: '工具调用预算用尽' });
      messages.push({ role: 'assistant', content: raw.slice(0, 1000) });
      messages.push({ role: 'user', content: '工具调用次数已用完。现在必须输出 {"final":{...}}，没有证据的结论写进 unknowns。' });
      continue;
    }

    toolCalls += 1;
    const result = toolbox.call(name, args);
    const note = result.ok ? summarizeResult(name, result.data) : result.error;
    steps.push({ step, tool: name, args, ok: result.ok, note });
    onEvent({ type: 'agent_tool', step, tool: name, ok: result.ok, note });

    messages.push({ role: 'assistant', content: raw.slice(0, 1000) });
    messages.push({
      role: 'user',
      content: `工具 ${name} 的结果：\n${result.ok ? result.text : JSON.stringify({ error: result.error })}`,
    });

    if (!nudged && (toolCalls >= Math.max(3, maxToolCalls - 2) || step >= maxSteps - 2)) {
      nudged = true;
      messages.push({ role: 'user', content: '预算快用完了。下一次响应必须优先输出 {"final":{...}}；只补最关键的 1 条证据，没证据的写进 unknowns。' });
    }
  }

  // 步数用尽仍未 final：再给一次「只要结论」的机会，避免整轮白跑。
  try {
    messages.push({
      role: 'user',
      content: '步数已经用尽。现在只输出 {"final":{...}}，只使用上面工具结果里出现过的 file 与 line；拿不准的写进 unknowns，不要调用工具。',
    });
    const res = await chat({ provider, messages, json: true, timeoutMs: DEFAULTS.timeoutMs, fetchImpl, temperature: 0.2 });
    if (res.usage) {
      tokens.prompt += res.usage.prompt_tokens ?? 0;
      tokens.completion += res.usage.completion_tokens ?? 0;
      tokens.total += res.usage.total_tokens ?? 0;
    }
    const action = parseAction(res.text);
    if (action?.final) {
      const checked = validateFinal(action.final, { env, implementedIds });
      const agent = {
        provider: provider.label,
        model: res.model ?? provider.model,
        summary: checked.summary,
        findings: checked.findings,
        unknowns: checked.unknowns,
        nextSteps: checked.nextSteps,
        rejected: checked.rejected,
        steps,
        toolCalls,
        tokens,
        durationMs: Date.now() - started,
        stopped: 'forced_final',
      };
      onEvent({ type: 'agent_final', summary: agent.summary, findings: agent.findings.length, rejected: agent.rejected.length });
      onEvent({ type: 'agent_done', steps: steps.length, toolCalls, tokens });
      return { agent, reason: null };
    }
  } catch {
    // 忽略强制收尾的失败，下面按未完成处理
  }

  const reason = `达到步数上限（${maxSteps}）仍未给出结论`;
  onEvent({ type: 'agent_error', reason });
  return { agent: null, reason, steps, tokens };
}

function summarizeResult(name, data) {
  if (!data) return '';
  if (name === 'overview') return `${data.pages?.length ?? 0} 页 / ${data.totals?.components ?? 0} 器件 / ${data.totals?.nets ?? 0} 网络；已知问题 ${data.knownFindings?.length ?? 0} 条`;
  if (name === 'run_check') return `${data.checks?.length ?? 0} 条检查，问题 ${data.checks?.reduce((n, c) => n + c.findings.length, 0) ?? 0} 条`;
  if (name === 'query_net') return `${data.total ?? 0} 个匹配，首个 ${data.matches?.[0]?.name ?? ''} 有 ${data.matches?.[0]?.pins?.length ?? 0} 个引脚`;
  if (name === 'query_component') return `${data.total ?? 0} 个匹配：${data.matches?.map((m) => m.designator).join(', ') ?? ''}`;
  if (name === 'search') return `器件 ${data.componentTotal ?? 0} / 网络 ${data.netTotal ?? 0}`;
  if (name === 'read_lines') return `${data.file}:${data.start}-${data.end}（共 ${data.total} 行）`;
  return '';
}
