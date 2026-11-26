<template>
  <span class="icon">
    <i-lucide-square-plus v-if="type === 'add-square'" class="icon__glyph" aria-hidden="true" />
    <i-lucide-copy-plus v-else-if="type === 'add-multi'" class="icon__glyph" aria-hidden="true" />
  </span>
</template>
<script>
/**
 * 选项编辑行里的两个小图标。
 * 原来是手绘的 Sketch 导出 SVG（12×12、写死颜色 #3FD0BD），
 * 和站内图标不是一套线条规格；这里统一到 Lucide，颜色改用 currentColor。
 */
export default {
  name: 'ExtraIcon',
  props: {
    type: String
  }
}
</script>
<style lang="scss" scoped>
.icon {
  display: inline-flex;
  align-items: center;
  margin-right: 2px;
  color: var(--sk-teal-deep, #2fa596);

  &__glyph {
    width: 14px;
    height: 14px;
    vertical-align: middle;
  }
}
</style>
