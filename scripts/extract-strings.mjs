#!/usr/bin/env node
/**
 * 盘点仓库里「用户可见字符串」与「发给 AI 的提示词」，生成可审查 / 可翻译的 CSV。
 *
 * 用法：
 *   node scripts/extract-strings.mjs
 *
 * 设计原则：
 *   1. 零第三方依赖，不引入 Vue 编译器；.vue 用「script / style 遮罩 + 模板扫描」处理。
 *   2. 先做轻量词法扫描（跳过注释、识别字符串 / 模板字符串 / 正则），再做分类。
 *   3. 行号统一在扫描结束后按绝对字符下标换算，避免多段扫描时行号漂移。
 *   4. 可重复运行：每次覆盖 docs/26-用户可见字符串与AI提示词清单.csv。
 *
 * 输出编码 UTF-8 带 BOM（Excel 打开中文不乱码），字段按 RFC4180 规则转义。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------------------
// 路径与常量
// ---------------------------------------------------------------------------

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..');
const WEB_DIR = path.join(ROOT, 'web', 'src');
const SERVER_DIR = path.join(ROOT, 'server', 'src');
const OUT_FILE = path.join(
  ROOT,
  'docs',
  '26-用户可见字符串与AI提示词清单.csv',
);

const WEB_EXTS = new Set(['.vue', '.js', '.ts', '.jsx', '.tsx', '.html']);
const SERVER_EXTS = new Set(['.ts']);
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.git',
]);

/** 分类顺序 = CSV 排序顺序 */
const CATEGORY_ORDER = [
  '前端-界面文案',
  '前端-提示消息',
  '前端-状态与枚举',
  '后端-错误提示',
  'AI-系统提示词',
  'AI-用户提示词',
];

/** AI 任务元信息：备注里的「任务类型 + 触发接口 / 场景」 */
const AI_TASK_META = {
  'survey.clean': {
    label: '问卷体检',
    api: 'POST /api/ai/survey/clean',
    scene: '编辑器「AI 体检」',
  },
  'data.insight': {
    label: '数据洞察',
    api: 'POST /api/ai/data/insight',
    scene: '分析页「AI 洞察」',
  },
  'text.coding': {
    label: '开放题编码',
    api: 'POST /api/ai/text/coding',
    scene: '分析页「开放题主题编码」',
  },
  'survey.generate': {
    label: '生成问卷',
    api: 'POST /api/ai/survey/generate',
    scene: '创建页「AI 生成问卷」',
  },
  'style.css': {
    label: '生成皮肤 CSS',
    api: 'POST /api/ai/style/css',
    scene: '皮肤设置「AI 生成 CSS」',
  },
  ping: {
    label: '连通性测试',
    api: 'POST /api/ai/config/ping',
    scene: '「AI 设置」里的测试连接',
  },
};

/** server/src/enums/ai.ts 里 AI_TASK 枚举名 → 任务 key */
const AI_TASK_ENUM_TO_KEY = {
  SURVEY_CLEAN: 'survey.clean',
  DATA_INSIGHT: 'data.insight',
  TEXT_CODING: 'text.coding',
  SURVEY_GENERATE: 'survey.generate',
  STYLE_CSS: 'style.css',
  PING: 'ping',
};

/**
 * 六个任务的「完整 user prompt 模板」。
 *
 * 代码里是在 `const user = [...]` 中按顺序拼字符串，这里按同样的顺序整理成
 * 人类可读的模板：${...} 是实际传入的变量，〔条件：…〕是条件分支说明。
 * 片段行（逐字符串字面量）仍会照常输出，方便逐条核对与翻译。
 */
const FULL_USER_PROMPTS = [
  {
    fn: 'cleanSurvey',
    task: 'survey.clean',
    template: [
      '问卷标题：${问卷标题}',
      '共 ${题目总数} 道题：',
      '${题目摘要 JSON（每题 index / field / type / title / isRequired / options / matrixRows / conditional）}',
      '',
      '〔条件：本次送检题数少于总题数时，标题行写成「共 ${题目总数} 道题（本次送检前 ${送检题数} 道）：」〕',
    ].join('\n'),
  },
  {
    fn: 'analyzeData',
    task: 'data.insight',
    template: [
      '问卷标题：${问卷标题}',
      '有效样本量：${有效样本量} 份',
      '统计题数：${统计题数}',
      '',
      '各题统计：',
      '${各题统计 JSON（title / type / options[{text,count,percent}] / summary）}',
      '',
      '〔条件：调用时传了 crossResult 才追加下面这段〕',
      '额外的交叉分析（行 × 列）：',
      '${交叉分析 JSON（row / col / sampleSize / chiSquare / rowTotals[{text,count}]）}',
    ].join('\n'),
  },
  {
    fn: 'codeTextAnswers',
    task: 'text.coding',
    template: [
      '题目：${题目}',
      '共有 ${有效回答数} 条有效回答（已做手机号/身份证/邮箱脱敏）：',
      '${回答数组 JSON（[{index, text}]）}',
    ].join('\n'),
  },
  {
    fn: 'generateStyleCss',
    task: 'style.css',
    template: [
      '问卷标题：${问卷标题}',
      '〔条件：有主题色时追加〕当前主题色：${主题色}',
      '想要的风格：${风格描述}',
      '',
      '〔条件：传了现有自定义 CSS 才追加下面这段〕',
      '现有的自定义 CSS（请在它的基础上调整，不要推翻重写）：',
      '${现有 CSS（截断到 3000 字符）}',
    ].join('\n'),
  },
  {
    fn: 'ping',
    task: 'ping',
    template: '请只回复两个字：可用',
  },
  {
    fn: 'generateSurvey',
    task: 'survey.generate',
    template: [
      '主题：${主题}',
      '〔条件：填写了调查对象时追加〕调查对象：${调查对象}',
      '期望题数：${目标题数} 道左右',
    ].join('\n'),
  },
];

/** 按当前源码定位每个完整模板的起始行号 */
function buildFullPromptOccurrences() {
  const rel = 'server/src/modules/ai/services/aiAnalysis.service.ts';
  const abs = path.join(ROOT, rel);
  const src = fs.readFileSync(abs, 'utf8');
  const lineStarts = buildLineStarts(src);
  const sites = new Map();
  for (const [bracket] of findUserPromptRegions(src)) {
    sites.set(lastFunctionName(src, bracket), lineOf(lineStarts, bracket));
  }
  const pingIndex = src.indexOf('请只回复两个字');
  if (pingIndex !== -1) sites.set('ping', lineOf(lineStarts, pingIndex));

  const occurrences = [];
  FULL_USER_PROMPTS.forEach((spec, order) => {
    const line = sites.get(spec.fn);
    if (!line) return;
    const meta = AI_TASK_META[spec.task];
    occurrences.push({
      value: spec.template,
      rel,
      line,
      index: 0,
      category: 'AI-用户提示词',
      note: `完整 user prompt 模板（由 ${spec.fn} 拼接）｜任务 ${spec.task}（${meta.label}）｜触发 ${meta.api}，${meta.scene}`,
      synthetic: true,
      completeOrder: order,
    });
  });
  return occurrences;
}

/** aiAnalysis.service.ts 的方法名 → 任务 key */
const AI_FN_TO_KEY = {
  cleanSurvey: 'survey.clean',
  analyzeData: 'data.insight',
  codeTextAnswers: 'text.coding',
  generateSurvey: 'survey.generate',
  generateStyleCss: 'style.css',
  ping: 'ping',
};

/** 前端「状态与枚举」文件（题型名、投放状态等） */
const FRONT_ENUM_FILES = [
  /^web\/src\/management\/enums\//,
  /^web\/src\/common\/typeEnum\.ts$/,
  /questionMenuConfig\.js$/,
];

const HAN_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

// ---------------------------------------------------------------------------
// 基础工具
// ---------------------------------------------------------------------------

function toPosix(p) {
  return p.split(path.sep).join('/');
}

function walkFiles(dir, exts, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('__test')) continue;
      walkFiles(full, exts, out);
      continue;
    }
    if (!entry.isFile()) continue;
    if (!exts.has(path.extname(entry.name))) continue;
    if (/\.(spec|test)\.[cm]?[jt]sx?$/.test(entry.name)) continue;
    if (entry.name.endsWith('.d.ts')) continue;
    out.push(full);
  }
  return out;
}

function buildLineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

/** 绝对下标 → 1-based 行号（二分） */
function lineOf(starts, index) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

function hasHan(value) {
  return HAN_RE.test(value);
}

function collapseWs(value) {
  return String(value).replace(/\s+/g, ' ').trim();
}

function normalizeBefore(before) {
  // before 截到「字符串内容」起点，末尾会带上开引号 / 反引号；去掉后再判断调用上下文
  return String(before)
    .replace(/\s+/g, ' ')
    .trimEnd()
    .replace(/['"`]$/, '')
    .trimEnd();
}

function mergeIntervals(intervals) {
  if (!intervals.length) return [];
  const sorted = intervals
    .filter(([a, b]) => b >= a)
    .sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const [a, b] of sorted) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged;
}

function overlapsAny(intervals, start, end) {
  // intervals 已合并；用二分找可能重叠的段
  let lo = 0;
  let hi = intervals.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [a, b] = intervals[mid];
    if (end <= a) hi = mid - 1;
    else if (start >= b) lo = mid + 1;
    else return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 轻量词法：跳过注释 / 识别字符串与模板字符串
// ---------------------------------------------------------------------------

function skipQuoted(src, start) {
  const quote = src[start];
  let i = start + 1;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === quote) return i + 1;
    i++;
  }
  return src.length;
}

function skipTemplateLiteral(src, start) {
  let i = start + 1;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === '`') return i + 1;
    if (c === '$' && src[i + 1] === '{') {
      i = findMatchingPair(src, i + 1, '{', '}') + 1;
      continue;
    }
    i++;
  }
  return src.length;
}

function looksLikeRegexStart(prevSig, prevWord) {
  if (prevSig === '') return true;
  // 注意：不含 '<'，否则 JSX 闭合标签会被误判成正则
  if ('=(,:[!&|?{};+-*%^~'.includes(prevSig)) return true;
  return /^(return|typeof|case|in|of|new|delete|void|instanceof|do|else|yield|await)$/.test(
    prevWord,
  );
}

/** 从 start 的 / 开始跳过一个正则字面量（含 flags） */
function skipRegexLiteral(src, start) {
  let i = start + 1;
  let inClass = false;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) {
      i++;
      break;
    } else if (c === '\n') break;
    i++;
  }
  while (i < src.length && /[a-z]/i.test(src[i])) i++;
  return i;
}

/** 找配对的括号；跳过字符串、模板字符串、注释、正则 */
function findMatchingPair(src, pos, open, close) {
  let depth = 0;
  let i = pos;
  let prevSig = '';
  let prevWord = '';

  while (i < src.length) {
    const c = src[i];

    if (/\s/.test(c)) {
      i++;
      continue;
    }

    if (c === '"' || c === "'") {
      i = skipQuoted(src, i);
      prevSig = 'x';
      prevWord = '';
      continue;
    }
    if (c === '`') {
      i = skipTemplateLiteral(src, i);
      prevSig = 'x';
      prevWord = '';
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i + 2);
      i = nl === -1 ? src.length : nl;
      prevSig = '';
      prevWord = '';
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length : end + 2;
      prevSig = '';
      prevWord = '';
      continue;
    }
    if (c === '/' && looksLikeRegexStart(prevSig, prevWord)) {
      i = skipRegexLiteral(src, i);
      prevSig = 'x';
      prevWord = '';
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /[\w$]/.test(src[j])) j++;
      prevWord = src.slice(i, j);
      prevSig = 'x';
      i = j;
      continue;
    }

    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return i;
    }
    prevSig = c;
    prevWord = '';
    i++;
  }
  return src.length - 1;
}

/**
 * 扫描一段 JS / TS 代码，返回所有字符串字面量。
 * - indexOffset：这段代码在整份文件里的起始下标，用于还原行号。
 * - 模板字符串的 `${...}` 保留原样；同时会递归扫描 `${}` 里的字符串。
 */
function scanScript(src, options = {}) {
  const indexOffset = options.indexOffset || 0;
  const allowRegex = options.allowRegex !== false;
  const occurrences = [];
  const covered = [];
  const len = src.length;
  let i = 0;
  let prevSig = '';
  let prevWord = '';

  function pushOccurrence(contentStart, contentEnd, kind) {
    occurrences.push({
      value: src.slice(contentStart, contentEnd),
      index: indexOffset + contentStart,
      before: src.slice(Math.max(0, contentStart - 240), contentStart),
      kind,
    });
    covered.push([indexOffset + contentStart, indexOffset + contentEnd]);
  }

  function readQuoted(quote) {
    const start = i;
    const contentStart = i + 1;
    let j = contentStart;
    while (j < len) {
      const c = src[j];
      if (c === '\\') {
        j += 2;
        continue;
      }
      if (c === quote) {
        pushOccurrence(contentStart, j, 'string');
        i = j + 1;
        prevSig = 'x';
        prevWord = '';
        return;
      }
      if (c === '\n') break; // 普通字符串不跨行：更像是撇号/引号误判
      j++;
    }
    // 没闭合就只跳过这个引号，避免把后面大片代码吞掉
    i = start + 1;
    prevSig = quote;
    prevWord = '';
  }

  function readTemplate() {
    const start = i;
    const contentStart = i + 1;
    let j = contentStart;
    while (j < len) {
      const c = src[j];
      if (c === '\\') {
        j += 2;
        continue;
      }
      if (c === '`') {
        pushOccurrence(contentStart, j, 'template');
        i = j + 1;
        prevSig = 'x';
        prevWord = '';
        return;
      }
      if (c === '$' && src[j + 1] === '{') {
        const end = findMatchingPair(src, j + 1, '{', '}');
        const inner = scanScript(src.slice(j + 2, end), {
          indexOffset: indexOffset + j + 2,
          allowRegex,
        });
        occurrences.push(...inner.occurrences);
        covered.push(...inner.covered);
        j = end + 1;
        continue;
      }
      j++;
    }
    pushOccurrence(contentStart, len, 'template');
    i = len;
    prevSig = 'x';
    prevWord = '';
  }

  function regexAllowed() {
    return allowRegex && looksLikeRegexStart(prevSig, prevWord);
  }

  function readRegex() {
    const start = i;
    i = skipRegexLiteral(src, i);
    covered.push([indexOffset + start, indexOffset + i]);
    prevSig = 'x';
    prevWord = '';
  }

  while (i < len) {
    const c = src[i];

    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') {
      i++;
      continue;
    }

    if (c === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i + 2);
      const end = nl === -1 ? len : nl;
      covered.push([indexOffset + i, indexOffset + end]);
      i = end;
      prevSig = '';
      prevWord = '';
      continue;
    }

    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end === -1 ? len : end + 2;
      covered.push([indexOffset + i, indexOffset + stop]);
      i = stop;
      prevSig = '';
      prevWord = '';
      continue;
    }

    if (c === '/' && regexAllowed()) {
      readRegex();
      continue;
    }

    if (c === '"' || c === "'") {
      // don't / it's 这类撇号不当字符串起始
      if (
        c === "'" &&
        /[A-Za-z0-9]/.test(src[i - 1] || '') &&
        /[A-Za-z]/.test(src[i + 1] || '')
      ) {
        i++;
        continue;
      }
      readQuoted(c);
      continue;
    }

    if (c === '`') {
      readTemplate();
      continue;
    }

    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (j < len && /[\w$]/.test(src[j])) j++;
      prevWord = src.slice(i, j);
      prevSig = 'x';
      i = j;
      continue;
    }

    prevSig = c;
    prevWord = '';
    i++;
  }

  return { occurrences, covered };
}

// ---------------------------------------------------------------------------
// .vue：script 段扫描 + template 段扫描
// ---------------------------------------------------------------------------

function parseTag(src, lt) {
  const len = src.length;
  let i = lt + 1;
  if (src[i] === '/') {
    const gt = src.indexOf('>', i);
    return { end: gt === -1 ? len : gt + 1, attrs: [] };
  }

  // 标签名
  while (i < len && !/[\s/>]/.test(src[i])) i++;

  const attrs = [];
  while (i < len) {
    while (i < len && /\s/.test(src[i])) i++;
    if (i >= len) break;
    if (src[i] === '>') {
      i++;
      break;
    }
    if (src[i] === '/' && src[i + 1] === '>') {
      i += 2;
      break;
    }

    const nameStart = i;
    while (i < len && !/[\s=/>]/.test(src[i])) i++;
    const name = src.slice(nameStart, i);
    if (!name) {
      i++;
      continue;
    }

    while (i < len && /\s/.test(src[i])) i++;
    if (src[i] !== '=') {
      attrs.push({ name, value: null });
      continue;
    }

    i++; // =
    while (i < len && /\s/.test(src[i])) i++;
    const quote = src[i];
    if (quote === '"' || quote === "'") {
      const valueStart = i + 1;
      let valueEnd = src.indexOf(quote, valueStart);
      if (valueEnd === -1) valueEnd = len;
      attrs.push({
        name,
        value: src.slice(valueStart, valueEnd),
        valueStart,
        valueEnd,
      });
      i = Math.min(valueEnd + 1, len);
      continue;
    }

    // 未加引号的属性值
    const valueStart = i;
    while (i < len && !/[\s>]/.test(src[i])) i++;
    attrs.push({ name, value: src.slice(valueStart, i), valueStart, valueEnd: i });
  }

  return { end: i, attrs };
}

/** 纯文本节点：合并空白后收集，跳过纯空白 / 纯符号 */
function capturePlainText(src, start, end) {
  const raw = src.slice(start, end);
  const value = collapseWs(raw);
  if (!value || !hasHan(value)) return [];
  const lead = raw.search(/\S/);
  return [
    {
      value,
      index: start + (lead === -1 ? 0 : lead),
      before: src.slice(Math.max(0, start - 40), start),
      origin: 'template-text',
      attr: null,
    },
  ];
}

function scanVueTemplate(src) {
  const occurrences = [];
  const len = src.length;
  let i = 0;

  while (i < len) {
    const lt = src.indexOf('<', i);
    const mustacheStart = src.indexOf('{{', i);

    // 插值必须先于标签处理：表达式里可能出现 "p < 0.05" 这类小于号
    if (mustacheStart !== -1 && (lt === -1 || mustacheStart < lt)) {
      occurrences.push(...capturePlainText(src, i, mustacheStart));
      const close = src.indexOf('}}', mustacheStart + 2);
      const exprEnd = close === -1 ? len : close;
      const exprStart = mustacheStart + 2;
      const inner = scanScript(src.slice(exprStart, exprEnd), {
        indexOffset: exprStart,
      });
      for (const occ of inner.occurrences) {
        occ.origin = 'template-expr';
        occ.attr = null;
        occurrences.push(occ);
      }
      i = close === -1 ? len : close + 2;
      continue;
    }

    const textEnd = lt === -1 ? len : lt;
    if (textEnd > i) occurrences.push(...capturePlainText(src, i, textEnd));
    if (lt === -1) break;

    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }

    const tag = parseTag(src, lt);
    for (const attr of tag.attrs) {
      if (!attr.value) continue;
      const name = attr.name;
      const dynamic = /^(?::|v-bind:|@|v-on:|#|v-slot:)/.test(name);

      if (dynamic) {
        const inner = scanScript(attr.value, { indexOffset: attr.valueStart });
        for (const occ of inner.occurrences) {
          occ.origin = 'template-expr';
          occ.attr = name;
          occurrences.push(occ);
        }
        continue;
      }

      if (!hasHan(attr.value)) continue;
      const value = collapseWs(attr.value);
      if (!value) continue;
      const lead = attr.value.search(/\S/);
      occurrences.push({
        value,
        index: attr.valueStart + (lead === -1 ? 0 : lead),
        before: `${name}=`,
        origin: 'template-attr',
        attr: name,
      });
    }

    i = tag.end;
  }

  return occurrences;
}

function scanVueFile(src) {
  const masked = src.split('');
  const occurrences = [];
  const blockRe = /<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;

  while ((m = blockRe.exec(src)) !== null) {
    const tag = m[1].toLowerCase();
    const inner = m[2];
    const innerStart = m.index + m[0].indexOf('>') + 1;

    if (tag === 'script') {
      const result = scanScript(inner, { indexOffset: innerStart });
      occurrences.push(...result.occurrences);
    }

    // 用空格遮罩 script / style，保留换行以维持行号
    for (let k = innerStart; k < innerStart + inner.length; k++) {
      if (masked[k] !== '\n') masked[k] = ' ';
    }
  }

  occurrences.push(...scanVueTemplate(masked.join('')));
  return occurrences;
}

// ---------------------------------------------------------------------------
// .jsx / .tsx：JS 扫描 + 未被字符串/注释覆盖的 JSX 文本
// ---------------------------------------------------------------------------

function scanUncoveredText(src, covered) {
  const intervals = mergeIntervals(covered);
  const occurrences = [];
  const re = /[^<>{}]*[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff][^<>{}]*/g;
  let m;

  while ((m = re.exec(src)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsAny(intervals, start, end)) continue;

    const raw = m[0];
    const value = collapseWs(raw);
    if (!value) continue;
    if (/^[)\]};,.:=+\-*/%!?&|<>]+$/.test(value)) continue;

    const lead = raw.search(/\S/);
    occurrences.push({
      value,
      index: start + (lead === -1 ? 0 : lead),
      before: '',
      origin: 'jsx-text',
      attr: null,
    });
  }

  return occurrences;
}

function scanJsxFile(src) {
  const { occurrences, covered } = scanScript(src);
  for (const occ of occurrences) occ.origin = 'script';
  occurrences.push(...scanUncoveredText(src, covered));
  return occurrences;
}

// ---------------------------------------------------------------------------
// AI 提示词定位
// ---------------------------------------------------------------------------

function lastFunctionName(src, index) {
  const head = src.slice(0, index);
  const re = /async\s+([A-Za-z_$][\w$]*)\s*\(/g;
  let name = '';
  let m;
  while ((m = re.exec(head)) !== null) name = m[1];
  return name;
}

function findAiSystemBlock(src) {
  const marker = /export\s+const\s+AI_SYSTEM_PROMPTS[^=]*=/.exec(src);
  if (!marker) return null;
  const brace = src.indexOf('{', marker.index + marker[0].length);
  if (brace === -1) return null;
  return {
    start: brace,
    end: findMatchingPair(src, brace, '{', '}'),
  };
}

function findUserPromptRegions(src) {
  const regions = [];
  const re = /const\s+user\s*=\s*\[/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const bracket = src.indexOf('[', m.index);
    if (bracket === -1) continue;
    const end = findMatchingPair(src, bracket, '[', ']');
    regions.push([bracket, end]);
  }
  return regions;
}

/** 整份文件都不是文案（例如敏感信息检测词表） */
const NON_COPY_FILES = [
  /^server\/src\/securityPlugin\/responseSecurityPlugin\/utils\.ts$/,
];

/** Swagger 文档里的 description / summary 不是用户可见文案 */
function findApiDocRegions(src) {
  const regions = [];
  const re = /@Api[A-Za-z]*\s*\(/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const paren = src.indexOf('(', m.index);
    if (paren === -1) continue;
    regions.push([m.index, findMatchingPair(src, paren, '(', ')')]);
  }
  return regions;
}

/** 后端返回给前端的「动作名 / 状态名」映射 */
function findLabelMapRegions(src) {
  const regions = [];
  const re = /export\s+const\s+(?:ACTION_NAME|AUDIT_\w*NAME|\w*_TEXT)\s*[^=]*=\s*\{/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const brace = src.indexOf('{', m.index);
    if (brace === -1) continue;
    regions.push([brace, findMatchingPair(src, brace, '{', '}')]);
  }
  return regions;
}

/** 分词停用词表：代码数据，不是用户可见文案 */
function findStopWordRegions(src) {
  const regions = [];
  const re = /(?:STOP_?WORDS?|stop_?words?)\s*=\s*(?:new\s+Set\s*\(\s*)?\[/gi;
  let m;
  while ((m = re.exec(src)) !== null) {
    const bracket = src.indexOf('[', m.index);
    if (bracket === -1) continue;
    regions.push([bracket, findMatchingPair(src, bracket, '[', ']')]);
  }
  return regions;
}

/** 给单文件里的 occurrence 打上 AI 提示词标记 */
function markAiPrompts(rel, src, occurrences) {
  // 1) server/src/enums/ai.ts：AI_SYSTEM_PROMPTS 里的模板字符串
  if (rel === 'server/src/enums/ai.ts') {
    const block = findAiSystemBlock(src);
    if (block) {
      const taskRe = /\[AI_TASK\.([A-Z_]+)\]/g;
      const tasks = [];
      let m;
      while ((m = taskRe.exec(src)) !== null) {
        if (m.index < block.start || m.index > block.end) continue;
        tasks.push({ index: m.index, key: AI_TASK_ENUM_TO_KEY[m[1]] });
      }
      for (const occ of occurrences) {
        if (occ.index <= block.start || occ.index >= block.end) continue;
        let key = null;
        for (const task of tasks) {
          if (task.index < occ.index) key = task.key;
        }
        if (key) occ.aiSystemTask = key;
      }
    }
  }

  // 2) aiAnalysis.service.ts：const user = [...] 区域 + system/user 字段
  if (rel.endsWith('/modules/ai/services/aiAnalysis.service.ts')) {
    const regions = findUserPromptRegions(src);
    for (const occ of occurrences) {
      const fn = lastFunctionName(src, occ.index);
      occ.aiFn = fn;
      const taskKey = AI_FN_TO_KEY[fn] || null;
      const inUserRegion = regions.some(
        ([start, end]) => occ.index > start && occ.index < end,
      );
      if (inUserRegion && taskKey) {
        occ.aiUserTask = taskKey;
        continue;
      }
      const tail = normalizeBefore(occ.before);
      if (/\bsystem\s*:\s*$/.test(tail) && taskKey) occ.aiSystemTask = taskKey;
      if (/\buser\s*:\s*$/.test(tail) && taskKey) occ.aiUserTask = taskKey;
    }
  }

  // 3) 其他 server::ai 模块：兜底识别 system / user 字段
  if (rel.startsWith('server/src/modules/ai/') && rel.endsWith('.ts')) {
    for (const occ of occurrences) {
      if (occ.aiSystemTask || occ.aiUserTask) continue;
      const tail = normalizeBefore(occ.before);
      if (/\bsystem\s*:\s*$/.test(tail)) occ.aiSystemTask = 'ping';
      if (/\buser\s*:\s*$/.test(tail)) occ.aiUserTask = 'ping';
    }
  }
}

// ---------------------------------------------------------------------------
// 分类
// ---------------------------------------------------------------------------

function isLogContext(before) {
  const tail = normalizeBefore(before);
  // 兼容 logger?.info?.( 这种可选链写法
  return /(?:console|logger)\s*\??\.\s*(?:log|debug|info|warn|error|trace|verbose)\s*\??\.?\s*\([^()]*$/.test(
    tail,
  );
}

function isMessageCall(before) {
  const tail = normalizeBefore(before);
  if (
    /(?:ElMessage(?:Box)?|ElNotification|MessageBox|notify|toast)\s*(?:\.\s*(?:success|error|warning|info|confirm|alert|prompt|close)\s*)?\($/.test(
      tail,
    )
  ) {
    return true;
  }
  if (/(?:message|msg|errmsg)\s*:\s*$/.test(tail)) return true;
  if (/\bthrow\s+new\s+Error\s*\(\s*$/.test(tail)) return true;
  return false;
}

function isFrontEnumFile(rel) {
  return FRONT_ENUM_FILES.some((re) => re.test(rel));
}

function isStateKeyContext(before) {
  const tail = normalizeBefore(before);
  return /(?:^|[\s,{;])(?:state|status|stateText|statusText|typeText|typeName|levelText|stateName)\s*:\s*$/.test(
    tail,
  );
}

/** 界面上的标签 / 占位符 / 默认值，不是提示消息 */
function isUiKeyContext(before) {
  const tail = normalizeBefore(before);
  if (
    /(?:^|[\s,{])(?:default|defaultValue|text|label|title|placeholder|description|hint|tip)\s*:\s*$/.test(
      tail,
    )
  ) {
    return true;
  }
  if (
    /(?:^|[\s{,])(?:placeholder|label|title|alt|content|hint|description|empty-text|active-text|inactive-text|start-placeholder|end-placeholder|element-loading-text)\s*=\s*$/.test(
      tail,
    )
  ) {
    return true;
  }
  return false;
}

function looksLikeNotice(value) {
  if (
    /^(?:请|请先|请勿)/.test(value) &&
    /(?:输入|选择|填写|上传|导入|登录|保存|删除|提交|设置|描述)/.test(value)
  ) {
    return true;
  }
  return /(?:失败|错误|异常|不能|无法|不支持|不存在|已过期)/.test(value);
}

/** 「成功 / 失败」这类单字状态，通常出现在表格状态列 */
/** 服务端返回给前端、带「出错了」语义的文案 */
const BACKEND_ERROR_RE =
  /(失败|错误|异常|无效|不存在|不能|无法|不支持|请先|请登录|请添加|缺少|未配置|未注册|已过期|超时|有误|不正确|已停用|已删除|已关闭|配额已满|超出|不通过|校验失败|没有权限|未授权|已存在)/;

function isBackendLabelContext(before) {
  const tail = normalizeBefore(before);
  return /(?:^|[\s,{])(?:label|name|typeText|statusText|stateText|themeName|invalidReason|title)\s*:\s*$/.test(
    tail,
  );
}

const STATUS_WORDS = new Set([
  '成功',
  '失败',
  '正常',
  '异常',
  '启用',
  '停用',
  '已启用',
  '已停用',
]);

function classifyFrontend(occ) {
  if (
    occ.origin === 'template-text' ||
    occ.origin === 'template-attr' ||
    occ.origin === 'jsx-text'
  ) {
    return { category: '前端-界面文案', note: '' };
  }

  if (/^<!doctype html/i.test(occ.value)) {
    return {
      category: '前端-界面文案',
      note: '打印 / 导出页的完整 HTML 模板（含内联样式），改动时需整体审阅',
    };
  }
  if (/^<!--/.test(occ.value)) {
    return {
      category: '前端-界面文案',
      note: '投放代码示例（复制给用户的 HTML 片段），不是普通界面文案',
    };
  }

  if (isMessageCall(occ.before)) return { category: '前端-提示消息', note: '' };
  if (isFrontEnumFile(occ.rel)) return { category: '前端-状态与枚举', note: '' };
  if (isUiKeyContext(occ.before)) return { category: '前端-界面文案', note: '' };
  if (isStateKeyContext(occ.before)) {
    return { category: '前端-状态与枚举', note: '' };
  }
  if (STATUS_WORDS.has(occ.value)) {
    return { category: '前端-状态与枚举', note: '' };
  }
  if (looksLikeNotice(occ.value)) return { category: '前端-提示消息', note: '' };

  return { category: '前端-界面文案', note: '' };
}

function classifyBackend(occ) {
  if (occ.aiSystemTask) {
    const meta = AI_TASK_META[occ.aiSystemTask];
    return {
      category: 'AI-系统提示词',
      note: `系统提示词｜任务 ${occ.aiSystemTask}（${meta.label}）｜触发 ${meta.api}，${meta.scene}`,
    };
  }

  if (occ.aiUserTask) {
    const meta = AI_TASK_META[occ.aiUserTask];
    return {
      category: 'AI-用户提示词',
      note: `用户 prompt 片段｜任务 ${occ.aiUserTask}（${meta.label}）｜触发 ${meta.api}，${meta.scene}`,
    };
  }

  // enums/ai.ts 里除系统提示词之外的中文 = 服务商 / 模型预设文案
  if (occ.rel === 'server/src/enums/ai.ts') {
    return {
      category: '前端-状态与枚举',
      note: '服务端 AI 服务商预设（label / hint / note），展示在「AI 设置」页',
    };
  }

  // 其他服务端枚举里的中文名（投放方式、权限名等）
  if (occ.rel.startsWith('server/src/enums/')) {
    return {
      category: '前端-状态与枚举',
      note: '服务端枚举中文名，随接口返回、前端直接展示',
    };
  }

  // 开放题编码里「无法归类」的兜底主题名
  if (
    occ.rel.endsWith('/modules/ai/services/aiAnalysis.service.ts') &&
    occ.value === '其他'
  ) {
    return {
      category: '前端-状态与枚举',
      note: '开放题编码无法归类时的默认主题名，返回给前端展示',
    };
  }

  // 审计动作名这类「后端维护、前端直接展示」的映射
  if (occ.inLabelMap) {
    return {
      category: '前端-状态与枚举',
      note: '后端维护的动作 / 状态中文名，接口返回给前端展示或筛选',
    };
  }

  if (isBackendLabelContext(occ.before)) {
    return {
      category: '前端-状态与枚举',
      note: '后端拼装的标签 / 状态名，前端展示或筛选',
    };
  }

  // 导出 Word 时的表头 / 单元格文案，不是错误提示
  if (occ.rel.endsWith('/survey/utils/responseDocx.ts')) {
    return {
      category: '前端-界面文案',
      note: '服务端导出的 Word 文档文案（非错误提示）',
    };
  }

  // （未知用户）/（已删除用户）这类缺省显示名
  if (/^（(?:未知|已删除|匿名)[^）]*）$/.test(occ.value)) {
    return { category: '前端-界面文案', note: '缺省显示名 / 占位文案' };
  }

  if (occ.inThrow || BACKEND_ERROR_RE.test(occ.value)) {
    // 同一句错误文案会在很多控制器里复用，逐条写备注反而会以偏概全
    return { category: '后端-错误提示', note: '' };
  }

  return {
    category: '前端-界面文案',
    note: '服务端拼装 / 导出的用户可见文案（非错误提示）',
  };
}

function classify(occ) {
  return occ.rel.startsWith('server/')
    ? classifyBackend(occ)
    : classifyFrontend(occ);
}

// ---------------------------------------------------------------------------
// 汇总、CSV 输出
// ---------------------------------------------------------------------------

function escapeCsv(value) {
  const text = String(value ?? '');
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function formatLocations(occurrences) {
  const seen = new Set();
  const locations = [];
  for (const occ of occurrences) {
    const loc = `${occ.rel}:${occ.line}`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    locations.push(loc);
    if (locations.length >= 5) break;
  }
  let text = locations.join('; ');
  if (occurrences.length > 5) text += ` 等 ${occurrences.length} 处`;
  return text;
}

function pickCategory(occurrences) {
  // 题型名 / 状态名同时出现在别处时，仍然归到「状态与枚举」，否则盘点表里会缺这一层
  if (occurrences.some((occ) => occ.enumLabel)) return '前端-状态与枚举';

  const tally = new Map();
  for (const occ of occurrences) {
    tally.set(occ.category, (tally.get(occ.category) || 0) + 1);
  }
  let best = null;
  let bestCount = -1;
  for (const category of CATEGORY_ORDER) {
    const count = tally.get(category) || 0;
    if (count > bestCount) {
      best = category;
      bestCount = count;
    }
  }
  return best;
}

function main() {
  const webFiles = walkFiles(WEB_DIR, WEB_EXTS);
  const serverFiles = walkFiles(SERVER_DIR, SERVER_EXTS);
  const files = [...webFiles, ...serverFiles].sort((a, b) => {
    const ra = toPosix(path.relative(ROOT, a));
    const rb = toPosix(path.relative(ROOT, b));
    return ra < rb ? -1 : ra > rb ? 1 : 0;
  });

  /** @type {Array<any>} */
  const all = [];
  let skippedByLog = 0;
  let skippedNoHan = 0;
  let skippedNonCopy = 0;

  for (const file of files) {
    const rel = toPosix(path.relative(ROOT, file));
    if (NON_COPY_FILES.some((re) => re.test(rel))) continue;

    const src = fs.readFileSync(file, 'utf8');
    const lineStarts = buildLineStarts(src);
    const stopWordRegions = findStopWordRegions(src);
    const apiDocRegions = findApiDocRegions(src);
    const labelMapRegions = findLabelMapRegions(src);

    let occurrences;
    if (rel.endsWith('.vue')) occurrences = scanVueFile(src);
    else if (rel.endsWith('.html')) {
      // MPA 入口的 <title> 也是用户可见文案（浏览器标签页），别漏掉
      occurrences = scanVueTemplate(src);
    } else if (rel.endsWith('.jsx') || rel.endsWith('.tsx')) occurrences = scanJsxFile(src);
    else occurrences = scanScript(src).occurrences.map((occ) => ({
      ...occ,
      origin: 'script',
      attr: null,
    }));

    markAiPrompts(rel, src, occurrences);

    for (const occ of occurrences) {
      occ.rel = rel;
      occ.line = lineOf(lineStarts, occ.index);

      if (!occ.value || !hasHan(occ.value)) {
        skippedNoHan++;
        continue;
      }
      if (isLogContext(occ.before)) {
        skippedByLog++;
        continue;
      }
      if (
        /(?:===|!==|==|!=|\bcase)\s*$/.test(normalizeBefore(occ.before))
      ) {
        // 比较 / switch 分支里的是数据值，不是给用户看的文案
        skippedNonCopy++;
        continue;
      }
      if (
        stopWordRegions.some(
          ([start, end]) => occ.index > start && occ.index < end,
        )
      ) {
        skippedNonCopy++;
        continue;
      }
      if (
        apiDocRegions.some(
          ([start, end]) => occ.index > start && occ.index < end,
        ) ||
        /(?:\.setTitle|\.setDescription|\.setVersion)\s*\(\s*$/.test(
          normalizeBefore(occ.before),
        )
      ) {
        skippedNonCopy++;
        continue;
      }

      occ.inLabelMap = labelMapRegions.some(
        ([start, end]) => occ.index > start && occ.index < end,
      );
      occ.inThrow =
        /(?:throw\s+new\s+[A-Za-z_$][\w$]*|new\s+(?:HttpException|Error))\s*\([^;]*$/.test(
          src.slice(Math.max(0, occ.index - 600), occ.index),
        );

      const { category, note } = classify(occ);
      occ.category = category;
      occ.note = note;
      occ.enumLabel =
        isFrontEnumFile(rel) || rel.startsWith('server/src/enums/');
      all.push(occ);
    }
  }

  // 六个任务的完整 user prompt（按 source 中的拼接顺序整理）
  all.push(...buildFullPromptOccurrences());

  // 稳定排序后再去重：文件路径 → 行号 → 列内偏移
  all.sort((a, b) => {
    if (a.rel !== b.rel) return a.rel < b.rel ? -1 : 1;
    if (a.line !== b.line) return a.line - b.line;
    return a.index - b.index;
  });

  const aiCategories = new Set(['AI-系统提示词', 'AI-用户提示词']);
  const rows = [];
  const normalGroups = new Map();

  for (const occ of all) {
    if (occ.synthetic || aiCategories.has(occ.category)) {
      // AI 提示词每条独立成行，不去重
      rows.push({
        category: occ.category,
        value: occ.value,
        occurrences: [occ],
        count: 1,
        notes: occ.note ? [occ.note] : [],
        completeOrder: occ.completeOrder,
      });
      continue;
    }
    let group = normalGroups.get(occ.value);
    if (!group) {
      group = { occurrences: [] };
      normalGroups.set(occ.value, group);
    }
    group.occurrences.push(occ);
  }

  for (const [value, group] of normalGroups) {
    const category = pickCategory(group.occurrences);
    const notes = [];
    for (const occ of group.occurrences) {
      if (!occ.note) continue;
      // 同一字符串可能跨分类合并；只保留「主分类」下的备注，避免把别的语境带偏
      if (occ.category !== category && group.occurrences.length > 1) continue;
      if (!notes.includes(occ.note)) notes.push(occ.note);
    }
    rows.push({
      category,
      value,
      occurrences: group.occurrences,
      count: group.occurrences.length,
      notes,
    });
  }

  for (const row of rows) {
    row.location = formatLocations(row.occurrences);
  }

  rows.sort((a, b) => {
    const ca = CATEGORY_ORDER.indexOf(a.category);
    const cb = CATEGORY_ORDER.indexOf(b.category);
    if (ca !== cb) return ca - cb;
    if (a.count !== b.count) return b.count - a.count;
    // 完整模板排在同一分类的前面，逐行片段跟在后
    const ao = a.completeOrder;
    const bo = b.completeOrder;
    if (ao !== undefined || bo !== undefined) {
      if (ao === undefined) return 1;
      if (bo === undefined) return -1;
      return ao - bo;
    }
    return a.location < b.location ? -1 : a.location > b.location ? 1 : 0;
  });

  // 写 CSV（UTF-8 BOM）
  const header = ['序号', '分类', '字符串', '出现次数', '文件位置', '备注'];
  const lines = [header.join(',')];
  rows.forEach((row, index) => {
    const cells = [
      index + 1,
      row.category,
      row.value,
      row.count,
      row.location,
      row.notes.join('；'),
    ];
    lines.push(cells.map(escapeCsv).join(','));
  });
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, `\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');

  // 统计
  const stats = new Map(CATEGORY_ORDER.map((c) => [c, { rows: 0, occurrences: 0 }]));
  for (const row of rows) {
    const item = stats.get(row.category);
    item.rows += 1;
    item.occurrences += row.count;
  }

  console.log('扫描范围');
  console.log(`  web/src  : ${webFiles.length} 个文件`);
  console.log(`  server/src: ${serverFiles.length} 个文件`);
  console.log(`  合计      : ${files.length} 个文件`);
  console.log('');
  console.log(`去重前（原始出现次数）：${all.length}`);
  console.log(`去重后（CSV 行数）    ：${rows.length}`);
  console.log(`跳过纯英文/数字/符号  ：${skippedNoHan}`);
  console.log(`跳过日志输出          ：${skippedByLog}`);
  console.log(`跳过非文案数据        ：${skippedNonCopy}`);
  console.log('');
  console.log('分类统计');
  for (const category of CATEGORY_ORDER) {
    const item = stats.get(category);
    console.log(
      `  ${category.padEnd(10, ' ')}  行 ${String(item.rows).padStart(4, ' ')}  出现 ${String(
        item.occurrences,
      ).padStart(4, ' ')}`,
    );
  }
  console.log('');
  console.log(`已写入：${toPosix(path.relative(ROOT, OUT_FILE))}`);

  return { files, rows, all, stats, webFiles, serverFiles };
}

main();
