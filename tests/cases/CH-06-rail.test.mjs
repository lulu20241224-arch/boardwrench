// CH-06 单元测试：电源树断链。
// 真实工程里两条电源轨都有源（VBUS / VOUT），必须不报；构造一条无源轨必须报。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parseProtel2 } from '../../src/format/netlist.mjs';
import { buildGraph } from '../../src/graph/build.mjs';
import { run as runCh06 } from '../../src/checks/ch06-rail.mjs';
import { isRailName } from '../../src/util/voltage.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', 'samples', 'real-01');

const analyzeText = (text) => runCh06(buildGraph(parseProtel2(text), 'inline.net'));

test('轨名识别：电源算，地不算，信号不算', () => {
  for (const n of ['+5V', '+3.3V', '3V3', 'VCC', 'VDD', 'VBUS', 'VSYS']) assert.ok(isRailName(n), `${n} 应算电源轨`);
  for (const n of ['GND', 'AGND', 'VSS', 'EN', 'IO0', 'TXD', '$1N1133']) assert.ok(!isRailName(n), `${n} 不应算电源轨`);
});

test('真实两页：都有供电端，必须 0 条', () => {
  for (const f of ['netlist/page_programmer-v1.net', 'netlist/page_programmer-v2.net']) {
    const file = join(root, f);
    const { findings } = runCh06(buildGraph(parseProtel2(readFileSync(file, 'utf8')), file));
    assert.deepEqual(findings, [], `${f} 误报：${findings.map((x) => x.subject).join(' / ')}`);
  }
});

test('构造用例：电源轨上只有负载、没有源，必须报', () => {
  const text = [
    'PROTEL NETLIST 2.0',
    '[',
    'DESIGNATOR',
    'U1',
    'PARTTYPE',
    'MCU',
    '*',
    ']',
    '(',
    '+5V',
    'U1-1 MCU-VCC Power',
    ')',
  ].join('\n');
  const { findings } = analyzeText(text);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'warn');
  assert.match(findings[0].subject, /\+5V/);
});

test('构造用例：轨上有 VOUT 引脚就不报', () => {
  const text = [
    'PROTEL NETLIST 2.0',
    '[',
    'DESIGNATOR',
    'U1',
    'PARTTYPE',
    'MCU',
    '*',
    ']',
    '[',
    'DESIGNATOR',
    'U2',
    'PARTTYPE',
    'LDO',
    '*',
    ']',
    '(',
    '+5V',
    'U1-1 MCU-VCC Power',
    'U2-4 LDO-VOUT Power',
    ')',
  ].join('\n');
  const { findings } = analyzeText(text);
  assert.deepEqual(findings, []);
});
