// 模型配置发现。
//
// 查找顺序（前一个命中就用，不再往下猜）：
//   1. 显式参数：--provider / --model / --api-key / --base-url
//   2. 本机设置：<home>/settings.json（界面上选的 DeepSeek / Qwen）
//   3. 通用环境变量：BOARDWRENCH_AI_BASE_URL / _API_KEY / _MODEL
//   4. 服务商环境变量：DEEPSEEK_API_KEY / DASHSCOPE_API_KEY
//   5. ~/.pi/agent/models.json（OpenAI 兼容 provider）
//   6. ~/.pi/agent/auth.json 里的 deepseek
// 找不到就返回 null —— 上层必须能降级成"不用模型也能跑"。
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { PROVIDERS, providerOf, defaultModel } from './providers.mjs';
import { loadSettings } from './settings.mjs';

const PI_DIR = join(homedir(), '.pi', 'agent');

function readJson(path) {
  try {
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  } catch {
    return null;
  }
}

const trimUrl = (u) => String(u ?? '').replace(/\/+$/, '');

function fromEnv() {
  const baseUrl = process.env.BOARDWRENCH_AI_BASE_URL;
  const apiKey = process.env.BOARDWRENCH_AI_API_KEY;
  const model = process.env.BOARDWRENCH_AI_MODEL;
  if (!baseUrl || !apiKey || !model) return null;
  return { baseUrl: trimUrl(baseUrl), apiKey, model, source: 'env', label: `env / ${model}` };
}

/** 服务商自己的环境变量，例如只配 DEEPSEEK_API_KEY */
function fromProviderEnv() {
  for (const def of Object.values(PROVIDERS)) {
    const apiKey = process.env[def.keyEnv];
    if (!apiKey) continue;
    const model = process.env.BOARDWRENCH_AI_MODEL || defaultModel(def.id);
    return {
      baseUrl: trimUrl(process.env.BOARDWRENCH_AI_BASE_URL || def.baseUrl),
      apiKey,
      model,
      source: `env:${def.id}`,
      label: `${def.label} / ${model}`,
      provider: def.id,
    };
  }
  return null;
}

/** 界面上保存的选择（即使没 key 也返回 null，但不再回退到 pi，尊重用户选择） */
function fromSettings(settings) {
  if (!settings?.provider) return null;
  const def = providerOf(settings.provider);
  if (!def) return null;
  const apiKey = settings.apiKey || process.env[def.keyEnv] || '';
  if (!apiKey) return null;
  const model = settings.model || defaultModel(def.id);
  return {
    baseUrl: trimUrl(settings.baseUrl || def.baseUrl),
    apiKey,
    model,
    source: `settings:${def.id}`,
    label: `${def.label} / ${model}`,
    provider: def.id,
  };
}

/** CLI 显式指定的服务/模型/key */
function fromOptions(opts, settings) {
  if (!opts.provider && !opts.model && !opts.apiKey && !opts.baseUrl) return null;
  const id = String(opts.provider || settings?.provider || '').toLowerCase();
  const def = providerOf(id);
  if (!def) return null;
  const sameAsSettings = settings?.provider === id;
  const apiKey = opts.apiKey ?? (sameAsSettings ? settings.apiKey : null) ?? process.env[def.keyEnv] ?? '';
  if (!apiKey) return null;
  const baseUrl = opts.baseUrl ?? (sameAsSettings ? settings.baseUrl : null) ?? def.baseUrl;
  const model = opts.model ?? (sameAsSettings ? settings.model : null) ?? defaultModel(id);
  return {
    baseUrl: trimUrl(baseUrl),
    apiKey,
    model,
    source: `option:${id}`,
    label: `${def.label} / ${model}`,
    provider: id,
  };
}

function fromPi() {
  const models = readJson(join(PI_DIR, 'models.json'));
  if (!models || !models.providers) return null;
  const settings = readJson(join(PI_DIR, 'settings.json')) ?? {};
  const providers = models.providers;

  const preferred = settings.defaultProvider && providers[settings.defaultProvider] ? settings.defaultProvider : null;
  const names = preferred ? [preferred, ...Object.keys(providers)] : Object.keys(providers);

  for (const name of names) {
    const p = providers[name];
    if (!p || !p.baseUrl || !p.apiKey) continue;
    if (p.api && p.api !== 'openai-completions') continue;
    // 模型名：defaultModel 可能是 "magpie/xxx" 形式，也可能是代理内部名（如 workbuddy/xxx）。
    let model = null;
    const dm = settings.defaultModel ? String(settings.defaultModel) : '';
    if (dm && name === settings.defaultProvider) model = dm.startsWith(`${name}/`) ? dm.slice(name.length + 1) : dm;
    if (!model && dm && dm.startsWith(`${name}/`)) model = dm.slice(name.length + 1);
    if (!model) model = p.model || p.defaultModel || null;
    if (!model) continue;
    return { baseUrl: trimUrl(p.baseUrl), apiKey: p.apiKey, model, source: `pi:${name}`, label: `${name} / ${model}` };
  }
  return null;
}

function fromPiAuth() {
  const auth = readJson(join(PI_DIR, 'auth.json'));
  const deepseek = auth && auth.deepseek;
  if (!deepseek || !deepseek.key) return null;
  return {
    baseUrl: trimUrl(process.env.BOARDWRENCH_AI_BASE_URL || 'https://api.deepseek.com/v1'),
    apiKey: deepseek.key,
    model: process.env.BOARDWRENCH_AI_MODEL || 'deepseek-chat',
    source: 'pi-auth:deepseek',
    label: `DeepSeek / ${process.env.BOARDWRENCH_AI_MODEL || 'deepseek-chat'}`,
    provider: 'deepseek',
  };
}

/**
 * @param {{provider?:string, model?:string, apiKey?:string, baseUrl?:string, home?:string, settings?:object}} [opts]
 * @returns {{baseUrl:string, apiKey:string, model:string, source:string, label:string, provider?:string}|null}
 */
export function resolveProvider(opts = {}) {
  const settings = opts.settings ?? loadSettings(opts.home);
  const explicit = fromOptions(opts, settings);
  if (explicit) return explicit;
  // 用户在界面上明确选了服务：即使暂时没 key，也不要偷偷改用 pi 的模型
  if (settings.provider) return fromSettings(settings);
  return fromEnv() ?? fromProviderEnv() ?? fromPi() ?? fromPiAuth() ?? null;
}

export { loadSettings, PROVIDERS, providerOf, defaultModel };
export { PROMPT_VERSION } from './providers.mjs';
