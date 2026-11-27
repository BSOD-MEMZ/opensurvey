/**
 * 用真实代码跑一遍「模板 → 完整题目」的转换，验证产物结构完整、
 * 且能被服务端 createSurvey 接受（由 smoke-templates.mjs 做端到端部分）。
 *
 * 用法：node scripts/check-template-builder.cjs
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildTemplateModules } = require('./templateBundle.cjs');

(async () => {
  const outFile = path.join(os.tmpdir(), `tpl-bundle-${Date.now()}.cjs`);
  const { SURVEY_TEMPLATES, buildQuestionsFromSpecs } = await buildTemplateModules(outFile);

  let fail = 0;
  const bad = (msg) => {
    fail++;
    console.log('  ✘ ' + msg);
  };

  for (const template of SURVEY_TEMPLATES) {
    const questions = await buildQuestionsFromSpecs(template.questions);
    console.log(
      `【${template.id}】${template.questions.length} 条 spec → ${questions.length} 道题`,
    );
    if (template.questions.length !== questions.length) {
      bad(
        `${template.id} 有题目被跳过（spec ${template.questions.length} → ${questions.length}）`,
      );
    }
    const fields = new Set();
    for (const q of questions) {
      if (!q.field) bad(`${template.id}「${q.title}」没有 field`);
      if (fields.has(q.field)) bad(`${template.id} field 重复：${q.field}`);
      fields.add(q.field);
      if (!q.type) bad(`${template.id}「${q.title}」没有 type`);
      if (!q.title) bad(`${template.id} 有题目没有 title`);

      const needsOptions = ['radio', 'checkbox', 'vote', 'select', 'sort'].includes(q.type);
      if (needsOptions) {
        if (!Array.isArray(q.options) || q.options.length < 2) {
          bad(`${template.id}「${q.title}」选项不足：${q.options?.length}`);
        } else {
          const hashes = q.options.map((o) => o.hash);
          if (hashes.some((h) => !h)) bad(`${template.id}「${q.title}」有选项缺 hash`);
          if (new Set(hashes).size !== hashes.length) bad(`${template.id}「${q.title}」选项 hash 重复`);
        }
      }
      if (q.type === 'radio-star' && !(q.starMax >= 3 && q.starMax <= 10)) {
        bad(`${template.id}「${q.title}」starMax 越界：${q.starMax}`);
      }
      for (const key of ['isRequired', 'showIndex', 'showType', 'showSpliter']) {
        if (!(key in q)) bad(`${template.id}「${q.title}」缺 ${key}`);
      }
    }
    if (questions.length) {
      const sample = questions.find((q) => q.options?.length) || questions[0];
      console.log(
        `   样例：type=${sample.type} field=${sample.field} title=${String(sample.title).slice(0, 18)} ` +
          `options=${
            sample.options
              ? sample.options.length + ' 个（hash ' + sample.options[0].hash + '）'
              : '无'
          }`,
      );
    }
  }

  fs.unlinkSync(outFile);
  console.log(fail ? `\n✘ 共 ${fail} 个问题` : '\n✔ 所有模板都能生成结构完整的题目');
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error('检查失败：', e);
  process.exit(1);
});

