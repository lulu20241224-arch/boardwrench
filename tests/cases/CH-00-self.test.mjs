// CH-00 单元测试：网表自洽。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parseProtel2, splitRefPin } from '../../src/format/netlist.mjs';
import { buildGraph } from '../../src/graph/build.mjs';
import { run as runCh00 } from '../../src/checks/ch00-self.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', 'samples', 'real-01');

const analyze = (rel) => {
  const file = join(root, rel);
  return runCh00(buildGraph(parseProtel2(readFileSync(file, 'utf8')), file));
};

test('位号含 - 时要靠已知位号做最长前缀匹配', () => {
  const known = ['TYPE-C', 'C1', 'U1'];
  assert.deepEqual(splitRefPin('TYPE-C-B1A12', known), { ref: 'TYPE-C', pin: 'B1A12' });
  assert.deepEqual(splitRefPin('C1-1', known), { ref: 'C1', pin: '1' });
});

test('已知位号里没有时退回按最后一个 - 切', () => {
  assert.deepEqual(splitRefPin('X99-7', []), { ref: 'X99', pin: '7' });
});

test('真实两页：自洽检查必须 0 条', () => {
  for (const f of ['netlist/page_programmer-v1.net', 'netlist/page_programmer-v2.net']) {
    const { findings } = analyze(f);
    assert.deepEqual(findings, [], `${f} 报了数据问题：${findings.map((x) => x.subject).join(' / ')}`);
  }
});

test('变异样例：网络引用不存在的位号，必须报', () => {
  const { findings } = analyze('mutations/mut-orphan.net');
  const hit = findings.find((f) => /X99/.test(f.subject));
  assert.ok(hit, '应当报出引用了不存在的位号 X99');
  assert.equal(hit.severity, 'error');
});

test('构造用例：位号重复必须报', () => {
  const text = [
    'PROTEL NETLIST 2.0',
    '[',
    'DESIGNATOR',
    'R1',
    'PARTTYPE',
    'Res_0603',
    '*',
    ']',
    '[',
    'DESIGNATOR',
    'R1',
    'PARTTYPE',
    'Res_0603',
    '*',
    ']',
    '(',
    'GND',
    'R1-1 Res_0603-1 Passive',
    ')',
  ].join('\n');
  const graph = buildGraph(parseProtel2(text), 'inline.net');
  const { findings } = runCh00(graph);
  assert.ok(findings.some((f) => /位号重复/.test(f.subject)), findings.map((f) => f.subject).join(' / '));
});

test('构造用例：进 BOM 却没有型号必须报', () => {
  const text = [
    'PROTEL NETLIST 2.0',
    '[',
    'DESIGNATOR',
    'U9',
    'Add into BOM',
    'yes',
    '*',
    ']',
    '(',
    'VCC',
    'U9-1 U9-VCC Power',
    ')',
  ].join('\n');
  const graph = buildGraph(parseProtel2(text), 'inline.net');
  const { findings } = runCh00(graph);
  assert.ok(findings.some((f) => /缺少 PARTTYPE/.test(f.subject)), findings.map((f) => f.subject).join(' / '));
});
