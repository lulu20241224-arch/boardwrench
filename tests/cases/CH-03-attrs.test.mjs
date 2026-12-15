// CH-03 单元测试：位号属性一致性。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';

import { parseProtel2 } from '../../src/format/netlist.mjs';
import { buildGraph } from '../../src/graph/build.mjs';
import { run as runCh03 } from '../../src/checks/ch03-attrs.mjs';
import { parseValue, sameValue, sameCode } from '../../src/util/value.mjs';

const text = [
  'PROTEL NETLIST 2.0',
  '[', 'DESIGNATOR', 'R1', 'PARTTYPE', 'Res_0603', 'FOOTPRINT', 'R0603',
  'Value', '4K7', 'Manufacturer Part', 'RC0603', 'Supplier Part', 'C1', 'Add into BOM', 'yes', '*', ']',
  '(', 'N1', 'R1-1 A Passive', ')',
].join('\n');
const graph = buildGraph(parseProtel2(text), 'inline.net');
const bomOf = (value) => ({
  file: 'bom.json',
  items: [{ line: 2, designators: ['R1'], quantity: 1, footprint: 'R0603', value, mpn: 'RC0603', supplierPart: 'C1', manufacturer: '' }],
});

test('值归一化：0.1uF 等于 100nF、4K7 等于 4.7k', () => {
  assert.equal(sameValue('0.1uF', '100nF'), true);
  assert.equal(sameValue('4K7', '4.7k'), true);
  assert.equal(sameValue('10uF', '100nF'), false);
  assert.equal(sameValue('', '100nF'), null);
  assert.equal(parseValue('4n7').kind, 'capacitance');
  assert.equal(parseValue('4k7').kind, 'resistance');
});

test('料号前缀命中算同一个', () => {
  assert.equal(sameCode('AMS1117-3.3V', 'AMS1117-3.3V_C5120765'), true);
  assert.equal(sameCode('C1', 'C2'), false);
  assert.equal(sameCode('', 'C1'), null);
});

test('属性一致：0 条且确有判定', () => {
  const { findings, stats } = runCh03(graph, { bom: bomOf('4.7K') });
  assert.deepEqual(findings, []);
  assert.ok(stats.evaluated >= 3);
});

test('值不一致：error', () => {
  const { findings } = runCh03(graph, { bom: bomOf('10K') });
  const hit = findings.find((f) => f.subject.includes('值不一致'));
  assert.ok(hit, findings.map((f) => f.subject).join(' / '));
  assert.equal(hit.severity, 'error');
});
