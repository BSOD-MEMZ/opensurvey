<template>
  <div class="left-side">
    <div class="main">
      <div class="new-title">请选择创建的问卷类型</div>
      <ul class="new-cardList">
        <li
          v-for="item in renderData"
          class="list-item"
          :key="item.type"
          :class="{ 'is-selected': selectType === item.type }"
          @click="handleSelectType(item.type)"
        >
          <span class="icon-tile">
            <component :is="ICON_MAP[item.type]" class="icon-tile__glyph" />
          </span>
          <div class="container">
            <p class="title">{{ item.title }}</p>
            <p class="desc">{{ item.desc }}</p>
          </div>
          <i-lucide-check class="check-mark" />
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { SURVEY_TYPE_LIST } from '../types'
// 图标统一 Lucide：原来这 3 个是 webp 位图（青绿圆底），
// 与全站的线性图标语言不一致，这里换成同一套描边图标
import IconFileText from '~icons/lucide/file-text'
import IconVote from '~icons/lucide/vote'
import IconClipboardCheck from '~icons/lucide/clipboard-check'

interface Props {
  selectType?: string
}

withDefaults(defineProps<Props>(), {
  selectType: ''
})

const emit = defineEmits(['selectTypeChange'])

const handleSelectType = (selectType: string) => {
  emit('selectTypeChange', selectType)
}

const renderData = computed(() => SURVEY_TYPE_LIST)

const ICON_MAP: Record<string, any> = {
  normal: IconFileText,
  nps: IconClipboardCheck,
  vote: IconVote,
  register: IconClipboardCheck
}
</script>

<style lang="scss" scoped>
.left-side {
  position: relative;
  height: 100%;
  overflow-y: auto;
  width: 575px;
  /* 与右侧表单同一块底色，中间只留一道淡分隔线，不再压一整块死白 */
  background: transparent;

  .main {
    width: 560px;
    min-height: 100%;
    box-sizing: border-box;
    padding: 48px 24px 48px 64px;
    border-right: 1px solid var(--sk-line);

    .new-title {
      color: var(--sk-ink);
      font-size: 24px;
      font-weight: 700;
      letter-spacing: 0;
      margin: 0 0 32px;
    }
  }
}

.new-cardList {
  display: flex;
  flex-direction: column;
  gap: 12px;

  .list-item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 16px;
    width: 100%;
    padding: 16px 20px;
    box-sizing: border-box;
    border: 1px solid var(--sk-line);
    /* 原来写 2px，跟站内胶囊按钮/12px 输入框完全不在一个体系里 */
    border-radius: var(--sk-r-lg);
    background: var(--sk-surface);
    box-shadow: var(--sk-shadow-sm);
    cursor: pointer;
    transition:
      border-color var(--sk-dur) var(--sk-ease),
      box-shadow var(--sk-dur) var(--sk-ease),
      transform var(--sk-dur) var(--sk-ease),
      background-color var(--sk-dur) var(--sk-ease);

    &:hover {
      transform: translateY(-1px);
      box-shadow: var(--sk-shadow);
      border-color: rgba(119, 238, 221, 0.7);
    }

    &.is-selected {
      border-color: var(--sk-teal-mid);
      background: rgba(119, 238, 221, 0.1);
      box-shadow: var(--sk-ring), var(--sk-shadow-sm);

      .icon-tile {
        background: var(--sk-teal);
        color: #2f3a5c;
      }

      .check-mark {
        opacity: 1;
        transform: scale(1);
      }
    }

    .icon-tile {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      flex: none;
      border-radius: var(--sk-r-sm);
      background: rgba(119, 238, 221, 0.16);
      color: var(--sk-teal-deep);
      transition:
        background-color var(--sk-dur) var(--sk-ease),
        color var(--sk-dur) var(--sk-ease);
    }

    .icon-tile__glyph {
      width: 22px;
      height: 22px;
    }

    .container {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }

    .title {
      color: var(--sk-ink);
      font-size: 16px;
      font-weight: 600;
      line-height: 1.3;
    }

    .desc {
      font-size: 12px;
      line-height: 1.5;
      color: var(--sk-ink-3);
    }

    .check-mark {
      width: 18px;
      height: 18px;
      flex: none;
      margin-left: auto;
      color: var(--sk-teal-ink);
      opacity: 0;
      transform: scale(0.7);
      transition:
        opacity var(--sk-dur) var(--sk-ease),
        transform var(--sk-dur) var(--sk-ease);
    }
  }
}
</style>
