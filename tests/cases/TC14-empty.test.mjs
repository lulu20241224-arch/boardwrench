// TC14：空工程不能被包装成「没有发现问题」。
// 真实案例：LED灯.eprj2 的 documents 是 0 行（只有历史快照），旧版界面显示
// 「0 页 · 0 器件 · 0 网络 · 没有发现问题」——这是最伤信任的一类 bug。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { analyzeTarget } from '../../src/analysis/target.mjs';
import { renderMarkdown } from '../../src/report/markdown.mjs';
import { renderHtml } from '../../src/report/html.mjs';
import { startServer } from '../../src/web/server.mjs';
import { clientAvailable, exportDirFor } from '../../src/client/lceda.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', 'samples');

/** 造一个只有 projects 表、没有 documents 的 .eprj2 */
async function makeEmptyEprj2(file) {
  // node:sqlite 在 Node >=22.5；低版本直接跳过这个用例
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    return false;
  }
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE projects (uuid TEXT, name TEXT)');
  db.exec('CREATE TABLE documents (uuid TEXT, title TEXT, docType INTEGER, dataStr TEXT)');
  db.exec('CREATE TABLE components (uuid TEXT, title TEXT, docType INTEGER, dataStr TEXT)');
  db.exec("INSERT INTO projects (uuid,name) VALUES ('p1','empty-board')");
  db.close();
  return true;
}

test('空 .eprj2：0 页 + 明确原因，并标记「这不是没有问题」', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bw-empty-'));
  const file = join(dir, 'empty.eprj2');
  if (!(await makeEmptyEprj2(file))) {
    rmSync(dir, { recursive: true, force: true });
    t.skip('node:sqlite 不可用');
    return;
  }
  const ctx = await analyzeTarget(file, { client: false });
  assert.equal(ctx.pages.length, 0);
  assert.ok(ctx.skipped.some((s) => /没有设计数据|没有 documents/.test(s.reason)), JSON.stringify(ctx.skipped));

  const payload = {
    generatedAt: 'now',
    version: 'test',
    inputs: [],
    results: [],
    findings: [],
    summary: { evaluated: 0, notEvaluated: 0 },
    skipped: ctx.skipped,
  };
  const md = renderMarkdown(payload);
  assert.match(md, /没有解析到任何原理图页/);
  assert.ok(!/没有发现问题/.test(md), '空工程不能写「没有发现问题」');
  const html = renderHtml(payload);
  assert.match(html, /没有解析到任何原理图页/);
  assert.ok(!/没有发现问题/.test(html));
  rmSync(dir, { recursive: true, force: true });
});

test('Web /api/analyze：空工程返回 empty，不跑 Agent，报告不说「没有问题」', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bw-empty-web-'));
  const home = mkdtempSync(join(tmpdir(), 'bw-empty-home-'));
  const file = join(dir, 'empty.eprj2');
  if (!(await makeEmptyEprj2(file))) {
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
    t.skip('node:sqlite 不可用');
    return;
  }
  const { server, port } = await startServer({ root, port: 0, home, provider: null });
  try {
    const add = await fetch(`http://127.0.0.1:${port}/api/projects/add`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: file }),
    });
    assert.equal(add.status, 200, await add.text());

    const res = await fetch(`http://127.0.0.1:${port}/api/analyze`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: file }),
    });
    assert.equal(res.status, 200);
    const text = await res.text();
    const done = text
      .split('\n\n')
      .filter((x) => x.startsWith('data:'))
      .map((x) => JSON.parse(x.slice(5).trim()))
      .find((e) => e.type === 'done');
    assert.ok(done, '缺 done 事件');
    assert.equal(done.data.empty, true);
    assert.equal(done.data.pages.length, 0);
    assert.equal(done.data.agent, null);
    assert.match(done.data.agentReason, /没有解析到任何原理图页/);
    assert.match(readFileSync(done.data.reports.md, 'utf8'), /没有解析到任何原理图页/);
    assert.ok(!/没有发现问题/.test(readFileSync(done.data.reports.md, 'utf8')));
    assert.ok(existsSync(done.data.reports.html));
  } finally {
    await new Promise((r) => server.close(r));
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});

test('客户端导出：documents 为空的 .eprj2 能导出网表后再分析', { skip: process.env.BW_CLIENT_TEST !== '1' ? '设置 BW_CLIENT_TEST=1 运行真实客户端导出' : false }, async (t) => {
  const file = join(root, 'EDA测试工程', 'LED灯.eprj2');
  if (!existsSync(file)) {
    t.skip('样例 LED灯.eprj2 不在仓库里（私有工程）');
    return;
  }
  if (!clientAvailable()) {
    t.skip('本机没有 lceda-pro 客户端');
    return;
  }
  const out = mkdtempSync(join(tmpdir(), 'bw-export-'));
  try {
    const ctx = await analyzeTarget(file, { exportsDir: out, client: true });
    assert.ok(ctx.pages.length >= 1, `应当导出至少 1 页：${JSON.stringify(ctx.skipped)}`);
    assert.ok(ctx.clientExport, '缺客户端导出记录');
    assert.ok(ctx.pages[0].components > 0, '导出的网表里应当有器件');
    assert.ok(ctx.bom, '应当同时导出 BOM');
    assert.match(ctx.pages[0].file, /\.net$/);
    assert.ok(existsSync(join(out, exportDirFor(file, out).split(/[\\/]/).pop(), 'provenance.json')));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
