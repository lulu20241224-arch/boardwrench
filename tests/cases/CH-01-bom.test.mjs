// CH-01 单元测试：BOM 与原理图位号。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parseProtel2 } from '../../src/format/netlist.mjs';
import { buildGraph } from '../../src/graph/build.mjs';
import { run as runCh01 } from '../../src/checks/ch01-bom.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const file = join(root, 'samples/fixtures/i2c-conflict.net');
const graph = buildGraph(parseProtel2(readFileSync(file, 'utf8')), file);
const designators = graph.components.filter((c) => c.inBom).map((c) => c.designator);

const bomOf = (desigs) => ({
  file: 'inline-bom.json',
  items: [{ line: 2, designators: desigs, quantity: desigs.length, footprint: '', value: '', mpn: '', supplierPart: '', manufacturer: '' }],
});

test('BOM 与位号一致：0 条', () => {
  const { findings, stats } = runCh01(graph, { bom: bomOf(designators) });
  assert.deepEqual(findings, []);
  assert.ok(stats.evaluated >= designators.length);
});

test('没有 BOM 时记为未判定，不是通过', () => {
  const { findings, stats } = runCh01(graph, {});
  assert.deepEqual(findings, []);
  assert.equal(stats.evaluated, 0);
  assert.equal(stats.notEvaluated, graph.components.length);
  assert.match(stats.note, /未提供 BOM/);
});

test('BOM 少一个位号：error', () => {
  const missing = designators[0];
  const { findings } = runCh01(graph, { bom: bomOf(designators.slice(1)) });
  const hit = findings.find((f) => f.subject.includes(missing) && f.severity === 'error');
  assert.ok(hit, findings.map((f) => f.subject).join(' / '));
});

test('BOM 多出位号：只报 info', () => {
  const { findings } = runCh01(graph, { bom: bomOf([...designators, 'X99']) });
  const info = findings.find((f) => f.severity === 'info');
  assert.ok(info, findings.map((f) => f.severity).join(','));
  assert.match(JSON.stringify(info.evidence), /X99/);
  assert.ok(!findings.some((f) => f.severity === 'error'));
});
