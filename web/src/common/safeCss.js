/**
 * 自定义问卷 CSS 的安全过滤 + 作用域隔离。
 *
 * 背景：问卷作者就是自己部署这套系统的人，所以样式本身给足控制权 ——
 * 选择器、伪类、CSS 变量、动画、@media 全都不拦。
 *
 * 唯一要拦住的是「让受访者浏览器向第三方发请求」的写法：
 *   · @import  —— 加载站外样式表，内容不可审计
 *   · url(http(s)://…)、url(//…) —— 典型的外链追踪像素
 * 这两类会泄露受访者 IP 与 Referer，和本项目「零广告零追踪」的定位直接冲突。
 * 本地相对路径（/imgs/...）与 data: 内联资源不受影响。
 *
 * 注意：这层过滤是在**渲染时**做的，数据库里仍保存作者写的原文，
 * 便于他回来继续编辑，不会被"洗"成看不懂的样子。
 */

/** 历史遗留的危险属性，现代浏览器基本无效，但顺手清掉不亏 */
const DANGEROUS_PROPS = [/behavior\s*:/gi, /-moz-binding\s*:/gi, /expression\s*\(/gi]

/** 外链 url()：协议相对、http、https 都算 */
const EXTERNAL_URL = /url\(\s*(['"]?)\s*(?:https?:)?\/\/[^)]*\)/gi

/**
 * 过滤自定义 CSS。
 * @param {string} css 作者填写的原文
 * @returns {string} 可安全注入 <style> 的 CSS
 */
export function sanitizeCustomCss(css) {
  if (!css || typeof css !== 'string') return ''

  let out = css
  // @import 会拉站外样式表
  out = out.replace(/@import\s+(?:url\()?[^;]*;?/gi, '')
  // 外链 url() 掏空
  out = out.replace(EXTERNAL_URL, 'url()')
  // 危险属性
  for (const re of DANGEROUS_PROPS) out = out.replace(re, '')
  // @charset 写在 <style> 里没有意义
  out = out.replace(/@charset[^;]*;?/gi, '')

  return out
}

/** 这些开头的选择器不加作用域前缀（作者就是要改页面级的东西） */
const UNPREFIXED = /^(html|body|:root|\*|\.sk-theme|@)/i

/** 内容原样保留、不能加前缀的 at 规则（里面不是选择器） */
const RAW_AT_RULES = /^@(keyframes|-webkit-keyframes|font-face|property|counter-style|page)/i

/** 需要递归处理内部规则的条件组 at 规则 */
const CONDITIONAL_AT_RULES = /^@(media|supports|container|layer|scope)/i

/**
 * 把选择器列表整体加作用域前缀。
 * 逗号可能出现在 :is(a, b) 这类括号里，所以按括号深度切。
 */
function prefixSelectors(selectorText, scope) {
  const parts = []
  let depth = 0
  let current = ''
  for (const ch of selectorText) {
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    if (ch === ',' && depth === 0) {
      parts.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  parts.push(current)

  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (UNPREFIXED.test(part) ? part : `${scope} ${part}`))
    .join(', ')
}

/**
 * 给自定义 CSS 加作用域前缀。
 *
 * 为什么必须做：答题端主题（`render/styles/sekai.scss`）里的规则写成
 * `.sk-theme .question-wrapper { border-radius: ... }`，特异性 (0,2,0)。
 * 作者按文档写 `.question-wrapper { border-radius: 24px }` 只有 (0,1,0)，
 * 无论注入顺序如何都赢不了 —— 表现就是「自定义 CSS 写了却像没生效」。
 * 加上 `.sk-theme ` 前缀后两者特异性相同，而自定义 <style> 注入在主题之后，
 * 后写者胜，作者终于能覆盖主题。
 *
 * 只在答题页用（body 上带 .sk-theme）。编辑器预览没有这个类，
 * 所以那边依旧不注入自定义 CSS（见 docs/08 §3.5）。
 *
 * @param {string} css 已过滤的 CSS
 * @param {string} [scope] 作用域选择器
 */
export function scopeCustomCss(css, scope = '.sk-theme') {
  if (!css || typeof css !== 'string' || !scope) return css || ''

  // 去掉注释再解析，避免把注释里的 { } 当成结构
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '')

  let out = ''
  let i = 0
  while (i < src.length) {
    // 跳过空白
    if (/\s/.test(src[i])) {
      out += src[i]
      i++
      continue
    }

    // at 规则
    if (src[i] === '@') {
      const semi = src.indexOf(';', i)
      const brace = src.indexOf('{', i)

      // 不带块体的 at 规则（@import 已在过滤阶段删掉，这里多是 @charset 之类）
      if (semi >= 0 && (brace < 0 || semi < brace)) {
        out += src.slice(i, semi + 1)
        i = semi + 1
        continue
      }
      if (brace < 0) {
        out += src.slice(i)
        break
      }

      const head = src.slice(i, brace + 1)
      const body = readBlock(src, brace)
      if (!body) {
        // 括号不闭合：原样输出剩余内容，不要吞掉作者写的样式
        out += src.slice(i)
        break
      }

      if (RAW_AT_RULES.test(head)) {
        out += head + body.content + '}'
      } else if (CONDITIONAL_AT_RULES.test(head)) {
        // @media / @supports：里面的普通规则照样要加前缀
        out += head + scopeCustomCss(body.content, scope) + '}'
      } else {
        // 未知 at 规则：保守起见原样保留（不猜它的语法）
        out += head + body.content + '}'
      }
      i = body.end
      continue
    }

    // 普通规则：选择器 { 声明 }
    const brace = src.indexOf('{', i)
    if (brace < 0) {
      out += src.slice(i)
      break
    }
    const selector = src.slice(i, brace)
    const body = readBlock(src, brace)
    if (!body) {
      out += src.slice(i)
      break
    }
    out += `${prefixSelectors(selector, scope)}{${body.content}}`
    i = body.end
  }

  return out
}

/**
 * 从 `{` 开始读一个配平的块。
 * @returns {{content: string, end: number}|null} end 指向 `}` 之后
 */
function readBlock(src, openIndex) {
  let depth = 0
  for (let i = openIndex; i < src.length; i++) {
    const ch = src[i]
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) {
        return { content: src.slice(openIndex + 1, i), end: i + 1 }
      }
    }
  }
  return null
}

/**
 * 把过滤后的 CSS 注入页面。用 textContent 而不是 innerHTML，
 * 所以哪怕作者写了 </style><script> 也只会被当成普通文本。
 * @param {string} css
 * @param {string} [id] style 标签的 id，重复调用会覆盖同一个标签
 */
export function injectCustomCss(css, id = 'opensurvey-custom-css') {
  if (typeof document === 'undefined') return
  const safe = sanitizeCustomCss(css)
  let el = document.getElementById(id)

  if (!safe.trim()) {
    if (el) el.textContent = ''
    return
  }

  if (!el) {
    el = document.createElement('style')
    el.id = id
    document.head.appendChild(el)
  }
  el.textContent = scopeCustomCss(safe)
}
