// CH-11 单元测试：真实工程里的悬空问题必须报，修好的那一页必须不报。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parseProtel2 } from '../../src/format/netlist.mjs';
import { buildGraph } from '../../src/graph/build.mjs';
import { run as runCh11 } from '../../src/checks/ch11-dangling.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', 'samples', 'real-01');

const analyze = (rel) => {
  const file = join(root, rel);
  return runCh11(buildGraph(parseProtel2(readFileSync(file, 'utf8')), file));
};

test('v1 页：7 脚排针 CN2 一个引脚都没连，必须报 error', () => {
  const { findings } = analyze('netlist/page_programmer-v1.net');
  const cn2 = findings.find((f) => f.subject.includes('CN2'));
  assert.ok(cn2, '应当报出 CN2 完全未连接');
  assert.equal(cn2.severity, 'error');
  assert.match(cn2.reason, /没有出现在任何网络/);
});

test('v1 页：TXD / RXD 各只有 1 个引脚，必须报 warn', () => {
  const { findings } = analyze('netlist/page_programmer-v1.net');
  for (const net of ['TXD', 'RXD']) {
    const f = findings.find((x) => x.subject.includes(net));
    assert.ok(f, `应当报出 ${net} 单引脚`);
    assert.equal(f.severity, 'warn');
  }
});

test('v1 页：恰好 3 条，不多不少', () => {
  const { findings } = analyze('netlist/page_programmer-v1.net');
  assert.equal(findings.length, 3, findings.map((f) => f.subject).join(' / '));
});

test('v2 页：CN2 已连上 7 根线，必须 0 条', () => {
  const { findings } = analyze('netlist/page_programmer-v2.net');
  assert.deepEqual(findings, []);
});

test('每条 finding 带证据行号与误报说明', () => {
  const { findings } = analyze('netlist/page_programmer-v1.net');
  for (const f of findings) {
    assert.ok(f.evidence.length > 0, `${f.subject} 缺证据`);
    assert.ok(f.evidence.every((e) => Number.isInteger(e.line) && e.line > 0), `${f.subject} 证据行号非法`);
    assert.ok(f.possibleFalsePositive, `${f.subject} 缺"可能的误报"`);
  }
});
