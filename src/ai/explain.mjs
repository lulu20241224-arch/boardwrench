// 把检查结果讲成人话。给对话界面用，流式输出。
import { chatStream } from './client.mjs';
import { summarizeGraph, expandRelated } from './context.mjs';
import { PROMPT_VERSION } from './config.mjs';

const SYSTEM = `你是「板手 BoardWrench」，一块电路板的评审助手。你会拿到一次自动检查的结果，和这块板的局部上下文。

规则：
1. 只用给定材料里出现的位号、网络名、参数。材料里没有的，不许假设它存在。
2. 拿不准就说"看不出来"或"需要看手册/实物"，不要编。
3. 回答用中文，简洁，先说结论再说依据。不要重复整张清单，挑重点。
4. 提到问题时给出下一步动作：改哪个值、还是量哪一点、还是先补什么数据。
5. 不要用"建议您"这种客套，直接说做什么。
6. 如果检查结果里全是"未判定"，要直说这是缺数据导致的，不要包装成通过。`;

function findingsDigest(findings) {
  if (findings.length === 0) return '（本次检查没有发现问题）';
  return findings
    .map((f) => {
      const ev = f.evidence.map((e) => `${e.file}:${e.line} ${e.text}`).join(' | ');
      const ai = f.ai ? `（模型仲裁：${f.ai.verdict} — ${f.ai.reason}）` : '';
      return `- [${f.severity}] ${f.checkId} ${f.subject}：${f.reason}｜证据：${ev}｜建议：${f.suggestion ?? '无'}${ai}`;
    })
    .join('\n');
}

/**
 * @param {object} opts
 * @param {object} opts.provider
 * @param {string} opts.question
 * @param {object} opts.result analyzeProject 的结果
 * @param {object[]} opts.graphs
 * @param {Array<{role:string,content:string}>} [opts.history]
 * @param {(d:string)=>void} [opts.onDelta]
 * @param {typeof fetch} [opts.fetchImpl]
 */
export async function answerQuestion({ provider, question, result, graphs = [], history = [], onDelta = () => {}, fetchImpl = fetch }) {
  if (!provider) {
    return '未配置模型，无法回答自由提问。可以做的是：跑检查（`check`）、看报告里的判据与证据。';
  }

  // 多图页工程要带上每一页的摘要；只给第一页会让模型看不到其他页的连接关系。
  const context = [
    ...graphs.slice(0, 4).map((g) => summarizeGraph(g)),
    graphs.length > 4 ? `（还有 ${graphs.length - 4} 页未展开）` : '',
    result.findings.length > 0 && graphs[0] ? expandRelated(graphs[0], result.findings[0]) : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const messages = [
    { role: 'system', content: SYSTEM },
    { role: 'system', content: `本次检查（${result.inputs?.length ?? 0} 页，判定 ${result.summary?.evaluated ?? 0} 项，未判定 ${result.summary?.notEvaluated ?? 0} 项）：\n${findingsDigest(result.findings)}` },
    { role: 'system', content: `工程上下文：\n${context}` },
    ...history.slice(-6).map((h) => ({ role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.content).slice(0, 2000) })),
    { role: 'user', content: String(question).slice(0, 4000) },
  ];

  return chatStream({ provider, messages, onDelta, fetchImpl, timeoutMs: 90_000 });
}

export const AI_PROMPT_VERSION = PROMPT_VERSION;
