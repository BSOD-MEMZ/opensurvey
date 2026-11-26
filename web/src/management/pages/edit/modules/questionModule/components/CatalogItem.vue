<template>
  <div class="question-catalog-item" :class="{ 'is-checked': checked }" @click="handleSelect()">
    <el-checkbox
      class="catalog-item-check"
      :model-value="checked"
      @click.stop
      @change="handleToggle"
    />
    <LucideIcon name="grip-vertical" class="draggHandle" />
    <div class="catalog-item-body">
      <div class="catalog-item-index" v-if="showIndex">{{ indexNumber }}.</div>
      <div class="catalog-item-title" v-plain-text="title"></div>
    </div>
  </div>
</template>
<script setup lang="ts">
import LucideIcon from '@/common/components/LucideIcon.vue'
interface Props {
  title: string
  indexNumber: string | number
  showIndex: boolean
  /** 是否被批量操作勾选 */
  checked?: boolean
}

interface Emit {
  (ev: 'select'): void
  (ev: 'toggle'): void
}

withDefaults(defineProps<Props>(), {
  title: '',
  indexNumber: '',
  showIndex: false,
  checked: false
})

const emit = defineEmits<Emit>()

const handleSelect = () => {
  emit('select')
}

const handleToggle = () => {
  emit('toggle')
}
</script>
<style lang="scss" scoped>
.question-catalog-item {
  position: relative;
  border-top: 1px solid #ebebeb;
  font-size: 12px;
  display: flex;
  align-items: center;
  color: #333333;
  cursor: pointer;

  &:last-child {
    border-bottom: 1px solid #ebebeb;
  }

  &.is-checked {
    background: #f7fdfc;
  }

  .catalog-item-check {
    margin-right: 6px;

    :deep(.el-checkbox__label) {
      display: none;
    }
  }

  .lucide-icon {
    line-height: 36px;
    margin-right: 8px;
    color: $font-color;
  }

  .draggHandle {
    margin-top: 0;
    cursor: move;
  }

  .catalog-item-body {
    display: flex;

    .catalog-item-title {
      width: 210px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }
}
</style>
