// CH-03 单元测试：位号属性一致性。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parseProtel2 } from '../../src/format/netlist.mjs';
import { buildGraph } from '../../src/graph/build.mjs';
import { readBom, splitDesignators } from '../../src/format/bom.mjs';
import { run as runCh03 } from '../../src/checks/ch03-attrs.mjs';
import { parseValue, sameValue, sameCode } from '../../src/util/value.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const graphOf = (rel) => {
  const file = join(root, rel);
  return buildGraph(parseProtel2(readFileSync(file, 'utf8')), file);
};
const bomFile = join(root, 'samples/real-01/bom/bom_P1_e433d8c3.xlsx');

test('值归一化：0.1uF 等于 100nF，10K 等于 10k', () => {
  assert.equal(sameValue('0.1uF', '100nF'), true);
  assert.equal(sameValue('10K', '10k'), true);
  assert.equal(sameValue('4.7k', '4700'), true);
  assert.equal(sameValue('10uF', '100nF'), false);
  assert.equal(sameValue('', '100nF'), null);
  assert.ok(Math.abs(parseValue('4n7').value - 4.7e-9) < 1e-12, '4n7 应解析为 4.7nF');
  assert.equal(parseValue('4k7').kind, 'resistance');
  assert.equal(parseValue('10K').value, 10000);
});

test('料号比较：前缀命中算同一个', () => {
  assert.equal(sameCode('C7420370', 'C7420370'), true);
  assert.equal(sameCode('AMS1117-3.3V', 'AMS1117-3.3V_C5120765'), true);
  assert.equal(sameCode('C1', 'C2'), false);
  assert.equal(sameCode('', 'C1'), null);
});

test('位号列拆分：逗号与区间都认', () => {
  assert.deepEqual(splitDesignators('C1,C4'), ['C1', 'C4']);
  assert.deepEqual(splitDesignators('R1-R4'), ['R1', 'R2', 'R3', 'R4']);
  assert.deepEqual(splitDesignators('+5V,+3.3V'), ['+5V', '+3.3V']);
});

test('真实 v1 + 真实 BOM：0 条', () => {
  const { findings, stats } = runCh03(graphOf('samples/real-01/netlist/page_programmer-v1.net'), { bom: readBom(bomFile) });
  assert.deepEqual(findings, [], findings.map((f) => `${f.subject}：${f.reason}`).join(' / '));
  assert.ok(stats.evaluated >= 40);
  assert.ok(stats.notEvaluated > 0, '应当有因缺值而未判定的项');
});

test('BOM 里把 10K 改成 100K → 必须报 R1–R4 值不一致', () => {
  const bom = readBom(bomFile);
  bom.items = bom.items.map((it) => (it.value === '10K' ? { ...it, value: '100K' } : it));
  const { findings } = runCh03(graphOf('samples/real-01/netlist/page_programmer-v1.net'), { bom });
  assert.ok(findings.some((f) => /值不一致/.test(f.subject)), findings.map((f) => f.subject).join(' / '));
  assert.ok(findings.every((f) => f.severity === 'error'));
});

test('BOM 里把封装改掉 → 必须报封装不一致', () => {
  const bom = readBom(bomFile);
  bom.items = bom.items.map((it) => (it.designators.includes('U1') ? { ...it, footprint: 'SOP-8' } : it));
  const { findings } = runCh03(graphOf('samples/real-01/netlist/page_programmer-v1.net'), { bom });
  assert.ok(findings.some((f) => /封装不一致/.test(f.subject)));
});

test('立创料号被改 → 必须报', () => {
  const bom = readBom(bomFile);
  bom.items = bom.items.map((it) => (it.supplierPart === 'C5120765' ? { ...it, supplierPart: 'C9999999' } : it));
  const { findings } = runCh03(graphOf('samples/real-01/netlist/page_programmer-v1.net'), { bom });
  assert.ok(findings.some((f) => /立创料号不一致/.test(f.subject)));
});
