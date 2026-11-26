<template>
  <component
    :is="comp"
    v-if="comp"
    class="lucide-icon"
    :width="size"
    :height="size"
    aria-hidden="true"
    focusable="false"
  />
</template>

<script setup lang="ts">
/**
 * 按名字渲染 Lucide 图标。
 *
 * 只用在这种地方：图标名是**数据**（配置数组 / 枚举映射 / `:class` 动态名），
 * 模板里能写死标签的就直接写 `<i-lucide-xxx />`，不需要这个组件。
 *
 * 尺寸默认 1em —— 与原来的字体图标行为一致（父级 font-size 决定大小），
 * 所以旧代码里 `.iconfont { font-size: 20px }` 换成 `.lucide-icon { font-size: 20px }` 即可。
 */
import { computed } from 'vue'
import { getLucideIcon } from '@/common/icons/lucide'

const props = withDefaults(
  defineProps<{
    name?: string | null
    /** CSS 长度，默认 1em 跟随父级 font-size */
    size?: string | number
  }>(),
  {
    name: '',
    size: '1em'
  }
)

const comp = computed(() => getLucideIcon(props.name))
</script>

<style scoped>
.lucide-icon {
  display: inline-block;
  vertical-align: -0.125em;
  flex: none;
}
</style>
