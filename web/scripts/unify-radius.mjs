/**
 * 圆角统一：把所有硬编码的 border-radius 字面值收敛到 --sk-r-* 令牌。
 *
 * 为什么必须做：现在的取值有 0/1/2/3/4/5/6/8/10/12/16/18px、0.08~0.6rem、999px 十几套，
 * 同一个页面里胶囊按钮（999px）和 2px 的卡片并排，看起来像两个人做的。
 *
 * 映射规则（按「这个圆角是干什么的」而不是「它现在是多少」）：
 *   1~6px    → --sk-r-xs  （小标签、内嵌块、密集行）
 *   8px      → --sk-r-sm  （小控件）
 *   10~12px  → --sk-r      （默认：输入框、卡片）
 *   16~18px  → --sk-r-lg   （大面板）
 *   >=100px  → --sk-r-pill （胶囊）
 *   50%/100% → 保留（真圆，别动）
 *   0        → 保留（有意压平的角，比如输入框拼接边）
 *
 * 用法：node scripts/unify-radius.mjs [--dry]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(here, '..', 'src')
const dry = process.argv.includes('--dry')

/** px 值 → 令牌名 */
const pxToToken = (value) => {
  const n = Number(value)
  if (Number.isNaN(n) || n === 0) return null // 0 保留
  if (n <= 6) return 'xs'
  if (n <= 9) return 'sm'
  if (n <= 13) return 'r'
  if (n <= 20) return 'lg'
  if (n >= 100) return 'pill'
  return null
}

/** rem 值（答题端 1rem = 50px）→ 令牌名 */
const remToToken = (value) => {
  const n = Number(value)
  if (Number.isNaN(n) || n === 0) return null
  const px = n * 50
  if (px <= 6.5) return 'xs'
  if (px <= 9.5) return 'sm'
  if (px <= 13.5) return 'r'
  if (px <= 20.5) return 'lg'
  if (px >= 25) return 'pill' // 0.6rem = 30px，答题端的胶囊
  return null
}

const RADIUS_RE = /border-radius:\s*([^;{}]+);/g

/** 只处理「单个值」或「四角相同的单值」，多值写法保守跳过并报出来 */
const handleValue = (raw) => {
  const value = raw.trim()
  if (!value) return null
  if (/^(var|calc)\(/.test(value)) return null // 已经是令牌/计算值
  if (value === '50%' || value === '100%' || value === '0') return null

  const important = /!important/.test(value)
  const core = value.replace(/\s*!important\s*/, '').trim()
  if (/\s/.test(core)) return null // 多值（如 `8px 8px 0 0`）交给人工

  let token = null
  if (/^[\d.]+px$/.test(core)) token = pxToToken(parseFloat(core))
  else if (/^[\d.]+rem$/.test(core)) token = remToToken(parseFloat(core))
  if (!token) return null

  // md 档的令牌名就是 --sk-r（没有 -r 后缀），别拼成 --sk-r-r
  const cssVar = token === 'r' ? 'var(--sk-r)' : `var(--sk-r-${token})`
  return `${cssVar}${important ? ' !important' : ''}`
}

const walk = (dir) => {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue
      out.push(...walk(p))
    } else if (/\.(vue|scss|css)$/.test(entry.name)) {
      out.push(p)
    }
  }
  return out
}

let files = 0
let hits = 0
const skipped = []

for (const file of walk(SRC)) {
  const before = fs.readFileSync(file, 'utf8')
  let touched = 0

  const after = before.replace(RADIUS_RE, (match, raw) => {
    const replaced = handleValue(raw)
    if (!replaced) {
      const v = raw.trim()
      // 记录「看起来还是硬编码」的，便于人工复核
      if (
        /^[\d.]+(px|rem)$/.test(v.replace(/\s*!important\s*/, '')) &&
        !['0', '0px', '0rem'].includes(v)
      ) {
        skipped.push(`${path.relative(SRC, file)} :: ${match.trim()}`)
      }
      return match
    }
    touched++
    return `border-radius: ${replaced};`
  })

  if (touched > 0) {
    files++
    hits += touched
    if (!dry) fs.writeFileSync(file, after)
    console.log(`${dry ? '[dry] ' : ''}${path.relative(SRC, file)} — ${touched}`)
  }
}

console.log(`\n${dry ? 'would rewrite' : 'rewrote'} ${hits} border-radius in ${files} file(s)`)
if (skipped.length) {
  console.log('\n保留未改（多值 / 已是 0 / 需要人工判断）：')
  for (const s of skipped) console.log('  ' + s)
}
