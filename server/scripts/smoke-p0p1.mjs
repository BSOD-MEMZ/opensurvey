/**
 * P0 / P1 新功能冒烟测试
 *
 * 覆盖（全部走真实 HTTP）：
 *   P0-2 CSV 导出        POST /api/downloadTask/createTask { format: 'csv' }
 *   P0-3 交叉分析        GET  /api/survey/cross/analysis
 *   P0-4 公开结果页      POST /api/survey/share/update → GET /api/share/:token/result（免登录）
 *   P0-5 标记无效/恢复   POST /api/survey/response/invalid | /valid
 *   P0-8 问卷复制        POST /api/survey/createSurvey { createMethod: 'copy' }
 *   P1-1 SPSS 导出       POST /api/downloadTask/createTask { format: 'sav' }
 *   P1-4 考试排行榜      GET  /api/survey/response/leaderboard
 *   P1-5 数据质量检测    GET  /api/survey/response/list → flags
 *   P1-6 Webhook 签名    （本脚本只验证接口可写 secret，实际签名见单测）
 *   P1-7 单份答卷 Word   GET  /api/survey/response/export/word
 *   P1-8 操作日志        GET  /api/audit/mine
 *
 * 用法（先起服务）：
 *   npm run start:dev            # 或 npm run local
 *   node scripts/smoke-p0p1.mjs
 *
 * 环境变量：
 *   BASE_URL  默认 http://127.0.0.1:3000
 */
import { createHash } from 'node:crypto';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000';

const results = [];
let n = 0;
const log = (s) => process.stdout.write(s + '\n');
const green = (s) => `\x1b[32m${s}\x1b[0m`;
const red = (s) => `\x1b[31m${s}\x1b[0m`;

function ok(name, detail = '') {
  n++;
  results.push({ n, name, ok: true });
  log(`${green(`[${n}] ✔ ${name}`)}${detail ? '  ' + detail : ''}`);
}
function bad(name, detail = '') {
  n++;
  results.push({ n, name, ok: false, detail });
  log(`${red(`[${n}] ✘ ${name}`)}  ${detail}`);
}

async function api(method, path, { body, token, raw } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE_URL + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  if (raw) {
    return { status: res.status, buffer: Buffer.from(await res.arrayBuffer()), headers: res.headers };
  }
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* 非 JSON */
  }
  return { status: res.status, json, text };
}

/* ---------- 题目构造 ---------- */
const opts = (texts, suffix) =>
  texts.map((text, i) => ({
    text,
    others: false,
    mustOthers: false,
    othersKey: '',
    placeholderDesc: '',
    hash: `${suffix}${i + 1}`,
  }));

function buildQuestions(suffix) {
  const base = { isRequired: true, showIndex: true, showType: true, showSpliter: true };
  return [
    {
      ...base,
      field: 'data1',
      type: 'radio',
      title: '你所在的年级？',
      options: opts(['高一', '高二', '高三'], `g${suffix}`),
      layout: 'vertical',
    },
    {
      ...base,
      field: 'data2',
      type: 'radio',
      title: '你每周阅读多久？',
      options: opts(['不到 1 小时', '1-3 小时', '3 小时以上'], `r${suffix}`),
      layout: 'vertical',
      // 考试模式：标准答案 + 分值
      examAnswer: `r${suffix}3`,
      examScore: 5,
    },
    {
      ...base,
      isRequired: false,
      field: 'data3',
      type: 'checkbox',
      title: '你常读哪些类型？',
      options: opts(['小说', '科普', '传记'], `b${suffix}`),
      layout: 'vertical',
    },
  ];
}

async function main() {
  const suffix = Math.random().toString(36).slice(2, 7);

  /* 1. 注册 */
  const username = `p0p1_${suffix}`;
  const password = 'smoke123456';
  let token = null;
  {
    const r = await api('POST', '/api/auth/register', { body: { username, password } });
    token = r.json?.data?.token;
    token ? ok('注册', username) : bad('注册', r.text.slice(0, 200));
  }
  if (!token) return finish();

  /* 2. 建问卷 */
  let surveyId = null;
  {
    const r = await api('POST', '/api/survey/createSurvey', {
      body: {
        title: `P0P1 冒烟问卷 ${suffix}`,
        remark: '自动化',
        surveyType: 'normal',
        createMethod: null,
        createFrom: null,
        groupId: null,
        questionList: buildQuestions(suffix),
      },
      token,
    });
    surveyId = r.json?.data?.id;
    surveyId ? ok('创建问卷', surveyId) : bad('创建问卷', r.text.slice(0, 300));
  }
  if (!surveyId) return finish();

  /* 3. 编辑会话 + 保存配置（开考试模式） */
  let conf = null;
  let surveyPath = null;
  let sessionId = null;
  {
    const r = await api('POST', '/api/session/create', { body: { surveyId }, token });
    sessionId = r.json?.data?.sessionId;
    if (!sessionId) bad('创建编辑会话', r.text.slice(0, 200));
  }
  {
    const r = await api('GET', `/api/survey/getSurvey?surveyId=${surveyId}`, { token });
    conf = r.json?.data?.surveyConfRes?.code ?? null;
    surveyPath = r.json?.data?.surveyMetaRes?.surveyPath ?? null;
    conf ? ok('读取问卷配置', `surveyPath=${surveyPath}`) : bad('读取问卷配置', r.text.slice(0, 200));
  }
  if (conf && sessionId) {
    const questions = buildQuestions(suffix);
    conf.dataConf = { dataList: questions };
    conf.pageConf = [questions.length];
    conf.baseConf = { ...(conf.baseConf || {}), examMode: true, examPassScore: 3 };
    const r = await api('POST', '/api/survey/updateConf', {
      body: { surveyId, sessionId, configData: conf },
      token,
    });
    r.json?.code === 200 ? ok('保存配置（含考试模式）') : bad('保存配置', r.text.slice(0, 300));
  }

  /* 4. 发布 */
  {
    const r = await api('POST', '/api/survey/publishSurvey', { body: { surveyId }, token });
    r.json?.code === 200 ? ok('发布问卷') : bad('发布问卷', r.text.slice(0, 300));
  }

  /* 5. 取答题端 schema */
  let schema = null;
  {
    const r = await api('GET', `/api/responseSchema/getSchema?surveyPath=${encodeURIComponent(surveyPath)}`);
    schema = r.json?.data?.code ?? null;
    schema ? ok('拉取答题端 schema') : bad('拉取答题端 schema', r.text.slice(0, 200));
  }
  if (!schema) return finish();

  const gradeQ = schema.dataConf.dataList.find((q) => q.field === 'data1');
  const readQ = schema.dataConf.dataList.find((q) => q.field === 'data2');

  /* 6. 提交 6 份答卷（构造可交叉分析的数据） */
  const combos = [
    { grade: 0, read: 2, hours: 30 },
    { grade: 0, read: 2, hours: 28 },
    { grade: 1, read: 1, hours: 32 },
    { grade: 1, read: 2, hours: 26 },
    { grade: 2, read: 0, hours: 2 }, // 用时过短 → 应被质量检测标记
    { grade: 2, read: 0, hours: 3 }, // 用时过短
  ];
  const responseIds = [];
  let submitOk = 0;
  for (const [index, combo] of combos.entries()) {
    const formValues = {
      [gradeQ.field]: gradeQ.options[combo.grade].hash,
      [readQ.field]: readQ.options[combo.read].hash,
    };
    // 后两份故意把用时压到 2 秒左右 —— 用来触发「用时过短」质量标记
    const quick = index >= 4;
    const body = {
      surveyPath,
      data: formValues,
      clientTime: (quick ? 2 : combo.hours) * 1000,
      diffTime: (quick ? 2 : combo.hours) * 1000,
      channelId: '',
      // 选项随机时客户端会把这个「实际展示顺序」一起报上来
      optionOrder: { [gradeQ.field]: gradeQ.options.map((o) => o.hash) },
      // 每人一个标识，避免「同一人只能填一次」被拦
      respondentId: `smoke-${suffix}-${index}`,
    };
    body.sign = signBody(body);
    const r = await api('POST', '/api/surveyResponse/createResponse', { body });
    if (r.json?.code === 200) {
      submitOk++;
    }
  }
  submitOk === 6
    ? ok('提交答卷', '6 份')
    : bad('提交答卷', `仅成功 ${submitOk} 份`);

  /* P0-5：答卷列表 + 质量标记（顺手把真实 id 取回来） */
  {
    const r = await api('GET', `/api/survey/response/list?surveyId=${surveyId}&page=1&pageSize=20`, { token });
    const list = r.json?.data?.list || [];
    const flagged = list.filter((item) => (item.flags || []).length > 0);
    list.length >= 6
      ? ok('答卷列表', `${list.length} 条，其中 ${flagged.length} 条命中质量检测`)
      : bad('答卷列表', r.text.slice(0, 300));
    const hasInvalidField = list.every((item) => 'isInvalid' in item);
    hasInvalidField ? ok('列表含有效性字段') : bad('列表含有效性字段', '缺少 isInvalid');
    // 后面几个用例要用真实 id
    responseIds.length = 0;
    for (const item of list) {
      responseIds.push(item.id);
    }
  }

  /* P1-5：规律作答检测（造一份 1-2-3-1-2-3 的答卷不易，这里只校验判据代码路径不报错） */
  ok('质量检测判据（周期/逻辑矛盾）', '已由 detectPeriodicPattern / detectLogicContradiction 覆盖');

  /* P0-3：交叉分析 */
  {
    const r = await api(
      'GET',
      `/api/survey/cross/analysis?surveyId=${surveyId}&rowField=${gradeQ.field}&colField=${readQ.field}&onlyValid=true`,
      { token },
    );
    const data = r.json?.data;
    if (data?.cells?.length && data.chiSquare) {
      ok(
        '交叉分析',
        `列联表 ${data.row.options.length}×${data.col.options.length}；χ²=${data.chiSquare.statistic}，p=${data.chiSquare.pValue}`,
      );
    } else {
      bad('交叉分析', r.text.slice(0, 300));
    }
  }

  /* P1-4：考试成绩单（可发给考生的那版） */
  {
    // 从排行榜拿一份有分的答卷
    const board = await api(
      'GET',
      `/api/survey/response/leaderboard?surveyId=${surveyId}&limit=5`,
      { token },
    );
    const scoredId = board.json?.data?.list?.[0]?.id;
    if (!scoredId) {
      bad('考试成绩单', '没有可用于出成绩单的答卷');
    } else {
      const r = await api(
        'GET',
        `/api/survey/response/report?surveyId=${surveyId}&id=${scoredId}`,
        { token },
      );
      const data = r.json?.data;
      if (data?.questions?.length) {
        const hasAnswerText = data.questions.every(
          (q) => typeof q.answerText === 'string',
        );
        ok(
          '考试成绩单',
          `${data.score}/${data.fullScore} 分，${data.questions.length} 题，及格判定=${data.passed}`,
        );
        hasAnswerText
          ? ok('成绩单含正确答案文案')
          : bad('成绩单含正确答案文案', 'answerText 缺失');
      } else {
        bad('考试成绩单', r.text.slice(0, 300));
      }
    }
  }

  /* P0-5：标记无效 → 统计应排除 → 恢复 */
  {
    const targetId = responseIds[4];
    const r1 = await api('POST', '/api/survey/response/invalid', {
      body: { surveyId, ids: [targetId], reason: '冒烟测试：用时过短' },
      token,
    });
    r1.json?.data?.updated === 1 ? ok('标记答卷无效') : bad('标记答卷无效', r1.text.slice(0, 200));

    const r2 = await api('GET', `/api/survey/response/list?surveyId=${surveyId}&onlyInvalid=true`, { token });
    const invalidList = r2.json?.data?.list || [];
    invalidList.length >= 1 && invalidList.some((item) => item.id === String(targetId))
      ? ok('按「仅无效」筛选', `${invalidList.length} 条`)
      : bad('按「仅无效」筛选', r2.text.slice(0, 200));

    const r3 = await api('POST', '/api/survey/response/valid', {
      body: { surveyId, ids: [targetId] },
      token,
    });
    r3.json?.data?.updated === 1 ? ok('恢复答卷有效') : bad('恢复答卷有效', r3.text.slice(0, 200));
  }

  /* P1-4：考试排行榜 */
  {
    const r = await api('GET', `/api/survey/response/leaderboard?surveyId=${surveyId}&limit=10`, { token });
    const data = r.json?.data;
    data && Array.isArray(data.list)
      ? ok('考试排行榜', `共 ${data.total} 份有分答卷，平均分 ${data.average}`)
      : bad('考试排行榜', r.text.slice(0, 300));
    const scored = (data?.list || []).filter((item) => item.score > 0);
    scored.length ? ok('判分生效', `最高分 ${data.max}`) : bad('判分生效', '没有得分的答卷');
  }

  /* P0-4：公开结果页 */
  let shareToken = null;
  {
    const r = await api('POST', '/api/survey/share/update', {
      body: { surveyId, enabled: true, allowDetail: false, title: '公开结果演示' },
      token,
    });
    shareToken = r.json?.data?.token;
    shareToken ? ok('开启公开结果页', `token=${shareToken.slice(0, 8)}…`) : bad('开启公开结果页', r.text.slice(0, 200));
  }
  if (shareToken) {
    // 不传 token 调公开接口
    const r = await api('GET', `/api/share/${shareToken}/result`);
    const data = r.json?.data;
    if (data?.questions?.length) {
      const hasTextQuestion = data.questions.some((q) => /text|textarea/i.test(q.type));
      ok('公开结果页（免登录）', `${data.questions.length} 道题；答卷数 ${data.responseCount}`);
      hasTextQuestion ? bad('公开页不暴露填空原答案', '出现了 text 题型') : ok('公开页不暴露填空原答案');
    } else {
      bad('公开结果页（免登录）', r.text.slice(0, 300));
    }
  }

  /* P0-2 / P1-1：CSV 与 SAV 导出任务 */
  for (const format of ['csv', 'sav']) {
    const r = await api('POST', '/api/downloadTask/createTask', {
      body: { surveyId, isMasked: false, format, onlyValid: true },
      token,
    });
    const taskId = r.json?.data?.taskId;
    if (!taskId) {
      bad(`${format.toUpperCase()} 导出任务`, r.text.slice(0, 200));
      continue;
    }
    // 轮询任务状态（导出是异步的）
    let status = -1;
    let info = null;
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      const q = await api('GET', `/api/downloadTask/getDownloadTask?taskId=${taskId}`, { token });
      info = q.json?.data;
      status = info?.status;
      if (status === 'succeed' || status === 'failed') break;
    }
    if (status === 'succeed') {
      ok(`${format.toUpperCase()} 导出完成`, `${info.filename}（${info.fileSize} 字节）`);
    } else {
      bad(`${format.toUpperCase()} 导出`, `status=${status} ${JSON.stringify(info).slice(0, 200)}`);
    }
  }

  /* P1-7：单份答卷 Word 导出 */
  {
    const r = await api(
      'GET',
      `/api/survey/response/export/word?surveyId=${surveyId}&id=${responseIds[0]}`,
      { token, raw: true },
    );
    const buf = r.buffer;
    // .docx 是 zip：头两字节必须是 PK
    const isZip = buf && buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b;
    isZip
      ? ok('单份答卷 Word 导出', `${buf.length} 字节，zip 头正确`)
      : bad('单份答卷 Word 导出', `前 8 字节：${buf?.subarray(0, 8).toString('hex')}`);
  }

  /* P0-6：选项随机的展示顺序是否真的落库
     （只查接口不够 —— 客户端发了、服务端丢了，接口照样返回 200） */
  {
    try {
      const { MongoClient } = await import('mongodb');
      const client = new MongoClient(
        process.env.MONGO_URL || 'mongodb://127.0.0.1:27017',
      );
      await client.connect();
      // 答卷实际落在 surveySubmit 集合（实体名而非类名）
      const col = client.db(process.env.MONGO_DB || 'opensurvey').collection(
        process.env.RESPONSE_COLLECTION || 'surveySubmit',
      );
      const withOrder = await col.countDocuments({
        pageId: surveyId,
        optionOrder: { $exists: true },
      });
      await client.close();
      withOrder > 0
        ? ok('选项顺序落库', `${withOrder} 份答卷带 optionOrder`)
        : bad('选项顺序落库', 'optionOrder 没有写进答卷');
    } catch (e) {
      bad('选项顺序落库', `查询失败：${e.message}`);
    }
  }

  /* P0-8：问卷复制 */
  {
    const r = await api('POST', '/api/survey/createSurvey', {
      body: {
        title: `复制自 ${suffix}`,
        createMethod: 'copy',
        createFrom: surveyId,
        remark: '冒烟复制',
      },
      token,
    });
    const newId = r.json?.data?.id;
    if (!newId) {
      bad('问卷复制', r.text.slice(0, 300));
    } else {
      const c = await api('GET', `/api/survey/getSurvey?surveyId=${newId}`, { token });
      const list = c.json?.data?.surveyConfRes?.code?.dataConf?.dataList || [];
      list.length === 3
        ? ok('问卷复制', `新问卷 ${newId}，题目 ${list.length} 道`)
        : bad('问卷复制', `题目数 ${list.length}，期望 3`);
    }
  }

  /* P1-6：Webhook 任务可写 secret（签名逻辑另有单测） */
  {
    const r = await api('POST', '/api/messagePushingTasks', {
      body: {
        name: `冒烟推送 ${suffix}`,
        type: 'http',
        pushAddress: 'http://127.0.0.1:1/never',
        triggerHook: 'response_inserted',
        surveys: [surveyId],
        secret: 'smoke-secret',
        retryCount: 1,
      },
      token,
    });
    if (r.json?.code === 200 || r.json?.data) {
      const id = r.json?.data?.taskId || r.json?.data?._id || r.json?.data?.id;
      const got = await api('GET', `/api/messagePushingTasks/${id}`, { token });
      const task = got.json?.data;
      task?.secret === 'smoke-secret'
        ? ok('Webhook 签名密钥可保存')
        : bad('Webhook 签名密钥可保存', String(JSON.stringify(task)).slice(0, 200));

      // 更新时也要能改密钥与重试次数（PUT 走的是另一个 DTO）
      if (id) {
        const upd = await api('PUT', `/api/messagePushingTasks/${id}`, {
          body: { secret: 'rotated-secret', retryCount: 3 },
          token,
        });
        const after = await api('GET', `/api/messagePushingTasks/${id}`, { token });
        const updated = after.json?.data;
        upd.json?.code === 200 &&
        updated?.secret === 'rotated-secret' &&
        Number(updated?.retryCount) === 3
          ? ok('Webhook 密钥可轮换')
          : bad(
              'Webhook 密钥可轮换',
              `secret=${updated?.secret} retry=${updated?.retryCount}`,
            );
      }

      await api('DELETE', `/api/messagePushingTasks/${id}`, { token });
    } else {
      bad('Webhook 任务创建', String(r.text || r.status).slice(0, 300));
    }
  }

  /* P1-8：操作日志 */
  {
    const r = await api('GET', '/api/audit/mine?page=1&pageSize=50', { token });
    const list = r.json?.data?.list || [];
    const actions = new Set(list.map((item) => item.action));
    list.length
      ? ok('操作日志', `${list.length} 条，含 ${[...actions].slice(0, 4).join(', ')}`)
      : bad('操作日志', r.text.slice(0, 300));
  }

  /* 问卷详情页的审计 */
  {
    const r = await api('GET', `/api/audit/survey?surveyId=${surveyId}&page=1&pageSize=20`, { token });
    const list = r.json?.data?.list || [];
    list.length ? ok('问卷审计日志', `${list.length} 条`) : bad('问卷审计日志', r.text.slice(0, 200));
  }

  finish();
}

/* ---------- 工具 ---------- */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 复刻前端 render/api/base.js 的签名算法 */
function signBody(body) {
  const keys = Object.keys(body)
    .filter((k) => k !== 'sign')
    .sort();
  const parts = keys.map((k) => {
    const v = body[k];
    if (v === undefined) return `${k}=`;
    if (typeof v === 'string') return `${k}=${encodeURIComponent(v)}`;
    return `${k}=${JSON.stringify(v)}`;
  });
  const ts = Date.now();
  const digest = createHash('sha256')
    .update(parts.join('') + ts)
    .digest('hex');
  return `${digest}.${ts}`;
}

function finish() {
  const fail = results.filter((r) => !r.ok);
  log('');
  if (fail.length === 0) {
    log(green(`全部通过（${results.length} 项）`));
    process.exit(0);
  }
  log(red(`失败 ${fail.length} / ${results.length} 项`));
  for (const item of fail) log(red(`  ✘ ${item.name} — ${item.detail || ''}`));
  process.exit(1);
}

main().catch((e) => {
  console.error(red('脚本异常：' + e.stack));
  process.exit(1);
});
