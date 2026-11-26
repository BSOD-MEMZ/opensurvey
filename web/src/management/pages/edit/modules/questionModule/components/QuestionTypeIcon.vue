<template>
  <span class="qtype-icon">
    <component :is="icon" v-if="icon" />
    <i-lucide-file-text v-else />
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import IconAlignJustify from '~icons/lucide/align-justify'
import IconCalculator from '~icons/lucide/calculator'
import IconCalendar from '~icons/lucide/calendar'
import IconChevronsUpDown from '~icons/lucide/chevrons-up-down'
import IconCircleDot from '~icons/lucide/circle-dot'
import IconClock from '~icons/lucide/clock'
import IconGauge from '~icons/lucide/gauge'
import IconGrid2x2 from '~icons/lucide/grid-2x2'
import IconGrid3x3 from '~icons/lucide/grid-3x3'
import IconImage from '~icons/lucide/image'
import IconImages from '~icons/lucide/images'
import IconListOrdered from '~icons/lucide/list-ordered'
import IconListTree from '~icons/lucide/list-tree'
import IconPieChart from '~icons/lucide/pie-chart'
import IconSeparatorHorizontal from '~icons/lucide/separator-horizontal'
import IconSlidersHorizontal from '~icons/lucide/sliders-horizontal'
import IconSplitSquareHorizontal from '~icons/lucide/split-square-horizontal'
import IconSquareCheck from '~icons/lucide/square-check'
import IconStar from '~icons/lucide/star'
import IconTable from '~icons/lucide/table'
import IconTextCursorInput from '~icons/lucide/text-cursor-input'
import IconUpload from '~icons/lucide/upload'
import IconVote from '~icons/lucide/vote'

/**
 * 题型图标 —— 全部来自 Lucide。
 *
 * 历史：起初用 iconfont 字体（缺矩阵/排序/滑块等字形、还走远程 CDN），
 * 后来改成手写 inline SVG，现在统一到 Lucide，好处是：
 *   - 几何与站内其它图标完全同源（同一套 stroke 规格、同一套圆角）
 *   - 不依赖字体文件、不依赖第 3 方 CDN，离线可用
 *   - 颜色跟随 currentColor，能自动跟着主题色走
 *
 * 图标选择原则：能一眼看出「这题怎么答」优先，而不是「这题的内部类型名是什么」。
 * 对应关系见 docs/16-图标统一迁移指南.md 的题型表。
 */
const props = defineProps<{
  type: string
}>()

const ICONS: Record<string, any> = {
  // —— 输入类 ——
  text: IconTextCursorInput,
  textarea: IconAlignJustify,
  date: IconCalendar,
  time: IconClock,
  select: IconChevronsUpDown,
  upload: IconUpload,
  'multi-fill': IconAlignJustify,
  // —— 选择类 ——
  radio: IconCircleDot,
  checkbox: IconSquareCheck,
  'binary-choice': IconSplitSquareHorizontal,
  'radio-star': IconStar,
  'radio-nps': IconGauge,
  vote: IconVote,
  'image-radio': IconImage,
  'image-checkbox': IconImages,
  // —— 高级类 ——
  proportion: IconPieChart,
  cascader: IconListTree,
  'matrix-radio': IconGrid3x3,
  'matrix-scale': IconGrid2x2,
  'matrix-checkbox': IconTable,
  'matrix-input': IconTable,
  sort: IconListOrdered,
  slider: IconSlidersHorizontal,
  // —— 说明 / 计算 ——
  section: IconSeparatorHorizontal,
  calculation: IconCalculator,
  selectMoreModule: IconChevronsUpDown,
  // 兼容旧名
  rating: IconStar,
  matrix: IconGrid3x3
}

const icon = computed(() => ICONS[props.type] || null)
</script>

<style lang="scss" scoped>
.qtype-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 21px;
  line-height: 1;
  color: var(--sk-ink, #444466);

  :deep(svg) {
    width: 1em;
    height: 1em;
  }
}
</style>
