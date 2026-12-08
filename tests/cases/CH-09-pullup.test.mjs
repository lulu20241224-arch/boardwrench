// CH-09 单元测试：I2C 上拉缺失或越界。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parseProtel2 } from '../../src/format/netlist.mjs';
import { buildGraph } from '../../src/graph/build.mjs';
import { run as runCh09 } from '../../src/checks/ch09-pullup.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

const analyze = (rel) => {
  const file = join(root, rel);
  return runCh09(buildGraph(parseProtel2(readFileSync(file, 'utf8')), file));
};

test('有 4.7k 上拉：0 条', () => {
  assert.deepEqual(analyze('samples/fixtures/i2c-ok.net').findings, []);
});

test('没有上拉：SDA 与 SCL 各一条 error', () => {
  const { findings } = analyze('samples/fixtures/i2c-nopull.net');
  assert.equal(findings.length, 2);
  assert.ok(findings.every((f) => f.severity === 'error'));
  const subjects = findings.map((f) => f.subject).join(' ');
  assert.match(subjects, /SDA/);
  assert.match(subjects, /SCL/);
});

test('100k 上拉越界：两条 warn，且指出具体阻值', () => {
  const { findings } = analyze('samples/fixtures/i2c-weakpull.net');
  assert.equal(findings.length, 2);
  assert.ok(findings.every((f) => f.severity === 'warn'));
  assert.match(findings[0].reason, /100K/);
});

test('单引脚的总线不在这里报（归 CH-11）', () => {
  const text = [
    'PROTEL NETLIST 2.0',
    '[', 'DESIGNATOR', 'U3', 'PARTTYPE', 'MPU6050', 'Add into BOM', 'yes', '*', ']',
    '(', 'SDA', 'U3-1 MPU6050-SDA Bidirectional', ')',
  ].join('\n');
  const { findings } = runCh09(buildGraph(parseProtel2(text), 'inline.net'));
  assert.deepEqual(findings, []);
});

test('上拉接到信号线而不是电源轨，不算上拉', () => {
  const text = [
    'PROTEL NETLIST 2.0',
    '[', 'DESIGNATOR', 'U1', 'PARTTYPE', 'STM32F103C8T6', 'Add into BOM', 'yes', '*', ']',
    '[', 'DESIGNATOR', 'U3', 'PARTTYPE', 'MPU6050', 'Add into BOM', 'yes', '*', ']',
    '[', 'DESIGNATOR', 'R1', 'PARTTYPE', 'Res_0603', 'Value', '4.7K', 'Add into BOM', 'yes', '*', ']',
    '(', 'SDA', 'U1-1 MCU-SDA Bidirectional', 'U3-1 MPU6050-SDA Bidirectional', 'R1-1 Res_0603-1 Passive', ')',
    '(', 'SCL', 'U1-2 MCU-SCL Bidirectional', 'U3-2 MPU6050-SCL Bidirectional', 'R1-2 Res_0603-2 Passive', ')',
  ].join('\n');
  const { findings } = runCh09(buildGraph(parseProtel2(text), 'inline.net'));
  assert.equal(findings.length, 2, 'R1 两端都在信号线上，两条总线都应报缺上拉');
  assert.ok(findings.every((f) => f.severity === 'error'));
});
