/**
 * 校验候选 lucide 图标名是否存在于 @iconify-json/lucide。
 * 用法：node scripts/check-lucide-names.mjs a b c
 * 不带参数时只打印统计信息。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const jsonPath = path.join(here, '..', 'node_modules', '@iconify-json', 'lucide', 'icons.json')
const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'))
const known = new Set([...Object.keys(data.icons), ...Object.keys(data.aliases || {})])

const names = process.argv.slice(2)
if (names.length === 0) {
  console.log(`lucide: ${Object.keys(data.icons).length} icons, ${Object.keys(data.aliases || {}).length} aliases`)
  process.exit(0)
}

const missing = names.filter((n) => !known.has(n))
const ok = names.filter((n) => known.has(n))
console.log(`checked ${names.length}: ok=${ok.length} missing=${missing.length}`)
if (missing.length) {
  console.log('MISSING: ' + missing.join(' '))
  process.exitCode = 1
}
