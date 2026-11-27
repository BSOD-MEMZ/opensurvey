/**
 * AI 生成 CSS 的完整链路验证：后端假模型 → 编辑器皮肤设置 → 弹窗 → 生成 → 回填。
 *
 * 依赖：
 *   - dev 服务（3000 + 8080）
 *   - node scripts/mock-llm.cjs 已启动（假模型，不花钱不联网）
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient, ObjectId } from 'mongodb';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const WEB = 'http://127.0.0.1:8080/management';
const API = 'http://127.0.0.1:3000';
const MOCK = process.env.MOCK_URL || 'http://127.0.0.1:18080';
const MONGO_URL = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/';
const PORT = 9800 + Math.floor(Math.random() * 100);
const OUT_DIR = path.join(__dirname, '..', '..', 'docs', 'screenshots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mongo = new MongoClient(MONGO_URL);
await mongo.connect();
const db = mongo.db('opensurvey');

async function api(method, p, { body, token } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(API + p, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { json, text };
}

async function captcha() {
  const r = await api('POST', '/api/auth/captcha', { body: {} });
  const id = r.json?.data?.id || r.json?.data?.captchaId;
  const doc = await db.collection('captcha').findOne({ _id: new ObjectId(id) });
  return { id, text: doc.text };
}

/* ---------- 账号 ---------- */
const username = 'ai' + Date.now().toString().slice(-8);
const password = 'Ai123456';
const c1 = await captcha();
await api('POST', '/api/auth/register', {
  body: { username, password, captchaId: c1.id, captcha: c1.text },
});
const c2 = await captcha();
const login = await api('POST', '/api/auth/login', {
  body: { username, password, captchaId: c2.id, captcha: c2.text },
});
const token = login.json?.data?.token;
if (!token) throw new Error('登录失败');

/* ---------- 建问卷（从库里现成题目抄一份） ---------- */
const donor = await db
  .collection('surveyConf')
  .findOne({ 'code.dataConf.dataList.3': { $exists: true } });
const dataList = donor.code.dataConf.dataList
  .slice(0, 6)
  .map((q) => JSON.parse(JSON.stringify(q)));
const created = await api('POST', '/api/survey/createSurvey', {
  token,
  body: {
    title: '样式预览调试问卷',
    remark: '',
    surveyType: 'normal',
    createMethod: null,
    createFrom: null,
    groupId: null,
    questionList: dataList,
  },
});
const surveyId = created.json?.data?.id;
console.log('问卷', surveyId);

/* ---------- 配好假模型 ---------- */
const saved = await api('POST', '/api/ai/config/provider', {
  token,
  body: {
    provider: 'custom',
    protocol: 'openai',
    baseUrl: MOCK,
    model: 'mock-model',
    apiKey: 'sk-mock',
  },
});
saved.json?.code === 200
  ? console.log('假模型已配置')
  : console.log('配置失败：', saved.text.slice(0, 200));

/* ---------- 浏览器 ---------- */
const profile = path.join(process.env.TEMP || '.', `edge-ai-${PORT}`);
fs.rmSync(profile, { recursive: true, force: true });
const edge = spawn(
  EDGE,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--disable-gpu',
    '--window-size=1440,1000',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

async function target() {
  for (let i = 0; i < 80; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json());
      const t = list.find((x) => x.type === 'page' && x.webSocketDebuggerUrl);
      if (t) return t;
    } catch {}
    await sleep(250);
  }
  throw new Error('CDP 没起来');
}
const t = await target();
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
await new Promise((r) => ws.addEventListener('open', r));
const send = (m, params = {}) =>
  new Promise((res) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method: m, params }));
  });
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', {
    expression: expr,
    returnByValue: true,
    awaitPromise: true,
  });
  if (r.result?.exceptionDetails) {
    return { __err: r.result.exceptionDetails.exception?.description };
  }
  return r.result?.result?.value;
};
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(r.result.data, 'base64'));
};

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? '✔' : '✘'} ${name}${detail ? '  ' + detail : ''}`);
};

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: WEB + '/login' });
await sleep(1500);
await evalJs(
  `localStorage.setItem('surveyUserInfo', JSON.stringify({ userInfo: { username: ${JSON.stringify(username)}, token: ${JSON.stringify(token)} }, loginTime: Date.now() }))`,
);
await send('Page.navigate', { url: `${WEB}/survey/${surveyId}/edit/skin` });
await sleep(7000);

/* ---------- 1. 自定义 CSS 区里有 AI 按钮 ---------- */
// 展开「自定义 CSS」折叠项（点开要重渲染，必须轮询到真的展开）
let collapsed = true;
for (let i = 0; i < 20; i++) {
  const state = await evalJs(`(() => {
    const heads = [...document.querySelectorAll('.el-collapse-item__header')];
    const target = heads.find(h => h.textContent.includes('自定义 CSS'));
    if (!target) return 'no-header';
    if (target.getAttribute('aria-expanded') === 'true') return 'open';
    target.click();
    return 'clicked';
  })()`);
  await sleep(400);
  if (state === 'open') {
    collapsed = false;
    break;
  }
}
check('「自定义 CSS」折叠项能展开', !collapsed);

const panel = JSON.parse(
  await evalJs(`(() => {
    const btn = [...document.querySelectorAll('button')].find(b => /AI 生成\\s*CSS/.test(b.textContent));
    const ta = document.querySelector('.ai-css-setter textarea');
    const hint = document.querySelector('.code-hint');
    return JSON.stringify({
      hasButton: !!btn,
      hasTextarea: !!ta,
      hint: hint ? hint.textContent : '',
      btnText: btn ? btn.textContent.trim() : ''
    });
  })()`),
);
check('自定义 CSS 区有「AI 生成 CSS」按钮', panel.hasButton, panel.btnText);
check('CSS 输入框仍在（可手写）', panel.hasTextarea);
check('安全提示仍展示', panel.hint.includes('@import'));
await shot('ai-css-01-panel.png');

/* ---------- 2. 打开弹窗，走一遍生成 ---------- */
await evalJs(
  `(() => { const b = [...document.querySelectorAll('button')].find(x => /AI 生成\\s*CSS/.test(x.textContent)); b.click(); return 1; })()`,
);
await sleep(1500);

// 页面上可能有多个 el-dialog（颜色选择器等），只看可见的那个
const visibleDialog = `[...document.querySelectorAll('.el-dialog')].filter(d => d.offsetParent !== null)`;
const dialog = JSON.parse(
  await evalJs(`(() => {
    const ds = ${visibleDialog};
    const d = ds.find(x => x.innerText.includes('AI 生成问卷样式')) || ds[0];
    const presets = d ? d.querySelectorAll('.ai-css__preset') : [];
    return JSON.stringify({
      open: !!d,
      presetCount: presets.length,
      text: d ? d.innerText.replace(/\\s+/g, ' ').slice(0, 120) : ''
    });
  })()`),
);
check('弹窗打开且带风格预设', dialog.open && dialog.presetCount >= 3, `${dialog.presetCount} 个预设`);

// 点一个预设 + 生成
await evalJs(
  `(() => { const p = document.querySelector('.ai-css__preset'); if (p) p.click(); return 1; })()`,
);
await sleep(300);
await evalJs(
  `(() => { const b = [...document.querySelectorAll('.el-dialog button')].find(x => x.textContent.includes('开始生成')); if (b) b.click(); return 1; })()`,
);
// 生成要等模型返回，轮询到出现预览为止
for (let i = 0; i < 20; i++) {
  await sleep(700);
  const ready = await evalJs(`!!document.querySelector('.ai-css__preview')`);
  if (ready) break;
}

const result = JSON.parse(
  await evalJs(`(() => {
    const pre = document.querySelector('.ai-css__preview');
    const apply = [...document.querySelectorAll('.el-dialog button')].find(x => x.textContent.includes('用这段 CSS'));
    return JSON.stringify({
      hasPreview: !!pre,
      css: pre ? pre.textContent.slice(0, 400) : '',
      hasApply: !!apply
    });
  })()`),
);
check('生成出 CSS 预览', result.hasPreview, result.css.split('\n')[0].slice(0, 50));
check('预览里不含 @import', result.hasPreview && !result.css.includes('@import'));
check('预览里不含外链 url', result.hasPreview && !/url\(\s*['"]?https?:/.test(result.css));
check('有「用这段 CSS」按钮', result.hasApply);
await shot('ai-css-02-generated.png');

/* ---------- 3. 点击应用 → 回填到输入框 ---------- */
await evalJs(
  `(() => { const b = [...document.querySelectorAll('.el-dialog button')].find(x => x.textContent.includes('用这段 CSS')); if (b) b.click(); return 1; })()`,
);
await sleep(1200);
const applied = JSON.parse(
  await evalJs(`(() => {
    const ta = document.querySelector('.ai-css-setter textarea');
    const ds = [...document.querySelectorAll('.el-dialog')].filter(d => d.offsetParent !== null);
    const aiDialog = ds.find(x => x.innerText.includes('AI 生成问卷样式'));
    return JSON.stringify({
      value: ta ? ta.value.slice(0, 200) : '',
      dialogClosed: !aiDialog
    });
  })()`),
);
check('CSS 回填到输入框', applied.value.includes('.question-wrapper'), applied.value.split('\n')[0].slice(0, 40));
check('回填后弹窗关闭', applied.dialogClosed);
await shot('ai-css-03-applied.png');

console.log('');
const fail = results.filter((r) => !r.pass);
console.log(fail.length ? `失败 ${fail.length} / ${results.length}` : `全部通过（${results.length} 项）`);

ws.close();
edge.kill();
await mongo.close();
process.exit(fail.length ? 1 : 0);
