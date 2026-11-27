/**
 * 验证「AI 生成的 CSS」在答题端真的生效（不只是填进输入框）。
 *
 * 做法：调接口拿 CSS → 通过编辑器接口存进 skinConf.customCssConf.code →
 * 发布 → 打开答题页，比对注入 <style> 的内容与题目卡片计算样式。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient, ObjectId } from 'mongodb';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const WEB = 'http://127.0.0.1:8080';
const API = 'http://127.0.0.1:3000';
const MOCK = 'http://127.0.0.1:18080';
const MONGO_URL = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/';
const PORT = 9550 + Math.floor(Math.random() * 40);
const OUT_DIR = path.join(__dirname, '..', '..', 'docs', 'screenshots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mongo = new MongoClient(MONGO_URL);
await mongo.connect();
const db = mongo.db('opensurvey');

async function api(method, p, { body, token } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(API + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { json, text };
}
async function captcha() {
  const r = await api('POST', '/api/auth/captcha', { body: {} });
  const id = r.json?.data?.id || r.json?.data?.captchaId;
  const doc = await db.collection('captcha').findOne({ _id: new ObjectId(id) });
  return { id, text: doc.text };
}
const username = 'css' + Date.now().toString().slice(-8);
const password = 'Css123456';
const c1 = await captcha();
await api('POST', '/api/auth/register', { body: { username, password, captchaId: c1.id, captcha: c1.text } });
const c2 = await captcha();
const login = await api('POST', '/api/auth/login', { body: { username, password, captchaId: c2.id, captcha: c2.text } });
const token = login.json.data.token;

await api('POST', '/api/ai/config/provider', {
  token,
  body: { provider: 'custom', protocol: 'openai', baseUrl: MOCK, model: 'mock-model', apiKey: 'sk-mock' },
});

const donor = await db.collection('surveyConf').findOne({ 'code.dataConf.dataList.3': { $exists: true } });
const dataList = donor.code.dataConf.dataList.slice(0, 4).map((q) => JSON.parse(JSON.stringify(q)));

const created = await api('POST', '/api/survey/createSurvey', {
  token,
  body: { title: 'AI 样式生效验证', remark: '', surveyType: 'normal', createMethod: null, createFrom: null, groupId: null, questionList: dataList },
});
const surveyId = created.json?.data?.id;
console.log('问卷', surveyId);

// 1) 拿 AI 生成的 CSS
const gen = await api('POST', '/api/ai/style/css', {
  token,
  body: { surveyId, instruction: '题目卡片用粉色描边、大圆角', themeColor: '#77eedd' },
});
const generated = gen.json?.data?.css || '';
console.log('生成 CSS：', JSON.stringify(generated).slice(0, 160));

// 2) 存进 skinConf（走编辑器正常的保存接口）
const session = await api('POST', '/api/session/create', { token, body: { surveyId } });
const sessionId = session.json?.data?.sessionId;
const got = await api('GET', `/api/survey/getSurvey?surveyId=${surveyId}`, { token });
const conf = got.json?.data?.surveyConfRes?.code;
conf.dataConf = { dataList };
conf.pageConf = [dataList.length];
conf.skinConf = conf.skinConf || {};
conf.skinConf.customCssConf = { code: generated };
const saved = await api('POST', '/api/survey/updateConf', {
  token,
  body: { surveyId, sessionId, configData: conf },
});
console.log('保存配置：', saved.json?.code);
const published = await api('POST', '/api/survey/publishSurvey', { token, body: { surveyId } });
console.log('发布：', published.json?.code);
const after = await api('GET', `/api/survey/getSurvey?surveyId=${surveyId}`, { token });
const surveyPath = after.json?.data?.surveyMetaRes?.surveyPath;

/* ---------- 用浏览器看答题页 ---------- */
const profile = path.join(process.env.TEMP || '.', `edge-css-${PORT}`);
fs.rmSync(profile, { recursive: true, force: true });
const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu', '--window-size=420,900', 'about:blank'], { stdio: 'ignore' });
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
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
await new Promise((r) => ws.addEventListener('open', r));
const send = (m, params = {}) => new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method: m, params })); });
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return 'ERR: ' + (r.result.exceptionDetails.exception?.description || '').slice(0, 200);
  return r.result?.result?.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: `${WEB}/render/${surveyPath}` });
await sleep(5000);

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? '✔' : '✘'} ${name}${detail ? '  ' + detail : ''}`);
};

const info = await evalJs(`(() => {
  const el = document.getElementById('opensurvey-custom-css');
  const wrapper = document.querySelector('.question-wrapper');
  const cs = wrapper ? getComputedStyle(wrapper) : null;
  // 只算「真的会发请求」的外部资源：link[href] / script[src] / img[src] / style 里的 @import
  const external = [
    ...[...document.querySelectorAll('link[href]')].map(n => n.href),
    ...[...document.querySelectorAll('script[src]')].map(n => n.src),
    ...[...document.querySelectorAll('img[src]')].map(n => n.src)
  ].filter(u => /^https?:\\/\\//.test(u) && !u.startsWith(location.origin));
  const cssImports = [...document.querySelectorAll('style')].filter(s => /@import/.test(s.textContent || '')).length;
  return JSON.stringify({
    injected: !!el,
    css: el ? el.textContent : '',
    radius: cs ? cs.borderTopLeftRadius : '',
    borderColor: cs ? cs.borderTopColor : '',
    borderWidth: cs ? cs.borderTopWidth : '',
    qCount: document.querySelectorAll('.question-wrapper').length,
    external,
    cssImports
  });
})()`);
const dom = JSON.parse(info);
console.log('答题页状态：', JSON.stringify({ injected: dom.injected, radius: dom.radius, border: dom.borderWidth + ' ' + dom.borderColor, qCount: dom.qCount }));

check('自定义 CSS 已注入答题页', dom.injected, `${dom.css.length} 字符`);
check('注入的 CSS 已加 .sk-theme 作用域', /\.sk-theme\s+\.question-wrapper/.test(dom.css));
check('题目卡片圆角生效（AI 里写的 24px）', dom.radius === '24px', dom.radius);
check('题目卡片边框生效', dom.borderWidth === '3px', `${dom.borderWidth} ${dom.borderColor}`);
check('题目正常渲染', dom.qCount >= 3, `${dom.qCount} 道`);
check(
  '页面没有引入站外资源',
  dom.external.length === 0 && dom.cssImports === 0,
  dom.external.length ? dom.external.join(', ').slice(0, 120) : '0 处',
);

const png = await send('Page.captureScreenshot', { format: 'png' });
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, 'ai-css-04-render.png'), Buffer.from(png.result.data, 'base64'));

console.log('');
const fail = results.filter((r) => !r.pass);
console.log(fail.length ? `失败 ${fail.length} / ${results.length}` : `全部通过（${results.length} 项）`);

ws.close();
edge.kill();
await mongo.close();
process.exit(fail.length ? 1 : 0);
