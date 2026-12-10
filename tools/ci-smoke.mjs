#!/usr/bin/env node
// 一条命令跑完整演示链：CLI 退出码、报告落盘、--json、doctor、三条入口。
// CI 用它，人和评委也用它：不依赖客户端、不联网、不花 token。
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BIN = join(ROOT, 'bin', 'boardwrench.mjs');
const out = mkdtempSync(join(tmpdir(), 'bw-smoke-'));

const failures = [];
const run = (args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', timeout: 120_000 });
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

const bad = run(['check', '--project', join(ROOT, 'samples/fixtures')]);
check('非工程目录退出码 3 且无调用栈', bad.status === 3 && !/\n\s+at /.test(bad.stderr));

rmSync(out, { recursive: true, force: true });
process.stdout.write(`\n${failures.length === 0 ? '全部通过' : `${failures.length} 项失败`}\n`);
process.exit(failures.length === 0 ? 0 : 1);
