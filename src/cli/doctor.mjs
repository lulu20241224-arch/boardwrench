// doctor：一条命令回答「我这台机器能跑到哪一步」。
// 评委/用户装上后第一件事通常是怀疑环境，而不是怀疑工程。
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

import { checks } from '../checks/index.mjs';
import { checkCatalog } from '../checks/catalog.mjs';
import { resolveProvider } from '../ai/config.mjs';
import { listProviders } from '../ai/providers.mjs';
import { defaultHome, loadSettings, settingsView } from '../ai/settings.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

async function sqliteStatus() {
  try {
    const mod = await import('node:sqlite');
    if (!mod?.DatabaseSync) return { ok: false, detail: 'node:sqlite 没有 DatabaseSync' };
    return { ok: true, detail: '可用（.eprj2 单文件工程可直读）' };
  } catch {
    return { ok: false, detail: '不可用（需要 Node ≥22.6；.eprj2 将无法读取）' };
  }
}

/**
 * @returns {Promise<{lines:string[], warnings:string[]}>}
 */
export async function runDoctor(version = '0.0.0') {
  const lines = [];
  const warnings = [];
  const major = Number(process.versions.node.split('.')[0]);
  const minor = Number(process.versions.node.split('.')[1]);

  lines.push(`板手 BoardWrench v${version} · 环境自检`);
  lines.push('');
  lines.push(`Node        ${process.versions.node}（${process.platform}/${process.arch}）`);
  if (major < 22 || (major === 22 && minor < 6)) {
    warnings.push(`Node ${process.versions.node} 低于 22.6：.eprj2 读取与 npm test 的 glob 会不可用`);
  }

  const sqlite = await sqliteStatus();
  lines.push(`node:sqlite ${sqlite.ok ? '✔' : '✘'} ${sqlite.detail}`);
  if (!sqlite.ok) warnings.push('缺少 node:sqlite：仍可分析 .eprj3 / 网表，但 .eprj2 不行');

  const home = defaultHome();
  const provider = resolveProvider({ home });
  const settings = settingsView(loadSettings(home));
  lines.push(
    `模型        ${
      provider
        ? `✔ ${provider.label}（来自 ${provider.source}）`
        : settings.provider
          ? `— 已选 ${settings.providerLabel} / ${settings.model}，但没有 API Key`
          : '— 未配置（检查照常，追问/仲裁不可用）'
    }`,
  );
  if (!provider) {
    warnings.push(
      settings.provider
        ? `已选 ${settings.providerLabel}，请在本机界面「环境 → 模型」填入 API Key，或设置 ${listProviders().find((p) => p.id === settings.provider)?.keyEnv}`
        : '未配置模型：自由问答与误报仲裁不可用，其余检查不受影响',
    );
  }
  lines.push(`可用服务    ${listProviders().map((p) => `${p.label}(${p.models.map((m) => m.id).join('/')})`).join(' · ')}`);

  const catalog = checkCatalog();
  const implemented = new Set(checks.map((c) => c.meta.id));
  const done = catalog.filter((c) => implemented.has(c.id));
  const missing = catalog.filter((c) => !implemented.has(c.id));
  lines.push(`检查        ${done.length}/${catalog.length} 条已实现（${done.map((c) => c.id).join(' ')}）`);
  if (missing.length) lines.push(`未实现      ${missing.map((c) => `${c.id}(todo)`).join(' ')}`);

  const sample = join(ROOT, 'samples', 'real-01', 'netlist', 'page_programmer-v1.net');
  lines.push(`样例工程    ${existsSync(sample) ? '✔ samples/real-01 可用' : '— 未找到 samples/real-01（发布包可能没带样例）'}`);
  lines.push('');
  lines.push('下一步');
  lines.push('  1) node bin/boardwrench.mjs analyze --project <工程目录>   # Agent（需要模型）');
  lines.push('     例：analyze --provider qwen --model qwen-plus --project <工程目录>');
  lines.push('  2) node bin/boardwrench.mjs check   --project <工程目录>   # 只要确定性基线');
  lines.push('  3) npm run boardwrench                                      # 本地界面（127.0.0.1）');
  lines.push('  4) npm test                                                 # 171 项，不联网');
  if (warnings.length) {
    lines.push('');
    lines.push('注意');
    for (const w of warnings) lines.push(`  · ${w}`);
  }
  return { lines, warnings };
}
