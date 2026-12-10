// TC12：值归一化与电源轨推断。
// 这两处是「误报」和「静默漏报」的高发区：
//   · 4R7 与 4.7R 被当成两个值 → CH-03 假 error
//   · VCC_5V 推不出 5V → CH-07 静默跳过，报告却像通过
import { test } from 'node:test';
import { strict as assert } from 'node:assert';

import { parseValue, sameValue, sameCode } from '../../src/util/value.mjs';
import { voltageOf, isRailName, parseVolts } from '../../src/util/voltage.mjs';

const near = (a, b) => Math.abs(a - b) <= Math.abs(b) * 1e-6;

test('电阻/电容写法：字母当小数点、省略单位都要认', () => {
  const cases = [
    ['4R7', 'resistance', 4.7],
    ['1R0', 'resistance', 1],
    ['0R', 'resistance', 0],
    ['4.7R', 'resistance', 4.7],
    ['10K', 'resistance', 10000],
    ['4k7', 'resistance', 4700],
    ['1M', 'resistance', 1e6],
    ['0.1uF', 'capacitance', 1e-7],
    ['100nF', 'capacitance', 1e-7],
    ['100u', 'capacitance', 1e-4],
    ['2u2', 'capacitance', 2.2e-6],
    ['4n7', 'capacitance', 4.7e-9],
    ['10uH', 'inductance', 1e-5],
    ['12V', 'voltage', 12],
  ];
  for (const [text, kind, value] of cases) {
    const p = parseValue(text);
    assert.ok(p, `${text} 应当能解析`);
    assert.equal(p.kind, kind, `${text} 类型错`);
    assert.ok(near(p.value, value), `${text} 值错：${p.value} != ${value}`);
  }
  assert.equal(parseValue('SDA'), null, '信号名不能被当成值');
  assert.equal(parseValue(''), null);
});

test('等价值判断：不同写法不能报不一致', () => {
  const pairs = [
    ['4R7', '4.7R'],
    ['4R7', '4.7Ω'],
    ['1R0', '1Ω'],
    ['0R', '0Ω'],
    ['10K', '10000'],
    ['0.1uF', '100nF'],
    ['2u2', '2.2uF'],
    ['100u', '0.1mF'],
  ];
  for (const [a, b] of pairs) assert.equal(sameValue(a, b), true, `${a} 与 ${b} 应视为相同`);
  assert.equal(sameValue('10K', '4K7'), false);
  assert.equal(sameValue('', '10K'), null, '一边为空是「无法比较」，不是不一致');
  assert.equal(sameCode('AMS1117-3.3V', 'AMS1117-3.3V_C5120765'), true);
  assert.equal(sameCode('', 'C5120765'), null);
});

test('电源轨电压：常见命名都要推得出来', () => {
  const cases = [
    ['+5V', 5],
    ['5V', 5],
    ['5V0', 5],
    ['3V3', 3.3],
    ['+3.3V', 3.3],
    ['VCC_5V', 5],
    ['VDD_3V3', 3.3],
    ['VIN_12V', 12],
    ['VCC3.3', 3.3],
    ['3.3VA', 3.3],
    ['P3V3', 3.3],
    ['D3V3', 3.3],
    ['VBUS', 5],
    ['VUSB', 5],
    ['12V', 12],
  ];
  for (const [name, v] of cases) {
    assert.equal(voltageOf(name), v, `${name} 电压推断错`);
    assert.equal(isRailName(name), true, `${name} 应当是电源轨`);
  }
  for (const name of ['VCC', 'VDD', 'AVDD']) {
    assert.equal(voltageOf(name), null, `${name} 没有数字，不能猜电压`);
    assert.equal(isRailName(name), true, `${name} 仍然是电源轨（应记未判定）`);
  }
});

test('信号名不能被当成电源轨', () => {
  for (const name of ['PA9', 'SDA', 'SCL', 'TXD', 'RXD', 'P1', 'D+', 'D-', 'EN', 'NRST', 'SW', 'GND', 'AGND']) {
    assert.equal(isRailName(name), false, `${name} 不该被当成电源轨`);
  }
  assert.equal(isRailName('GND'), false);
  assert.equal(isRailName('VSS'), false);
});

test('额定电压取上限，不把信号名里的数字当电压', () => {
  assert.equal(parseVolts('18V'), 18);
  assert.equal(parseVolts('2.0V~5.5V'), 5.5);
  assert.equal(parseVolts('3.3V@1A'), 3.3);
  assert.equal(parseVolts('Vceo 25V'), 25);
  assert.equal(parseVolts('PA9'), null);
  assert.equal(parseVolts(''), null);
});
