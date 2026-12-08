// TC2：用官方校验器验 samples/ 下每个记录流文件。
// 依赖本机装有嘉立创EDA客户端（lceda-pro）。没有就跳过，不算失败。
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const samplesDir = join(root, 'samples');

// .eprj3 是 folder 清单，不是记录流，不在这里校验
const STREAM_EXT = new Set(['.esch2', '.epcb2', '.epan2', '.ecfg']);

function cliPath() {
  const candidates = ['lceda-pro', 'easyeda-pro', 'D:/lceda-pro/lceda-pro.exe'];
  for (const bin of candidates) {
    try {
      execFileSync(bin, ['--help'], { stdio: 'ignore', timeout: 60_000 });
      return bin;
    } catch {
      continue;
    }
  }
  return null;
}

function walk(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (STREAM_EXT.has(extname(name))) out.push(full);
  }
  return out;
}

const bin = cliPath();
const files = walk(samplesDir).filter((f) => !f.includes(`${'node_modules'}`));

test('samples/ 下有记录流文件', () => {
  assert.ok(files.length > 0, 'samples/ 下没有任何 .esch2/.epcb2/.epan2/.ecfg 文件');
});

test('官方校验器对每个记录流文件都返回 ok', (t) => {
  if (!bin) {
    t.skip('未找到 lceda-pro，跳过（需要本机装嘉立创EDA客户端）');
    return;
  }
  for (const file of files) {
    const raw = execFileSync(bin, ['format', 'validate', '--file', file], {
      encoding: 'utf8',
      timeout: 120_000,
    });
    const envelope = JSON.parse(raw);
    assert.equal(envelope.ok, true, `${file} 的校验命令本身失败了：${envelope.error?.message ?? raw}`);
    const report = envelope.value;
    const errors = report.problems.filter((p) => p.severity === 'error');
    assert.equal(
      errors.length,
      0,
      `${file} 有 ${errors.length} 个 ERROR：\n` +
        errors.map((p) => `  [${p.code}] 第 ${p.fileLine} 行：${p.message}`).join('\n'),
    );
  }
});

test('每个 eprj3 工程目录有同名 .eprj3 清单', () => {
  // 只检查真正的工程目录：内含 .esch2/.epcb2/.epan2/.ecfg/.esym/.efoo 记录流。
  // real-01 是网表 fixture，不是工程目录，跳过。
  const dirs = readdirSync(samplesDir).filter((name) => {
    const full = join(samplesDir, name);
    return statSync(full).isDirectory() && walk(full).length > 0;
  });
  assert.ok(dirs.length > 0, 'samples/ 下没有工程目录');
  for (const name of dirs) {
    assert.ok(
      existsSync(join(samplesDir, name, `${name}.eprj3`)),
      `${name} 缺少同名 .eprj3 清单`,
    );
  }
});
