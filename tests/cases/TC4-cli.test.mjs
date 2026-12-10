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

test('doctor：一条命令说清环境与已实现检查', () => {
  const r = run(['doctor']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /node:sqlite/);
  assert.match(r.stdout, /8\/13 条已实现/);
  assert.match(r.stdout, /CH-10\(todo\)/);
  assert.match(r.stdout, /下一步/);
});

test('不是工程目录 → 退出码 3，且不打印调用栈', () => {
  const r = run(['check', '--project', join(root, 'samples', '_platform')]);
  assert.equal(r.code, 3, r.stdout + r.stderr);
  assert.match(r.stderr, /无法分析/);
  assert.ok(!/\n\s+at /.test(r.stderr), `不该把调用栈丢给用户：${r.stderr}`);
});

test('analyze：没有模型时退出 2，报告明确写「Agent 未完成」', () => {
  const out = mkdtempSync(join(tmpdir(), 'bw-agent-'));
  const r = run(['analyze', '--project', join(root, 'samples/real-01/eprj3'), '--no-ai', '--out', out]);
  assert.equal(r.code, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /Agent 未完成/);
  const md = readFileSync(join(out, 'REPORT.md'), 'utf8');
  assert.match(md, /Agent 未完成/);
  assert.match(md, /不等于 Agent 分析/);
  rmSync(out, { recursive: true, force: true });
});

test('analyze --json 只输出 JSON（人看的日志不能混进 stdout）', () => {
  const r = run(['analyze', '--project', join(root, 'samples/real-01/eprj3'), '--no-ai', '--json']);
  assert.equal(r.code, 2);
  const data = JSON.parse(r.stdout);
  assert.equal(data.agent, null);
  assert.match(data.agentReason, /no-ai|未配置模型/);
  assert.ok(data.coverage.implemented.length >= 8);
});

test('analyze 缺少 --project → 退出 3', () => {
  assert.equal(run(['analyze']).code, 3);
});

test('--json 输出可解析，且字段齐全', () => {
  const r = run(['check', join(root, 'samples/real-01/netlist/page_programmer-v1.net'), '--json']);
  assert.equal(r.code, 1);
  const data = JSON.parse(r.stdout);
  assert.ok(data.summary.evaluated > 0);
  assert.equal(typeof data.summary.notEvaluated, 'number');
  assert.equal(data.findings.length, 3);
  assert.ok(data.results.every((x) => x.id && typeof x.evaluated === 'number' && x.status));
  assert.ok(data.coverage.implemented.length >= 8, '要说明实现了哪几条');
  assert.ok(data.coverage.missing.includes('CH-10'), '未实现的检查要列出来');
  // 旧版把整张图塞进 JSON，2 页工程就 350KB；摘要不应超过 200KB
  assert.ok(r.stdout.length < 200_000, `--json 输出过大：${r.stdout.length}`);
});
