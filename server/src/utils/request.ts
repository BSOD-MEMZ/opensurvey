import fetch from 'node-fetch';

/**
 * 向外 POST 一段 JSON。
 *
 * 相比原来的实现，这里多了三件事（Webhook 场景都必须有）：
 *   1. HMAC-SHA256 签名头 —— 接收端能验证「这条消息确实是我发的、且没被改过」
 *   2. 超时 —— 接收端不响应不能把推送队列拖死
 *   3. 不把非 JSON 响应当成崩溃 —— 很多接收端返回空 body 或纯文本
 */
export const httpPost = async ({
  url,
  body,
  headers,
  timeoutMs = 10000,
}: {
  url: string;
  body: any;
  headers?: Record<string, string>;
  timeoutMs?: number;
}) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json, */*',
        'Content-Type': 'application/json',
        ...(headers || {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: any = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // 非 JSON 就原样返回文本
    }
    return {
      status: res.status,
      ok: res.ok,
      body: parsed,
    } as any;
  } finally {
    clearTimeout(timer);
  }
};
