/**
 * 本地假模型服务：用于端到端验证 AI 链路，**不花钱、不外网**。
 *
 * 同时支持两种协议，方便分别验证客户端拼报文是否正确：
 *   POST /chat/completions   → OpenAI 形状 { choices: [{ message: { content } }] }
 *   POST /v1/messages        → Anthropic 形状 { content: [{ type: 'text', text }] }
 *
 * 会根据请求内容返回不同的固定 JSON（体检 / 洞察 / 编码 / 生成），
 * 并把最后一次收到的请求体存起来，供测试断言「我们到底发了什么」。
 */
const http = require('http');

const PORT = Number(process.env.MOCK_PORT || 18080);

let lastRequest = null;

/** 按提示词判断调用方想干什么，返回对应的假回复 */
function fakeReply(systemPrompt = '', userMessage = '') {
  const text = `${systemPrompt}\n${userMessage}`;

  // 连通性测试
  if (userMessage.includes('请只回复两个字')) {
    return '可用';
  }
  // 问卷体检
  if (text.includes('问卷设计评审专家')) {
    // 刻意返回一个带 ```json 包裹 + 寒暄的回复，验证解析容错
    const payload = {
      issues: [
        {
          field: 'data1',
          level: 'high',
          type: 'leading',
          title: '诱导性表述',
          detail: '「您是否赞同这个明显正确的做法」带有倾向性',
          suggestion: '改为「您对这项做法的看法是」',
        },
        {
          field: 'data2',
          level: 'low',
          type: 'typo',
          title: '错别字',
          detail: '「调察」应为「调查」',
          suggestion: '改为「调查」',
        },
        {
          // 故意编一个不存在的 field，验证服务端会丢弃
          field: 'data_not_exist',
          level: 'medium',
          type: 'other',
          title: '不存在的题',
          detail: '这条应该被过滤掉',
          suggestion: '',
        },
      ],
      summary: '整体结构清晰，有 1 处诱导性表述需要修正。',
    };
    return '好的，以下是体检结果：\n```json\n' + JSON.stringify(payload) + '\n```';
  }
  // 数据洞察
  if (text.includes('数据分析顾问')) {
    const payload = {
      headline: '高二学生的阅读时长明显高于高一学生。',
      findings: [
        {
          title: '年级与阅读时长存在关联',
          detail: '高二学生中每周阅读 3 小时以上的比例为 66.7%，高一为 0%。',
          evidence: '交叉表：高二(3小时以上)=2/3，高一(3小时以上)=0/3',
        },
      ],
      caveats: ['样本量仅 6 份，卡方检验期望频数普遍小于 5，结论不可外推。'],
      suggestions: ['扩大样本到 30 份以上，并按年级分层抽样'],
    };
    return JSON.stringify(payload);
  }
  // 开放题编码
  if (text.includes('质性研究编码员')) {
    return JSON.stringify({
      themes: [
        { id: 't1', name: '课程安排', definition: '关于课时、进度、排课的意见' },
        { id: 't2', name: '其他', definition: '无法归入以上主题' },
      ],
      assignments: [
        { index: 0, themeId: 't1' },
        { index: 1, themeId: 't2' },
      ],
    });
  }
  // 生成皮肤 CSS
  if (text.includes('前端视觉设计师')) {
    // 故意带上 @import 与外链 url，验证服务端会过滤掉
    return [
      '```css',
      "@import url('https://fonts.example/evil.css');",
      '.question-wrapper {',
      '  border-radius: 24px;',
      '  border: 3px solid rgb(255, 85, 153);',
      '  background: url(https://evil.example/track.png);',
      '  color: var(--primary-color);',
      '}',
      '.choice-item { border-radius: var(--sk-r); }',
      '```',
    ].join('\n');
  }
  // 生成问卷
  if (text.includes('问卷设计专家')) {
    return JSON.stringify({
      title: '食堂满意度调查',
      remark: '了解同学对食堂的真实感受',
      questions: [
        {
          type: 'radio',
          title: '你一周在食堂吃几次饭？',
          isRequired: true,
          options: [
            { text: '1-3 次' },
            { text: '4-7 次' },
            { text: '8 次以上' },
          ],
        },
        {
          type: 'radio-star',
          title: '请给食堂整体满意度打分',
          isRequired: true,
          scaleMax: 5,
        },
        {
          type: 'textarea',
          title: '还有什么想对食堂说的？',
          isRequired: false,
        },
      ],
    });
  }
  return JSON.stringify({ ok: true });
}

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
  });
  req.on('end', () => {
    // 调试端点：拿最后一次请求体，供测试断言
    if (req.url === '/__last' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(lastRequest || null));
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(404);
      res.end('not found');
      return;
    }

    let parsed = {};
    try {
      parsed = JSON.parse(body || '{}');
    } catch {
      /* ignore */
    }
    lastRequest = {
      url: req.url,
      headers: {
        // 只保留需要断言的头，避免把 key 打到日志里
        authorization: req.headers.authorization ? 'Bearer <redacted>' : undefined,
        'x-api-key': req.headers['x-api-key'] ? '<redacted>' : undefined,
        'anthropic-version': req.headers['anthropic-version'],
      },
      body: parsed,
    };

    const isAnthropic = req.url.includes('/v1/messages');
    let systemPrompt = '';
    let userMessage = '';

    if (isAnthropic) {
      systemPrompt = parsed.system || '';
      userMessage = Array.isArray(parsed.messages)
        ? parsed.messages.map((m) => m.content || '').join('\n')
        : '';
    } else {
      const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
      systemPrompt = messages
        .filter((m) => m.role === 'system')
        .map((m) => m.content)
        .join('\n');
      userMessage = messages
        .filter((m) => m.role === 'user')
        .map((m) => m.content)
        .join('\n');
    }

    const reply = fakeReply(systemPrompt, userMessage);

    if (isAnthropic) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'msg_mock',
          type: 'message',
          role: 'assistant',
          model: parsed.model,
          content: [{ type: 'text', text: reply }],
          usage: { input_tokens: 100, output_tokens: 50 },
        }),
      );
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        id: 'chatcmpl-mock',
        object: 'chat.completion',
        model: parsed.model,
        choices: [{ index: 0, message: { role: 'assistant', content: reply } }],
        usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
      }),
    );
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`MOCK_LLM_READY http://127.0.0.1:${PORT}`);
});
