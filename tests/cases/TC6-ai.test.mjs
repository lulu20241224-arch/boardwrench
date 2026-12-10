// TC6：模型层的契约。用假的 fetch，不联网。
// 最重要的三条：只能降级不能删除、输出不合法就保持原样、次数有上限。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { arbitrate } from '../../src/ai/arbitrate.mjs';
import { answerQuestion } from '../../src/ai/explain.mjs';
import { resolveProvider } from '../../src/ai/config.mjs';

const provider = { baseUrl: 'http://fake', apiKey: 'k', model: 'fake-model' };

function fakeFetch(reply) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    const text = typeof reply === 'function' ? reply(calls.length) : reply;
    return {
      ok: true,
      status: 200,
      headers: new Map([['content-type', 'application/json']]),
      json: async () => ({ choices: [{ message: { content: text } }], model: 'fake-model', usage: {} }),
      text: async () => text,
      body: null,
    };
  };
  impl.calls = calls;
  return impl;
}

const findings = () => [
  {
    checkId: 'CH-11',
    severity: 'error',
    title: '悬空网络与单引脚连接',
    subject: '器件 CN2 完全未连接',
    reason: '该器件本页没有任何网络连接',
    evidence: [{ file: 'sch/a/P1.esch2', line: 129, text: '器件 CN2（2.54mm 7P）' }],
    suggestion: '补连线',
    possibleFalsePositive: '跨页连接看不出来',
  },
  {
    checkId: 'CH-11',
    severity: 'warn',
    title: '悬空网络与单引脚连接',
    subject: '网络 TXD 只连了 1 个引脚',
    reason: '只连到 U1-2',
    evidence: [{ file: 'sch/a/P1.esch2', line: 448, text: '网络 TXD' }],
    suggestion: '确认另一端',
    possibleFalsePositive: '另一端可能在别页',
  },
];

const graph = {
  file: 'sch/a/P1.esch2',
  pageTitle: 'P1',
  pageUuid: 'aaaa',
  schematicUuid: 's1',
  components: [{ designator: 'U1', parttype: 'CH340C', footprint: 'SOP-16', nets: ['TXD'] }],
  nets: [{ name: 'TXD', pins: [{ ref: 'U1', pin: '2', symbolPin: 'TXD' }] }],
};

test('未配置模型时整体跳过，不报错', async () => {
  const r = await arbitrate(findings(), { graphs: [graph], provider: null });
  assert.equal(r.findings.length, 2);
  assert.equal(r.stats.reason, '未配置模型');
  assert.ok(r.findings.every((f) => !f.ai));
});

test('likely_false 只降级为提示，绝不删除告警', async () => {
  const r = await arbitrate(findings(), {
    graphs: [graph],
    provider,
    fetchImpl: fakeFetch('{"verdict":"likely_false","reason":"另一页有同名网络","evidence":["P2"]}'),
  });
  assert.equal(r.findings.length, 2, '告警条数不能变');
  assert.equal(r.stats.downgraded, 2);
  for (const f of r.findings) {
    assert.equal(f.severity, 'info');
    assert.equal(f.ai.verdict, 'likely_false');
    assert.ok(f.aiDowngradedFrom, '要记录降级前的严重度');
    assert.ok(f.subject && f.evidence.length, '降级后原有信息必须保留');
  }
});

test('real 判断不改严重度', async () => {
  const r = await arbitrate(findings(), {
    graphs: [graph],
    provider,
    fetchImpl: fakeFetch('{"verdict":"real","reason":"本页确实只有一个引脚"}'),
  });
  assert.equal(r.stats.downgraded, 0);
  assert.deepEqual(r.findings.map((f) => f.severity), ['error', 'warn']);
  assert.equal(r.findings[0].ai.verdict, 'real');
});

test('输出不是合法 JSON 时保持原样并计入 rejected', async () => {
  const r = await arbitrate(findings(), { graphs: [graph], provider, fetchImpl: fakeFetch('我觉得这条是误报（没按格式输出）') });
  assert.equal(r.stats.rejected, 2);
  assert.equal(r.stats.downgraded, 0);
  assert.deepEqual(r.findings.map((f) => f.severity), ['error', 'warn']);
  assert.ok(r.findings.every((f) => !f.ai));
});

test('verdict 不在枚举内也算不合法', async () => {
  const r = await arbitrate(findings(), { graphs: [graph], provider, fetchImpl: fakeFetch('{"verdict":"maybe","reason":"x"}') });
  assert.equal(r.stats.rejected, 2);
  assert.equal(r.stats.downgraded, 0);
});

test('次数上限：limit 决定实际送审条数', async () => {
  const f = fakeFetch('{"verdict":"unsure","reason":"看不出来"}');
  const r = await arbitrate(findings(), { graphs: [graph], provider, fetchImpl: f, limit: 1 });
  assert.equal(f.calls.length, 1);
  assert.equal(r.stats.tried, 1);
  assert.equal(r.stats.skipped, 1);
});

test('缓存命中后不再调模型', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bw-ai-'));
  try {
    const first = fakeFetch('{"verdict":"unsure","reason":"看不出来"}');
    await arbitrate(findings(), { graphs: [graph], provider, fetchImpl: first, cacheDir: dir });
    assert.equal(first.calls.length, 2);
    assert.equal(readdirSync(dir).length, 2);

    const second = fakeFetch('{"verdict":"likely_false","reason":"不该被调用"}');
    const r = await arbitrate(findings(), { graphs: [graph], provider, fetchImpl: second, cacheDir: dir });
    assert.equal(second.calls.length, 0, '第二次应该全部命中缓存');
    assert.equal(r.stats.cached, 2);
    assert.equal(r.stats.downgraded, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('提示词里带上了告警所在文件与其他原理图的隔离说明', async () => {
  const other = { ...graph, file: 'sch/b/P1.esch2', pageTitle: 'P1', schematicUuid: 's2', nets: [{ name: 'TXD', pins: [] }] };
  const f = fakeFetch('{"verdict":"unsure","reason":"x"}');
  await arbitrate(findings(), { graphs: [graph, other], provider, fetchImpl: f, limit: 1 });
  const body = JSON.stringify(f.calls[0].body);
  assert.ok(body.includes('sch/a/P1.esch2'), '要告诉模型告警属于哪个文件');
  assert.ok(body.includes('不共享网络'), '要说明不同原理图之间不共享网络');
  assert.ok(body.includes('同一份原理图内'), '要区分同原理图的其他图页');
});

test('对话回答在没配模型时给出可执行说明而不是报错', async () => {
  const text = await answerQuestion({ provider: null, question: '怎么改？', result: { findings: [], inputs: [], summary: {} } });
  assert.match(text, /未配置模型/);
});

test('对话回答带上检查结果做上下文', async () => {
  const f = fakeFetch('CN2 需要补连线。');
  await answerQuestion({
    provider,
    question: 'CN2 怎么改',
    result: { findings: findings(), inputs: [{ file: 'sch/a/P1.esch2' }], summary: { evaluated: 10, notEvaluated: 2 } },
    graphs: [graph],
    fetchImpl: f,
  });
  const body = JSON.stringify(f.calls[0].body);
  assert.ok(body.includes('CN2 完全未连接'), '检查结果要进上下文');
  assert.ok(body.includes('CH340C'), '工程上下文要进上下文');
});

test('本机配置能被发现（有就断言形状，没有就跳过）', () => {
  const p = resolveProvider();
  if (!p) return;
  assert.match(p.baseUrl, /^https?:\/\//);
  assert.ok(p.model);
  assert.ok(p.source);
});
