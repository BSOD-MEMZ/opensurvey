<template>
  <div class="sk-skeleton" :class="[`sk-skeleton--${variant}`, { 'is-circle': circle }]" :style="rootStyle">
    <div
      v-for="n in rows"
      :key="n"
      class="sk-skeleton__bar"
      :style="barStyle(n)"
    ></div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

/**
 * 骨架屏基元。
 *
 * 为什么要有它：这个项目真正慢的是「首屏要现编译/现拉一堆动态 import 的组件」，
 * 而不是接口。以前这些位置在数据/组件到位前要么是空白、要么先渲染「暂无数据」
 * 再被真实内容顶掉 —— 观感上就是页面抖一下。
 * 骨架的职责是**提前占住最终尺寸**，让内容出现时不再重排。
 *
 * 用法：
 *   <SkSkeleton width="120px" height="16px" />
 *   <SkSkeleton variant="text" :rows="3" />
 *   <SkSkeleton circle width="40px" height="40px" />
 */
interface Props {
  /** 形状：block 矩形 / text 多行文本（行高更小、行间有缝） */
  variant?: 'block' | 'text'
  width?: string
  height?: string
  /** 多行文本的行数，仅 variant=text 生效 */
  rows?: number
  circle?: boolean
  /** 圆角，默认跟随主题 token */
  radius?: string
}

const props = withDefaults(defineProps<Props>(), {
  variant: 'block',
  width: '100%',
  height: '16px',
  rows: 1,
  circle: false,
  radius: ''
})

const rootStyle = computed(() => {
  const style: Record<string, string> = {
    width: props.width,
    height: props.variant === 'text' ? 'auto' : props.height
  }
  if (props.radius) {
    style.borderRadius = props.radius
  }
  return style
})

/** 多行文本时让每行宽度略有参差，看起来更像真实文字 */
const barStyle = (n: number) => {
  if (props.variant !== 'text') {
    return { width: '100%', height: props.height }
  }
  const widths = ['100%', '94%', '88%', '97%', '80%']
  return { width: widths[(n - 1) % widths.length], height: props.height }
}
</script>

<style lang="scss" scoped>
.sk-skeleton {
  display: block;
  max-width: 100%;
  border-radius: var(--sk-r-sm, 8px);
  background: linear-gradient(
    90deg,
    rgba(226, 232, 240, 0.55) 25%,
    rgba(240, 244, 248, 0.9) 37%,
    rgba(226, 232, 240, 0.55) 63%
  );
  background-size: 400% 100%;
  animation: sk-skeleton-shimmer 1.4s ease infinite;

  &.is-circle {
    border-radius: 50%;
  }
}

.sk-skeleton__bar {
  border-radius: inherit;
  background: inherit;
  background-size: inherit;
  animation: inherit;
}

/* text 变体：容器本身不上底色，只给每一行上色 */
.sk-skeleton--text {
  background: none;
  animation: none;

  .sk-skeleton__bar {
    border-radius: var(--sk-r-xs, 6px);
    margin-bottom: 8px;
    background: linear-gradient(
      90deg,
      rgba(226, 232, 240, 0.55) 25%,
      rgba(240, 244, 248, 0.9) 37%,
      rgba(226, 232, 240, 0.55) 63%
    );
    background-size: 400% 100%;
    animation: sk-skeleton-shimmer 1.4s ease infinite;

    &:last-child {
      margin-bottom: 0;
    }
  }
}

@keyframes sk-skeleton-shimmer {
  0% {
    background-position: 100% 50%;
  }
  100% {
    background-position: 0 50%;
  }
}

/* 尊重系统的「减少动效」设置 */
@media (prefers-reduced-motion: reduce) {
  .sk-skeleton,
  .sk-skeleton__bar {
    animation: none;
  }
}
</style>
