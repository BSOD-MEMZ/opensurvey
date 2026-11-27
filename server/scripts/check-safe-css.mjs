/**
 * 前端自定义 CSS 的作用域隔离 / 安全过滤校验。
 *
 * web 侧没有单元测试框架，这里用 Node 直接 import 那个纯函数模块跑断言。
 * 覆盖点：
 *   - 安全过滤（@import、外链 url、危险属性）
 *   - 作用域前缀（普通规则、逗号列表、:is() 里的逗号、@media、@keyframes、注释、body/:root 例外）
 *   - 括号不闭合时不吞掉后文
 */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mod = await import(
  pathToFileURL(path.join(__dirname, '..', '..', 'web', 'src', 'common', 'safeCss.js')).href
);
const { sanitizeCustomCss, scopeCustomCss } = mod;

let n = 0;
const results = [];
function check(name, fn) {
  n++;
  try {
    fn();
    results.push({ name, ok: true });
    console.log(`\x1b[32m[${n}] ✔ ${name}\x1b[0m`);
  } catch (e) {
    results.push({ name, ok: false });
    console.log(`\x1b[31m[${n}] ✘ ${name}\x1b[0m  ${e.message.split('\n')[0]}`);
  }
}

/* ---------------- 安全过滤 ---------------- */
check('移除 @import', () => {
  const out = sanitizeCustomCss("@import url('https://x.example/a.css');\n.a{color:red}");
  assert.ok(!out.includes('@import'));
  assert.ok(out.includes('.a{color:red}'));
});

check('掏空外链 url()', () => {
  assert.equal(
    sanitizeCustomCss('.a{background:url(https://evil.example/x.png)}').replace(/\s/g, ''),
    '.a{background:url()}',
  );
  assert.equal(
    sanitizeCustomCss('.a{background:url("//evil.example/x.png")}').replace(/\s/g, ''),
    '.a{background:url()}',
  );
});

check('保留本地相对路径与 data:', () => {
  assert.ok(sanitizeCustomCss('.a{background:url(/imgs/x.webp)}').includes('/imgs/x.webp'));
  assert.ok(sanitizeCustomCss('.a{background:url(data:image/png;base64,AA)}').includes('data:image/png'));
});

check('清掉 expression / behavior / -moz-binding', () => {
  assert.ok(!sanitizeCustomCss('.a{width:expression(alert(1))}').includes('expression'));
  assert.ok(!sanitizeCustomCss('.a{behavior:url(x.htc)}').includes('behavior'));
  assert.ok(!sanitizeCustomCss('.a{-moz-binding:url(x.xml)}').includes('-moz-binding'));
});

/* ---------------- 作用域前缀 ---------------- */
check('普通选择器加 .sk-theme 前缀', () => {
  assert.equal(
    scopeCustomCss('.question-wrapper{border-radius:24px}').replace(/\s+/g, ' ').trim(),
    '.sk-theme .question-wrapper{border-radius:24px}',
  );
});

check('逗号列表逐个加前缀', () => {
  const out = scopeCustomCss('.a,.b{color:red}').replace(/\s+/g, ' ').trim();
  assert.equal(out, '.sk-theme .a, .sk-theme .b{color:red}');
});

check(':is() 括号里的逗号不拆开', () => {
  const out = scopeCustomCss(':is(.a,.b){color:red}').replace(/\s+/g, ' ').trim();
  assert.equal(out, '.sk-theme :is(.a,.b){color:red}');
});

check('body / html / :root / * 不加前缀', () => {
  for (const sel of ['body', 'html', ':root', '*']) {
    const out = scopeCustomCss(`${sel}{color:red}`).replace(/\s+/g, ' ').trim();
    assert.equal(out, `${sel}{color:red}`, `${sel} 被错误加了前缀：${out}`);
  }
});

check('已经是 .sk-theme 的不重复加', () => {
  const out = scopeCustomCss('.sk-theme .a{color:red}').replace(/\s+/g, ' ').trim();
  assert.equal(out, '.sk-theme .a{color:red}');
});

check('@media 内部规则也加前缀', () => {
  const out = scopeCustomCss('@media (max-width: 640px){.a{color:red}.b{color:blue}}').replace(/\s+/g, ' ').trim();
  assert.equal(
    out,
    '@media (max-width: 640px){.sk-theme .a{color:red}.sk-theme .b{color:blue}}',
  );
});

check('@keyframes 内容原样保留（不能给 0%/100% 加前缀）', () => {
  const out = scopeCustomCss('@keyframes fade{0%{opacity:0}100%{opacity:1}}').replace(/\s+/g, ' ').trim();
  assert.equal(out, '@keyframes fade{0%{opacity:0}100%{opacity:1}}');
});

check('注释被剥掉且不影响结构', () => {
  const out = scopeCustomCss('/* 说明 */\n.a{color:red}').replace(/\s+/g, ' ').trim();
  assert.equal(out, '.sk-theme .a{color:red}');
});

check('注释里的 { } 不会被当成规则', () => {
  const out = scopeCustomCss('/* { fake } */ .a{color:red}').replace(/\s+/g, ' ').trim();
  assert.equal(out, '.sk-theme .a{color:red}');
});

check('多行样式逐条处理', () => {
  const css = `.question-wrapper {
  border-radius: 24px;
}
.choice-item { border-radius: 8px; }`;
  const out = scopeCustomCss(css);
  assert.ok(out.includes('.sk-theme .question-wrapper'));
  assert.ok(out.includes('.sk-theme .choice-item'));
  assert.ok(out.includes('border-radius: 24px'));
});

check('括号不闭合时保留剩余内容（不丢作者样式）', () => {
  const out = scopeCustomCss('.a{color:red');
  assert.ok(out.includes('color:red'), out);
});

check('空输入直接返回', () => {
  assert.equal(scopeCustomCss(''), '');
  assert.equal(scopeCustomCss(null), '');
  assert.equal(scopeCustomCss(undefined), '');
});

check('嵌套 @media + 伪类组合', () => {
  const out = scopeCustomCss(
    '@media (min-width: 750px){.el-dialog .el-button--primary:hover{background:#000}}',
  ).replace(/\s+/g, ' ').trim();
  assert.equal(
    out,
    '@media (min-width: 750px){.sk-theme .el-dialog .el-button--primary:hover{background:#000}}',
  );
});

const fail = results.filter((r) => !r.ok);
console.log('');
console.log(
  fail.length
    ? `\x1b[31m失败 ${fail.length} / ${results.length}\x1b[0m`
    : `\x1b[32m全部通过（${results.length} 项）\x1b[0m`,
);
process.exit(fail.length ? 1 : 0);
