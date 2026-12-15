// CH-11 单元测试：悬空与单引脚网络。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';

import { parseProtel2 } from '../../src/format/netlist.mjs';
import { buildGraph } from '../../src/graph/build.mjs';
import { run as runCh11 } from '../../src/checks/ch11-dangling.mjs';

const analyze = (text) => runCh11(buildGraph(parseProtel2(text), 'inline.net'));

const comp = (ref) => ['[', 'DESIGNATOR', ref, 'PARTTYPE', 'MCU', 'Add into BOM', 'yes', '*', ']'].join('\n');

test('器件完全未连接 → error', () => {
  const text = ['PROTEL NETLIST 2.0', comp('CN2'), comp('U1'), '(', 'TXD', 'U1-1 TXD Output', ')'].join('\n');
  const { findings } = analyze(text);
  assert.ok(findings.some((f) => /CN2 完全未连接/.test(f.subject) && f.severity === 'error'));
});

test('网络只连一个引脚 → warn', () => {
  const text = ['PROTEL NETLIST 2.0', comp('U1'), '(', 'TXD', 'U1-1 TXD Output', ')'].join('\n');
  const { findings } = analyze(text);
  assert.ok(findings.some((f) => /TXD/.test(f.subject) && /只连了 1 个引脚/.test(f.subject) && f.severity === 'warn'));
});

test('连了两端就正常', () => {
  const text = ['PROTEL NETLIST 2.0', comp('U1'), comp('J1'), '(', 'TXD', 'U1-1 TXD Output', 'J1-1 TXD Passive', ')'].join('\n');
  assert.deepEqual(analyze(text).findings, []);
});
