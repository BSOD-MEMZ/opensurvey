import { Injectable } from '@nestjs/common';
import fetch from 'node-fetch';

import { AI_PROTOCOL } from 'src/enums/ai';
import { Logger } from 'src/logger';

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_RETRIES = 1;
const DEFAULT_RETRY_DELAY_MS = 1_000;

export interface AICallOptions {
  protocol: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  system?: string;
  user: string;
  maxTokens?: number;
  /** 单次请求超时，默认 120 秒。中转站首 token 可能很慢，不能按普通接口估 */
  timeoutMs?: number;
  /** 自动重试次数，默认 1 次；只重试超时、网络错误、408/429/5xx，其他 4xx 不重试 */
  retries?: number;
  /** 重试退避基数（毫秒），默认 1000 */
  retryDelayMs?: number;
}

export interface AICallResult {
  text: string;
  /** 实际使用的模型（服务端可能回传不同名字） */
  model?: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  /** 原始响应，出错排查用 */
  raw?: any;
}

/**
 * 把 baseUrl 规范化：
 *  - 去掉末尾斜杠
 *  - 用户如果已经把完整路径贴进来了（…/chat/completions 或 …/v1/messages），也能识别
 */
function normalizeBaseUrl(baseUrl: string): string {
  return String(baseUrl || '')
    .trim()
    .replace(/\/+$/, '');
}

/** 判断用户填的 baseUrl 是否已经包含了接口路径 */
function hasPath(baseUrl: string, path: string): boolean {
  return baseUrl.toLowerCase().endsWith(path.toLowerCase());
}

/**
 * 单次模型请求失败。只有超时/网络错误/限流/服务端故障才允许重试。
 */
class AIRequestError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'AIRequestError';
  }
}

/**
 * 多协议 AI 客户端。
 *
 * 负责按协议拼报文、把响应统一成 { text }，并对瞬态失败做有限重试。
 * 重试只发生在服务端，浏览器不需要重复发起生成请求。
 */
@Injectable()
export class AIClientService {
  constructor(private readonly logger: Logger) {}

  /** 从各种可能的响应形状里把正文抠出来 */
  private extractText(protocol: string, json: any): string {
    if (!json) {
      return '';
    }
    if (protocol === AI_PROTOCOL.ANTHROPIC) {
      // { content: [{ type: 'text', text: '...' }, ...] }
      if (Array.isArray(json.content)) {
        return json.content
          .filter((part: any) => part?.type === 'text')
          .map((part: any) => part.text || '')
          .join('');
      }
      return '';
    }
    // OpenAI: { choices: [{ message: { content } }] }
    const choice = json.choices?.[0];
    if (!choice) {
      return '';
    }
    // 多模态/新版可能返回数组
    const content = choice.message?.content ?? choice.text ?? '';
    if (Array.isArray(content)) {
      return content
        .map((part: any) => (typeof part === 'string' ? part : part?.text || ''))
        .join('');
    }
    return String(content || '');
  }

  private extractUsage(protocol: string, json: any) {
    const usage = json?.usage;
    if (!usage) {
      return undefined;
    }
    if (protocol === AI_PROTOCOL.ANTHROPIC) {
      return {
        promptTokens: usage.input_tokens,
        completionTokens: usage.output_tokens,
        totalTokens: (usage.input_tokens || 0) + (usage.output_tokens || 0),
      };
    }
    return {
      promptTokens: usage.prompt_tokens,
      completionTokens: usage.completion_tokens,
      totalTokens: usage.total_tokens,
    };
  }

  /** 把服务商的报错整理成人能看懂的一句话 */
  private describeHttpError(status: number, body: any): string {
    const detail =
      body?.error?.message ||
      body?.message ||
      body?.error ||
      (typeof body === 'string' ? body : '');
    const hint =
      status === 401
        ? 'API Key 无效或已过期，请检查是否复制完整'
        : status === 403
          ? '该 Key 没有访问此模型的权限'
          : status === 404
            ? '接口地址或模型名不存在，请检查 Base URL 与模型名'
            : status === 429
              ? '触发限流或余额不足，请稍后再试或检查账户余额'
              : status >= 500
                ? '服务商侧故障，请稍后重试'
                : '';
    const parts = [`HTTP ${status}`];
    if (hint) {
      parts.push(hint);
    }
    if (detail) {
      parts.push(String(detail).slice(0, 300));
    }
    return parts.join('：');
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** 发一次模型请求，失败时抛出带 retryable 标记的错误 */
  private async requestOnce({
    url,
    headers,
    body,
    protocol,
    model,
    timeoutMs,
  }: {
    url: string;
    headers: Record<string, string>;
    body: Record<string, any>;
    protocol: string;
    model: string;
    timeoutMs: number;
  }): Promise<AICallResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = text;
      }

      if (!res.ok) {
        const message = this.describeHttpError(res.status, json);
        // 把 key 从日志里抹掉再记 —— 报错体里偶尔会回显请求内容
        this.logger.error(
          `AI 调用失败 url=${url} model=${model} ${message}`,
        );
        const retryable =
          res.status === 408 || res.status === 429 || res.status >= 500;
        throw new AIRequestError(message, retryable);
      }

      const content = this.extractText(protocol, json);
      return {
        text: content,
        model: json?.model || model,
        usage: this.extractUsage(protocol, json),
        raw: json,
      };
    } catch (error) {
      if (error instanceof AIRequestError) {
        throw error;
      }
      if (error?.name === 'AbortError') {
        throw new AIRequestError(
          `调用超时（${Math.round(timeoutMs / 1000)} 秒）。模型生成长问卷分析可能较慢，可改用更快的模型或缩短输入。`,
          true,
        );
      }
      throw new AIRequestError(
        `调用失败：${error?.message || '网络异常'}`,
        true,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async call(options: AICallOptions): Promise<AICallResult> {
    const baseUrl = normalizeBaseUrl(options.baseUrl);
    if (!baseUrl) {
      throw new Error('未配置接口地址（Base URL）');
    }
    if (!options.model) {
      throw new Error('未配置模型名');
    }

    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const retries = Math.max(0, options.retries ?? DEFAULT_RETRIES);
    const retryDelayMs = Math.max(
      0,
      options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS,
    );

    let url: string;
    let headers: Record<string, string>;
    let body: Record<string, any>;

    if (options.protocol === AI_PROTOCOL.ANTHROPIC) {
      // Anthropic: {baseUrl}/v1/messages，system 是顶层字段
      url = hasPath(baseUrl, '/v1/messages')
        ? baseUrl
        : `${baseUrl}/v1/messages`;
      headers = {
        'Content-Type': 'application/json',
        'x-api-key': options.apiKey,
        // 这个头是 Anthropic 强制要求的，漏了会直接 400
        'anthropic-version': '2023-06-01',
      };
      body = {
        model: options.model,
        // Anthropic 的 max_tokens 是必填项
        max_tokens: options.maxTokens ?? 4096,
        ...(options.system ? { system: options.system } : {}),
        messages: [{ role: 'user', content: options.user }],
      };
    } else {
      // OpenAI 兼容：{baseUrl}/chat/completions
      url = hasPath(baseUrl, '/chat/completions')
        ? baseUrl
        : `${baseUrl}/chat/completions`;
      headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${options.apiKey}`,
      };
      body = {
        model: options.model,
        messages: [
          ...(options.system ? [{ role: 'system', content: options.system }] : []),
          { role: 'user', content: options.user },
        ],
      };
      if (options.maxTokens) {
        body.max_tokens = options.maxTokens;
      }
    }

    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.requestOnce({
          url,
          headers,
          body,
          protocol: options.protocol,
          model: options.model,
          timeoutMs,
        });
      } catch (error) {
        if (
          !(error instanceof AIRequestError) ||
          !error.retryable ||
          attempt > retries
        ) {
          throw error;
        }
        const delayMs = retryDelayMs * attempt;
        this.logger.info(
          `AI 调用失败（第 ${attempt}/${retries + 1} 次），${delayMs}ms 后重试：${error.message}`,
        );
        await this.sleep(delayMs);
      }
    }
  }
}

/**
 * 从模型回复里抽 JSON。
 *
 * 现实情况：模型很爱在 JSON 外面包 ```json 或者加一句「好的，以下是分析结果」。
 * 所以这里做三级降级：直接 parse → 去代码块 → 找第一个 { 到最后一个 }。
 * 都失败就抛错，让业务层给出「模型没按格式返回」的明确提示，
 * 而不是把一段散文当 JSON 用。
 */
export function parseJsonFromModel<T = any>(text: string): T {
  const raw = String(text || '').trim();
  if (!raw) {
    throw new Error('模型返回为空');
  }

  const tryParse = (candidate: string): T | null => {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      return null;
    }
  };

  // 1. 直接就是 JSON
  const direct = tryParse(raw);
  if (direct !== null) {
    return direct;
  }

  // 2. ```json ... ``` 代码块
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    const fromFence = tryParse(fence[1].trim());
    if (fromFence !== null) {
      return fromFence;
    }
  }

  // 3. 第一个 { 到最后一个 }（或被截断时的最后一个 }）
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    const sliced = tryParse(raw.slice(start, end + 1));
    if (sliced !== null) {
      return sliced;
    }
  }

  throw new Error(
    `模型没有按 JSON 格式返回，无法解析。原始回复开头：${raw.slice(0, 200)}`,
  );
}
