// TC9：界面样式的防回归。
// 起因：活动栏按钮和卡片里的「下一步」都用了 .act，导致建议文字被套上 46px 按钮样式，
// 在页面上压成两三个字一行并和证据块重叠。这里用断言把这个坑钉住。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { renderApp } from '../../src/web/ui.mjs';

const html = renderApp({ version: 'test' });
const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

/** 取出所有选择器 */
function selectors(text) {
  const out = [];
  for (const m of text.matchAll(/(^|})\s*([^{}@]+)\{/g)) out.push(...m[2].split(',').map((s) => s.trim()));
  return out.filter(Boolean);
}

const all = selectors(css);

test('.act 不能再有未加作用域的规则（活动栏与卡片共用这个名字）', () => {
  const bare = all.filter((s) => s === '.act' || s.startsWith('.act:') || s.startsWith('.act ') || s.startsWith('.act.'));
  assert.deepEqual(bare, [], `未作用域的 .act 规则：${bare.join(' ')}`);
  assert.ok(all.includes('.activity .act'), '活动栏按钮要有自己的作用域');
  assert.ok(all.includes('.card .act'), '卡片里的「下一步」要有自己的规则');
});

test('卡片里的「下一步」不能继承按钮尺寸', () => {
  const rule = css.match(/\.card \.act\{([^}]*)\}/);
  assert.ok(rule, '缺 .card .act 规则');
  assert.ok(!/width:/.test(rule[1]), '.card .act 不该设宽度');
  assert.ok(!/(^|[;{\s])height:/.test(rule[1]), '.card .act 不该设高度');
  assert.ok(!/display:flex/.test(rule[1]), '.card .act 不该是 flex 容器');
});

test('对话记录用独立类名，不复用文件树/卡片样式', () => {
  assert.ok(all.includes('.hitem'), '对话记录项要有自己的样式');
  assert.ok(all.includes('.hbadge'), '记录状态用 .hbadge');
  assert.ok(!all.includes('.hitem .badge'), '不该复用卡片 .badge');
  assert.ok(html.includes('data-panel="history"'), '活动栏要有对话记录入口');
});

test('界面脚本语法必须能通过 node --check（模板字符串里的错看不出来）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bw-ui-'));
  const file = join(dir, 'ui.js');
  writeFileSync(file, script, 'utf8');
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('页面骨架：一个输入框、一个分析按钮、一块结果区、活动栏', () => {
  for (const id of ['pathInput', 'runBtn', 'results', 'projects', 'history', 'histSearch', 'dirlist']) {
    assert.ok(html.includes(`id="${id}"`), `缺少 #${id}`);
  }
  assert.ok(html.includes('class="activity"'));
  assert.ok(html.includes('data-panel="history"'), '侧边栏默认是对话记录');
  assert.ok(html.includes('已添加，点「分析」开始'), '选完文件只登记，不自动分析');
  for (const id of ['provSel', 'modelSel', 'keyInput', 'baseInput', 'saveModel', 'testModel', 'clearKey']) {
    assert.ok(html.includes('id="' + id + '"'), '模型设置缺 #' + id);
  }
  assert.ok(html.includes('未解析到设计数据'), '空工程必须有明确状态，不能显示没有发现问题');
  assert.ok(html.includes('client_export_start'), '界面要能显示客户端导出进度');
  assert.equal((html.match(/id="pathInput"/g) || []).length, 1, '主页只该有一个工程输入框');
});

test('样式表花括号平衡', () => {
  const open = (css.match(/\{/g) || []).length;
  const close = (css.match(/\}/g) || []).length;
  assert.equal(open, close);
});
