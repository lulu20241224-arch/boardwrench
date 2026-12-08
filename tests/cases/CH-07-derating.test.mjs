// CH-07 单元测试：耐压降额。
// 关键回归点：`Maximum Input Voltage` 只能套在输入脚上，套到 VOUT 上就是误报。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parseProtel2 } from '../../src/format/netlist.mjs';
import { buildGraph } from '../../src/graph/build.mjs';
import { run as runCh07 } from '../../src/checks/ch07-derating.mjs';
import { voltageOf, parseVolts } from '../../src/util/voltage.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', 'samples', 'real-01');

const analyze = (rel) => {
  const file = join(root, rel);
  return runCh07(buildGraph(parseProtel2(readFileSync(file, 'utf8')), file));
};

test('电压推断：能认的都认对', () => {
  assert.equal(voltageOf('+5V'), 5);
  assert.equal(voltageOf('+3.3V'), 3.3);
  assert.equal(voltageOf('3V3'), 3.3);
  assert.equal(voltageOf('1V8'), 1.8);
  assert.equal(voltageOf('VBUS'), 5);
  assert.equal(voltageOf('VCC'), null);
  assert.equal(voltageOf('$1N1133'), null);
  assert.equal(voltageOf('EN'), null);
});

test('属性电压解析：区间取上限', () => {
  assert.equal(parseVolts('18V'), 18);
  assert.equal(parseVolts('1.4V@(1A)'), 1.4);
  assert.equal(parseVolts('2.0V~5.5V'), 5.5);
  assert.equal(parseVolts('无'), null);
});

test('真实 v1：AMS1117 在 +5V 上，18V 额定，不报', () => {
  const { findings } = analyze('netlist/page_programmer-v1.net');
  assert.deepEqual(findings, []);
});

test('变异样例：把 AMS1117 额定改成 4V，必须报且只报 +5V 那一处', () => {
  const { findings } = analyze('mutations/mut-derating.net');
  assert.equal(findings.length, 1, findings.map((f) => f.subject).join(' / '));
  const f = findings[0];
  assert.equal(f.severity, 'error');
  assert.match(f.subject, /U2/);
  assert.match(f.subject, /\+5V/);
  // 不能把 +3.3V 也报出来：VOUT 脚不该用"最大输入电压"
  assert.ok(!findings.some((x) => x.subject.includes('+3.3V')), 'VOUT 引脚被误当成输入脚');
});

test('每条 finding 都指向具体引脚与属性行', () => {
  const { findings } = analyze('mutations/mut-derating.net');
  for (const f of findings) {
    const texts = f.evidence.map((e) => e.text).join(' | ');
    assert.match(texts, /Maximum Input Voltage/);
    assert.match(texts, /U2-3/);
  }
});

test('未判定要计数：拿不到额定值的器件不能静默跳过', () => {
  const { stats } = analyze('netlist/page_programmer-v1.net');
  assert.ok(stats.notEvaluated > 0, '应当有因缺参数而未判定的项');
  assert.equal(typeof stats.evaluated, 'number');
});
