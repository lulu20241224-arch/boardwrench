#!/usr/bin/env node
// 启动本地界面：npm run boardwrench
// 等价于：node bin/boardwrench-web.mjs [--root <目录>] [--port <端口>] [--home <目录>] [--no-ai]
import { resolve } from 'node:path';
import { startServer } from '../src/web/server.mjs';
import { resolveProvider } from '../src/ai/config.mjs';

const args = process.argv.slice(2);
const get = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};

const root = resolve(get('--root', process.cwd()));
const home = get('--home', null);
const port = Number(get('--port', 4173));
const noAi = args.includes('--no-ai');
const provider = noAi ? null : resolveProvider();

// 不传 provider：让服务端每次按 <home>/settings.json 解析，这样界面里换模型立即生效。
// 只有 --no-ai 才显式传 null 关闭模型。
const { port: actual } = await startServer({
  root,
  port,
  home: home ? resolve(home) : null,
  ...(noAi ? { provider: null } : {}),
});

process.stdout.write(`板手 BoardWrench\n`);
process.stdout.write(`  界面   http://127.0.0.1:${actual}\n`);
process.stdout.write(`  工程根 ${root}\n`);
process.stdout.write(`  模型   ${provider ? provider.label + '（来自 ' + provider.source + '）' : '未配置，界面仍可用，只是不能自由问答'}\n`);
process.stdout.write(`  登记表 ${home ? resolve(home) : resolve('./.boardwrench')}/projects.json\n`);
process.stdout.write(`  Ctrl+C 退出\n`);
