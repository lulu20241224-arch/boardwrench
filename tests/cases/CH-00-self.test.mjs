// CH-00 单元测试：网表自洽。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';

import { parseProtel2, splitRefPin } from '../../src/format/netlist.mjs';
import { buildGraph } from '../../src/graph/build.mjs';
import { run as runCh00 } from '../../src/checks/ch00-self.mjs';

const analyzeText = (text) => runCh00(buildGraph(parseProtel2(text), 'inline.net'));

const comp = (ref, part = 'MCU') => ['[', 'DESIGNATOR', ref, 'PARTTYPE', part, 'Add into BOM', 'yes', '*', ']'].join('\n');

test('位号含 - 时要靠已知位号做最长前缀匹配', () => {
  const known = ['TYPE-C', 'C1', 'U1'];
  assert.deepEqual(splitRefPin('TYPE-C-B1A12', known), { ref: 'TYPE-C', pin: 'B1A12' });
  assert.deepEqual(splitRefPin('C1-1', known), { ref: 'C1', pin: '1' });
});

test('已知位号里没有时退回按最后一个 - 切', () => {
  assert.deepEqual(splitRefPin('X99-7', []), { ref: 'X99', pin: '7' });
});

test('位号重复必须报', () => {
  const text = ['PROTEL NETLIST 2.0', comp('U1'), comp('U1'), '(', 'N1', 'U1-1 A Passive', ')'].join('\n');
  const { findings } = analyzeText(text);
  assert.ok(findings.some((f) => /位号重复 U1/.test(f.subject) && f.severity === 'error'));
});

test('网络引用不存在的位号必须报', () => {
  const text = ['PROTEL NETLIST 2.0', comp('U1'), '(', 'GND', 'U1-1 A Passive', 'X99-1 B Passive', ')'].join('\n');
  const { findings } = analyzeText(text);
  assert.ok(findings.some((f) => /X99/.test(f.subject) && f.severity === 'error'));
});

test('进 BOM 却没有型号：warn', () => {
  const text = ['PROTEL NETLIST 2.0', '[', 'DESIGNATOR', 'U1', 'Add into BOM', 'yes', '*', ']', '(', 'N1', 'U1-1 A Passive', ')'].join('\n');
  const { findings } = analyzeText(text);
  assert.ok(findings.some((f) => /缺少 PARTTYPE/.test(f.subject) && f.severity === 'warn'));
});
