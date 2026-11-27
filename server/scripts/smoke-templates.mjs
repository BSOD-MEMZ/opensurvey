/**
 * 预设模板端到端：模板 → 完整题目 → createSurvey 落库 → 读回 → 发布 → 答题端 schema。
 *
 * 用法（服务端 + Mongo 已启动）：
 *   cd server && node scripts/smoke-templates.mjs
 */
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { MongoClient, ObjectId } from 'mongodb';

const require = createRequire(import.meta.url);
const { buildTemplateModules } = require('./templateBundle.cjs');

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000';
const MONGO_URL = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/';
const MONGO_DB = process.env.MONGO_DB || 'opensurvey';

const results = [];
let n = 0;
const green = (s) => `\x1b[32m${s}\x1b[0m`;
const red = (s) => `\x1b[31m${s}\x1b[0m`;
function ok(name, detail = '') {
  n++;
  results.push({ n, name, ok: true, detail });
  console.log(`${green(`[${n}] ✔ ${name}`)}${detail ? '  ' + detail : ''}`);
}
function bad(name, detail = '') {
  n++;
  results.push({ n, name, ok: false, detail });
  console.log(`${red(`[${n}] ✘ ${name}`)}  ${detail}`);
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

const mongo = new MongoClient(MONGO_URL);
await mongo.connect();
const db = mongo.db(MONGO_DB);

async function freshCaptcha() {
  const r = await api('POST', '/api/auth/captcha', { body: {} });
  const id = r.json?.data?.id || r.json?.data?.captchaId;
  if (!id) throw new Error('验证码接口未返回 id：' + r.text.slice(0, 160));
  const doc = await db.collection('captcha').findOne({ _id: new ObjectId(id) });
  if (!doc?.text) throw new Error('未从 MongoDB 读到验证码明文（检查 MONGO_URL）');
  return { id, text: doc.text };
}

const bundleFile = path.join(os.tmpdir(), `tpl-smoke-${Date.now()}.cjs`);
const { SURVEY_TEMPLATES, buildQuestionsFromSpecs } = await buildTemplateModules(bundleFile);

const cap = await freshCaptcha();
const username = 'tpl' + Date.now().toString().slice(-8);
const password = 'Tpl123456';
const reg = await api('POST', '/api/auth/register', {
  body: { username, password, captchaId: cap.id, captcha: cap.text },
});
if (reg.json?.code !== 200) throw new Error('注册失败：' + reg.text.slice(0, 200));

const cap2 = await freshCaptcha();
const login = await api('POST', '/api/auth/login', {
  body: { username, password, captchaId: cap2.id, captcha: cap2.text },
});
const token = login.json?.data?.token;
token ? ok('注册并登录', username) : bad('注册并登录', login.text.slice(0, 200));

const created = [];
for (const template of SURVEY_TEMPLATES) {
  if (!template.questions.length) continue;
  const questionList = await buildQuestionsFromSpecs(template.questions);
  const r = await api('POST', '/api/survey/createSurvey', {
    token,
    body: {
      title: template.surveyTitle || template.title,
      remark: template.remark,
      surveyType: 'normal',
      createMethod: null,
      createFrom: null,
      groupId: null,
      questionList,
    },
  });
  const id = r.json?.data?.id;
  if (!id) {
    bad(`${template.id} 创建成功`, r.text.slice(0, 240));
    continue;
  }
  created.push({ id, template, questionList });

  const conf = await api('GET', `/api/survey/getSurvey?surveyId=${id}`, { token });
  const list = conf.json?.data?.surveyConfRes?.code?.dataConf?.dataList || [];
  let issue = '';
  if (list.length !== questionList.length) {
    issue = `题数 ${list.length} != ${questionList.length}`;
  } else if (list.some((item, i) => item.type !== questionList[i].type)) {
    issue = '题型顺序走样';
  } else if (list.some((item) => !item.field)) {
    issue = '有题目没有 field';
  } else {
    const optQuestions = list.filter((item) => ['radio', 'checkbox', 'vote'].includes(item.type));
    if (optQuestions.some((item) => !item.options?.length)) issue = '选项题没有选项';
    else if (optQuestions.some((item) => item.options.some((o) => !o.hash))) issue = '选项缺 hash';
  }
  issue
    ? bad(`${template.id} 落库并读回`, issue)
    : ok(`${template.id} 落库并读回`, `${list.length} 道题`);
}

const target = created.find((c) => c.template.id === 'course-feedback') || created[0];
if (target) {
  const publish = await api('POST', '/api/survey/publishSurvey', {
    token,
    body: { surveyId: target.id },
  });
  publish.json?.code === 200 ? ok('发布问卷') : bad('发布问卷', publish.text.slice(0, 200));

  const detail = await api('GET', `/api/survey/getSurvey?surveyId=${target.id}`, { token });
  const surveyPath = detail.json?.data?.surveyMetaRes?.surveyPath;
  const renderRes = await fetch(
    `${BASE_URL}/api/responseSchema/getSchema?surveyPath=${encodeURIComponent(surveyPath)}`,
  );
  const render = await renderRes.json();
  const dataList = render?.data?.code?.dataConf?.dataList || [];

  dataList.length === target.questionList.length
    ? ok('答题端 schema 下发完整', `${dataList.length} 道题`)
    : bad('答题端 schema 下发完整', `拿到 ${dataList.length} 道，期望 ${target.questionList.length}`);

  dataList.every((item) => item.type && item.title)
    ? ok('每道题都有 type 与题干')
    : bad('每道题都有 type 与题干');

  const stars = dataList.filter((item) => item.type === 'radio-star');
  stars.length
    ? stars.every((item) => item.starMax >= 3 && item.starMax <= 10)
      ? ok('评分题分值范围正确', `${stars.length} 道`)
      : bad('评分题分值范围正确', JSON.stringify(stars.map((s) => s.starMax)))
    : ok('评分题分值范围正确', '本模板无评分题');

  const optionTypes = ['radio', 'checkbox', 'vote'];
  const withOptions = dataList.filter((item) => optionTypes.includes(item.type));
  withOptions.length && withOptions.every((item) => item.options?.length >= 2)
    ? ok('选择题选项齐备', `${withOptions.length} 道`)
    : withOptions.length
      ? bad('选择题选项齐备', JSON.stringify(withOptions.map((i) => i.options?.length)))
      : ok('选择题选项齐备', '本模板无选择题');
}

fs.unlinkSync(bundleFile);
await mongo.close();
const fail = results.filter((r) => !r.ok);
console.log('');
console.log(
  fail.length ? red(`失败 ${fail.length} / ${results.length}`) : green(`全部通过（${results.length} 项）`),
);
process.exit(fail.length ? 1 : 0);


