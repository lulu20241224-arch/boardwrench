// TC8：.eprj2（SQLite 单文件工程）直读。
// 这批样例里 8 个文件只有 1 个带设计数据，其余只剩历史快照 —— 测试要同时覆盖这两种情况。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { existsSync } from 'node:fs';
import { readEprj2, inspectEprj2, parseV2, decodeDataStr } from '../../src/format/eprj2.mjs';
import { buildGraphsFromEprj2, symbolPins } from '../../src/graph/from-eprj2.mjs';
import { runAll } from '../../src/checks/index.mjs';
import { analyzeTarget, detectKind, inspectTarget } from '../../src/analysis/target.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const edaDir = join(here, '..', '..', 'samples', 'EDA测试工程');
// 这批 .eprj2 是用户私有工程（约 31MB，未确认许可），不进仓库。
// 干净克隆上跳过与它们相关的断言；用例本身用真实数据跑过。
const hasFixtures = existsSync(edaDir);
const needFixtures = (t) => {
  if (hasFixtures) return false;
  t.skip('样例 .eprj2 不在仓库里（私有工程），跳过');
  return true;
};
const withDesign = join(edaDir, '蓝牙音响.eprj2');
const emptyShell = join(edaDir, 'LED灯.eprj2');

test('detectKind 认得出三种目录', (t) => {
  if (needFixtures(t)) return;
  assert.equal(detectKind(edaDir).kind, 'eprj2');
  assert.equal(detectKind(join(here, '..', '..', 'samples', 'real-01', 'eprj3')).kind, 'eprj3');
  assert.equal(detectKind(join(here, '..', '..', 'samples', 'fixtures')).kind, 'netlist');
  assert.equal(detectKind(join(here, '..', '..', 'samples', '_platform')).kind, 'none');
});

test('inspect 能分清「有设计数据」和「只剩历史快照」', async (t) => {
  if (needFixtures(t)) return;
  const rows = await inspectTarget(edaDir);
  assert.equal(rows.length, 8, `样例里应有 8 个 .eprj2，实际 ${rows.length}`);
  const withData = rows.filter((r) => r.hasDesign);
  const empty = rows.filter((r) => !r.hasDesign);
  assert.equal(withData.length, 1, '只有 1 个带设计数据');
  assert.equal(withData[0].projectName !== undefined, true);
  assert.equal(empty.length, 7);
  for (const r of empty) {
    assert.equal(r.documents, 0);
    assert.ok(r.history > 0, '空壳工程仍然有历史快照');
  }
});

test('dataStr 是 base64 + gzip，能解出 v2 JSON 行', (t) => {
  if (needFixtures(t)) return;
  assert.equal(decodeDataStr(undefined), null);
  // 直接构造一段 gzip
  const payload = ['["DOCTYPE","SCH","1.1"]', '["HEAD",{"version":"2"}]'].join('\n');
  const encoded = `base64${gzipSync(Buffer.from(payload)).toString('base64')}`;
  const out = parseV2(decodeDataStr(encoded));
  assert.equal(out.doctype, 'SCH');
  assert.equal(out.rows.length, 2);
  assert.equal(out.rows[1].type, 'HEAD');
});

test('读有设计数据的工程：1 页原理图 + 1 块 PCB + 库', async (t) => {
  if (needFixtures(t)) return;
  const p = await readEprj2(withDesign);
  assert.equal(p.hasDesign, true);
  assert.equal(p.pages.length, 1);
  assert.equal(p.pcbs.length, 1);
  assert.ok(p.symbols.size >= 13, `符号数 ${p.symbols.size}`);
  assert.ok(p.devices.size >= 40, `器件数 ${p.devices.size}`);
});

test('符号引脚能解析出坐标与编号', async (t) => {
  if (needFixtures(t)) return;
  const p = await readEprj2(withDesign);
  let total = 0;
  for (const sym of p.symbols.values()) {
    const pins = symbolPins(sym);
    total += pins.length;
    for (const pin of pins) {
      assert.equal(typeof pin.x, 'number');
      assert.equal(typeof pin.y, 'number');
      assert.ok(pin.number !== undefined);
    }
  }
  assert.ok(total > 50, `引脚总数应大于 50，实际 ${total}`);
});

test('建图：33 个器件、23 条网络、引脚覆盖率 ≥80%', async (t) => {
  if (needFixtures(t)) return;
  const p = await readEprj2(withDesign);
  const graphs = buildGraphsFromEprj2(p);
  assert.equal(graphs.length, 1);
  const g = graphs[0];
  assert.equal(g.components.length, 33);
  assert.equal(g.nets.length, 23);
  assert.ok(g.pinCoverage >= 0.8, `覆盖率 ${g.pinCoverage}`);
  const named = g.nets.filter((n) => n.name).map((n) => n.name);
  for (const want of ['VCC', 'GND', 'OUT+', 'OUT-', 'AL']) {
    assert.ok(named.includes(want), `缺网络 ${want}，实际 ${named.join(',')}`);
  }
});

test('覆盖率不足 95% 时，「器件完全未连接」只能报提示，不能报必须修', async (t) => {
  if (needFixtures(t)) return;
  const p = await readEprj2(withDesign);
  const g = buildGraphsFromEprj2(p)[0];
  assert.ok(g.pinCoverage < 0.95, '这个工程的覆盖率应当低于 95%');
  const { findings } = runAll(g, {});
  const unconnected = findings.filter((f) => /完全未连接/.test(f.subject));
  assert.ok(unconnected.length > 0, '应当报出未连接器件');
  assert.ok(unconnected.every((f) => f.severity === 'warn'), '覆盖率不足时不该判成必须修');
  assert.match(unconnected[0].possibleFalsePositive, /覆盖率/);
});

test('电源树在 v2 上不给结论（引脚没有功能名）', async (t) => {
  if (needFixtures(t)) return;
  const p = await readEprj2(withDesign);
  const g = buildGraphsFromEprj2(p)[0];
  const { results } = runAll(g, {});
  const ch06 = results.find((r) => r.meta.id === 'CH-06');
  assert.equal(ch06.stats.evaluated, 0);
  assert.ok(ch06.stats.notEvaluated > 0);
  assert.match(ch06.stats.note ?? '', /功能名/);
});

test('analyzeTarget 分析整个目录：1 页被分析，7 个文件说明原因后被跳过', async (t) => {
  if (needFixtures(t)) return;
  const r = await analyzeTarget(edaDir);
  assert.equal(r.kind, 'eprj2');
  assert.equal(r.pages.length, 1);
  assert.equal(r.skipped.length, 7);
  for (const s of r.skipped) assert.match(s.reason, /没有 documents|没有设计数据/);
  assert.ok(r.findings.length >= 2);
});

test('空壳工程单独读也不会抛错，只是 hasDesign 为 false', async (t) => {
  if (needFixtures(t)) return;
  const d = await inspectEprj2(emptyShell);
  assert.equal(d.hasDesign, false);
  assert.equal(d.documents, 0);
  const p = await readEprj2(emptyShell);
  assert.equal(p.hasDesign, false);
  assert.equal(buildGraphsFromEprj2(p).length, 0);
});
