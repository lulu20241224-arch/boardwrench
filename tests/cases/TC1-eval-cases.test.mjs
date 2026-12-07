// TC1：校验 evals/cases/ 下每个案例的 expect.json。
// 案例是 AC3 的唯一数据来源，格式错了就等于评测不可信。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const casesDir = join(root, 'evals', 'cases');

const checkIds = new Set(
  readFileSync(join(root, 'docs', 'checks.md'), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.startsWith('| CH-'))
    .map((line) => line.split('|')[1].trim()),
);

const caseDirs = readdirSync(casesDir).filter((name) => {
  const full = join(casesDir, name);
  return statSync(full).isDirectory();
});

const realCases = caseDirs.filter((name) => !name.startsWith('000-'));

function loadCase(name) {
  const file = join(casesDir, name, 'expect.json');
  assert.ok(existsSync(file), `${name} 缺少 expect.json`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

test('模板案例存在且字段完整', () => {
  const templates = caseDirs.filter((name) => name.startsWith('000-'));
  assert.equal(templates.length, 1, '必须有且只有一个 000- 模板目录');
  const data = loadCase(templates[0]);
  for (const field of ['source_url', 'answer_source', 'root_cause', 'expected_findings']) {
    assert.ok(field in data, `模板缺少字段 ${field}`);
  }
});

test('每个案例的必填字段齐全', () => {
  for (const name of realCases) {
    const data = loadCase(name);
    for (const field of ['id', 'source_url', 'captured_at', 'symptom', 'answer_source', 'root_cause']) {
      assert.ok(
        typeof data[field] === 'string' && data[field].trim().length > 0,
        `${name} 的 ${field} 缺失或为空`,
      );
    }
  }
});

test('来源 URL 必须是可打开的公网地址', () => {
  for (const name of realCases) {
    const { source_url } = loadCase(name);
    assert.match(source_url, /^https?:\/\/[^\s]+$/, `${name} 的 source_url 不是公网地址`);
    assert.ok(!/localhost|127\.0\.0\.1|file:\/\//.test(source_url), `${name} 的 source_url 指向本机`);
  }
});

test('答案出处必须指明位置', () => {
  for (const name of realCases) {
    const { answer_source } = loadCase(name);
    assert.ok(answer_source.length >= 8, `${name} 的 answer_source 太短，说不清答案在哪一层楼`);
  }
});

test('目录名前缀与 id 一致', () => {
  for (const name of realCases) {
    const { id } = loadCase(name);
    assert.ok(name.startsWith(`${id}-`), `${name} 的 id 是 ${id}，与目录名前缀不一致`);
  }
});

test('期望发现引用的检查 ID 必须存在于清单', () => {
  for (const name of [...realCases, ...caseDirs.filter((n) => n.startsWith('000-'))]) {
    const data = loadCase(name);
    const findings = data.expected_findings ?? [];
    const cleans = data.expected_clean ?? [];
    assert.ok(Array.isArray(findings) && findings.length > 0, `${name} 的 expected_findings 为空`);
    for (const item of [...findings, ...cleans]) {
      assert.ok(checkIds.has(item.check_id), `${name} 引用了不存在的检查 ${item.check_id}`);
    }
  }
});

test('captured_at 是合法日期', () => {
  for (const name of realCases) {
    const { captured_at } = loadCase(name);
    assert.match(captured_at, /^\d{4}-\d{2}-\d{2}$/, `${name} 的 captured_at 格式应为 YYYY-MM-DD`);
    assert.ok(!Number.isNaN(Date.parse(captured_at)), `${name} 的 captured_at 不是有效日期`);
  }
});

test('统计口径写在 evals/cases/README.md 里', () => {
  const readme = readFileSync(join(casesDir, 'README.md'), 'utf8');
  for (const word of ['分母', '分子', '失败也要留']) {
    assert.ok(readme.includes(word), `README 缺少统计口径说明：${word}`);
  }
});
