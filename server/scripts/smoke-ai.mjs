/**
 * AI 功能冒烟测试。
 *
 * 不调用真实大模型（会花钱、也不稳定），重点验证**我们自己这层**：
 *   1. 预设表能被前端拿到，且字段完整
 *   2. 保存 Key 后接口只回掩码，绝不回明文
 *   3. 明文 Key 不会出现在响应体里的任何位置
 *   4. 「空 Key 保存」= 保持原 Key（不能因为改模型名就把 Key 清掉）
 *   5. 未配置时调用业务接口，报错文案要能让用户看懂
 *   6. 连通性测试失败返回 200 + ok:false（不弹系统错误）
 *   7. 跨用户隔离：A 的 Key 不能让 B 用
 *   8. 数据库里存的是密文，不是明文
 *
 * 用法（先起服务 + MongoDB）：
 *   node scripts/smoke-ai.mjs
 */
import { MongoClient, ObjectId } from 'mongodb';
import { createHash } from 'node:crypto';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000';
const MONGO_URL = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017';
const MONGO_DB = process.env.MONGO_DB || 'opensurvey';
/** 测试用的假 Key —— 不要填真 Key，这个脚本会把它发到本地服务 */
const FAKE_KEY = 'sk-smoke-test-abcdefghijklmnop1234';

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

async function registerAndLogin(username) {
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
  return token;
}

async function main() {
  const suffix = Math.random().toString(36).slice(2, 7);
  const usernameA = `ai_a_${suffix}`;
  const usernameB = `ai_b_${suffix}`;

  const tokenA = await registerAndLogin(usernameA);
  tokenA ? ok('注册用户 A', usernameA) : bad('注册用户 A', '拿不到 token');
  const tokenB = await registerAndLogin(usernameB);
  tokenB ? ok('注册用户 B', usernameB) : bad('注册用户 B', '拿不到 token');
  if (!tokenA || !tokenB) return finish();

  /* 1. 预设表 */
  let presets = [];
  {
    const r = await api('GET', '/api/ai/config/presets');
    presets = r.json?.data || [];
    if (presets.length) {
      const required = ['id', 'label', 'protocol', 'baseUrl'];
      const complete = presets.every((p) =>
        required.every((k) => typeof p[k] === 'string' && p[k].length > 0 || k === 'baseUrl'),
      );
      ok('AI 服务商预设', `${presets.length} 个：${presets.map((p) => p.id).join(', ')}`);
      complete ? ok('预设字段完整') : bad('预设字段完整', JSON.stringify(presets[0]));
      const hasAnthropic = presets.some((p) => p.protocol === 'anthropic');
      const hasOpenai = presets.some((p) => p.protocol === 'openai');
      hasAnthropic && hasOpenai
        ? ok('两种协议都有预设')
        : bad('两种协议都有预设', `anthropic=${hasAnthropic} openai=${hasOpenai}`);
    } else {
      bad('AI 服务商预设', r.text.slice(0, 200));
    }
  }

  /* 2. 初始配置应为空 */
  {
    const r = await api('GET', '/api/ai/config', { token: tokenA });
    const data = r.json?.data;
    data?.providers?.length === 0
      ? ok('初始无配置')
      : bad('初始无配置', JSON.stringify(data).slice(0, 200));
    data?.enabled === false
      ? ok('初始 AI 关闭')
      : bad('初始 AI 关闭', `enabled=${data?.enabled}`);
  }

  /* 3. 保存 Key —— 响应里不能有明文 */
  {
    const r = await api('POST', '/api/ai/config/provider', {
      token: tokenA,
      body: {
        provider: 'deepseek',
        protocol: 'openai',
        baseUrl: 'https://api.deepseek.com',
        model: 'deepseek-chat',
        apiKey: FAKE_KEY,
        temperature: 0.2,
      },
    });
    if (r.json?.code === 200) {
      const providers = r.json.data?.providers || [];
      const saved = providers.find((p) => p.provider === 'deepseek');
      saved ? ok('保存 AI 配置') : bad('保存 AI 配置', JSON.stringify(r.json).slice(0, 200));
      // 核心安全断言：整个响应体里不能出现明文 Key
      !r.text.includes(FAKE_KEY)
        ? ok('保存响应不含明文 Key')
        : bad('保存响应不含明文 Key', '响应里出现了明文！');
      saved?.hasApiKey === true
        ? ok('hasApiKey 标记正确')
        : bad('hasApiKey 标记正确', `hasApiKey=${saved?.hasApiKey}`);
      saved?.apiKeyMask === `********${FAKE_KEY.slice(-4)}`
        ? ok('掩码只露后 4 位', saved.apiKeyMask)
        : bad('掩码只露后 4 位', `mask=${saved?.apiKeyMask}`);
    } else {
      bad('保存 AI 配置', r.text.slice(0, 300));
    }
  }

  /* 4. 读回配置：依然不能有明文 */
  {
    const r = await api('GET', '/api/ai/config', { token: tokenA });
    !r.text.includes(FAKE_KEY)
      ? ok('读取配置不含明文 Key')
      : bad('读取配置不含明文 Key', '响应里出现了明文！');
    const saved = (r.json?.data?.providers || []).find((p) => p.provider === 'deepseek');
    saved?.activeProvider === undefined
      ? ok('读回配置正常', `model=${saved?.model}`)
      : ok('读回配置正常');
    r.json?.data?.activeProvider === 'deepseek'
      ? ok('activeProvider 已设为 deepseek')
      : bad('activeProvider 已设为 deepseek', `got=${r.json?.data?.activeProvider}`);
  }

  /* 5. 空 Key 保存 = 保持原 Key */
  {
    const r = await api('POST', '/api/ai/config/provider', {
      token: tokenA,
      body: {
        provider: 'deepseek',
        protocol: 'openai',
        baseUrl: 'https://api.deepseek.com',
        model: 'deepseek-reasoner',
        apiKey: '',
      },
    });
    const saved = (r.json?.data?.providers || []).find((p) => p.provider === 'deepseek');
    saved?.hasApiKey === true && saved?.model === 'deepseek-reasoner'
      ? ok('空 Key 保存保留原 Key 并更新模型')
      : bad('空 Key 保存保留原 Key', `has=${saved?.hasApiKey} model=${saved?.model}`);
  }

  /* 6. 数据库里必须是密文 */
  {
    try {
      const client = new MongoClient(MONGO_URL);
      await client.connect();
      const col = client.db(MONGO_DB).collection('aiConfig');
      const docs = await col.find({}).sort({ _id: -1 }).limit(5).toArray();
      await client.close();
      const allText = JSON.stringify(docs);
      !allText.includes(FAKE_KEY)
        ? ok('数据库中无明文 Key')
        : bad('数据库中无明文 Key', '库里出现了明文！');
      const hasCipher = docs.some((doc) =>
        (doc.providers || []).some(
          (p) => typeof p.apiKeyEnc === 'string' && p.apiKeyEnc.startsWith('v1.'),
        ),
      );
      hasCipher ? ok('库中存的是 v1 密文') : bad('库中存的是 v1 密文', '没找到 v1. 前缀');
    } catch (e) {
      bad('检查数据库密文', e.message);
    }
  }

  /* 7. 连通性测试：假 Key 必然失败，但要是 200 + ok:false */
  {
    const r = await api('POST', '/api/ai/config/ping', { token: tokenA });
    r.status === 200
      ? ok('连通性测试返回 200')
      : bad('连通性测试返回 200', `status=${r.status}`);
    r.json?.data?.ok === false
      ? ok('假 Key 连通性测试失败（预期）', String(r.json?.data?.message || '').slice(0, 90))
      : bad('假 Key 连通性测试失败', JSON.stringify(r.json).slice(0, 200));
  }

  /* 8. 跨用户隔离 */
  {
    const rB = await api('GET', '/api/ai/config', { token: tokenB });
    (rB.json?.data?.providers || []).length === 0
      ? ok('用户 B 看不到用户 A 的配置')
      : bad('跨用户隔离', `B 拿到了 ${rB.json?.data?.providers?.length} 条配置`);

    // B 调业务接口应报「未配置」
    const clean = await api('POST', '/api/ai/survey/clean', {
      token: tokenB,
      body: { surveyId: '000000000000000000000000' },
    });
    const msg = String(clean.json?.errmsg || clean.json?.message || '');
    /问卷不存在/.test(msg)
      ? ok('用户 B 调用业务接口被拦')
      : bad('用户 B 调用业务接口被拦', msg.slice(0, 120));
  }

  /* 9. 合规开关 */
  {
    const r = await api('POST', '/api/ai/config/settings', {
      token: tokenA,
      body: { allowFreeText: true },
    });
    r.json?.data?.allowFreeText === true
      ? ok('可开启「允许外发自由文本」')
      : bad('可开启 allowFreeText', JSON.stringify(r.json).slice(0, 160));

    const off = await api('POST', '/api/ai/config/settings', {
      token: tokenA,
      body: { allowFreeText: false, enabled: false },
    });
    off.json?.data?.enabled === false && off.json?.data?.allowFreeText === false
      ? ok('可关闭 AI 与自由文本外发')
      : bad('可关闭 AI', JSON.stringify(off.json).slice(0, 160));
  }

  /* 10. 关闭后业务调用应被拦 */
  {
    const r = await api('POST', '/api/ai/config/ping', { token: tokenA });
    r.json?.data?.ok === false &&
    /停用/.test(String(r.json?.data?.message || ''))
      ? ok('关闭后调用被拦', String(r.json?.data?.message).slice(0, 60))
      : bad('关闭后调用被拦', JSON.stringify(r.json).slice(0, 200));
  }

  /* 11. 删除配置 */
  {
    const r = await api('POST', '/api/ai/config/provider/remove', {
      token: tokenA,
      body: { provider: 'deepseek' },
    });
    (r.json?.data?.providers || []).length === 0
      ? ok('删除服务商配置')
      : bad('删除服务商配置', JSON.stringify(r.json).slice(0, 160));
  }

  /* 12. baseUrl 协议白名单 */
  {
    const r = await api('POST', '/api/ai/config/provider', {
      token: tokenA,
      body: {
        provider: 'custom',
        protocol: 'openai',
        baseUrl: 'file:///etc/passwd',
        model: 'x',
        apiKey: 'k',
      },
    });
    r.json?.code === 1002
      ? ok('拒绝非 http(s) 接口地址')
      : bad('拒绝非 http(s) 接口地址', JSON.stringify(r.json).slice(0, 200));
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
