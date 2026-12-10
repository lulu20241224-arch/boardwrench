// TC15：对话/分析记录的统一管理。
// 每次 analyze 落一条记录；侧边栏列表、恢复、删除、清空都走同一份存储。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { startServer } from '../../src/web/server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', 'samples');
const projectId = join(root, 'real-01', 'eprj3');

const post = (base, path, body) =>
  fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const sseEvents = (text) =>
  text
    .split('\n\n')
    .filter((x) => x.startsWith('data:'))
    .map((x) => JSON.parse(x.slice(5).trim()));

test('分析记录：保存 → 列表 → 恢复 → 追问落库 → 删除 → 清空', async () => {
  const home = mkdtempSync(join(tmpdir(), 'bw-conv-'));
  const { server, port } = await startServer({ root, port: 0, home, provider: null });
  const base = `http://127.0.0.1:${port}`;
  try {
    const add = await post(base, '/api/projects/add', { path: projectId });
    assert.equal(add.status, 200);

    // 1) 跑一次分析，拿到 conversationId
    const res = await post(base, '/api/analyze', { id: projectId });
    assert.equal(res.status, 200);
    const done = sseEvents(await res.text()).find((e) => e.type === 'done');
    assert.ok(done?.data?.conversationId, '分析结束要生成记录 id');

    // 2) 列表里有这一条
    const list = await (await fetch(base + '/api/conversations')).json();
    assert.equal(list.conversations.length, 1);
    const meta = list.conversations[0];
    assert.equal(meta.id, done.data.conversationId);
    assert.equal(meta.project, 'real-01');
    assert.equal(meta.mode, 'baseline');
    assert.ok(meta.pages >= 2);
    assert.ok(meta.findings >= 3);
    assert.match(meta.summary, /CN2|问题/);
    assert.ok(existsSync(join(home, 'conversations.json')));
    assert.ok(existsSync(join(home, 'conversations', `${meta.id}.json`)));

    // 3) 恢复完整结果（不含资源管理器整棵树）
    const got = await (await fetch(base + '/api/conversations/get?id=' + encodeURIComponent(meta.id))).json();
    assert.ok(got.conversation.pages.length >= 2);
    assert.ok(got.conversation.findings.length >= 3);
    assert.ok(got.conversation.reports.md);
    assert.equal(got.conversation.tree, undefined, '记录里不存整棵树');

    // 历史报告按文件取，服务重启也能打开当时那份
    const md = await fetch(base + '/api/report?file=' + encodeURIComponent(got.conversation.reports.md));
    assert.equal(md.status, 200);
    assert.match(await md.text(), /板手 BoardWrench 检查报告/);
    const outside = await fetch(base + '/api/report?file=' + encodeURIComponent(join(home, 'projects.json')));
    assert.equal(outside.status, 403);

    // 4) 追问写回记录
    const chat = await post(base, '/api/chat', { id: projectId, question: '先修哪个？', conversationId: meta.id });
    assert.equal(chat.status, 200);
    await chat.text();
    const afterChat = await (await fetch(base + '/api/conversations/get?id=' + encodeURIComponent(meta.id))).json();
    assert.equal(afterChat.conversation.messages.length, 2);
    assert.equal(afterChat.conversation.messages[0].role, 'user');
    assert.equal(afterChat.conversation.messages[1].role, 'assistant');

    // 5) 删除
    const rm = await (await post(base, '/api/conversations/remove', { id: meta.id })).json();
    assert.equal(rm.removed, true);
    assert.equal(rm.conversations.length, 0);
    assert.ok(!existsSync(join(home, 'conversations', `${meta.id}.json`)));

    // 6) 清空
    await post(base, '/api/analyze', { id: projectId });
    const clear = await (await post(base, '/api/conversations/clear', {})).json();
    assert.deepEqual(clear.conversations, []);
    assert.deepEqual(JSON.parse(readFileSync(join(home, 'conversations.json'), 'utf8')), []);
  } finally {
    await new Promise((r) => server.close(r));
    rmSync(home, { recursive: true, force: true });
  }
});
