// 本机模型设置：<home>/settings.json。
// 只存 provider/model/baseUrl/apiKey；apiKey 是明文，文件权限尽量收紧，目录已在 .gitignore。
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { PROVIDERS, providerOf, defaultModel } from './providers.mjs';

export function defaultHome() {
  return process.env.BOARDWRENCH_HOME || join(process.cwd(), '.boardwrench');
}

export function settingsFile(home = defaultHome()) {
  return join(home, 'settings.json');
}

/** 读设置；坏文件/缺字段都返回空对象，不抛错 */
export function loadSettings(home = defaultHome()) {
  const file = settingsFile(home);
  if (!existsSync(file)) return {};
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object') return {};
    const provider = data.provider && PROVIDERS[data.provider] ? data.provider : null;
    return {
      provider,
      model: typeof data.model === 'string' && data.model.trim() ? data.model.trim() : provider ? defaultModel(provider) : null,
      baseUrl: typeof data.baseUrl === 'string' && data.baseUrl.trim() ? data.baseUrl.trim() : null,
      apiKey: typeof data.apiKey === 'string' && data.apiKey.trim() ? data.apiKey.trim() : null,
      updatedAt: data.updatedAt ?? null,
    };
  } catch {
    return {};
  }
}

/**
 * 保存/合并设置。patch 里的 undefined 表示不改；clearKey 删除 key。
 * @param {string} home
 * @param {{provider?:string, model?:string, baseUrl?:string, apiKey?:string, clearKey?:boolean}} patch
 */
export function saveSettings(home = defaultHome(), patch = {}) {
  const prev = loadSettings(home);
  const provider = patch.provider ? String(patch.provider).toLowerCase() : prev.provider;
  if (!providerOf(provider)) throw new Error(`不支持的模型服务：${patch.provider}`);
  const sameProvider = prev.provider === provider;
  const next = {
    provider,
    // 换服务商时不要沿用上一个服务商的模型 / 自定义 base / key，否则会拿 DeepSeek key 调 Qwen
    model: patch.model
      ? String(patch.model).trim()
      : sameProvider && prev.model
        ? prev.model
        : defaultModel(provider),
    baseUrl: patch.baseUrl !== undefined ? String(patch.baseUrl).trim() || null : sameProvider ? prev.baseUrl : null,
    apiKey: patch.clearKey
      ? null
      : patch.apiKey
        ? String(patch.apiKey).trim()
        : sameProvider
          ? prev.apiKey
          : null,
    updatedAt: new Date().toISOString(),
  };
  if (!next.model) next.model = defaultModel(provider);
  mkdirSync(home, { recursive: true });
  const file = settingsFile(home);
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  try {
    chmodSync(file, 0o600);
  } catch {
    // Windows 上 chmod 基本无效，忽略
  }
  return next;
}

export function maskKey(key) {
  const s = String(key ?? '');
  if (!s) return '';
  if (s.length <= 8) return '••••';
  return `${s.slice(0, 3)}…${s.slice(-4)}`;
}

/** 给界面/接口看的安全视图（不含 apiKey 原文） */
export function settingsView(settings) {
  const provider = settings?.provider ?? null;
  const def = provider ? providerOf(provider) : null;
  return {
    provider,
    providerLabel: def?.label ?? null,
    model: settings?.model ?? null,
    baseUrl: settings?.baseUrl ?? def?.baseUrl ?? null,
    hasKey: Boolean(settings?.apiKey),
    keyHint: maskKey(settings?.apiKey),
    updatedAt: settings?.updatedAt ?? null,
  };
}
