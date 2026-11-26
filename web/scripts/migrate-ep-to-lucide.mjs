/**
 * 图标统一迁移：Element Plus 的 <i-ep-xxx /> → Lucide 的 <i-lucide-yyy />
 *
 * 为什么用脚本而不是手改：全站 28 个文件、50+ 处，手改容易漏、也容易把属性改丢。
 * 这里只做「组件标签名替换」，标签上的 class / :size / @click / style 全部原样保留。
 *
 * 用法：node scripts/migrate-ep-to-lucide.mjs [--dry]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(here, '..', 'src')
const dry = process.argv.includes('--dry')

/**
 * Element Plus 图标名 → Lucide 图标名。
 * 选择原则：优先保持「语义一致」，其次才是「长得像」。
 * 具体取舍见 docs/16-图标统一迁移指南.md。
 */
const MAP = {
  // 收起 / 关闭 / 删除
  close: 'x',
  'WarningFilled': 'triangle-exclamation-point',
  'RemoveFilled': 'circle-x',
  'circlePlus': 'circle-plus',
  'Plus': 'plus',
  plus: 'plus',
  minus: 'minus',
  remove: 'minus',
  delete: 'trash',
  // 箭头 / 排序
  ArrowLeft: 'chevron-left',
  ArrowRight: 'chevron-right',
  ArrowDown: 'chevron-down',
  ArrowUp: 'chevron-up',
  top: 'arrow-up',
  bottom: 'arrow-down',
  // EP 的 Rank 是「上下双箭头」，但本项目里它只用作题目拖动手柄，语义上该是抓手
  rank: 'grip-vertical',
  sort: 'arrow-up-down',
  'sort-up': 'arrow-up',
  'sort-down': 'arrow-down',
  'MoreFilled': 'ellipsis',
  // 功能
  questionFilled: 'circle-question-mark',
  'question-filled': 'circle-question-mark',
  search: 'search',
  upload: 'upload',
  check: 'check',
  copyDocument: 'copy',
  view: 'eye',
  loading: 'loader-circle',
  monitor: 'monitor',
  iphone: 'smartphone'
}

const TAG_RE = /<i-ep-([A-Za-z0-9-]+)(\s[^>]*?)?\/?>/g

const walk = (dir) => {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue
      out.push(...walk(p))
    } else if (/\.(vue|ts|js)$/.test(entry.name)) {
      out.push(p)
    }
  }
  return out
}

let changedFiles = 0
let changedTags = 0
const unknown = new Map()

for (const file of walk(SRC)) {
  const before = fs.readFileSync(file, 'utf8')
  let touched = 0
  const after = before.replace(TAG_RE, (match, rawName, attrs = '') => {
    const name = rawName
    const lucide = MAP[name] ?? MAP[name.toLowerCase()]
    if (!lucide) {
      unknown.set(name, (unknown.get(name) || 0) + 1)
      return match
    }
    touched++
    const selfClosing = match.endsWith('/>')
    return `<i-lucide-${lucide}${attrs}${selfClosing ? '/>' : '></i-lucide-' + lucide + '>'}`
  })
  if (touched > 0) {
    changedFiles++
    changedTags += touched
    if (!dry) fs.writeFileSync(file, after)
    console.log(`${dry ? '[dry] ' : ''}${path.relative(SRC, file)} — ${touched}`)
  }
}

console.log(`\n${dry ? 'would change' : 'changed'} ${changedTags} tag(s) in ${changedFiles} file(s)`)
if (unknown.size) {
  console.log('未映射的图标名（需要人工确认）：')
  for (const [name, count] of unknown) console.log(`  ${name} × ${count}`)
  process.exitCode = 1
}
