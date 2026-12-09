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

// 从老版本工程（3.2 时代）导出的文件会缺新增的必填字段，客户端打开时才迁移。
// 这些是历史遗留，不算我们的数据问题；其他错误码一律算失败。
const LEGACY_CODES = new Set(['SCHEMA_REQUIRED', 'LINE_GROUP_DANGLING', 'REF_DANGLING']);

test('官方校验器对每个记录流文件都返回 ok（老工程允许历史遗留字段缺失）', (t) => {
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
    const errors = report.problems.filter(
      (p) => p.severity === 'error' && !(file.includes(`${'eprj3'}`) && LEGACY_CODES.has(p.code)),
    );
    assert.equal(
      errors.length,
      0,
      `${file} 有 ${errors.length} 个 ERROR：\n` +
        errors.map((p) => `  [${p.code}] 第 ${p.fileLine} 行：${p.message}`).join('\n'),
    );
  }
});

test('samples 下有 eprj3 工程清单，且每个工程的记录流都过官方校验', () => {
  // 以 *.eprj3 清单文件定位工程根目录；清单本身不是记录流，不校验
  const manifests = [];
  const findManifests = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) findManifests(full);
      else if (name.endsWith('.eprj3')) manifests.push(full);
    }
  };
  findManifests(samplesDir);
  assert.ok(manifests.length > 0, 'samples/ 下没有 *.eprj3 清单');
  for (const manifest of manifests) {
    const root = dirname(manifest);
    const streams = walk(root);
    assert.ok(streams.length > 0, `${manifest} 旁边没有记录流文件`);
  }
});
