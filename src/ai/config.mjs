// 模型配置发现。零配置优先：能借用本机 pi 的配置就不要求用户再填 key。
//
// 查找顺序：
//   1. 环境变量 BOARDWRENCH_AI_BASE_URL / BOARDWRENCH_AI_API_KEY / BOARDWRENCH_AI_MODEL
//   2. ~/.pi/agent/models.json 里的 openai-completions provider（优先 settings.json 的 defaultProvider）
//   3. ~/.pi/agent/auth.json 里的 deepseek
// 找不到就返回 null —— 上层必须能降级成"不用模型也能跑"。
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PI_DIR = join(homedir(), '.pi', 'agent');

function readJson(path) {
  try {
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  } catch {
    return null;
  }
}

/** 把 provider 记录压成 {baseUrl, apiKey, model, source, label} */
function fromEnv() {
  const baseUrl = process.env.BOARDWRENCH_AI_BASE_URL;
  const apiKey = process.env.BOARDWRENCH_AI_API_KEY;
  const model = process.env.BOARDWRENCH_AI_MODEL;
  if (!baseUrl || !apiKey || !model) return null;
  return { baseUrl, apiKey, model, source: 'env', label: `env/${model}` };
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
    // 是默认 provider 时优先直接用它，去掉 "<provider>/" 前缀即可。
    let model = null;
    const dm = settings.defaultModel ? String(settings.defaultModel) : '';
    if (dm && name === settings.defaultProvider) model = dm.startsWith(`${name}/`) ? dm.slice(name.length + 1) : dm;
    if (!model && dm && dm.startsWith(`${name}/`)) model = dm.slice(name.length + 1);
    if (!model) model = p.model || p.defaultModel || null;
    if (!model) continue;
    return { baseUrl: p.baseUrl.replace(/\/$/, ''), apiKey: p.apiKey, model, source: `pi:${name}`, label: `${name}/${model}` };
  }
  return null;
}

function fromPiAuth() {
  const auth = readJson(join(PI_DIR, 'auth.json'));
  const deepseek = auth && auth.deepseek;
  if (!deepseek || !deepseek.key) return null;
  return {
    baseUrl: process.env.BOARDWRENCH_AI_BASE_URL || 'https://api.deepseek.com/v1',
    apiKey: deepseek.key,
    model: process.env.BOARDWRENCH_AI_MODEL || 'deepseek-chat',
    source: 'pi-auth:deepseek',
    label: `deepseek/${process.env.BOARDWRENCH_AI_MODEL || 'deepseek-chat'}`,
  };
}

/**
 * @returns {{baseUrl:string, apiKey:string, model:string, source:string, label:string}|null}
 */
export function resolveProvider() {
  return fromEnv() ?? fromPi() ?? fromPiAuth() ?? null;
}

export const PROMPT_VERSION = 'bw-ai-1';
