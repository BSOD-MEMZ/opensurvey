<template>
  <!--
    轻量顶栏：创建问卷页这类「独立页面」用它。
    几何（高度 / 毛玻璃 / 下边框 / 内边距）与 TopNav、SurveyNav 共用 .sk-topbar，
    所以三条顶栏视觉上完全一致，只有内容不同。
  -->
  <div class="nav-header sk-topbar" :class="{ 'is-flat': !boxShadow }">
    <div class="left">
      <img class="logoImg" src="/imgs/s-logo.webp" alt="OpenSurvey" @click="toHomePage" />
      <span class="divider" aria-hidden="true"></span>
      <button type="button" class="back" @click="onBack">
        <i-lucide-arrow-left class="back__icon" />
        <span>返回问卷列表</span>
      </button>
    </div>

    <div class="right">
      <slot name="extra"></slot>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'

interface Props {
  /** 兼容旧调用：false 时不加下边框投影（贴在大白底上时用） */
  boxShadow?: boolean
}

withDefaults(defineProps<Props>(), {
  boxShadow: true
})

const router = useRouter()

const onBack = () => {
  // 与问卷内顶栏的返回保持一致：明确回问卷列表，不依赖浏览器历史
  // （原来用 go(-1)，直接打开 /create 时会退出站点）
  router.push({ name: 'survey' })
}

const toHomePage = () => {
  router.push({ name: 'survey' })
}
</script>

<style lang="scss" scoped>
.nav-header {
  justify-content: space-between;

  &.is-flat {
    border-bottom-color: transparent;
    background: transparent;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }

  .left {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }

  .logoImg {
    width: 34px;
    height: 34px;
    flex: none;
    cursor: pointer;
  }

  .divider {
    width: 1px;
    height: 20px;
    background: var(--sk-line);
    flex: none;
  }

  .back {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    padding: 0 14px;
    border: none;
    border-radius: var(--sk-r-pill);
    background: transparent;
    color: var(--sk-ink-2);
    font-family: inherit;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color var(--sk-dur) var(--sk-ease),
      color var(--sk-dur) var(--sk-ease);

    &:hover {
      background: rgba(119, 238, 221, 0.16);
      color: var(--sk-teal-deep);
    }
  }

  .back__icon {
    width: 16px;
    height: 16px;
    flex: none;
  }
}
</style>
