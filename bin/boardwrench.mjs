#!/usr/bin/env node
import { main } from '../src/cli/main.mjs';

// 不要用 process.exit：Windows 上如果 fetch 还有 keep-alive 连接，
// 立刻退出会触发 libuv 断言（UV_HANDLE_CLOSING）。设置 exitCode 让事件循环自己收尾。
process.exitCode = await main(process.argv.slice(2));
