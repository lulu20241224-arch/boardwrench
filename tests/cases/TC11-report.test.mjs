// TC11：清单、注册表、报告三者一致。
// 这个项目最容易出的不是代码 bug，而是「文档说 12 条、报告说通过、代码没跑」。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { checkCatalog, coverageReport } from '../../src/checks/catalog.mjs';
import { checks } from '../../src/checks/index.mjs';
import { statusOf, summarizeResults, exitCodeFor } from '../../src/report/status.mjs';
import { renderMarkdown } from '../../src/report/markdown.mjs';
import { renderHtml } from '../../src/report/html.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const readme = readFileSync(join(root, 'README.md'), 'utf8');
const limits = readFileSync(join(root, 'LIMITATIONS.md'), 'utf8');

const catalog = checkCatalog();
const registry = checks.map((c) => ({ id: c.meta.id, title: c.meta.title }));

const result = (id, title, findings = 0, evaluated = 1, notEvaluated = 0) => ({
  meta: { id, title },
  findings: new Array(findings).fill({ severity: 'warn' }),
  stats: { evaluated, notEvaluated },
});

test('清单 13 行、ID 连续，注册表标题与清单逐字一致', () => {
  assert.equal(catalog.length, 13);
  assert.deepEqual(
    catalog.map((c) => c.id),
    Array.from({ length: 13 }, (_, i) => `CH-${String(i).padStart(2, '0')}`),
  );
  for (const c of registry) {
    const row = catalog.find((x) => x.id === c.id);
    assert.ok(row, `注册表里的 ${c.id} 不在清单里`);
    assert.equal(c.title, row.name, `${c.id} 的报告标题与清单名称不一致：${c.title} vs ${row.name}`);
  }
});

test('清单状态与代码注册表一致：done 必须跑，todo 不许偷跑', () => {
  const ran = new Set(registry.map((c) => c.id));
  for (const row of catalog) {
    if (row.status === 'done') assert.ok(ran.has(row.id), `${row.id} 标了 done 却没注册`);
    if (row.status === 'todo') assert.ok(!ran.has(row.id), `${row.id} 标了 todo 却在跑`);
  }
});

test('覆盖报告按「真正跑过的检查」算，不是按清单算', () => {
  const results = [result('CH-00', '网表自洽'), result('CH-11', '悬空网络与单引脚连接')];
  const cov = coverageReport(results);
  assert.equal(cov.total, 13);
  assert.deepEqual(cov.implementedIds, ['CH-00', 'CH-11']);
  assert.ok(cov.missingIds.includes('CH-10'));
});

test('状态五态：未判定不能显示成通过，空检查是不适用', () => {
  assert.equal(statusOf(result('CH-01', 'x', 0, 10, 0)).key, 'pass');
  assert.equal(statusOf(result('CH-01', 'x', 0, 10, 2)).key, 'partial');
  assert.equal(statusOf(result('CH-01', 'x', 0, 0, 5)).key, 'unknown');
  assert.equal(statusOf(result('CH-09', 'x', 0, 0, 0)).key, 'na');
  assert.equal(statusOf(result('CH-11', 'x', 2, 10, 0)).key, 'issues');
  const tally = summarizeResults([
    result('CH-00', 'x', 0, 3, 0),
    result('CH-01', 'x', 0, 0, 4),
    result('CH-09', 'x', 0, 0, 0),
  ]);
  assert.deepEqual(tally, { pass: 1, partial: 0, unknown: 1, na: 1, issues: 0 });
});

test('退出码：只有提示不算失败，全部未判定返回 2', () => {
  assert.equal(exitCodeFor({ findings: [{ severity: 'error' }], summary: { evaluated: 1 } }), 1);
  assert.equal(exitCodeFor({ findings: [{ severity: 'warn' }], summary: { evaluated: 1 } }), 1);
  assert.equal(exitCodeFor({ findings: [{ severity: 'info' }], summary: { evaluated: 1 } }), 0, 'info 不该让 CI 失败');
  assert.equal(exitCodeFor({ findings: [], summary: { evaluated: 0 } }), 2);
  assert.equal(exitCodeFor({ findings: [], summary: { evaluated: 5 } }), 0);
});

test('报告把未判定与未实现分开写，且不再有硬编码的「4 条检查」', () => {
  const ctx = {
    generatedAt: '2026-12-10 00:00:00',
    version: pkg.version,
    inputs: [{ file: 'sch/a/P1.esch2', label: 'a / P1', components: 3, nets: 2 }],
    results: [
      result('CH-00', '网表自洽', 0, 10, 0),
      { ...result('CH-01', 'BOM 与原理图位号不一致', 0, 0, 3) },
      { ...result('CH-07', '耐压降额不足', 0, 5, 2) },
      { ...result('CH-09', 'I2C 上拉缺失或越界', 0, 0, 0) },
      { ...result('CH-11', '悬空网络与单引脚连接', 1, 8, 0), findings: [{ severity: 'warn', checkId: 'CH-11', subject: '网络 TXD 只连了 1 个引脚', reason: '只连到 U1-2', evidence: [{ file: 'sch/a/P1.esch2', line: 1, text: '网络 TXD' }], suggestion: '补另一端', possibleFalsePositive: '可能跨页' }] },
    ],
    findings: [{ severity: 'warn', checkId: 'CH-11', subject: '网络 TXD 只连了 1 个引脚', reason: '只连到 U1-2', evidence: [{ file: 'sch/a/P1.esch2', line: 1, text: '网络 TXD' }], suggestion: '补另一端' }],
    summary: { evaluated: 15, notEvaluated: 5 },
    bomFile: 'bom/bom.xlsx',
    bomPage: 'a / P1',
  };
  const md = renderMarkdown(ctx);
  assert.match(md, /未实现的检查/);
  assert.match(md, /CH-10/);
  assert.match(md, /部分未判定/);
  assert.match(md, /不适用/);
  assert.match(md, /未判定是缺数据|不是通过/);
  assert.match(md, /BOM：`bom\/bom\.xlsx`（匹配到「a \/ P1」）/);
  assert.ok(!/只覆盖已实现的 4 条/.test(md), '报告里还留着旧的「4 条检查」文案');
  // 未判定的 CH-01 那一行不能写「通过」
  const ch01 = md.split('\n').find((l) => l.startsWith('| CH-01'));
  assert.ok(ch01 && !/\| 通过 \|/.test(ch01), `CH-01 未判定却写成通过：${ch01}`);

  const html = renderHtml(ctx);
  assert.match(html, /未实现的检查/);
  assert.ok(!/只覆盖已实现的 4 条/.test(html));
});

test('README / LIMITATIONS 与当前版本、实现数一致', () => {
  assert.match(readme, new RegExp(`v${pkg.version.replace(/\./g, '\\.')}`), 'README 版本号与 package.json 不一致');
  assert.ok(!/v0\.1\.0/.test(readme), 'README 还写着 v0.1.0');
  assert.ok(!/52 项|102 个测试|18 项/.test(readme), 'README 还在用旧的测试数量');
  assert.ok(!/现在是骨架/.test(limits), 'LIMITATIONS 还停留在骨架阶段');
  const implemented = catalog.filter((c) => c.status === 'done').length;
  assert.ok(limits.includes(`${implemented}/13`), `LIMITATIONS 没写清已实现 ${implemented}/13 条`);
  assert.match(readme, new RegExp(`已实现 \\*\\*${implemented}/13\\*\\*`), 'README 的已实现数量与清单不一致');
});
