<template>
  <div class="sk-table-skeleton" :style="{ minHeight }">
    <!-- 表头 -->
    <div class="sk-table-skeleton__row sk-table-skeleton__row--head">
      <SkSkeleton
        v-for="(w, i) in headWidths"
        :key="`h${i}`"
        :width="w"
        height="12px"
      />
    </div>
    <!-- 数据行 -->
    <div v-for="r in rows" :key="r" class="sk-table-skeleton__row">
      <SkSkeleton
        v-for="(w, i) in rowWidths"
        :key="`${r}-${i}`"
        :width="w"
        height="14px"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import SkSkeleton from '@/management/components/SkSkeleton.vue'

/**
 * 表格骨架。
 *
 * 列表页首屏的抖动来自这里：数据没回来时 `total` 是 0，页面先渲染「暂无数据」，
 * 接口一回来就换成表格 —— 整块内容位置全变。骨架先按表格的行高占位，
 * 数据到了直接替换，视觉上不跳。
 */
interface Props {
  /** 骨架行数。默认 8 行，同时决定占位高度 */
  rows?: number
  /** 占位最小高度，避免行数少时页面高度反弹 */
  minHeight?: string
}

withDefaults(defineProps<Props>(), {
  rows: 8,
  minHeight: '520px'
})

/** 列宽按比例给，接近真实表格的观感 */
const headWidths = ['18%', '30%', '12%', '14%', '14%']
const rowWidths = ['16%', '34%', '10%', '12%', '12%']
</script>

<style lang="scss" scoped>
.sk-table-skeleton {
  padding: 4px 0;

  &__row {
    display: flex;
    align-items: center;
    gap: 4%;
    height: 52px;
    padding: 0 12px;
    border-bottom: 1px solid var(--sk-line, #e6e9f2);

    &--head {
      height: 44px;
      background: #f7f9fb;
      border-bottom: 1px solid var(--sk-line, #e6e9f2);
    }
  }
}
</style>
