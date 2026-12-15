// CH-06 单元测试：电源树断链。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';

import { parseProtel2 } from '../../src/format/netlist.mjs';
import { buildGraph } from '../../src/graph/build.mjs';
import { run as runCh06 } from '../../src/checks/ch06-rail.mjs';
import { isRailName } from '../../src/util/voltage.mjs';

const analyze = (text) => runCh06(buildGraph(parseProtel2(text), 'inline.net'));

const netlist = (pinLine) => [
  'PROTEL NETLIST 2.0',
  '[', 'DESIGNATOR', 'U1', 'PARTTYPE', 'LDO', 'Add into BOM', 'yes', '*', ']',
  '(', '+5V', pinLine, ')',
].join('\n');

test('轨名识别：电源算，地不算，信号不算', () => {
  for (const n of ['+5V', '+3.3V', '3V3', 'VCC', 'VDD', 'VBUS', 'VSYS']) assert.ok(isRailName(n), `${n} 应算电源轨`);
  for (const n of ['GND', 'AGND', 'VSS', 'EN', 'IO0', 'TXD']) assert.ok(!isRailName(n), `${n} 不应算电源轨`);
});

test('电源轨只有负载、没有源：必须报', () => {
  const { findings } = analyze(netlist('U1-1 VIN Power'));
  assert.ok(findings.some((f) => /找不到供电端/.test(f.subject) && f.severity === 'warn'));
});

test('电源轨有 VOUT 源脚：不报', () => {
  const { findings } = analyze(netlist('U1-1 VOUT Power'));
  assert.deepEqual(findings, []);
});
