/**
 * 自定义问卷 CSS 的服务端过滤。
 *
 * 与前端 `web/src/common/safeCss.js` 的规则**保持一致**，理由不同：
 *   前端那份是「渲染时兜底」，防止历史数据里已经存了危险写法；
 *   这一份是「AI 生成后立刻清洗」，因为模型很爱顺手加 @import 字体、
 *   或者引用一张网上的背景图 —— 那会让受访者的浏览器直接向第三方发请求。
 *
 * 注意两份规则要一起改：改了一边忘了另一边，就会出现「AI 生成时滤掉了、
 * 但手写 CSS 又能注进去」的不一致。
 */

/** 历史遗留的危险属性，现代浏览器基本无效，但顺手清掉不亏 */
const DANGEROUS_PROPS = [/behavior\s*:/gi, /-moz-binding\s*:/gi, /expression\s*\(/gi];

/** 外链 url()：协议相对、http、https 都算 */
const EXTERNAL_URL = /url\(\s*(['"]?)\s*(?:https?:)?\/\/[^)]*\)/gi;

/**
 * 去掉模型爱加的 markdown 代码块围栏。
 * 模型几乎总会把 CSS 包在 ```css ... ``` 里，直接存会连围栏一起写进 <style>。
 */
export function stripCodeFence(text: string): string {
  const raw = String(text || '').trim();
  const fence = raw.match(/```(?:css)?\s*([\s\S]*?)```/i);
  return fence ? fence[1].trim() : raw;
}

/** 过滤会让受访者浏览器向第三方发请求的写法 */
export function sanitizeCustomCss(css: string): string {
  if (!css || typeof css !== 'string') {
    return '';
  }

  let out = css;
  // @import 会拉站外样式表
  out = out.replace(/@import\s+(?:url\()?[^;]*;?/gi, '');
  // 外链 url() 掏空
  out = out.replace(EXTERNAL_URL, 'url()');
  // 危险属性
  for (const re of DANGEROUS_PROPS) {
    out = out.replace(re, '');
  }
  // @charset 写在 <style> 里没有意义
  out = out.replace(/@charset[^;]*;?/gi, '');

  return out;
}

/** 模型输出 → 可安全注入的 CSS（先剥围栏，再按前端同一套规则过滤） */
export function sanitizeGeneratedCss(text: string): string {
  return sanitizeCustomCss(stripCodeFence(text)).trim();
}
