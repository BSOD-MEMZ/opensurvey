/**
 * 真实浏览器里跑一遍「首页 AI 创建问卷」与「创建页预设模板」，
 * 用 CDP 驱动无头 Edge，量 DOM 并截图。
 *
 * 用法：
 *   node scripts/ui-check-create.mjs
 * 依赖：dev 服务（8080 + 3000）已启动；无头 Edge 可执行。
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
const OUT_DIR = path.join(__dirname, '..', '..', 'docs', 'screenshots');
const PORT = 9400 + Math.floor(Math.random() * 300);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mongo = new MongoClient(MONGO_URL);
await mongo.connect();
const db = mongo.db('opensurvey');

/* ---------------- 造一个已登录用户 ---------------- */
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
  return { status: res.status, json, text };
}
async function captcha() {
  const r = await api('POST', '/api/auth/captcha', { body: {} });
  const id = r.json?.data?.id || r.json?.data?.captchaId;
  const doc = await db.collection('captcha').findOne({ _id: new ObjectId(id) });
  return { id, text: doc.text };
}
const username = 'ui' + Date.now().toString().slice(-8);
const password = 'Ui123456';
const c1 = await captcha();
await api('POST', '/api/auth/register', {
  body: { username, password, captchaId: c1.id, captcha: c1.text },
});
const c2 = await captcha();
const login = await api('POST', '/api/auth/login', {
  body: { username, password, captchaId: c2.id, captcha: c2.text },
});
const token = login.json?.data?.token;
if (!token) throw new Error('登录失败：' + login.text.slice(0, 200));
console.log('测试账号', username);

/* ---------------- 起浏览器 ---------------- */
const profile = path.join(process.env.TEMP || '.', `edge-ui-${PORT}`);
fs.rmSync(profile, { recursive: true, force: true });
const edge = spawn(
  EDGE,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--window-size=1440,900',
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
    throw new Error('JS 异常：' + JSON.stringify(r.result.exceptionDetails.exception?.description || ''));
  }
  return r.result?.result?.value;
};
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, name);
  fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'));
  return file;
};

await send('Page.enable');
await send('Runtime.enable');

/* ---------------- 注入登录态再进首页 ---------------- */
await send('Page.navigate', { url: WEB + '/login' });
await sleep(1500);
await evalJs(`(() => {
  localStorage.setItem('surveyUserInfo', JSON.stringify({
    userInfo: { username: ${JSON.stringify(username)}, token: ${JSON.stringify(token)} },
    loginTime: Date.now()
  }));
  return 'ok';
})()`);

await send('Page.navigate', { url: WEB + '/survey' });
await sleep(2500);

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? '✔' : '✘'} ${name}${detail ? '  ' + detail : ''}`);
};

/* ---------- 1. 首页有显式的 AI 按钮 ---------- */
const home = JSON.parse(
  await evalJs(`(() => {
    const btn = [...document.querySelectorAll('button')]
      .find(b => b.textContent.includes('AI 创建问卷'));
    return JSON.stringify({
      found: !!btn,
      rect: btn ? btn.getBoundingClientRect().toJSON() : null,
      text: btn ? btn.textContent.trim() : '',
      bg: btn ? getComputedStyle(btn).backgroundImage : ''
    });
  })()`),
);
check('首页存在「AI 创建问卷」按钮', home.found, home.text);
check(
  '按钮在可视区域内（未被挤出视口）',
  home.found && home.rect && home.rect.width > 80 && home.rect.top >= 0 && home.rect.top < 900,
  home.rect ? `${Math.round(home.rect.width)}x${Math.round(home.rect.height)} @ top ${Math.round(home.rect.top)}` : '',
);
check('按钮有强调色（非默认灰）', home.found && /gradient/.test(home.bg), home.bg.slice(0, 60));
await shot('ai-create-01-home-button.png');

/* ---------- 2. 点开弹窗：未配置 AI 时引导去设置 ---------- */
await evalJs(`(() => {
  const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('AI 创建问卷'));
  b.click();
  return 'clicked';
})()`);
await sleep(1200);
const dialog = JSON.parse(
  await evalJs(`(() => {
    const d = document.querySelector('.el-dialog');
    const text = d ? d.textContent : '';
    return JSON.stringify({
      open: !!d && d.offsetParent !== null,
      hasSettingsGuide: text.includes('还没有配置 AI 服务') || text.includes('想让 AI 出一份'),
      text: text.slice(0, 160)
    });
  })()`),
);
check('弹窗能打开', dialog.open);
check('未配置时给出明确引导（不是空白弹窗）', dialog.hasSettingsGuide, dialog.text.replace(/\s+/g, ' ').slice(0, 70));
await shot('ai-create-02-dialog.png');

// 关掉弹窗
await evalJs(`(() => { const c = document.querySelector('.el-dialog__headerbtn'); if (c) c.click(); return 1; })()`);
await sleep(500);

/* ---------- 3. 创建页：预设模板 ---------- */
await send('Page.navigate', { url: WEB + '/create' });
await sleep(2200);

const tpl = JSON.parse(
  await evalJs(`(() => {
    const cards = [...document.querySelectorAll('.template-card')];
    return JSON.stringify({
      count: cards.length,
      titles: cards.map(c => (c.querySelector('.template-card__title') || {}).textContent || ''),
      rect: cards[0] ? cards[0].getBoundingClientRect().toJSON() : null
    });
  })()`),
);
check('创建页显示预设模板', tpl.count >= 5, `${tpl.count} 张：${tpl.titles.join(' / ')}`);
check(
  '模板卡片排成两列且未溢出',
  tpl.rect && tpl.rect.width > 150 && tpl.rect.width < 400,
  tpl.rect ? `${Math.round(tpl.rect.width)}px 宽` : '',
);
await shot('template-01-picker.png');

/* ---------- 4. 选中模板 → 标题/备注自动填 + 提示出现 ---------- */
const beforeTitle = await evalJs(
  `(() => { const i = document.querySelector('.new-form .el-input__inner'); return i ? i.value : ''; })()`,
);
await evalJs(`(() => {
  const cards = [...document.querySelectorAll('.template-card')];
  const target = cards.find(c => c.textContent.includes('课程教学反馈')) || cards[0];
  target.click();
  return 1;
})()`);
await sleep(600);
const picked = JSON.parse(
  await evalJs(`(() => {
    const inputs = [...document.querySelectorAll('.new-form .el-input__inner')];
    const hint = document.querySelector('.template-picker__applied');
    const active = document.querySelector('.template-card.is-active');
    return JSON.stringify({
      title: inputs[0] ? inputs[0].value : '',
      remark: inputs[1] ? inputs[1].value : '',
      hint: hint ? hint.textContent.trim() : '',
      activeTitle: active ? (active.querySelector('.template-card__title')||{}).textContent : ''
    });
  })()`),
);
check('点模板后问卷名称自动填好', !!picked.title && picked.title !== beforeTitle, picked.title);
check('点模板后备注自动填好', !!picked.remark, picked.remark?.slice(0, 30));
check('选中态与提示文案正确', picked.hint.includes('已应用') && !!picked.activeTitle, picked.hint);
await shot('template-02-selected.png');

/* ---------- 5. 真实创建：题目要一起带进去 ---------- */
const created = await evalJs(`(async () => {
  const btn = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '开始创建');
  if (!btn) return JSON.stringify({ ok: false, why: 'no button' });
  btn.click();
  return JSON.stringify({ ok: true });
})()`);

// 编辑器要先拉 schema 再建协同会话，给它足够时间；轮询而不是死等固定秒数
let after = { path: '', questionCount: 0 };
for (let i = 0; i < 30; i++) {
  await sleep(1000);
  after = JSON.parse(
    await evalJs(`(() => JSON.stringify({
      path: location.pathname,
      questionCount: document.querySelectorAll('.question-wrapper').length
    }))()`),
  );
  if (/\/survey\/[a-f0-9]+\/edit/.test(after.path) && after.questionCount > 0) break;
}

check(
  '创建后跳进编辑器',
  /\/survey\/[a-f0-9]+\/edit/.test(after.path),
  after.path,
);
check('编辑器里能看到刚带进来的题目', after.questionCount >= 5, `${after.questionCount} 个题目卡片`);
await shot('template-03-created.png');

/* ---------- 6. 配好假模型后，走完 AI 创建问卷 ---------- */
{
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
  saved.json?.code === 200 ? console.log('假模型已配置') : console.log('配置失败', saved.text.slice(0, 160));

  await send('Page.navigate', { url: WEB + '/survey' });
  await sleep(2500);
  await evalJs(`(() => {
    const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('AI 创建问卷'));
    b.click(); return 1;
  })()`);
  await sleep(1500);

  const ready = JSON.parse(
    await evalJs(`(() => {
      const d = [...document.querySelectorAll('.el-dialog')].filter(x => x.offsetParent !== null)
        .find(x => x.innerText.includes('AI 创建问卷'));
      return JSON.stringify({
        hasForm: !!d && d.innerText.includes('想让 AI 出一份什么问卷'),
        hasGuide: !!d && d.innerText.includes('还没有配置 AI 服务')
      });
    })()`),
  );
  check('配好 AI 后弹窗显示出题表单', ready.hasForm && !ready.hasGuide);

  // 填主题 → 生成
  await evalJs(`(() => {
    const d = [...document.querySelectorAll('.el-dialog')].filter(x => x.offsetParent !== null)
      .find(x => x.innerText.includes('AI 创建问卷'));
    const ta = d.querySelector('textarea');
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(ta, '食堂满意度调查，想了解菜品、价格与排队体验');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    const btn = [...d.querySelectorAll('button')].find(b => b.textContent.includes('开始生成'));
    btn.click();
    return 1;
  })()`);

  let draft = { questions: 0 };
  for (let i = 0; i < 20; i++) {
    await sleep(800);
    draft = JSON.parse(
      await evalJs(`(() => {
        const d = [...document.querySelectorAll('.el-dialog')].filter(x => x.offsetParent !== null)
          .find(x => x.innerText.includes('AI 创建问卷'));
        return JSON.stringify({ questions: d ? d.querySelectorAll('.ai-question').length : 0 });
      })()`),
    );
    if (draft.questions > 0) break;
  }
  check('生成出题目草稿', draft.questions >= 2, `${draft.questions} 道`);
  await shot('ai-create-03-draft.png');

  // 用它创建 → 进编辑器且有题目
  await evalJs(`(() => {
    const d = [...document.querySelectorAll('.el-dialog')].filter(x => x.offsetParent !== null)
      .find(x => x.innerText.includes('AI 创建问卷'));
    const btn = [...d.querySelectorAll('button')].find(b => b.textContent.includes('用它创建问卷'));
    btn.click();
    return 1;
  })()`);

  let aiAfter = { path: '', questionCount: 0 };
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    aiAfter = JSON.parse(
      await evalJs(`(() => JSON.stringify({
        path: location.pathname,
        questionCount: document.querySelectorAll('.question-wrapper').length
      }))()`),
    );
    if (/\/survey\/[a-f0-9]+\/edit/.test(aiAfter.path) && aiAfter.questionCount > 0) break;
  }
  check('AI 草稿能直接建成问卷并进编辑器', /\/survey\/[a-f0-9]+\/edit/.test(aiAfter.path), aiAfter.path);
  check('建出来的问卷带着 AI 出的题', aiAfter.questionCount === draft.questions, `${aiAfter.questionCount} / ${draft.questions}`);
  await shot('ai-create-04-created.png');
}

console.log('');
const fail = results.filter((r) => !r.pass);
console.log(fail.length ? `失败 ${fail.length} / ${results.length}` : `全部通过（${results.length} 项）`);

ws.close();
edge.kill();
await mongo.close();
process.exit(fail.length ? 1 : 0);
