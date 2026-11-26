/**
 * 把 Lucide 图标导出成 CSS 可用的 data URI（用于没法放组件的场合）。
 *
 * 什么时候需要它：
 *   1. 第三方库只接受 class 名（例如 LogicFlow 的 control.addItem({ iconClass })）
 *   2. 必须写在 CSS 里的图标（`:checked` 的勾、`input` 是替换元素不能放伪元素）
 *
 * 输出的是「蒙版用」的单色 SVG（stroke 固定 currentColor 无法用，所以这里把
 * stroke 写成 black，配合 CSS 的 mask + background-color: currentColor 上色）。
 *
 * 用法：node scripts/gen-lucide-data-uri.mjs <name...>
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const data = JSON.parse(
  fs.readFileSync(
    path.join(here, '..', 'node_modules', '@iconify-json', 'lucide', 'icons.json'),
    'utf8'
  )
)

/** 取图标的实际内容（别名指向 parent） */
function resolveIcon(name) {
  if (data.icons[name]) return data.icons[name]
  const alias = data.aliases?.[name]
  if (alias?.parent) return data.icons[alias.parent]
  return null
}

/** iconify 的 body 是 SVG 片段；把描边属性补到根上 */
function toSvg(name) {
  const icon = resolveIcon(name)
  if (!icon) throw new Error(`lucide 没有这个图标：${name}`)
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" ' +
    "stroke=\"black\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\">" +
    icon.body +
    '</svg>'
  )
}

/** URL-encode：只保留对 CSS url() 安全的字符，尽量短 */
const encode = (svg) =>
  svg
    .replace(/"/g, "'")
    .replace(/%/g, '%25')
    .replace(/#/g, '%23')
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E')
    .replace(/\s+/g, ' ')

const names = process.argv.slice(2)
if (!names.length) {
  console.error('usage: node scripts/gen-lucide-data-uri.mjs <icon-name...>')
  process.exit(1)
}

for (const name of names) {
  const uri = encode(toSvg(name))
  console.log(`/* lucide: ${name} */`)
  console.log(`url("data:image/svg+xml,${uri}")`)
  console.log('')
}
