import { parseJsonFromModel } from '../services/aiClient.service';

/**
 * 模型返回 JSON 的解析容错。
 *
 * 这是整个 AI 链路上最容易出问题的一环：
 * 模型很爱在 JSON 外面包 ```json、或者在前面加一句「好的，以下是分析结果」。
 * 解析失败必须明确报错，绝不能把一段散文当 JSON 用。
 */
describe('parseJsonFromModel', () => {
  it('应能解析纯 JSON', () => {
    expect(parseJsonFromModel('{"a":1}')).toEqual({ a: 1 });
  });

  it('应能解析 ```json 代码块', () => {
    const text = '```json\n{"issues":[],"summary":"ok"}\n```';
    expect(parseJsonFromModel(text)).toEqual({ issues: [], summary: 'ok' });
  });

  it('应能解析不带语言标记的代码块', () => {
    expect(parseJsonFromModel('```\n{"x":2}\n```')).toEqual({ x: 2 });
  });

  it('应能容忍 JSON 前后的寒暄文字', () => {
    const text = '好的，以下是分析结果：\n{"headline":"结论"}\n希望有帮助。';
    expect(parseJsonFromModel(text)).toEqual({ headline: '结论' });
  });

  it('应能处理嵌套对象（取第一个 { 到最后一个 }）', () => {
    const text = 'prefix {"a":{"b":[1,2]}} suffix';
    expect(parseJsonFromModel(text)).toEqual({ a: { b: [1, 2] } });
  });

  it('空回复应抛错', () => {
    expect(() => parseJsonFromModel('')).toThrow('模型返回为空');
    expect(() => parseJsonFromModel('   ')).toThrow('模型返回为空');
  });

  it('完全不是 JSON 时应抛错并带上原文开头', () => {
    expect(() => parseJsonFromModel('抱歉，我无法完成这个请求。')).toThrow(
      /没有按 JSON 格式返回/,
    );
  });

  it('JSON 被截断时应抛错，而不是返回半个对象', () => {
    expect(() => parseJsonFromModel('{"a": 1, "b":')).toThrow(/没有按 JSON 格式返回/);
  });
});
