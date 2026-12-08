// TC4：命令行行为。退出码、报告文件、空输入的处理。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const bin = join(root, 'bin', 'boardwrench.mjs');

function run(args) {
  try {
    const stdout = execFileSync(process.execPath, [bin, ...args], { encoding: 'utf8', timeout: 60_000 });
    return { code: 0, stdout };
  } catch (e) {
    return { code: e.status ?? -1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

test('--version 与 --help 退出 0', () => {
  assert.equal(run(['--version']).code, 0);
  const help = run(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /退出码/);
});

test('v2（已修好）→ 退出码 0，写两份报告', () => {
  const out = mkdtempSync(join(tmpdir(), 'bw-'));
  const r = run(['check', join(root, 'samples/real-01/netlist/page_programmer-v2.net'), '--out', out]);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.ok(existsSync(join(out, 'REPORT.md')), '缺 REPORT.md');
  assert.ok(existsSync(join(out, 'REPORT.html')), '缺 REPORT.html');
  const md = readFileSync(join(out, 'REPORT.md'), 'utf8');
  assert.match(md, /没有发现问题/);
  rmSync(out, { recursive: true, force: true });
});

test('v1（CN2 悬空）→ 退出码 1，报告里必须有 CN2 与行号', () => {
  const out = mkdtempSync(join(tmpdir(), 'bw-'));
  const r = run(['check', join(root, 'samples/real-01/netlist/page_programmer-v1.net'), '--out', out]);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  const md = readFileSync(join(out, 'REPORT.md'), 'utf8');
  assert.match(md, /CN2/);
  assert.match(md, /page_programmer-v1\.net:\d+/);
  const html = readFileSync(join(out, 'REPORT.html'), 'utf8');
  assert.match(html, /CN2/);
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(!/<script/i.test(html), 'HTML 报告不应含脚本');
  rmSync(out, { recursive: true, force: true });
});

test('没有器件的输入 → 退出码 2（数据不足）', () => {
  const empty = mkdtempSync(join(tmpdir(), 'bw-'));
  const file = join(empty, 'empty.net');
  execFileSync(process.execPath, ['-e', `require('fs').writeFileSync(${JSON.stringify(file)}, 'PROTEL NETLIST 2.0\\n')`]);
  const r = run(['check', file, '--out', empty]);
  assert.equal(r.code, 2, r.stdout);
  rmSync(empty, { recursive: true, force: true });
});

test('文件不存在 → 退出码 3', () => {
  assert.equal(run(['check', join(root, 'samples/real-01/nope.net')]).code, 3);
});

test('--json 输出可解析，且字段齐全', () => {
  const r = run(['check', join(root, 'samples/real-01/netlist/page_programmer-v1.net'), '--json']);
  assert.equal(r.code, 1);
  const data = JSON.parse(r.stdout);
  assert.ok(data.summary.evaluated > 0);
  assert.equal(typeof data.summary.notEvaluated, 'number');
  assert.equal(data.findings.length, 3);
  assert.ok(data.results.every((x) => x.meta.id && typeof x.stats.evaluated === 'number'));
});
