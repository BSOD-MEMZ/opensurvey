/**
 * 图标统一迁移（第二批）：iconfont / qicon 字体图标 → Lucide
 *
 * 只做「整段标签的精确替换」，因为字体图标是 class 驱动的，
 * 每处的附加 class / 内联 style 都不一样，正则硬套容易把样式改丢。
 * 表里每一行都对应 docs/16-图标统一迁移指南.md 的一条映射。
 *
 * 用法：node scripts/migrate-fonticons-to-lucide.mjs [--dry]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(here, '..', 'src')
const dry = process.argv.includes('--dry')

/** 【文件, 原文, 替换文】—— 原文必须精确匹配 */
const RULES = [
  // ---------- 编辑器 ----------
  [
    'management/pages/edit/modules/contentModule/HistoryPanel.vue',
    '<i class="iconfont icon-lishi"></i>',
    '<LucideIcon name="history" />'
  ],
  [
    'management/pages/edit/modules/contentModule/PreviewPanel.vue',
    '<i class="iconfont icon-icon_qianrushiwenjuan"></i>',
    '<LucideIcon name="code-xml" />'
  ],
  [
    'management/pages/edit/modules/contentModule/SavePanel.vue',
    '<i class="iconfont icon-baocun"></i>',
    '<LucideIcon name="save" />'
  ],
  [
    'management/pages/edit/modules/questionModule/components/CatalogItem.vue',
    '<div class="iconfont icon-tuodong draggHandle"></div>',
    '<LucideIcon name="grip-vertical" class="draggHandle" />'
  ],
  [
    'management/pages/edit/modules/questionModule/components/AdvancedConfig/OptionConfig.vue',
    '<span class="drag-handle qicon qicon-tuodong"></span>',
    '<LucideIcon name="grip-vertical" class="drag-handle" />'
  ],
  [
    'materials/questions/widgets/EditOptions/Options/OptionEdit.vue',
    '<span class="drag-handle qicon qicon-tuodong"></span>',
    '<LucideIcon name="grip-vertical" class="drag-handle" />'
  ],
  [
    'materials/questions/QuestionRuleContainer/ErrorTip/index.vue',
    '<span class="qicon qicon-tishi"></span>',
    '<i-lucide-info class="err-icon" aria-hidden="true" />'
  ],

  // ---------- 列表 / 导入 ----------
  [
    'management/pages/list/components/ExcelImport.vue',
    '<i class="iconfont icon-xuhao1 step-number-icon"></i>',
    '<span class="step-number">1</span>'
  ],
  [
    'management/pages/list/components/ExcelImport.vue',
    '<i class="iconfont icon-xuhao2 step-number-icon"></i>',
    '<span class="step-number">2</span>'
  ],
  [
    'management/pages/list/components/ExcelImport.vue',
    '<i class="iconfont icon-xiazai button-icon"></i>',
    '<LucideIcon name="download" class="button-icon" />'
  ],
  [
    'management/pages/list/components/ExcelImport.vue',
    '<i class="iconfont icon-shangchuan1 upload-icon"></i>',
    '<LucideIcon name="upload" class="upload-icon" />'
  ],
  [
    'management/pages/list/components/ExcelImport.vue',
    '<i class="iconfont icon-shangchuanchenggong success-icon"></i>',
    '<LucideIcon name="circle-check" class="success-icon" />'
  ],
  [
    'management/pages/list/components/MoreTool.vue',
    '<i class="iconfont icon-gengduo"></i>',
    '<LucideIcon name="ellipsis" />'
  ],
  [
    'management/pages/list/index.vue',
    '<i class="iconfont icon-chuangjian"></i>',
    '<LucideIcon name="plus" />'
  ],
  [
    'management/pages/list/index.vue',
    '<i class="iconfont icon-kongbaichuangjian"></i>',
    '<LucideIcon name="file-plus" />'
  ],
  [
    'management/pages/list/index.vue',
    '<i class="iconfont icon-wenbendaoru"></i>',
    '<LucideIcon name="file-text" />'
  ],
  [
    'management/pages/list/index.vue',
    '<i class="iconfont icon-Exceldaoru"></i>',
    '<LucideIcon name="file-spreadsheet" />'
  ],

  // ---------- 投放 ----------
  [
    'management/pages/publish/components/ChannelList.vue',
    '<i class="iconfont icon-icon_guanbi"></i>关闭',
    '<LucideIcon name="ban" />关闭'
  ],
  [
    'management/pages/publish/components/ChannelList.vue',
    '<i class="iconfont icon-icon_qiyong"></i>启用',
    '<LucideIcon name="circle-check" />启用'
  ],
  [
    'management/pages/publish/components/ChannelRow.vue',
    '<i class="font23 iconfont icon-jinru"></i>',
    '<LucideIcon name="arrow-right" class="font23" />'
  ],
  [
    'management/pages/publish/components/ChannelRow.vue',
    '<i class="font23 iconfont icon-fuzhi"></i>',
    '<LucideIcon name="copy" class="font23" />'
  ],
  [
    'management/pages/publish/components/QRCode.vue',
    '<i style="font-size: 24px" class="iconfont icon-erweima"></i>',
    '<LucideIcon name="qr-code" size="24" />'
  ],
  [
    'management/pages/publish/components/ChannelCards.vue',
    '<i :class="[\'iconfont channel_icon\',CHANNEL_TYPE_ICON[item as CHANNEL_TYPE] ] "></i>',
    '<LucideIcon :name="CHANNEL_TYPE_ICON[item as CHANNEL_TYPE]" class="channel_icon" />'
  ],
  [
    'management/pages/publish/components/ChannelList.vue',
    '<i :class="[\'iconfont channel_icon\',CHANNEL_TYPE_ICON[scope.row.type as CHANNEL_TYPE] ] "></i>',
    '<LucideIcon :name="CHANNEL_TYPE_ICON[scope.row.type as CHANNEL_TYPE]" class="channel_icon" />'
  ],

  // ---------- 统计 / 侧栏（图标名来自配置数组） ----------
  [
    'management/pages/analysis/AnalysisPage.vue',
    '<i class="iconfont" :class="item.icon"></i>',
    '<LucideIcon :name="item.icon" class="tab-icon" />'
  ],
  [
    'management/pages/list/components/SliderBar.vue',
    "<i :class=\"['iconfont', menu.icon]\"></i>",
    '<LucideIcon :name="menu.icon" class="menu-icon" />'
  ]
]

const files = new Set(RULES.map((r) => r[0]))
let applied = 0
const missed = []

for (const rel of files) {
  const file = path.join(SRC, rel)
  let text = fs.readFileSync(file, 'utf8')
  const rules = RULES.filter((r) => r[0] === rel)
  let touched = 0
  let needsIcon = false
  for (const [, from, to] of rules) {
    if (!text.includes(from)) {
      missed.push(`${rel} :: ${from}`)
      continue
    }
    // 同一段可能出现多次（ExcelImport 的下载图标出现两处）
    const count = text.split(from).length - 1
    text = text.split(from).join(to)
    touched += count
    if (to.includes('<LucideIcon')) needsIcon = true
  }

  // 需要 LucideIcon 的补一行 import（插在 <script> 块开头）
  if (needsIcon && !text.includes("from '@/common/components/LucideIcon.vue'")) {
    const IMPORT = "import LucideIcon from '@/common/components/LucideIcon.vue'\r\n"
    // 兼容 <script> / <script setup> / <script setup lang="ts">，以及 CRLF
    const m = text.match(/<script[^>]*>\r?\n/)
    if (m) {
      const at = m.index + m[0].length
      text = text.slice(0, at) + IMPORT + text.slice(at)
    } else {
      missed.push(`${rel} :: no <script> block for LucideIcon import`)
    }
  }

  if (touched > 0) {
    applied += touched
    if (!dry) fs.writeFileSync(file, text)
    console.log(`${dry ? '[dry] ' : ''}${rel} — ${touched}`)
  }
}

console.log(`\n${dry ? 'would replace' : 'replaced'} ${applied} site(s)`)
if (missed.length) {
  console.log('\n未命中的原文（需要人工处理）：')
  for (const m of missed) console.log('  ' + m)
  process.exitCode = 1
}
