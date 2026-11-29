/**
 * 管理员面板的浏览器验收：用 CDP 驱动无头 Edge，真实登录后点一遍
 * 概览 → 用户 → 问卷 → 操作日志 → 新建用户，并验证普通用户被挡在门外。
 *
 * 用法：
 *   node scripts/ui-check-admin.mjs
 * 依赖：
 *   - 后端 3000 已启动（推荐 `npm run local`，它会打印 MONGO_URL）
 *   - 前端 8080 已启动（`cd web && npx vite --host 127.0.0.1 --port 8080`）
 *   - 本机有无头 Edge
 * 环境变量：
 *   MONGO_URL   默认 mongodb://127.0.0.1:27017/；内存版必须传 `npm run local` 打印的地址
 *   WEB_BASE    默认 http://127.0.0.1:8080
 *   API_BASE    默认 http://127.0.0.1:3000
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const WEB_BASE = process.env.WEB_BASE || 'http://127.0.0.1:8080';
const WEB = `${WEB_BASE}/management`;
const API = process.env.API_BASE || 'http://127.0.0.1:3000';
const MONGO_URL = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/';
const MONGO_DB = process.env.MONGO_DB || 'opensurvey';
const OUT_DIR = path.join(__dirname, '..', '..', 'docs', 'screenshots');
const PORT = 9600 + Math.floor(Math.random() * 300);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mongo = new MongoClient(MONGO_URL);
await mongo.connect();
const db = mongo.db(MONGO_DB);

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
  } catch {
    /* 非 JSON */
  }
  return { status: res.status, json, text };
}

const suffix = Math.random().toString(36).slice(2, 8);
const username = `uiadmin_${suffix}`;
const password = 'Ui123456';

/* ---------------- 1. 造账号：注册 → 改库提权 → 登录 ---------------- */
await api('POST', '/api/auth/register', { body: { username, password } });
const promoted = await db
  .collection('user')
  .updateOne({ username }, { $set: { role: 'admin' } });
if (promoted.matchedCount === 0) {
  throw new Error('注册后没在库里找到测试账号，检查 MONGO_URL 是否指向后端用的库');
}
const login = await api('POST', '/api/auth/login', { body: { username, password } });
const token = login.json?.data?.token;
if (!token) throw new Error('登录失败：' + login.text.slice(0, 200));

/* 造一份问卷，供「问卷」页验证列表与所有者解析 */
const surveyTitle = `UI 验收问卷 ${suffix}`;
const createSurvey = await api('POST', '/api/survey/createSurvey', {
  body: {
    title: surveyTitle,
    remark: '管理员面板 UI 验收自动创建',
    surveyType: 'normal',
    createMethod: null,
    createFrom: null,
    groupId: null,
    questionList: [],
  },
  token,
});
const surveyId = createSurvey.json?.data?.id || createSurvey.json?.data?.surveyId;
if (!surveyId) throw new Error('建问卷失败：' + createSurvey.text.slice(0, 300));

/* 造一条管理员审计（新建一个临时用户），供「操作日志」页验证 */
const tempUser = `uiadmin_${suffix}_tmp`;
const created = await api('POST', '/api/admin/users', {
  body: { username: tempUser, password: 'Temp1234!', role: 'user' },
  token,
});
if (created.json?.code !== 200) {
  throw new Error('管理员建用户失败：' + created.text.slice(0, 300));
}

/* ---------------- 2. 起无头 Edge ---------------- */
const profile = path.join(process.env.TEMP || '.', `edge-admin-${PORT}`);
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
  { stdio: 'ignore' }
);

async function target() {
  for (let i = 0; i < 80; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json());
      const t = list.find((x) => x.type === 'page' && x.webSocketDebuggerUrl);
      if (t) return t;
    } catch {
      /* 还没起来 */
    }
    await sleep(250);
  }
  throw new Error('CDP 没起来');
}
const t = await target();
const ws = new WebSocket(t.webSocketDebuggerUrl);
let msgId = 0;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
await new Promise((r) => ws.addEventListener('open', r));
const send = (method, params = {}) =>
  new Promise((res) => {
    const id = ++msgId;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (r.result?.exceptionDetails) {
    throw new Error(
      'JS 异常：' + (r.result.exceptionDetails.exception?.description || '').slice(0, 300)
    );
  }
  return r.result?.result?.value;
};
const waitFor = async (expr, timeout = 12000) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await evalJs(`(() => { try { return !!(${expr}); } catch (e) { return false; } })()`)) {
      return true;
    }
    await sleep(300);
  }
  return false;
};
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, name);
  fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'));
  return file;
};
const clickByText = (selector, text) =>
  evalJs(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .find((node) => node.textContent.trim().includes(${JSON.stringify(text)}));
    if (!el) return false;
    el.click();
    return true;
  })()`);

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? '✔' : '✘'} ${name}${detail ? '  ' + detail : ''}`);
};

await send('Page.enable');
await send('Runtime.enable');

const injectLogin = async (name, userToken) => {
  await send('Page.navigate', { url: `${WEB}/login` });
  await sleep(1200);
  await evalJs(`(() => {
    localStorage.setItem('surveyUserInfo', JSON.stringify({
      userInfo: { username: ${JSON.stringify(name)}, token: ${JSON.stringify(userToken)} },
      loginTime: Date.now()
    }));
    return 'ok';
  })()`);
};

/* ---------------- 3. 管理员：进入面板并逐页检查 ---------------- */
await injectLogin(username, token);
await send('Page.navigate', { url: `${WEB}/admin` });
const panelReady = await waitFor(
  `document.querySelector('.admin-page') && document.querySelectorAll('.kpi').length === 5`,
  20000
);
check('管理员能进入 /management/admin', panelReady, await evalJs('location.pathname'));
await sleep(1500);

const layout = JSON.parse(
  await evalJs(`(() => {
    const kpis = [...document.querySelectorAll('.kpi')];
    return JSON.stringify({
      kpiCount: kpis.length,
      kpiTexts: kpis.map((k) => k.textContent.replace(/\\s+/g, ' ').trim()).slice(0, 5),
      navAdmin: [...document.querySelectorAll('.sk-navtab')].some((n) => n.textContent.includes('管理面板')),
      innerWidth: document.querySelector('.admin-inner')?.getBoundingClientRect().width || 0,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      hero: !!document.querySelector('.admin-hero')
    });
  })()`)
);
check('概览 5 张 KPI 卡', layout.kpiCount === 5, layout.kpiTexts[0] || '');
check('KPI 有真实数字（不是占位 —）', !layout.kpiTexts.every((x) => x.includes('—')), layout.kpiTexts[2]);
check('顶栏出现「管理面板」入口', layout.navAdmin);
check('1440 宽下无横向溢出', layout.overflowX <= 1, `overflowX=${layout.overflowX}px`);
await shot('admin-01-overview.png');

/* 用户页 */
const usersReady = await waitFor(
  `document.querySelectorAll('.el-table__row').length >= 2`,
  12000
);
const usersInfo = JSON.parse(
  await evalJs(`(() => {
    const rows = [...document.querySelectorAll('.el-table__row')];
    // 精确匹配账号名：rows 里同时有「固定列」克隆出来的副本，且临时账号名带 _tmp 后缀，
    // 用 includes 会把 uiadmin_xxx_tmp 误认成 uiadmin_xxx。
    const me = rows.find((row) => {
      const nameEl = row.querySelector('.user-cell__name');
      if (!nameEl) return false;
      const firstText = [...nameEl.childNodes].find(
        (node) => node.nodeType === 3 && node.textContent.trim()
      );
      return firstText && firstText.textContent.trim() === ${JSON.stringify(username)};
    });
    return JSON.stringify({
      rowCount: rows.length,
      foundMe: !!me,
      meText: me ? me.textContent.replace(/\\s+/g, ' ').trim().slice(0, 80) : '',
      hasAdminTag: me ? me.textContent.includes('管理员') : false,
      hasSelfTag: me ? me.textContent.includes('你') : false
    });
  })()`)
);
check('用户表格加载出数据', usersReady && usersInfo.rowCount >= 2, `${usersInfo.rowCount} 行`);
check('管理员自己出现在列表里并标记角色/自己', usersInfo.foundMe && usersInfo.hasAdminTag && usersInfo.hasSelfTag, usersInfo.meText);
await shot('admin-02-users.png');

/* 新建用户弹窗 */
const opened = await clickByText('.admin-toolbar button', '新建用户');
await sleep(700);
const dialogInfo = JSON.parse(
  await evalJs(`(() => {
    const d = document.querySelector('.el-dialog');
    const text = d ? d.textContent.replace(/\\s+/g, ' ').trim() : '';
    const labels = d ? [...d.querySelectorAll('.el-form-item__label')].map((x) => x.textContent.trim()) : [];
    return JSON.stringify({ open: !!d, labels, hasRole: text.includes('普通用户') && text.includes('管理员') });
  })()`)
);
check('「新建用户」弹窗能打开', opened && dialogInfo.open, dialogInfo.labels.join('/'));
check('弹窗包含角色选择', dialogInfo.hasRole);
await shot('admin-03-create-user.png');
await clickByText('.el-dialog__footer button', '取消');
await sleep(500);

/* 问卷页 */
await clickByText('.el-tabs__item', '问卷');
await sleep(1500);
const surveysInfo = JSON.parse(
  await evalJs(`(() => {
    const rows = [...document.querySelectorAll('.el-table__row')];
    const target = rows.find((r) => r.textContent.includes(${JSON.stringify(surveyTitle)}));
    return JSON.stringify({
      found: !!target,
      text: target ? target.textContent.replace(/\\s+/g, ' ').trim().slice(0, 100) : '',
      hasOwner: target ? target.textContent.includes(${JSON.stringify(username)}) : false
    });
  })()`)
);
check('问卷页能搜到刚创建的问卷', surveysInfo.found);
check('问卷行显示所有者账号', surveysInfo.hasOwner, surveysInfo.text);
await shot('admin-04-surveys.png');

/* 操作日志页 */
await clickByText('.el-tabs__item', '操作日志');
await sleep(1500);
const auditInfo = JSON.parse(
  await evalJs(`(() => {
    const rows = [...document.querySelectorAll('.el-table__row')];
    const text = rows.map((r) => r.textContent).join(' ');
    return JSON.stringify({
      rowCount: rows.length,
      hasCreate: text.includes('管理员新建用户'),
      hasActor: text.includes(${JSON.stringify(username)})
    });
  })()`)
);
check('操作日志里有管理员动作', auditInfo.rowCount > 0 && auditInfo.hasCreate, `${auditInfo.rowCount} 行`);
check('操作日志记录操作人', auditInfo.hasActor);
await shot('admin-05-audit.png');

/* ---------------- 4. 普通用户：入口不显示、直达被重定向 ---------------- */
const normalName = `uiadmin_${suffix}_normal`;
await api('POST', '/api/auth/register', { body: { username: normalName, password } });
const normalLogin = await api('POST', '/api/auth/login', {
  body: { username: normalName, password },
});
const normalToken = normalLogin.json?.data?.token;
await injectLogin(normalName, normalToken);
await send('Page.navigate', { url: `${WEB}/admin` });
await sleep(3000);
const normalState = JSON.parse(
  await evalJs(`(() => JSON.stringify({
    path: location.pathname,
    hasAdminNav: [...document.querySelectorAll('.sk-navtab')].some((n) => n.textContent.includes('管理面板')),
    hasAdminPage: !!document.querySelector('.admin-page'),
    toast: document.querySelector('.el-message')?.textContent?.trim() || ''
  }))()`)
);
check('普通用户顶栏看不到管理入口', !normalState.hasAdminNav);
check('普通用户直达 /admin 被重定向', !normalState.hasAdminPage && /\/survey/.test(normalState.path), normalState.path);
await shot('admin-06-normal-redirect.png');

/* ---------------- 收尾 ---------------- */
await api('DELETE', `/api/admin/users/${created.json.data.id}`, { token }).catch(() => {});
edge.kill();
await mongo.close();

const passed = results.filter((r) => r.pass).length;
console.log(`\n管理员面板 UI 验收：${passed}/${results.length} 项通过`);
if (passed < results.length) {
  results.filter((r) => !r.pass).forEach((r) => console.log(`  ✘ ${r.name} → ${r.detail}`));
  process.exit(1);
}
