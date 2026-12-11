// 模型服务注册表。先收两个：DeepSeek、通义千问（DashScope 兼容模式）。
// 只放稳定的公开模型 ID；新增服务在这里加一项即可。
export const PROVIDERS = {
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    keyEnv: 'DEEPSEEK_API_KEY',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    note: 'OpenAI 兼容接口；chat/reasoner 两个模型',
    models: [
      { id: 'deepseek-chat', label: 'DeepSeek Chat（通用）' },
      { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner（推理）' },
    ],
  },
  qwen: {
    id: 'qwen',
    label: '通义千问 Qwen',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    keyEnv: 'DASHSCOPE_API_KEY',
    keyUrl: 'https://bailian.console.aliyun.com/?tab=model#/api-key',
    note: '阿里云百炼 DashScope 的 OpenAI 兼容模式',
    models: [
      { id: 'qwen-plus', label: 'Qwen Plus（均衡）' },
      { id: 'qwen-max', label: 'Qwen Max（最强）' },
      { id: 'qwen-turbo', label: 'Qwen Turbo（快）' },
      { id: 'qwen-long', label: 'Qwen Long（长文）' },
    ],
  },
  siliconflow: {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    // 国内站；海外站是 https://api.siliconflow.com/v1，可在 Base URL 里改
    baseUrl: 'https://api.siliconflow.cn/v1',
    keyEnv: 'SILICONFLOW_API_KEY',
    keyUrl: 'https://cloud.siliconflow.cn/account/ak',
    note: '聚合多家开源模型（DeepSeek / Qwen / GLM 等），OpenAI 兼容接口',
    models: [
      { id: 'deepseek-ai/DeepSeek-V3', label: 'DeepSeek V3（硅基流动）' },
      { id: 'deepseek-ai/DeepSeek-R1', label: 'DeepSeek R1（硅基流动）' },
      { id: 'Qwen/Qwen2.5-72B-Instruct', label: 'Qwen2.5 72B' },
      { id: 'Qwen/Qwen2.5-Coder-32B-Instruct', label: 'Qwen2.5 Coder 32B' },
      { id: 'Qwen/Qwen2.5-7B-Instruct', label: 'Qwen2.5 7B（免费档常见）' },
    ],
  },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS);

export function providerOf(id) {
  return PROVIDERS[String(id ?? '').toLowerCase()] ?? null;
}

export function modelIds(providerId) {
  return (providerOf(providerId)?.models ?? []).map((m) => m.id);
}

export function defaultModel(providerId) {
  return providerOf(providerId)?.models?.[0]?.id ?? null;
}

/** 给界面用的公开信息（不含 key） */
export function listProviders() {
  return Object.values(PROVIDERS).map((p) => ({
    id: p.id,
    label: p.label,
    baseUrl: p.baseUrl,
    keyEnv: p.keyEnv,
    keyUrl: p.keyUrl,
    note: p.note,
    models: p.models,
  }));
}

export const PROMPT_VERSION = 'bw-ai-2';
