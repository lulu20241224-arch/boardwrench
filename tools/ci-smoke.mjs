#!/usr/bin/env node
// 一条命令跑完整演示链：CLI 退出码、报告落盘、--json、doctor、三条入口。
// CI 用它，人和评委也用它：不依赖客户端、不联网、不花 token。
import { spawnSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BIN = join(ROOT, 'bin', 'boardwrench.mjs');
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

const v1 = run(['check', join(ROOT, 'samples/real-01/netlist/page_programmer-v1.net'), '--out', join(out, 'v1')]);
check('v1 网表退出码 1（CN2 悬空）', v1.status === 1, `status=${v1.status}`);
check('v1 报告落盘', existsSync(join(out, 'v1', 'REPORT.md')) && existsSync(join(out, 'v1', 'REPORT.html')));
if (existsSync(join(out, 'v1', 'REPORT.md'))) {
  const md = readFileSync(join(out, 'v1', 'REPORT.md'), 'utf8');
  check('报告含证据行号', /page_programmer-v1\.net:\d+/.test(md));
  check('报告不把未判定写成「4 条检查」', !/只覆盖已实现的 4 条/.test(md));
}

const v2 = run(['check', join(ROOT, 'samples/real-01/netlist/page_programmer-v2.net'), '--out', join(out, 'v2')]);
check('v2 网表退出码 0（修好）', v2.status === 0, `status=${v2.status}`);

const project = run(['check', '--project', join(ROOT, 'samples/real-01/eprj3'), '--out', join(out, 'proj')]);
check('eprj3 直读退出码 1', project.status === 1, `status=${project.status}`);

const manifest = run(['check', '--project', join(ROOT, 'samples/real-01/eprj3/real-01.eprj3'), '--out', join(out, 'manifest')]);
check('直接选 .eprj3 清单文件也能分析', manifest.status === 1, `status=${manifest.status}`);

const oneNet = run(['check', '--project', join(ROOT, 'samples/real-01/netlist/page_programmer-v1.net'), '--out', join(out, 'one')]);
check('直接选 .net 文件也能分析', oneNet.status === 1 && existsSync(join(out, 'one', 'REPORT.md')), `status=${oneNet.status}`);
const projectMd = existsSync(join(out, 'proj', 'REPORT.md')) ? readFileSync(join(out, 'proj', 'REPORT.md'), 'utf8') : '';
check('eprj3 报告自动用上 BOM', /BOM：/.test(projectMd) && /匹配到/.test(projectMd));
check('eprj3 报告列出未实现检查', /未实现的检查/.test(projectMd) && /CH-10/.test(projectMd));
check('eprj3 引脚证据指向符号库', /symbol\/CH340C\.esym:\d+/.test(projectMd));

const json = run(['check', '--project', join(ROOT, 'samples/real-01/eprj3'), '--json']);
let parsed = null;
try {
  parsed = JSON.parse(json.stdout);
} catch {
  /* 下面会判 */
}
check('--json 可解析且是摘要', Boolean(parsed) && parsed.coverage && parsed.results.length > 0);
check('--json 不再塞整张图', json.stdout.length < 200_000, `${json.stdout.length} 字节`);
check('--json 列出未实现检查', Boolean(parsed?.coverage?.missing?.includes('CH-10')));

const doctor = run(['doctor']);
check('doctor 退出码 0', doctor.status === 0);
check('doctor 报告 node:sqlite 与检查覆盖', /node:sqlite/.test(doctor.stdout) && /8\/13/.test(doctor.stdout));

const bad = run(['check', '--project', join(ROOT, 'samples/_platform')]);
check('非工程目录退出码 3 且无调用栈', bad.status === 3 && !/\n\s+at /.test(bad.stderr));

const noAgent = run(['analyze', '--project', join(ROOT, 'samples/real-01/eprj3'), '--no-ai', '--out', join(out, 'noai')]);
check('analyze --no-ai 不假装跑过 Agent', noAgent.status === 2 && /Agent 未完成/.test(noAgent.stdout));
check('analyze --no-ai 仍写出基线报告', existsSync(join(out, 'noai', 'REPORT.md')) && /Agent 未完成/.test(readFileSync(join(out, 'noai', 'REPORT.md'), 'utf8')));

// 用本地假模型跑完整 Agent 循环：工具调用 → 证据校验 → 报告。
// 不联网、不花钱，CI 里也能证明「模型真的在调工具」。
const replies = [
  JSON.stringify({ tool: 'overview', args: {} }),
  JSON.stringify({ tool: 'run_check', args: { checks: ['CH-11'] } }),
  JSON.stringify({
    final: {
      summary: '冒烟测试：CN2 悬空，先补连线。',
      findings: [
        { severity: 'error', checkId: 'CH-11', subject: 'CN2 没有连接', reason: '工具显示 CN2 引脚为空', evidence: [{ file: 'sch/programmer v1/P1.esch2', line: 129 }], suggestion: '补线', confidence: 'high' },
        { severity: 'error', subject: '编造结论', reason: '不存在', evidence: [{ file: 'sch/programmer v1/P1.esch2', line: 99999 }] },
      ],
      unknowns: [],
      next_steps: ['1. 补 CN2 连线'],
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
const agent = await runAsync(['analyze', '--project', join(ROOT, 'samples/real-01/eprj3'), '--steps', '4', '--out', join(out, 'agent')], {
  ...process.env,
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
