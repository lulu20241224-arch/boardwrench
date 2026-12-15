#!/usr/bin/env node
// 一条命令跑完整演示链：CLI 退出码、报告落盘、--json、doctor、Agent 循环。
// CI 用它：不依赖客户端、不联网、不花 token。
import { spawnSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BIN = join(ROOT, 'bin', 'boardwrench.mjs');
const FX = join(ROOT, 'samples', 'fixtures');
const out = mkdtempSync(join(tmpdir(), 'bw-smoke-'));

const failures = [];
const run = (args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', timeout: 120_000 });
// 需要假模型时不能用 spawnSync：它会阻塞本进程的事件循环，假服务器就回不了包。
const runAsync = (args, env) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
const check = (name, ok, detail = '') => {
  process.stdout.write(`${ok ? '✔' : '✘'} ${name}${detail ? `：${detail}` : ''}\n`);
  if (!ok) failures.push(name);
};

// 1) 合格网表：0 问题、两份报告
const ok = run(['check', join(FX, 'i2c-ok.net'), '--out', join(out, 'ok')]);
check('合格网表退出码 0', ok.status === 0, `status=${ok.status}`);
check('报告落盘', existsSync(join(out, 'ok', 'REPORT.md')) && existsSync(join(out, 'ok', 'REPORT.html')));

// 2) 问题网表：退出 1、证据有行号
const bad = run(['check', join(FX, 'spi-cs-shared.net'), '--out', join(out, 'bad')]);
check('问题网表退出码 1', bad.status === 1, `status=${bad.status}`);
const badMd = existsSync(join(out, 'bad', 'REPORT.md')) ? readFileSync(join(out, 'bad', 'REPORT.md'), 'utf8') : '';
check('报告含 CH-08 与文件行号', /CH-08/.test(badMd) && /spi-cs-shared\.net:\d+/.test(badMd));
check('报告不写旧的「4 条检查」', !/只覆盖已实现的 4 条/.test(badMd));

// 3) 目录作为网表集合：多页 / 多问题 / 未实现检查
const proj = run(['check', '--project', FX, '--out', join(out, 'proj')]);
check('网表目录退出码 1', proj.status === 1, `status=${proj.status}`);
const projMd = existsSync(join(out, 'proj', 'REPORT.md')) ? readFileSync(join(out, 'proj', 'REPORT.md'), 'utf8') : '';
check('报告列出未实现检查', /未实现的检查/.test(projMd) && /CH-10/.test(projMd));
check('报告写清未判定不等于通过', /未判定/.test(projMd));

// 4) --json：可解析、摘要不塞整张图
const json = run(['check', '--project', FX, '--json']);
let parsed = null;
try {
  parsed = JSON.parse(json.stdout);
} catch {
  /* 下面会判 */
}
check('--json 可解析且是摘要', Boolean(parsed) && parsed.coverage && parsed.results.length > 0);
check('--json 不塞整张图', json.stdout.length < 200_000, `${json.stdout.length} 字节`);
check('--json 列出未实现检查', Boolean(parsed?.coverage?.missing?.includes('CH-10')));

// 5) doctor 与非工程目录
const doctor = run(['doctor']);
check('doctor 退出码 0', doctor.status === 0);
check('doctor 报 node:sqlite 与检查覆盖', /node:sqlite/.test(doctor.stdout) && /8\/13/.test(doctor.stdout));
const notProj = run(['check', '--project', join(ROOT, 'samples/_platform')]);
check('非工程目录退出码 3 且无调用栈', notProj.status === 3 && !/\n\s+at /.test(notProj.stderr));

// 6) 没有模型时 analyze 不假装完成
const noAgent = run(['analyze', '--project', join(FX, 'i2c-conflict.net'), '--no-ai', '--out', join(out, 'noai')]);
check('analyze --no-ai 退出 2', noAgent.status === 2, `status=${noAgent.status}`);
check('analyze --no-ai 报告写 Agent 未完成', existsSync(join(out, 'noai', 'REPORT.md')) && /Agent 未完成/.test(readFileSync(join(out, 'noai', 'REPORT.md'), 'utf8')));

// 7) 假模型跑通完整 Agent 循环：工具调用 → 证据校验 → 合并 → 报告
const evidenceFile = join(FX, 'i2c-conflict.net');
const replies = [
  JSON.stringify({ tool: 'overview', args: {} }),
  JSON.stringify({ tool: 'run_check', args: { checks: ['CH-08'] } }),
  JSON.stringify({
    final: {
      summary: '冒烟测试：SDA 上两颗器件地址冲突。',
      findings: [
        { severity: 'error', checkId: 'CH-08', subject: 'SDA 地址冲突', reason: '工具显示两颗固定地址器件相同', evidence: [{ file: evidenceFile, line: 121 }], suggestion: '改地址或换总线', confidence: 'high' },
        { severity: 'error', subject: '编造结论', reason: '这行不存在', evidence: [{ file: evidenceFile, line: 99999 }] },
      ],
      unknowns: [],
      next_steps: ['1. 改地址'],
    },
  }),
];
let calls = 0;
const fake = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const content = replies[Math.min(calls, replies.length - 1)];
    calls += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content } }], model: 'fake-model', usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
  });
});
const port = await new Promise((r) => fake.listen(0, '127.0.0.1', () => r(fake.address().port)));
const agent = await runAsync(['analyze', '--project', FX, '--steps', '4', '--out', join(out, 'agent')], {
  ...process.env,
  BOARDWRENCH_HOME: join(out, 'home'),
  BOARDWRENCH_AI_BASE_URL: `http://127.0.0.1:${port}/v1`,
  BOARDWRENCH_AI_API_KEY: 'test',
  BOARDWRENCH_AI_MODEL: 'fake-model',
});
await new Promise((r) => fake.close(r));
const agentMd = existsSync(join(out, 'agent', 'REPORT.md')) ? readFileSync(join(out, 'agent', 'REPORT.md'), 'utf8') : '';
check('Agent 循环跑通并落报告', agent.status === 1 && /## Agent 分析/.test(agentMd), `status=${agent.status}`);
check('Agent 结论被代码验证并写入报告', /Agent 复核|AGENT/.test(agentMd));
check('编造行号的结论被丢弃', /被丢弃的模型结论/.test(agentMd) && /行号越界/.test(agentMd));
check('工具调用出现在报告里', /run_check/.test(agentMd) && /overview/.test(agentMd));

rmSync(out, { recursive: true, force: true });
process.stdout.write(`\n${failures.length === 0 ? '全部通过' : `${failures.length} 项失败`}\n`);
process.exit(failures.length === 0 ? 0 : 1);
