// OpenAI 兼容的 chat/completions 调用。只用全局 fetch，不引依赖。
// 支持一次性返回与流式（SSE）两种；流式失败时退回一次性。

const DEFAULT_TIMEOUT = 60_000;

/**
 * @param {object} opts
 * @param {{baseUrl:string, apiKey:string, model:string}} opts.provider
 * @param {Array<{role:string, content:string}>} opts.messages
 * @param {boolean} [opts.json] 要求模型返回 JSON（response_format）
 * @param {number} [opts.timeoutMs]
 * @param {typeof fetch} [opts.fetchImpl] 测试注入
 */
export async function chat({ provider, messages, json = false, timeoutMs = DEFAULT_TIMEOUT, fetchImpl = fetch, temperature = 0.2 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const call = async (withJson) => {
    const body = { model: provider.model, messages, temperature };
    if (withJson) body.response_format = { type: 'json_object' };
    const res = await fetchImpl(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${provider.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const err = new Error(`模型接口返回 ${res.status}：${text.slice(0, 200)}`);
      err.status = res.status;
      err.body = text;
      throw err;
    }
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content ?? '';
    return { text, usage: data?.usage ?? null, model: data?.model ?? provider.model };
  };
  try {
    try {
      return await call(json);
    } catch (e) {
      // 有些 OpenAI 兼容代理不支持 response_format。降级重试一次，
      // 提示词里已经要求只输出 JSON，判据由 parseAction 兜住。
      if (json && (e.status === 400 || e.status === 422) && /response_format|json_object/i.test(String(e.body ?? e.message))) {
        return await call(false);
      }
      throw e;
    }
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 流式调用。onDelta 收到文本增量；返回完整文本。
 * 服务端不返回 SSE 时会把整段一次性交给 onDelta。
 * @param {object} opts
 * @param {(delta:string)=>void} opts.onDelta
 */
export async function chatStream({ provider, messages, onDelta, timeoutMs = DEFAULT_TIMEOUT, fetchImpl = fetch, temperature = 0.3 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let full = '';
  try {
    const res = await fetchImpl(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${provider.apiKey}`,
      },
      body: JSON.stringify({ model: provider.model, messages, temperature, stream: true }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`模型接口返回 ${res.status}：${text.slice(0, 200)}`);
    }

    const ctype = res.headers.get('content-type') ?? '';
    if (!ctype.includes('event-stream') || !res.body) {
      // 不是流式响应：当成一次性结果
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content ?? '';
      if (text) onDelta(text);
      return text;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n\n')) >= 0) {
        const chunk = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        for (const line of chunk.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const obj = JSON.parse(payload);
            const delta = obj?.choices?.[0]?.delta?.content;
            if (delta) {
              full += delta;
              onDelta(delta);
            }
          } catch {
            // 忽略无法解析的片段
          }
        }
      }
    }
    return full;
  } finally {
    clearTimeout(timer);
  }
}
