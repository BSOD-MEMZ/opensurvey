<template>
  <el-form-item>
    <template #label v-if="formConfig.label">
      <div v-if="formConfig.label" class="item-label" :style="formConfig.labelStyle">
        <span class="label" v-plain-text="formConfig.label"><i-lucide-circle-question-mark /></span>

        <el-tooltip
          v-if="formConfig.tip"
          class="tooltip"
          :content="formConfig.tip"
          :placement="formConfig.placement || 'right'"
        >
          <i-lucide-circle-question-mark class="icon-tip" />
        </el-tooltip>
      </div>
    </template>
    <slot></slot>
  </el-form-item>
</template>
<script setup lang="ts">
interface Props {
  formConfig: any
}

defineProps<Props>()
</script>
<style lang="scss" scoped>
.item-label {
  align-items: center;
  display: flex;
  gap: 4px;
  /* label 区被父级定宽后，文字允许省略，别把问号图标挤到外面去 */
  min-width: 0;

  .label {
    display: inline-flex;
    align-items: center;
    min-width: 0;
  }
}

.icon-tip {
  flex: none;
  margin-left: 2px;
  font-size: 13px;
  color: #606266;
}
</style>
