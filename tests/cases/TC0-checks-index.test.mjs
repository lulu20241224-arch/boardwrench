// TC0：解析 docs/checks.md 的检查清单表，强制格式与状态规则。
// 这不是产品功能测试，是文档纪律测试。它保证 README、清单、实现三处不会走散。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const checksMd = readFileSync(join(root, 'docs', 'checks.md'), 'utf8');

const EXPECTED_COUNT = 12;
const ALLOWED_STATUS = new Set(['todo', 'wip', 'done']);
const COLUMNS = ['ID', '名称', '判据', '误报防护', '需要的数据', '状态'];

function parseRows(text) {
  return text
    .split(/\r?\n/)
    .filter((line) => line.startsWith('| CH-'))
    .map((line) =>
      line
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((cell) => cell.trim()),
    );
}

const rows = parseRows(checksMd);

test('清单表有 12 行', () => {
  assert.equal(rows.length, EXPECTED_COUNT, `期望 ${EXPECTED_COUNT} 行，实际 ${rows.length} 行`);
});

test('每行 6 列，与表头对齐', () => {
  assert.ok(checksMd.includes(`| ${COLUMNS.join(' | ')} |`), '表头与 COLUMNS 不一致');
  for (const row of rows) {
    assert.equal(row.length, COLUMNS.length, `${row[0]} 有 ${row.length} 列`);
  }
});

test('ID 从 CH-01 连续编号且不重复', () => {
  const ids = rows.map((row) => row[0]);
  assert.deepEqual(new Set(ids).size, ids.length, `ID 有重复：${ids.join(',')}`);
  const expected = Array.from(
    { length: EXPECTED_COUNT },
    (_, i) => `CH-${String(i + 1).padStart(2, '0')}`,
  );
  assert.deepEqual(ids, expected);
});

test('判据、误报防护、需要的数据三列不许为空', () => {
  for (const [id, name, criterion, falsePositive, data, status] of rows) {
    assert.ok(name.length > 0, `${id} 名称为空`);
    assert.ok(criterion.length >= 10, `${id} 判据太短，写不出可执行判据就等于没定义`);
    assert.ok(falsePositive.length >= 4, `${id} 误报防护为空`);
    assert.ok(data.length > 0, `${id} 需要的数据为空`);
    assert.ok(ALLOWED_STATUS.has(status), `${id} 状态非法：${status}`);
  }
});

test('标为 done 的检查必须有对应测试文件', () => {
  const testDir = join(root, 'tests', 'cases');
  const files = readdirSync(testDir);
  for (const [id, , , , , status] of rows) {
    if (status !== 'done') continue;
    const hasTest = files.some((file) => file.startsWith(id) && file.endsWith('.test.mjs'));
    assert.ok(hasTest, `${id} 标了 done，但 tests/cases/ 下没有 ${id}-*.test.mjs`);
  }
});

test('README 里的清单摘要与 checks.md 一致', () => {
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  for (const [id, name] of rows) {
    assert.ok(readme.includes(id), `README 缺少 ${id}`);
    assert.ok(readme.includes(name), `README 里 ${id} 的名称与清单不一致`);
  }
});

test('实现目录存在（骨架阶段只检查路径声明，不检查代码）', () => {
  for (const dir of ['docs', 'evals', 'tests', 'src']) {
    assert.ok(existsSync(join(root, dir)), `缺少目录 ${dir}`);
  }
});
