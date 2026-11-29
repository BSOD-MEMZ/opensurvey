<template>
  <div class="top-nav sk-topbar">
    <div class="left">
      <img class="logo-img" src="/imgs/Logo.webp" alt="OpenSurvey" @click="toSurvey" />

      <nav class="nav-tabs">
        <a
          v-for="item in menus"
          :key="item.name"
          class="sk-navtab"
          :class="{ 'is-active': activeMenu === item.name }"
          @click="onSelect(item.name)"
        >
          <component :is="item.icon" class="sk-navtab__icon" />
          <span>{{ item.text }}</span>
        </a>
      </nav>
    </div>

    <div class="login-info">
      <button type="button" class="ai-entry" title="AI 助手设置" @click="toAiSettings">
        <i-lucide-sparkles class="sk-navtab__icon" />
        <span>AI 助手</span>
      </button>

      <!-- 头像 + 昵称整体是用户中心入口：昵称/头像/改密码/AI 配置都在那一页 -->
      <button type="button" class="user-entry" title="用户中心" @click="toUserCenter">
        <span class="login-info__name">
          <i-lucide-user class="sk-navtab__icon" />
          {{ displayName }}
        </span>
        <img class="login-info-img" :src="avatarUrl" alt="" />
      </button>

      <button type="button" class="logout" @click="handleLogout">
        <i-lucide-log-out class="sk-navtab__icon" />
        <span>退出</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { ElMessageBox } from 'element-plus'
import { useRouter, useRoute } from 'vue-router'
import { useUserStore } from '@/management/stores/user'
// 图标统一走 Lucide（unplugin-icons 自动导入，无需注册组件）
import IconClipboardList from '~icons/lucide/clipboard-list'
import IconDownload from '~icons/lucide/download'
import IconShield from '~icons/lucide/shield-check'

const router = useRouter()
const route = useRoute()

const userStore = useUserStore()
const displayName = computed(() => userStore.displayName)
const avatarUrl = computed(() => userStore.avatarUrl)

const menus = computed(() => {
  const base = [
    { name: 'survey', text: '问卷列表', icon: IconClipboardList },
    { name: 'download', text: '下载中心', icon: IconDownload }
  ]
  // 管理面板只对管理员显示；普通用户看不到入口，服务端也不放行
  if (userStore.isAdmin) {
    base.push({ name: 'admin', text: '管理面板', icon: IconShield })
  }
  return base
})

// 之前写的是 default-active-index（Element Plus 里没有这个属性），等于没生效，
// 结果是菜单永远不高亮当前页。现在改成本地计算，与路由名一致。
const activeMenu = computed(() => {
  const name = String(route.name || '')
  if (name === 'download' || name === 'admin') {
    return name
  }
  return 'survey'
})

const onSelect = (name: string) => {
  if (name === activeMenu.value) return
  router.push({ name })
}

const toSurvey = () => router.push({ name: 'survey' })

const toAiSettings = () => router.push({ name: 'userCenter', query: { tab: 'ai' } })

const toUserCenter = () => router.push({ name: 'userCenter' })

const handleLogout = async () => {
  try {
    await ElMessageBox.confirm('退出后需要重新登录才能继续使用，是否退出？', '退出登录', {
      confirmButtonText: '退出',
      cancelButtonText: '取消',
      type: 'warning'
    })
  } catch {
    return
  }
  userStore.logout()
  router.replace({ name: 'login' })
}
</script>

<style lang="scss" scoped>
/* 顶栏几何（高度 / 毛玻璃 / 下边框 / 内边距）来自全局 .sk-topbar，这里只排内容 */
.top-nav {
  .left {
    display: flex;
    align-items: center;
    gap: 24px;
    min-width: 0;
  }

  .logo-img {
    width: 96px;
    height: auto;
    cursor: pointer;
    flex: none;
  }

  .nav-tabs {
    display: flex;
    align-items: center;
    gap: 6px;
  }
}

.login-info {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
  font-size: 14px;
  color: var(--sk-ink-2);

  /* 头像 + 昵称整块可点，进用户中心 */
  .user-entry {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 34px;
    padding: 0 6px 0 10px;
    border: 1px solid transparent;
    border-radius: var(--sk-r-pill);
    background: transparent;
    font-family: inherit;
    cursor: pointer;
    transition:
      background-color var(--sk-dur) var(--sk-ease),
      border-color var(--sk-dur) var(--sk-ease);

    &:hover {
      background: #f2fdfb;
      border-color: #cdeee8;
    }
  }

  &__name {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 160px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
    color: var(--sk-ink);
  }

  .login-info-img {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    object-fit: cover;
  }

  /* AI 助手入口：比退出按钮更「重」一点，因为它是个功能入口 */
  .ai-entry {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 30px;
    padding: 0 12px;
    border: 1px solid #cdeee8;
    border-radius: var(--sk-r-pill);
    background: #f2fdfb;
    color: var(--sk-teal-deep);
    font-size: 13px;
    font-weight: 600;
    font-family: inherit;
    cursor: pointer;
    transition:
      background-color var(--sk-dur) var(--sk-ease),
      border-color var(--sk-dur) var(--sk-ease);

    &:hover {
      background: #e3f9f5;
      border-color: #a5e3d8;
    }
  }

  .logout {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 30px;
    margin-left: 6px;
    padding: 0 12px;
    border: none;
    border-radius: var(--sk-r-pill);
    background: transparent;
    color: var(--sk-teal-deep);
    font-size: 14px;
    font-weight: 600;
    font-family: inherit;
    cursor: pointer;
    transition:
      background-color var(--sk-dur) var(--sk-ease),
      color var(--sk-dur) var(--sk-ease);

    &:hover {
      background: rgba(119, 238, 221, 0.18);
      color: var(--sk-teal-ink);
    }
  }
}

.sk-navtab__icon {
  width: 16px;
  height: 16px;
  flex: none;
}
</style>
