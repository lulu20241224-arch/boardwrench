// CH-07 单元测试：耐压降额。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';

import { parseProtel2 } from '../../src/format/netlist.mjs';
import { buildGraph } from '../../src/graph/build.mjs';
import { run as runCh07 } from '../../src/checks/ch07-derating.mjs';
import { voltageOf, parseVolts } from '../../src/util/voltage.mjs';

const analyze = (rating) => {
  const text = [
    'PROTEL NETLIST 2.0',
    '[', 'DESIGNATOR', 'U2', 'PARTTYPE', 'LDO', 'Add into BOM', 'yes',
    'Maximum Input Voltage', rating, 'Output Voltage', '3.3V', '*', ']',
    '(', '+5V', 'U2-3 VIN Power', ')',
  ].join('\n');
  return runCh07(buildGraph(parseProtel2(text), 'inline.net'));
};

test('电压推断与区间解析', () => {
  assert.equal(voltageOf('+5V'), 5);
  assert.equal(voltageOf('VCC_5V'), 5);
  assert.equal(voltageOf('3V3'), 3.3);
  assert.equal(voltageOf('VCC'), null);
  assert.equal(parseVolts('18V'), 18);
  assert.equal(parseVolts('2.0V~5.5V'), 5.5);
  assert.equal(parseVolts('无'), null);
});

test('18V 额定在 +5V 上：不报', () => {
  assert.deepEqual(analyze('18V').findings, []);
});

test('4V 额定在 +5V 上（5×1.5 > 4）：必须报 error', () => {
  const { findings } = analyze('4V');
  const hit = findings.find((f) => /耐压不足/.test(f.subject) && f.severity === 'error');
  assert.ok(hit, findings.map((f) => f.subject).join(' / '));
});
