// CH-08 单元测试：地址与片选冲突。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parseProtel2 } from '../../src/format/netlist.mjs';
import { buildGraph } from '../../src/graph/build.mjs';
import { run as runCh08, lookupAddress } from '../../src/checks/ch08-address.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

const analyze = (rel) => {
  const file = join(root, rel);
  return runCh08(buildGraph(parseProtel2(readFileSync(file, 'utf8')), file));
};

test('地址表：能认出常见器件，认不出就返回 null', () => {
  const mpu = lookupAddress({ parttype: 'MPU6050', device: '', attrs: {} });
  assert.ok(mpu);
  assert.equal(mpu.ranges.length, 2);

  const tof = lookupAddress({ parttype: 'VL53L0X', device: '', attrs: {} });
  assert.equal(tof.ranges.length, 1);
  assert.equal(tof.ranges[0].lo, 0x29);

  assert.equal(lookupAddress({ parttype: 'W25Q64', device: '', attrs: {} }), null);
});

test('干净总线：0 条', () => {
  const { findings } = analyze('samples/fixtures/i2c-ok.net');
  assert.deepEqual(findings, []);
});

test('两颗固定地址器件撞车 → error', () => {
  const { findings } = analyze('samples/fixtures/i2c-conflict.net');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'error');
  assert.match(findings[0].subject, /地址冲突/);
  assert.match(findings[0].reason, /0x29/);
});

test('两颗 SSD1306（地址可配）只报 info，不报 error', () => {
  const text = [
    'PROTEL NETLIST 2.0',
    '[', 'DESIGNATOR', 'U1', 'PARTTYPE', 'STM32F103C8T6', 'Add into BOM', 'yes', '*', ']',
    '[', 'DESIGNATOR', 'DS1', 'PARTTYPE', 'SSD1306', 'Add into BOM', 'yes', '*', ']',
    '[', 'DESIGNATOR', 'DS2', 'PARTTYPE', 'SSD1306', 'Add into BOM', 'yes', '*', ']',
    '(', 'SDA', 'U1-1 MCU-SDA Bidirectional', 'DS1-1 SSD1306-SDA Bidirectional', 'DS2-1 SSD1306-SDA Bidirectional', ')',
    '(', 'SCL', 'U1-2 MCU-SCL Bidirectional', 'DS1-2 SSD1306-SCL Bidirectional', 'DS2-2 SSD1306-SCL Bidirectional', ')',
  ].join('\n');
  const { findings } = runCh08(buildGraph(parseProtel2(text), 'inline.net'));
  assert.ok(findings.length >= 1);
  assert.ok(findings.every((f) => f.severity === 'info'), findings.map((f) => f.severity).join(','));
});

test('SPI 片选挂 3 个器件 → warn', () => {
  const { findings } = analyze('samples/fixtures/spi-cs-shared.net');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'warn');
  assert.match(findings[0].subject, /NSS/);
});

test('真实工程没有 I2C/SPI 片选 → 0 条', () => {
  assert.deepEqual(analyze('samples/real-01/netlist/page_programmer-v1.net').findings, []);
});
