// CH-01 单元测试：BOM 与原理图位号。
// 真实工程 + 真实 BOM 必须 0 条；动过 BOM 才该报。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parseProtel2 } from '../../src/format/netlist.mjs';
import { buildGraph } from '../../src/graph/build.mjs';
import { readBom } from '../../src/format/bom.mjs';
import { run as runCh01 } from '../../src/checks/ch01-bom.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

const graphOf = (rel) => {
  const file = join(root, rel);
  return buildGraph(parseProtel2(readFileSync(file, 'utf8')), file);
};
const bomFile = join(root, 'samples/real-01/bom/bom_P1_e433d8c3.xlsx');

test('真实 v1 + 真实 BOM：0 条（这是最重要的断言）', () => {
  const g = graphOf('samples/real-01/netlist/page_programmer-v1.net');
  const { findings, stats } = runCh01(g, { bom: readBom(bomFile) });
  assert.deepEqual(findings, [], findings.map((f) => f.subject).join(' / '));
  assert.ok(stats.evaluated >= 30, `判定数太少：${stats.evaluated}`);
});

test('没有 BOM 时明确记为未判定，而不是当作通过', () => {
  const g = graphOf('samples/real-01/netlist/page_programmer-v1.net');
  const { findings, stats } = runCh01(g, {});
  assert.deepEqual(findings, []);
  assert.equal(stats.evaluated, 0);
  assert.equal(stats.notEvaluated, g.components.length);
  assert.match(stats.note, /未提供 BOM/);
});

test('BOM 少一个位号 → 必须报 error', () => {
  const g = graphOf('samples/real-01/netlist/page_programmer-v1.net');
  const bom = readBom(bomFile);
  bom.items = bom.items.map((it) => (it.designators.includes('U1') ? { ...it, designators: ['U2'] } : it));
  const { findings } = runCh01(g, { bom });
  const hit = findings.find((f) => /U1/.test(f.subject) && f.severity === 'error');
  assert.ok(hit, findings.map((f) => `${f.severity}:${f.subject}`).join(' / '));
});

test('BOM 多出本页没有的位号 → 只报 info，不报 error', () => {
  const g = graphOf('samples/real-01/netlist/page_programmer-v1.net');
  const bom = readBom(bomFile);
  bom.items = [...bom.items, { line: 99, designators: ['R99'], quantity: 1, footprint: 'R0603', value: '1K', mpn: '', supplierPart: '' }];
  const { findings } = runCh01(g, { bom });
  assert.ok(findings.every((f) => f.severity !== 'error'), '多出的位号不该报 error');
  assert.ok(findings.some((f) => /R99/.test(f.reason)));
});

test('数量与位号个数不符 → 报 warn', () => {
  const g = graphOf('samples/real-01/netlist/page_programmer-v1.net');
  const bom = readBom(bomFile);
  bom.items = bom.items.map((it, i) => (i === 0 ? { ...it, quantity: 7 } : it));
  const { findings } = runCh01(g, { bom });
  assert.ok(findings.some((f) => f.severity === 'warn' && /数量/.test(f.subject)));
});
