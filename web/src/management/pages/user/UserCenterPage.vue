<template>
  <div class="user-center">
    <TopNav class="top" />

    <div class="user-center__body">
      <div class="user-center__inner">
        <!-- 左：账号卡 + 分区导航 -->
        <aside class="uc-side">
          <div class="uc-account">
            <img class="uc-account__avatar" :src="profile?.avatar || DEFAULT_AVATAR" alt="" />
            <div class="uc-account__meta">
              <div class="uc-account__name">{{ profile?.nickname || profile?.username || '—' }}</div>
              <div class="uc-account__id">账号 {{ profile?.username || '' }}</div>
            </div>
          </div>

          <nav class="uc-nav">
            <a
              v-for="item in tabs"
              :key="item.name"
              class="uc-nav__item"
              :class="{ 'is-active': active === item.name }"
              @click="switchTab(item.name)"
            >
              <component :is="item.icon" class="uc-nav__icon" />
              <span>{{ item.label }}</span>
            </a>
          </nav>
        </aside>

        <!-- 右：内容 -->
        <section class="uc-main">
          <!-- 个人资料 -->
          <div v-if="active === 'profile'" class="uc-card">
            <header class="uc-card__head">
              <h2>个人资料</h2>
              <p>昵称和头像只影响界面显示，登录仍然用账号名。</p>
            </header>

            <div class="uc-avatar-row">
              <img class="uc-avatar-row__img" :src="form.avatar || DEFAULT_AVATAR" alt="头像预览" />
              <div class="uc-avatar-row__actions">
                <el-upload
                  class="uc-upload"
                  action="/api/file/upload"
                  accept="image/*"
                  :show-file-list="false"
                  :data="{ channel: 'upload' }"
                  :headers="uploadHeaders"
                  :before-upload="beforeAvatarUpload"
                  :on-success="onAvatarUploaded"
                  :on-error="onAvatarError"
                >
                  <el-button :loading="uploading">上传新头像</el-button>
                </el-upload>
                <el-button v-if="form.avatar" link @click="form.avatar = ''">恢复默认头像</el-button>
                <div class="uc-avatar-row__tip">支持 JPG / PNG / WebP，不超过 2MB。建议正方形。</div>
              </div>
            </div>

            <el-form label-width="96px" label-position="left" class="uc-form">
              <el-form-item label="账号">
                <el-input :model-value="profile?.username || ''" disabled />
                <div class="uc-form__tip">账号名用于登录，暂不支持修改。</div>
              </el-form-item>
              <el-form-item label="昵称">
                <el-input
                  v-model="form.nickname"
                  maxlength="32"
                  show-word-limit
                  placeholder="留空则显示账号名"
                />
              </el-form-item>
              <el-form-item>
                <el-button type="primary" :loading="savingProfile" @click="saveProfile">
                  保存资料
                </el-button>
              </el-form-item>
            </el-form>
          </div>

          <!-- 账号安全 -->
          <div v-else-if="active === 'security'" class="uc-card">
            <header class="uc-card__head">
              <h2>账号安全</h2>
              <p>修改密码需要先验证原密码。改完后当前登录态继续有效，其他设备需重新登录。</p>
            </header>

            <el-form label-width="96px" label-position="left" class="uc-form" @submit.prevent>
              <el-form-item label="原密码">
                <el-input v-model="pwd.oldPassword" type="password" show-password autocomplete="current-password" />
              </el-form-item>
              <el-form-item label="新密码">
                <el-input v-model="pwd.newPassword" type="password" show-password autocomplete="new-password" />
              </el-form-item>
              <el-form-item label="确认">
                <el-input v-model="pwd.confirm" type="password" show-password autocomplete="new-password" />
              </el-form-item>
              <el-form-item>
                <el-button type="primary" :loading="savingPwd" @click="submitPassword">修改密码</el-button>
              </el-form-item>
            </el-form>
          </div>

          <!-- AI 助手：与独立页 `/settings/ai` 共用同一个面板 -->
          <div v-else class="uc-card uc-card--flush">
            <AiSettingsPanel />
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'
import 'element-plus/theme-chalk/src/upload.scss'
import type { UploadProps } from 'element-plus'

import TopNav from '@/management/components/TopNav.vue'
import AiSettingsPanel from '@/management/pages/ai/AiSettingsPanel.vue'
import { DEFAULT_AVATAR, useUserStore } from '@/management/stores/user'
import { changePassword, getProfile, updateProfile } from '@/management/api/user'

import IconUser from '~icons/lucide/user'
import IconLock from '~icons/lucide/lock'
import IconSparkles from '~icons/lucide/sparkles'

type TabName = 'profile' | 'security' | 'ai'

const route = useRoute()
const router = useRouter()
const userStore = useUserStore()

const profile = computed(() => userStore.profile)

const tabs: Array<{ name: TabName; label: string; icon: any }> = [
  { name: 'profile', label: '个人资料', icon: IconUser },
  { name: 'security', label: '账号安全', icon: IconLock },
  { name: 'ai', label: 'AI 助手', icon: IconSparkles }
]

const active = ref<TabName>('profile')

const switchTab = (name: TabName) => {
  active.value = name
  // 同步到 query，方便顶栏「AI 助手」直接跳到这一页的 AI 分区、也能分享链接
  router.replace({ query: { ...route.query, tab: name } })
}

const form = reactive({ nickname: '', avatar: '' })
const pwd = reactive({ oldPassword: '', newPassword: '', confirm: '' })
const savingProfile = ref(false)
const savingPwd = ref(false)
const uploading = ref(false)

const uploadHeaders = computed(() => ({
  Authorization: `Bearer ${userStore.userInfo?.token || ''}`
}))

const syncForm = () => {
  form.nickname = profile.value?.nickname && profile.value.nickname !== profile.value.username
    ? profile.value.nickname
    : ''
  form.avatar = profile.value?.avatar || ''
}

const load = async () => {
  const data = await getProfile().catch(() => null as any)
  if (data?.code === 200 && data.data) {
    userStore.profile = data.data
    syncForm()
  } else {
    // 接口失败也把表单按本地已知信息填一下，避免全是空的
    syncForm()
  }
}

const saveProfile = async () => {
  savingProfile.value = true
  try {
    const res: any = await updateProfile({
      nickname: form.nickname.trim(),
      avatar: form.avatar
    })
    if (res.code === 200) {
      userStore.profile = res.data
      syncForm()
      ElMessage.success('已保存')
    } else {
      ElMessage.error(res?.errmsg || '保存失败')
    }
  } catch (error: any) {
    ElMessage.error(error?.message || '保存失败')
  } finally {
    savingProfile.value = false
  }
}

const beforeAvatarUpload: UploadProps['beforeUpload'] = (file) => {
  const isImage = /^image\//.test(file.type)
  if (!isImage) {
    ElMessage.error('只能上传图片')
    return false
  }
  if (file.size / 1024 / 1024 > 2) {
    ElMessage.error('图片大小不得超过 2MB')
    return false
  }
  uploading.value = true
  return true
}

const onAvatarUploaded = (response: any) => {
  uploading.value = false
  const url = response?.data?.url
  if (!url) {
    ElMessage.error(response?.errmsg || '上传失败')
    return
  }
  form.avatar = url
  ElMessage.success('头像已就绪，点「保存资料」生效')
}

const onAvatarError = () => {
  uploading.value = false
  ElMessage.error('上传失败，请重试')
}

const submitPassword = async () => {
  if (!pwd.oldPassword) {
    ElMessage.warning('请填写原密码')
    return
  }
  if (!pwd.newPassword) {
    ElMessage.warning('请填写新密码')
    return
  }
  if (pwd.newPassword !== pwd.confirm) {
    ElMessage.warning('两次输入的新密码不一致')
    return
  }
  if (pwd.newPassword === pwd.oldPassword) {
    ElMessage.warning('新密码不能与原密码相同')
    return
  }

  savingPwd.value = true
  try {
    const res: any = await changePassword({
      oldPassword: pwd.oldPassword,
      newPassword: pwd.newPassword
    })
    if (res.code === 200) {
      ElMessage.success('密码已修改')
      pwd.oldPassword = ''
      pwd.newPassword = ''
      pwd.confirm = ''
    } else {
      ElMessage.error(res?.errmsg || '修改失败')
    }
  } catch (error: any) {
    ElMessage.error(error?.message || '修改失败')
  } finally {
    savingPwd.value = false
  }
}

onMounted(async () => {
  const tab = String(route.query.tab || '')
  if (tab === 'security' || tab === 'ai' || tab === 'profile') {
    active.value = tab as TabName
  }
  await userStore.loadProfile()
  await load()
})
</script>

<style lang="scss" scoped>
.user-center {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;

  .top {
    flex: none;
  }

  &__body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 24px 24px 48px;
  }

  &__inner {
    display: flex;
    align-items: flex-start;
    gap: 16px;
    width: 100%;
    max-width: 1160px;
    margin: 0 auto;
  }
}

/* 左侧账号卡 + 分区导航 */
.uc-side {
  flex: 0 0 240px;
  padding: 16px;
  background: var(--sk-glass, rgba(255, 255, 255, 0.72));
  -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(255, 255, 255, 0.6);
  border-radius: var(--sk-r-lg, 18px);
  box-shadow: var(--sk-shadow-sm);
}

.uc-account {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-bottom: 16px;
  border-bottom: 1px dashed var(--sk-line, #e6e9f2);

  &__avatar {
    flex: none;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    object-fit: cover;
    background: #eef4fb;
  }

  &__meta {
    min-width: 0;
  }

  &__name {
    font-size: 15px;
    font-weight: 700;
    color: var(--sk-ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__id {
    margin-top: 2px;
    font-size: 12px;
    color: var(--sk-ink-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.uc-nav {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 12px;

  &__item {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 38px;
    padding: 0 12px;
    border-radius: var(--sk-r, 12px);
    font-size: 14px;
    color: var(--sk-ink-2);
    cursor: pointer;
    transition: background-color var(--sk-dur, 0.16s) var(--sk-ease, ease),
      color var(--sk-dur, 0.16s) var(--sk-ease, ease);

    &:hover {
      background: #f2fdfb;
      color: var(--sk-teal-ink, #1f8a7d);
    }

    &.is-active {
      background: #eafcf9;
      color: var(--sk-teal-ink, #1f8a7d);
      font-weight: 700;
    }
  }

  &__icon {
    width: 16px;
    height: 16px;
    flex: none;
  }
}

/* 右侧内容卡 */
.uc-main {
  flex: 1;
  min-width: 0;
}

.uc-card {
  padding: 24px 28px 28px;
  background: var(--sk-surface, #fff);
  border: 1px solid var(--sk-line, #e6e9f2);
  border-radius: var(--sk-r-lg, 18px);
  box-shadow: var(--sk-shadow-sm);

  /* AI 面板自带内边距，这里不要再套一层 */
  &--flush {
    padding: 0;
    overflow: hidden;
  }

  &__head {
    margin-bottom: 20px;
    padding-bottom: 14px;
    border-bottom: 1px dashed var(--sk-line, #e6e9f2);

    h2 {
      margin: 0 0 6px;
      font-size: 17px;
      font-weight: 700;
      color: var(--sk-ink);
    }

    p {
      margin: 0;
      font-size: 12px;
      line-height: 1.7;
      color: var(--sk-ink-3);
    }
  }
}

.uc-avatar-row {
  display: flex;
  align-items: center;
  gap: 20px;
  margin-bottom: 20px;

  &__img {
    flex: none;
    width: 76px;
    height: 76px;
    border-radius: 50%;
    object-fit: cover;
    background: #eef4fb;
    border: 1px solid var(--sk-line, #e6e9f2);
  }

  &__actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
    min-width: 0;
  }

  &__tip {
    flex-basis: 100%;
    font-size: 12px;
    color: var(--sk-ink-3);
  }
}

.uc-upload {
  display: inline-block;
}

.uc-form {
  max-width: 520px;

  &__tip {
    font-size: 12px;
    line-height: 1.6;
    color: var(--sk-ink-3);
    margin-top: 2px;
  }

  :deep(.el-form-item__label) {
    color: var(--sk-ink-2);
  }
}

@media (max-width: 860px) {
  .user-center__inner {
    flex-direction: column;
  }

  .uc-side {
    flex: 1 1 auto;
    width: 100%;
  }

  .uc-nav {
    flex-direction: row;
    flex-wrap: wrap;
  }

  .uc-main {
    width: 100%;
  }
}
</style>
