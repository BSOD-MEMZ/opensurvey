/**
 * 把前端的「模板 + 题目补全」两个模块打包成可在 Node 里直接 require 的 CJS。
 *
 * 为什么绕这一圈：`questionBuilder.ts` 依赖 `questionLoader`（浏览器侧动态 import
 * 组件与 meta），在 Node 里跑不起来。这里把该依赖换成桩：meta 直接从 meta.js
 * 文本里解析出 attrs，效果等价于浏览器里 `loadMeta()` 的返回。
 *
 * 这样「模板写错题型 / 选项缺 hash / 评分越界」这类问题就能在 CI/脚本里查出来，
 * 不必等打开浏览器才发现。
 */
const fs = require('fs');
const path = require('path');

const WEB = path.join(__dirname, '..', '..', 'web');
const SRC = path.join(WEB, 'src');
const WIDGETS = path.join(SRC, 'materials', 'questions', 'widgets');

function readModuleList() {
  const src = fs.readFileSync(
    path.join(SRC, 'materials/questions/common/config/moduleList.js'),
    'utf8',
  );
  const map = {};
  for (const m of src.matchAll(/^\s*'?([\w-]+)'?\s*:\s*'([^']+)'/gm)) {
    map[m[1]] = m[2];
  }
  return map;
}

/** 从 meta.js 文本里解析 attrs（name + 简化的 defaultValue） */
function readMeta(moduleList, type) {
  const dir = moduleList[type];
  if (!dir) return null;
  const file = path.join(WIDGETS, dir, 'meta.js');
  if (!fs.existsSync(file)) return null;
  const src = fs.readFileSync(file, 'utf8');
  const start = src.indexOf('attrs: [');
  if (start < 0) return null;
  let end = src.indexOf('\n  formConfig:', start);
  if (end < 0) end = src.indexOf('\n  editConfigure:', start);
  if (end < 0) end = src.length;
  const attrsPart = src.slice(start, end);

  const attrs = [];
  const re = /name:\s*'([^']+)'([\s\S]*?)(?=\n      name: '|\n    \},?\s*\n  \],?)/g;
  let m;
  while ((m = re.exec(attrsPart))) {
    const name = m[1];
    const tail = m[2];
    let defaultValue = null;
    if (/defaultValue:\s*\[/.test(tail)) defaultValue = [];
    else if (/defaultValue:\s*\{/.test(tail)) defaultValue = {};
    else if (/defaultValue:\s*'([^']*)'/.test(tail))
      defaultValue = tail.match(/defaultValue:\s*'([^']*)'/)[1];
    else if (/defaultValue:\s*(true|false)/.test(tail))
      defaultValue = /defaultValue:\s*(true|false)/.exec(tail)[1] === 'true';
    else if (/defaultValue:\s*(-?\d+(?:\.\d+)?)/.test(tail))
      defaultValue = Number(/defaultValue:\s*(-?\d+(?:\.\d+)?)/.exec(tail)[1]);
    attrs.push({ name, defaultValue });
  }
  return { attrs };
}

/**
 * 打包并返回 { SURVEY_TEMPLATES, buildQuestionsFromSpecs }
 * @param {string} outFile 生成的临时文件路径
 */
async function buildTemplateModules(outFile) {
  const esbuild = require(path.join(WEB, 'node_modules', 'esbuild'));
  const moduleList = readModuleList();
  const META = {};
  for (const type of Object.keys(moduleList)) {
    const meta = readMeta(moduleList, type);
    if (meta) META[type] = meta;
  }

  const p = (rel) => path.join(SRC, rel).replace(/\\/g, '/');
  const stubPlugin = {
    name: 'stub',
    setup(build) {
      const stub = (filter, contents) => {
        const ns = 'stub-' + Math.random().toString(36).slice(2);
        build.onResolve({ filter }, () => ({ path: ns, namespace: 'stub' }));
        build.onLoad({ filter: new RegExp('^' + ns + '$'), namespace: 'stub' }, () => ({
          contents,
          loader: 'js',
        }));
      };
      stub(
        /^@\/materials\/questions\/questionLoader$/,
        `const META = ${JSON.stringify(META)};
         export default { async loadMeta(type) { return META[type] || null; } };`,
      );
      stub(
        /^@\/materials\/questions\/common\/config\/moduleList$/,
        `export default ${JSON.stringify(moduleList)};`,
      );
      stub(
        /^@\/materials\/questions\/common\/utils$/,
        `export function getNewHash(hashMap = {}) {
           let r = Math.random().toString().slice(-6);
           while (r in hashMap) r = Math.random().toString().slice(-6);
           return r;
         }`,
      );
    },
  };

  await esbuild.build({
    stdin: {
      contents: `
        import { SURVEY_TEMPLATES } from '${p('management/pages/create/templates.ts')}';
        import { buildQuestionsFromSpecs } from '${p('management/utils/questionBuilder.ts')}';
        export { SURVEY_TEMPLATES, buildQuestionsFromSpecs };
      `,
      resolveDir: SRC,
      loader: 'ts',
    },
    bundle: true,
    format: 'cjs',
    platform: 'node',
    outfile: outFile,
    plugins: [stubPlugin],
    logLevel: 'silent',
  });

  return require(outFile);
}

module.exports = { buildTemplateModules, readModuleList, readMeta, SRC, WEB, WIDGETS };

