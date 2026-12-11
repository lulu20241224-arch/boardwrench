// TC16：模型层。先支持 DeepSeek / Qwen，界面选服务与模型、Key 本机保存、可测试连接。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { listProviders, providerOf } from '../../src/ai/providers.mjs';
import { resolveProvider } from '../../src/ai/config.mjs';
import { saveSettings, loadSettings, settingsView, settingsFile } from '../../src/ai/settings.mjs';
import { startServer } from '../../src/web/server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', 'samples');

test('服务注册表：DeepSeek 与 Qwen 的默认地址与模型', () => {
  const list = listProviders();
  assert.deepEqual(list.map((p) => p.id).sort(), ['deepseek', 'qwen', 'siliconflow']);
  const ds = providerOf('deepseek');
  const qw = providerOf('qwen');
  assert.equal(ds.baseUrl, 'https://api.deepseek.com/v1');
  assert.ok(ds.models.some((m) => m.id === 'deepseek-chat'));
  assert.equal(qw.baseUrl, 'https://dashscope.aliyuncs.com/compatible-mode/v1');
  assert.ok(qw.models.some((m) => m.id === 'qwen-plus'));
  assert.equal(providerOf('nope'), null);
});

test('硅基流动：默认地址与聚合模型，模型名可带斜杠', () => {
  const sf = providerOf('siliconflow');
  assert.equal(sf.baseUrl, 'https://api.siliconflow.cn/v1');
  assert.ok(sf.models.some((m) => m.id === 'deepseek-ai/DeepSeek-V3'));
  assert.ok(sf.models.some((m) => m.id === 'Qwen/Qwen2.5-72B-Instruct'));
  const r = resolveProvider({ provider: 'siliconflow', model: 'deepseek-ai/DeepSeek-R1', apiKey: 'sk-sf' });
  assert.equal(r.provider, 'siliconflow');
  assert.equal(r.baseUrl, 'https://api.siliconflow.cn/v1');
  assert.equal(r.model, 'deepseek-ai/DeepSeek-R1');
  assert.match(r.label, /硅基流动/);
});

test('显式参数优先：provider/model/apiKey 直接组出 provider', () => {
  const ds = resolveProvider({ provider: 'deepseek', model: 'deepseek-reasoner', apiKey: 'sk-test' });
  assert.equal(ds.provider, 'deepseek');
  assert.equal(ds.model, 'deepseek-reasoner');
  assert.equal(ds.baseUrl, 'https://api.deepseek.com/v1');
  assert.equal(ds.source, 'option:deepseek');
  const qw = resolveProvider({ provider: 'qwen', model: 'qwen-plus', apiKey: 'sk-test' });
  assert.equal(qw.provider, 'qwen');
  assert.equal(qw.baseUrl, 'https://dashscope.aliyuncs.com/compatible-mode/v1');
});

test('设置文件：换服务商不沿用上一家的 key/model', () => {
  const home = mkdtempSync(join(tmpdir(), 'bw-model-'));
  try {
    const q = saveSettings(home, { provider: 'qwen', model: 'qwen-plus', apiKey: 'sk-qwen' });
    assert.equal(q.provider, 'qwen');
    assert.ok(existsSync(settingsFile(home)));
    assert.equal(loadSettings(home).apiKey, 'sk-qwen');
    const view = settingsView(loadSettings(home));
    assert.equal(view.hasKey, true);
    assert.ok(!view.keyHint.includes('sk-qwen'), '视图不能返回 key 原文');

    const r = resolveProvider({ home });
    assert.equal(r.provider, 'qwen');
    assert.equal(r.model, 'qwen-plus');
    assert.equal(r.source, 'settings:qwen');

    // 只换服务不填 key：不能把 qwen 的 key 带到 deepseek，也不能偷偷回退到 pi
    saveSettings(home, { provider: 'deepseek', model: 'deepseek-chat' });
    assert.equal(loadSettings(home).apiKey, null);
    assert.equal(resolveProvider({ home, settings: loadSettings(home) }), null);

    saveSettings(home, { provider: 'deepseek', apiKey: 'sk-ds', baseUrl: 'https://proxy.local/v1' });
    const d = resolveProvider({ home });
    assert.equal(d.model, 'deepseek-chat');
    assert.equal(d.baseUrl, 'https://proxy.local/v1');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('服务商环境变量：只配 DEEPSEEK_API_KEY 也能用', () => {
  const home = mkdtempSync(join(tmpdir(), 'bw-model-env-'));
  const old = process.env.DEEPSEEK_API_KEY;
  try {
    process.env.DEEPSEEK_API_KEY = 'sk-env';
    const r = resolveProvider({ home, settings: {} });
    assert.equal(r.provider, 'deepseek');
    assert.equal(r.model, 'deepseek-chat');
    assert.equal(r.source, 'env:deepseek');
  } finally {
    if (old === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = old;
    rmSync(home, { recursive: true, force: true });
  }
});

test('Web：保存模型设置 → 生效 → 测试连接 → 清除 Key', async () => {
  const home = mkdtempSync(join(tmpdir(), 'bw-model-web-'));
  const calls = [];
  const fakeFetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: String(url), body });
    if (String(url).endsWith('/models')) {
      return {
        ok: true,
        status: 200,
        headers: new Map([['content-type', 'application/json']]),
        json: async () => ({ data: [{ id: 'qwen-plus' }, { id: 'qwen-max' }] }),
        text: async () => '',
        body: null,
      };
    }
    return {
      ok: true,
      status: 200,
      headers: new Map([['content-type', 'application/json']]),
      json: async () => ({ choices: [{ message: { content: '好' } }], model: body?.model }),
      text: async () => '好',
      body: null,
    };
  };
  const { server, port } = await startServer({ root, port: 0, home, fetchImpl: fakeFetch });
  const base = `http://127.0.0.1:${port}`;
  const post = (path, body) =>
    fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const env0 = await (await fetch(base + '/api/env')).json();
    assert.ok(env0.providers.some((p) => p.id === 'deepseek'));
    assert.ok(env0.providers.some((p) => p.id === 'qwen'));

    const saved = await (await post('/api/settings', { provider: 'qwen', model: 'qwen-plus', apiKey: 'sk-qwen-test' })).json();
    assert.equal(saved.settings.provider, 'qwen');
    assert.equal(saved.settings.model, 'qwen-plus');
    assert.equal(saved.settings.hasKey, true);
    assert.ok(!saved.settings.keyHint.includes('sk-qwen-test'));
    assert.match(saved.model, /Qwen/);

    const env1 = await (await fetch(base + '/api/env')).json();
    assert.equal(env1.configured, true);
    assert.equal(env1.settings.provider, 'qwen');
    assert.ok(!JSON.stringify(env1).includes('sk-qwen-test'), '/api/env 不能泄露 key 原文');

    // 测试连接：GET /models 带 Bearer
    const test = await (await post('/api/models/test', { provider: 'qwen', model: 'qwen-plus' })).json();
    assert.equal(test.ok, true);
    assert.deepEqual(test.models, ['qwen-plus', 'qwen-max']);
    const modelCall = calls.find((c) => c.url.endsWith('/models'));
    assert.ok(modelCall);

    // 追问应该使用刚刚保存的 qwen-plus
    const chat = await post('/api/chat', { id: join(root, 'real-01', 'eprj3'), question: '先修哪个？' });
    assert.equal(chat.status, 200);
    await chat.text();
    const chatCall = calls.filter((c) => c.body?.messages).pop();
    assert.equal(chatCall.body.model, 'qwen-plus');

    // 清除 Key：生效模型变回未配置
    const cleared = await (await post('/api/settings', { provider: 'qwen', model: 'qwen-plus', clearKey: true })).json();
    assert.equal(cleared.settings.hasKey, false);
    const env2 = await (await fetch(base + '/api/env')).json();
    assert.equal(env2.configured, false);

    // 非法服务 / 非法 baseUrl
    assert.equal((await post('/api/settings', { provider: 'nope' })).status, 400);
    assert.equal((await post('/api/settings', { provider: 'qwen', baseUrl: 'ftp://x' })).status, 400);
  } finally {
    await new Promise((r) => server.close(r));
    rmSync(home, { recursive: true, force: true });
  }
});
