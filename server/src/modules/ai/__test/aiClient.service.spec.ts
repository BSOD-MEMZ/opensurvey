import fetch from 'node-fetch';

import { Logger } from 'src/logger';
import { AI_PROTOCOL } from 'src/enums/ai';
import {
  AIClientService,
  type AICallOptions,
} from '../services/aiClient.service';

jest.mock('node-fetch', () => jest.fn());

const mockedFetch = fetch as jest.MockedFunction<typeof fetch>;

const logger = {
  info: jest.fn(),
  error: jest.fn(),
} as unknown as Logger;

const service = new AIClientService(logger);

const baseOptions: AICallOptions = {
  protocol: AI_PROTOCOL.OPENAI,
  baseUrl: 'https://relay.example/v1',
  apiKey: 'test-key',
  model: 'test-model',
  user: '请回复可用',
  timeoutMs: 20,
  retryDelayMs: 0,
};

const successBody = {
  model: 'test-model',
  choices: [{ message: { content: '可用' } }],
  usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 },
};

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as unknown as Awaited<ReturnType<typeof fetch>>;
}

describe('AIClientService', () => {
  beforeEach(() => {
    mockedFetch.mockReset();
    jest.clearAllMocks();
  });

  it('超时后自动重试，并返回第二次的结果', async () => {
    const abortError = new Error('The user aborted a request.');
    abortError.name = 'AbortError';
    mockedFetch
      .mockRejectedValueOnce(abortError)
      .mockResolvedValueOnce(jsonResponse(200, successBody));

    const result = await service.call(baseOptions);

    expect(result.text).toBe('可用');
    expect(mockedFetch).toHaveBeenCalledTimes(2);
  });

  it('限流（429）后自动重试', async () => {
    mockedFetch
      .mockResolvedValueOnce(
        jsonResponse(429, { error: { message: 'rate limited' } }),
      )
      .mockResolvedValueOnce(jsonResponse(200, successBody));

    const result = await service.call(baseOptions);

    expect(result.text).toBe('可用');
    expect(mockedFetch).toHaveBeenCalledTimes(2);
  });

  it('鉴权失败（401）不重试', async () => {
    mockedFetch.mockResolvedValueOnce(
      jsonResponse(401, { error: { message: 'invalid key' } }),
    );

    await expect(service.call(baseOptions)).rejects.toThrow('HTTP 401');
    expect(mockedFetch).toHaveBeenCalledTimes(1);
  });

  it('重试用尽后抛出错误', async () => {
    mockedFetch.mockResolvedValue(
      jsonResponse(503, { error: { message: 'upstream down' } }),
    );

    await expect(service.call(baseOptions)).rejects.toThrow('HTTP 503');
    expect(mockedFetch).toHaveBeenCalledTimes(2);
  });
});
