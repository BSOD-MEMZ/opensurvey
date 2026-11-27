/**
 * AI 业务链路端到端测试（用本地假模型，不花钱、不联网）。
 *
 * 覆盖：
 *   1. OpenAI 协议：请求体形状是否正确（messages / system 作为一条消息）
 *   2. Anthropic 协议：system 必须是顶层字段、max_tokens 必填、x-api-key 头
 *   3. 问卷体检：模型返回带 ```json 包裹时能否解析；编造的 field 是否被丢弃
 *   4. 数据洞察：能否拿到聚合统计并生成结构
 *   5. 开放题编码：未授权时应拒绝；授权后能跑通
 *   6. 生成问卷：非法题型是否被降级
 *   7. 审计日志：AI 调用是否留痕
 *
 * 前置：
 *   node scripts/mock-llm.cjs   （另开一个终端）
 *   服务端 + MongoDB 已启动
 */
const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000';
const MOCK_URL = process.env.MOCK_URL || 'http://127.0.0.1:18080';

const results = [];
let n = 0;
const log = (s) => process.stdout.write(s + '\n');
const green = (s) => `\x1b[32m${s}\x1b[0m`;
const red = (s) => `\x1b[31m${s}\x1b[0m`;

function ok(name, detail = '') {
  n++;
  results.push({ n, name, ok: true, detail });
  log(`${green(`[${n}] ✔ ${name}`)}${detail ? '  ' + detail : ''}`);
}
function bad(name, detail = '') {
  n++;
  results.push({ n, name, ok: false, detail });
  log(`${red(`[${n}] ✘ ${name}`)}  ${detail}`);
}

async function api(method, path, { body, token } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE_URL + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* 非 JSON */
  }
  return { status: res.status, json, text };
}

/** 拿假模型最后收到的请求，用于断言我们发出去的报文 */
async function lastMockRequest() {
  const res = await fetch(`${MOCK_URL}/__last`);
  return res.json();
}

const pick = (obj, keys) => {
  const seen = new Set();
  const queue = [obj];
  while (queue.length) {
    const cur = queue.shift();
    if (!cur || typeof cur !== 'object' || seen.has(cur)) continue;
    seen.add(cur);
    for (const [k, v] of Object.entries(cur)) {
      if (keys.includes(k) && v !== null && v !== undefined && typeof v !== 'object') {
        return v;
      }
      if (v && typeof v === 'object') queue.push(v);
    }
  }
  return undefined;
};

function buildQuestions() {
  const base = { isRequired: true };
  return [
    {
      ...base,
      field: 'data1',
      type: 'radio',
      title: '您是否赞同这个明显正确的做法？',
      options: [
        { text: '赞同', hash: 'a1', others: false },
        { text: '不赞同', hash: 'a2', others: false },
      ],
    },
    {
      ...base,
      field: 'data2',
      type: 'radio',
      title: '你每周调察几次？',
      options: [
        { text: '不到 1 次', hash: 'b1', others: false },
        { text: '1-3 次', hash: 'b2', others: false },
      ],
    },
    {
      ...base,
      isRequired: false,
      field: 'data3',
      type: 'textarea',
      title: '还有什么想说的？',
      options: [],
    },
  ];
}

async function main() {
  const suffix = Math.random().toString(36).slice(2, 7);
  const username = `ai_e2e_${suffix}`;
  const password = 'smoke123456';

  const reg = await api('POST', '/api/auth/register', {
    body: { username, password },
  });
  let token = reg.json?.data?.token;
  if (!token) {
    const login = await api('POST', '/api/auth/login', {
      body: { username, password },
    });
    token = login.json?.data?.token;
  }
  token ? ok('注册用户', username) : bad('注册用户', '拿不到 token');
  if (!token) return finish();

  /* ---------- 配置成指向本地假模型（OpenAI 协议） ---------- */
  {
    const r = await api('POST', '/api/ai/config/provider', {
      token,
      body: {
        provider: 'custom',
        protocol: 'openai',
        baseUrl: MOCK_URL,
        model: 'mock-model',
        apiKey: 'mock-key-1234',
        temperature: 0.2,
      },
    });
    r.json?.code === 200 ? ok('配置本地假模型') : bad('配置本地假模型', r.text.slice(0, 200));
  }

  /* ---------- 建问卷 ---------- */
  let surveyId = null;
  let surveyPath = null;
  {
    const r = await api('POST', '/api/survey/createSurvey', {
      token,
      body: {
        title: `AI E2E 问卷 ${suffix}`,
        remark: '自动化测试',
        surveyType: 'normal',
        createMethod: null,
        createFrom: null,
        groupId: null,
        questionList: buildQuestions(),
      },
    });
    surveyId = r.json?.data?.id;
    surveyId ? ok('创建问卷', surveyId) : bad('创建问卷', r.text.slice(0, 300));
  }
  if (!surveyId) return finish();

  {
    const s = await api('POST', '/api/session/create', {
      body: { surveyId },
      token,
    });
    const sessionId = s.json?.data?.sessionId;
    const g = await api('GET', `/api/survey/getSurvey?surveyId=${surveyId}`, { token });
    const conf = g.json?.data?.surveyConfRes?.code;
    surveyPath = g.json?.data?.surveyMetaRes?.surveyPath;
    if (conf && sessionId) {
      const list = buildQuestions();
      conf.dataConf = { dataList: list };
      conf.pageConf = [list.length];
      const u = await api('POST', '/api/survey/updateConf', {
        body: { surveyId, sessionId, configData: conf },
        token,
      });
      u.json?.code === 200 ? ok('保存题目') : bad('保存题目', u.text.slice(0, 200));
    }
    const p = await api('POST', '/api/survey/publishSurvey', {
      body: { surveyId },
      token,
    });
    p.json?.code === 200 ? ok('发布问卷') : bad('发布问卷', p.text.slice(0, 200));
  }

  /* ---------- 1. OpenAI 协议报文形状 ---------- */
  {
    const r = await api('POST', '/api/ai/survey/clean', {
      token,
      body: { surveyId },
    });
    const mock = await lastMockRequest();
    mock?.url?.includes('/chat/completions')
      ? ok('OpenAI 协议打到 /chat/completions', mock.url)
      : bad('OpenAI 协议打到 /chat/completions', mock?.url);
    mock?.headers?.authorization === 'Bearer <redacted>'
      ? ok('OpenAI 协议带 Authorization 头')
      : bad('OpenAI 协议带 Authorization 头', JSON.stringify(mock?.headers));
    const roles = (mock?.body?.messages || []).map((m) => m.role);
    roles.includes('system') && roles.includes('user')
      ? ok('OpenAI 报文含 system + user', roles.join(','))
      : bad('OpenAI 报文含 system + user', JSON.stringify(roles));
    typeof mock?.body?.model === 'string'
      ? ok('报文带 model', mock.body.model)
      : bad('报文带 model');

    /* ---------- 3. 体检结果解析 ---------- */
    const data = r.json?.data;
    if (data?.issues) {
      ok('问卷体检成功', `发现 ${data.issueCount} 个问题`);
      // 假模型故意包了 ```json，解析器应能处理
      data.issues.length === 2
        ? ok('解析带代码块的 JSON 并丢弃不存在的 field', `过滤后 ${data.issues.length} 条`)
        : bad('解析带代码块的 JSON 并丢弃不存在的 field', `issues=${data.issues.length}`);
      const hasTitle = data.issues.every((i) => i.questionTitle);
      hasTitle ? ok('问题带上了题干') : bad('问题带上了题干');
      data.summary ? ok('有总体评价') : bad('有总体评价');
    } else {
      bad('问卷体检成功', r.text.slice(0, 300));
    }
  }

  /* ---------- 2. Anthropic 协议报文形状 ---------- */
  {
    const r = await api('POST', '/api/ai/config/provider', {
      token,
      body: {
        provider: 'custom',
        protocol: 'anthropic',
        baseUrl: MOCK_URL,
        model: 'mock-claude',
        apiKey: 'mock-key-5678',
      },
    });
    r.json?.code === 200 ? ok('切换为 Anthropic 协议') : bad('切换为 Anthropic 协议', r.text.slice(0, 200));

    const call = await api('POST', '/api/ai/survey/clean', {
      token,
      body: { surveyId },
    });
    const mock = await lastMockRequest();
    mock?.url?.includes('/v1/messages')
      ? ok('Anthropic 协议打到 /v1/messages', mock.url)
      : bad('Anthropic 协议打到 /v1/messages', mock?.url);
    typeof mock?.body?.system === 'string' && mock.body.system.length > 0
      ? ok('Anthropic 的 system 是顶层字段')
      : bad('Anthropic 的 system 是顶层字段', JSON.stringify(Object.keys(mock?.body || {})));
    typeof mock?.body?.max_tokens === 'number'
      ? ok('Anthropic 报文带 max_tokens', String(mock.body.max_tokens))
      : bad('Anthropic 报文带 max_tokens', JSON.stringify(mock?.body));
    mock?.headers?.['anthropic-version'] === '2023-06-01'
      ? ok('Anthropic 带 anthropic-version 头')
      : bad('Anthropic 带 anthropic-version 头', String(mock?.headers?.['anthropic-version']));
    // system 不应该同时又出现在 messages 里
    const noSystemInMessages = (mock?.body?.messages || []).every(
      (m) => m.role !== 'system',
    );
    noSystemInMessages
      ? ok('Anthropic 的 messages 不含 system 角色')
      : bad('Anthropic 的 messages 不含 system 角色');
    call.json?.data?.issues
      ? ok('Anthropic 响应能正确解析')
      : bad('Anthropic 响应能正确解析', call.text.slice(0, 200));
  }

  /* ---------- 4. 数据洞察 ---------- */
  {
    // 先切回 OpenAI 协议（假模型两个都支持，但洞察走 _last 断言更直观）
    await api('POST', '/api/ai/config/provider', {
      token,
      body: {
        provider: 'custom',
        protocol: 'openai',
        baseUrl: MOCK_URL,
        model: 'mock-model',
        apiKey: '',
      },
    });

    // 造几份答卷，否则洞察会报「还没有有效答卷」
    const schemaRes = await api(
      'GET',
      `/api/responseSchema/getSchema?surveyPath=${encodeURIComponent(surveyPath)}`,
    );
    const schema = schemaRes.json?.data?.code;
    const formValues = { data1: 'a1', data2: 'b2', data3: '课程安排太紧' };
    for (let i = 0; i < 3; i++) {
      const body = {
        surveyPath,
        data: formValues,
        clientTime: Date.now(),
        diffTime: 60000,
        respondentId: `ai-e2e-${suffix}-${i}`,
      };
      const { createHash } = await import('node:crypto');
      const keys = Object.keys(body).sort();
      const parts = keys.map((k) => {
        const v = body[k];
        return typeof v === 'string'
          ? `${k}=${encodeURIComponent(v)}`
          : `${k}=${JSON.stringify(v)}`;
      });
      const ts = Date.now();
      body.sign = `${createHash('sha256').update(parts.join('') + ts).digest('hex')}.${ts}`;
      await api('POST', '/api/surveyResponse/createResponse', { body });
    }
    ok('造 3 份答卷用于洞察');

    const r = await api('POST', '/api/ai/data/insight', {
      token,
      body: { surveyId },
    });
    const data = r.json?.data;
    if (data?.headline) {
      ok('数据洞察成功', data.headline.slice(0, 40));
      data.findings?.length
        ? ok('返回核心发现', `${data.findings.length} 条`)
        : bad('返回核心发现', JSON.stringify(data).slice(0, 200));
      data.caveats?.length
        ? ok('返回数据局限')
        : bad('返回数据局限', '缺 caveats');
      data.sampleSize > 0 ? ok('带样本量', String(data.sampleSize)) : bad('带样本量');

      // 断言发出去的只有聚合统计，没有个体记录
      const mock = await lastMockRequest();
      const sent = JSON.stringify(mock?.body || {});
      !sent.includes('课程安排太紧')
        ? ok('洞察请求未外发自由文本原文')
        : bad('洞察请求未外发自由文本原文', '统计请求里出现了开放题原文！');
    } else {
      bad('数据洞察成功', r.text.slice(0, 300));
    }
  }

  /* ---------- 5. 开放题编码：未授权应拒绝 ---------- */
  {
    await api('POST', '/api/ai/config/settings', {
      token,
      body: { allowFreeText: false },
    });
    const r = await api('POST', '/api/ai/text/coding', {
      token,
      body: { surveyId, field: 'data3' },
    });
    const msg = String(r.json?.errmsg || r.json?.message || '');
    /自由文本|个人信息/.test(msg)
      ? ok('未授权时拒绝外发自由文本', msg.slice(0, 50))
      : bad('未授权时拒绝外发自由文本', msg.slice(0, 150));
  }

  /* ---------- 5b. 授权后编码能跑通 + 脱敏 ---------- */
  {
    await api('POST', '/api/ai/config/settings', {
      token,
      body: { allowFreeText: true },
    });
    // 插一份带手机号的答案，验证脱敏
    const schemaRes = await api(
      'GET',
      `/api/responseSchema/getSchema?surveyPath=${encodeURIComponent(surveyPath)}`,
    );
    void schemaRes;
    const body = {
      surveyPath,
      data: { data1: 'a1', data2: 'b2', data3: '我电话 13800138000，想提个意见' },
      clientTime: Date.now(),
      diffTime: 60000,
      respondentId: `ai-e2e-pii-${suffix}`,
    };
    const { createHash } = await import('node:crypto');
    const keys = Object.keys(body).sort();
    const parts = keys.map((k) => {
      const v = body[k];
      return typeof v === 'string'
        ? `${k}=${encodeURIComponent(v)}`
        : `${k}=${JSON.stringify(v)}`;
    });
    const ts = Date.now();
    body.sign = `${createHash('sha256').update(parts.join('') + ts).digest('hex')}.${ts}`;
    await api('POST', '/api/surveyResponse/createResponse', { body });

    const r = await api('POST', '/api/ai/text/coding', {
      token,
      body: { surveyId, field: 'data3' },
    });
    const data = r.json?.data;
    if (data?.themes?.length) {
      ok('开放题编码成功', `${data.total} 条 → ${data.themes.length} 个主题`);
      data.assignments?.length === data.total
        ? ok('每条回答都有归类（模型漏掉的补成「其他」）')
        : bad('每条回答都有归类', `assign=${data.assignments?.length} total=${data.total}`);
      const mock = await lastMockRequest();
      const sent = JSON.stringify(mock?.body || {});
      !sent.includes('13800138000')
        ? ok('外发前已脱敏手机号')
        : bad('外发前已脱敏手机号', '请求体里出现了完整手机号！');
      sent.includes('138****8000')
        ? ok('脱敏保留可读结构', '138****8000')
        : bad('脱敏保留可读结构', '没找到预期掩码');
    } else {
      bad('开放题编码成功', r.text.slice(0, 300));
    }
  }

  /* ---------- 6. 生成问卷 ---------- */
  {
    const r = await api('POST', '/api/ai/survey/generate', {
      token,
      body: { topic: '食堂满意度', count: 8 },
    });
    const data = r.json?.data;
    if (data?.questions?.length) {
      ok('AI 生成问卷', `${data.questions.length} 道题`);
      data.questions.every((q) => q.title)
        ? ok('每道题都有题干')
        : bad('每道题都有题干');
      const validTypes = ['radio', 'checkbox', 'text', 'textarea', 'radio-star'];
      data.questions.every((q) => validTypes.includes(q.type))
        ? ok('题型都在白名单内')
        : bad('题型都在白名单内', JSON.stringify(data.questions.map((q) => q.type)));
    } else {
      bad('AI 生成问卷', r.text.slice(0, 300));
    }
  }

  /* ---------- 6.5 生成皮肤 CSS ---------- */
  {
    const r = await api('POST', '/api/ai/style/css', {
      token,
      body: {
        surveyId,
        instruction: '清爽的校园风，圆角大一点',
        themeColor: '#77eedd',
        title: '测试问卷',
      },
    });
    const data = r.json?.data;
    if (data?.css) {
      ok('AI 生成皮肤 CSS', `${data.css.length} 字符`);
      data.css.includes('.question-wrapper')
        ? ok('返回的是可用的 CSS 选择器')
        : bad('返回的是可用的 CSS 选择器', data.css.slice(0, 120));
      // 模型故意带了 @import 与外链 url，必须被服务端滤掉
      !data.css.includes('@import')
        ? ok('已滤掉 @import')
        : bad('已滤掉 @import', data.css.slice(0, 200));
      !data.css.includes('evil.example')
        ? ok('已滤掉外链 url()（不向第三方发请求）')
        : bad('已滤掉外链 url()（不向第三方发请求）', data.css.slice(0, 200));
      !data.css.includes('```')
        ? ok('已剥掉 markdown 代码围栏')
        : bad('已剥掉 markdown 代码围栏', data.css.slice(0, 120));
      data.css.includes('var(--primary-color)')
        ? ok('保留了主题色变量')
        : bad('保留了主题色变量', data.css.slice(0, 160));
    } else {
      bad('AI 生成皮肤 CSS', r.text.slice(0, 300));
    }

    // 只发标题/主题色/风格，不能把题目与答卷送出去
    const mock = await lastMockRequest();
    const sent = JSON.stringify(mock?.body || {});
    !sent.includes('"dataConf"') && !sent.includes('options')
      ? ok('生成 CSS 时不外发题目结构')
      : bad('生成 CSS 时不外发题目结构', sent.slice(0, 200));

    // 空描述要被拦在参数校验
    const bad2 = await api('POST', '/api/ai/style/css', {
      token,
      body: { surveyId, instruction: '' },
    });
    bad2.status === 400 || bad2.json?.code !== 200
      ? ok('风格描述为空时拒绝')
      : bad('风格描述为空时拒绝', bad2.text.slice(0, 160));

    /**
     * 回归：问卷**还没发布**时也要能用。
     *
     * 皮肤设置几乎总是在发布之前调，而 responseSchema 是发布时才生成的文档。
     * 早先这里用 responseSchema 判存在，于是永远拿到 null、报「问卷不存在」——
     * 上面那段之所以没发现，是因为测试问卷前面已经发布过了。
     */
    const draft = await api('POST', '/api/survey/createSurvey', {
      token,
      body: {
        title: `未发布问卷 ${suffix}`,
        remark: '',
        surveyType: 'normal',
        createMethod: null,
        createFrom: null,
        groupId: null,
        questionList: buildQuestions(),
      },
    });
    const draftId = draft.json?.data?.id;
    if (draftId) {
      const r2 = await api('POST', '/api/ai/style/css', {
        token,
        body: { surveyId: draftId, instruction: '极简杂志风' },
      });
      r2.json?.code === 200 && r2.json?.data?.css
        ? ok('未发布的问卷也能生成 CSS')
        : bad('未发布的问卷也能生成 CSS', r2.text.slice(0, 200));
    } else {
      bad('未发布的问卷也能生成 CSS', '草稿问卷创建失败');
    }
  }

  /* ---------- 7. 审计留痕 ---------- */
  {
    const r = await api('GET', `/api/audit/survey?surveyId=${surveyId}&page=1&pageSize=50`, {
      token,
    });
    const list = r.json?.data?.list || [];
    const aiLogs = list.filter((item) => item.action === 'ai.invoke');
    aiLogs.length >= 3
      ? ok('AI 调用写入审计日志', `${aiLogs.length} 条`)
      : bad('AI 调用写入审计日志', `只有 ${aiLogs.length} 条`);
    const tasks = aiLogs.map((item) => item.detail?.task).filter(Boolean);
    new Set(tasks).size >= 2
      ? ok('审计里区分了任务类型', [...new Set(tasks)].join(', '))
      : bad('审计里区分了任务类型', tasks.join(','));
  }

  finish();
}

function finish() {
  const fail = results.filter((r) => !r.ok);
  log('');
  if (!fail.length) {
    log(green(`全部通过（${results.length} 项）`));
    process.exit(0);
  }
  log(red(`失败 ${fail.length} / ${results.length} 项`));
  fail.forEach((f) => log(red(`  ✘ ${f.name} — ${f.detail || ''}`)));
  process.exit(1);
}

main().catch((e) => {
  console.error(red('脚本异常：' + (e?.stack || e?.message)));
  process.exit(1);
});
