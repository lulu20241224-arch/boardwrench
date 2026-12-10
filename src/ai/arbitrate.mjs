// 误报仲裁：让模型读上下文判断这条告警是不是特殊写法导致的假警报。
//
// 契约（写死，不许越界）：
//   · 模型只能给出 real / likely_false / unsure 三种判断
//   · likely_false 只把严重度降级为 info，**绝不删除告警**
//   · 输出不合法就保持原样，记 rejected
//   · 每次运行有仲裁次数上限（默认 5），防止靠堆次数把误报压到 0
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { chat } from './client.mjs';
import { PROMPT_VERSION } from './config.mjs';
import { summarizeGraph, expandRelated } from './context.mjs';

const SYSTEM = `你是硬件电路评审助手。你会收到一条自动检查产生的告警，以及这块板的局部上下文。
你的任务是判断：这条告警是真问题，还是特殊电路写法导致的误报。

严格规则：
1. 只输出 JSON，不要任何额外文字。
2. 判断只能取三个值之一："real"（真问题）、"likely_false"（很可能是误报）、"unsure"（看不出来）。
3. 只有当上下文里能找到具体依据时，才可以说 likely_false。依据必须指向具体位号或网络。
4. 上下文没提到的器件、网络、参数，不许假设它存在。
5. 拿不准就输出 unsure，不要为了显得聪明而猜。
6. reason 用中文，一句话，不超过 60 字，必须说明依据。

输出格式：
{"verdict":"real|likely_false|unsure","reason":"...","evidence":["依据1","依据2"]}`;

const VERDICTS = new Set(['real', 'likely_false', 'unsure']);

function cacheKey(finding, context) {
  const raw = [PROMPT_VERSION, finding.checkId, finding.subject, finding.reason, context].join('\u0000');
  return createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

function readCache(dir, key) {
  if (!dir) return null;
  const file = join(dir, `${key}.json`);
  if (!existsSync(file)) return null;
  try {
    const cached = JSON.parse(readFileSync(file, 'utf8'));
    // 缓存目录用户可写：读回来也必须过同一套 schema，
    // 否则往缓存里放一条 {"verdict":"likely_false"} 就能静默降级真问题。
    if (!cached || !VERDICTS.has(cached.verdict)) return null;
    if (typeof cached.reason !== 'string' || cached.reason.trim() === '') return null;
    return { ...cached, evidence: Array.isArray(cached.evidence) ? cached.evidence.slice(0, 4).map(String) : [], fromCache: true };
  } catch {
    return null;
  }
}

function writeCache(dir, key, value) {
  if (!dir) return;
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${key}.json`), JSON.stringify(value, null, 2), 'utf8');
  } catch {
    // 缓存失败不影响主流程
  }
}

/**
 * @param {object[]} findings
 * @param {object} opts
 * @param {object[]} opts.graphs
 * @param {object} opts.provider
 * @param {number} [opts.limit]
 * @param {string} [opts.cacheDir]
 * @param {typeof fetch} [opts.fetchImpl]
 * @param {(ev:object)=>void} [opts.onEvent]
 */
export async function arbitrate(findings, { graphs = [], provider, limit = 5, cacheDir = null, fetchImpl = fetch, onEvent = () => {} }) {
  if (!provider) {
    return { findings, stats: { tried: 0, downgraded: 0, skipped: findings.length, reason: '未配置模型' } };
  }

  // 按文件路径匹配图页，不能按页名：多页工程里页名可能重名（本工程两页都叫 P1），
  // 按页名会把另一页的连接关系喂给这条告警，模型会据此把真问题判成误报。
  const findGraph = (finding) => {
    const file = String(finding.evidence?.[0]?.file ?? '').replace(/\\/g, '/');
    if (!file) return graphs[0] ?? null;
    return graphs.find((g) => String(g.file).replace(/\\/g, '/') === file) ?? graphs[0] ?? null;
  };
  const targets = findings
    .map((f, index) => ({ finding: f, index }))
    .filter(({ finding }) => finding.severity !== 'info')
    .slice(0, limit);
  let downgraded = 0;
  let rejected = 0;
  let cached = 0;
  const tokens = { prompt: 0, completion: 0, total: 0 };

  const out = findings.map((f) => ({ ...f }));

  for (const { finding: target, index } of targets) {
    // 按索引取副本：同一页/不同页可能出现完全相同的 checkId + subject，
    // 按字段匹配会把仲裁结果写到另一条告警上。
    const live = out[index];
    if (!live) continue;

    const graph = findGraph(live);
    const fileLabel = String(live.evidence?.[0]?.file ?? '（未知文件）').replace(/\\/g, '/');
    const sameSch = graphs.filter((g) => g !== graph && g.schematicUuid && g.schematicUuid === graph?.schematicUuid);
    const otherSch = graphs.filter((g) => g !== graph && !(g.schematicUuid && g.schematicUuid === graph?.schematicUuid));
    const netList = (g) => g.nets.map((x) => x.name).filter(Boolean).join(' ') || '无';
    const shapes = [
      sameSch.length
        ? `【同一份原理图内的其他图页（可能与本页共享网络）】\n` +
          sameSch.map((g) => `- 图页「${g.pageTitle}」命名网络：${netList(g)}`).join('\n')
        : '【同一份原理图内没有其他图页：本页是独立的，网络不会跨到别处】',
      otherSch.length
        ? `【其他原理图（不同图纸/修订版，与本页不共享网络，不要用来解释本页）】\n` +
          otherSch.map((g) => `- 「${g.pageTitle}」(${String(g.file).replace(/\\/g, '/')}) 命名网络：${netList(g)}`).join('\n')
        : '',
    ].filter(Boolean);
    const context = graph
      ? [
          `【本告警所在文件】${fileLabel}`,
          `【本项目共 ${graphs.length} 页，已全部读入。器件的引脚只能连在它自己所在的那一页上，跨页只能靠同名网络标签。】`,
          summarizeGraph(graph),
          expandRelated(graph, live),
          ...shapes,
        ].join('\n')
      : `【本告警所在文件】${fileLabel}\n（无上下文）`;

    const key = cacheKey(live, context);
    let verdict = readCache(cacheDir, key);

    if (verdict) {
      cached += 1;
    } else {
      const userMsg = [
        `告警所在文件：${fileLabel}`,
        `告警：${live.checkId} ${live.subject}`,
        `当前严重度：${live.severity}`,
        `判据：${live.reason}`,
        `证据：`,
        ...live.evidence.map((e) => `- ${e.file}:${e.line} ${e.text}`),
        `可能的误报提示：${live.possibleFalsePositive ?? '（未给出）'}`,
        '',
        '上下文：',
        context,
      ].join('\n');

      onEvent({ type: 'arbitrate_start', subject: live.subject, checkId: live.checkId });
      try {
        const res = await chat({
          provider,
          messages: [
            { role: 'system', content: SYSTEM },
            { role: 'user', content: userMsg },
          ],
          json: true,
          fetchImpl,
          timeoutMs: 45_000,
        });
        const parsed = JSON.parse(res.text);
        if (!VERDICTS.has(parsed.verdict)) throw new Error(`verdict 非法：${parsed.verdict}`);
        if (typeof parsed.reason !== 'string' || parsed.reason.trim() === '') throw new Error('reason 为空');
        verdict = {
          verdict: parsed.verdict,
          reason: String(parsed.reason ?? '').slice(0, 200),
          evidence: Array.isArray(parsed.evidence) ? parsed.evidence.slice(0, 4).map(String) : [],
          model: res.model,
          at: new Date().toISOString(),
        };
        if (res.usage) {
          tokens.prompt += res.usage.prompt_tokens ?? 0;
          tokens.completion += res.usage.completion_tokens ?? 0;
          tokens.total += res.usage.total_tokens ?? 0;
        }
        writeCache(cacheDir, key, verdict);
      } catch (e) {
        rejected += 1;
        onEvent({ type: 'arbitrate_rejected', subject: live.subject, error: String(e).slice(0, 160) });
        continue;
      }
    }

    live.ai = verdict;
    if (verdict.verdict === 'likely_false') {
      // 只降级，不删除
      live.severity = 'info';
      live.aiDowngradedFrom = target.severity;
      downgraded += 1;
    }
    onEvent({ type: 'arbitrate_done', subject: live.subject, verdict: verdict.verdict, reason: verdict.reason, severity: live.severity });
  }

  return {
    findings: out,
    stats: {
      tried: targets.length,
      downgraded,
      rejected,
      cached,
      skipped: findings.length - targets.length,
      tokens,
      model: provider.label ?? provider.model,
    },
  };
}
