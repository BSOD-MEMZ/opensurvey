<template>
  <div class="admin-page">
    <TopNav class="top" />

    <div class="admin-scroll">
      <div class="admin-inner">
        <header class="admin-hero">
          <div class="admin-hero__text">
            <span class="admin-hero__badge">
              <i-lucide-shield-check />
              管理员
            </span>
            <h1>管理面板</h1>
            <p>管理用户账号、问卷与全站操作记录。这里的写操作都会记入审计日志。</p>
          </div>
          <el-button class="admin-hero__refresh" :loading="refreshing" @click="refreshAll">
            <i-lucide-refresh-cw />
            <span>刷新</span>
          </el-button>
        </header>

        <section class="admin-kpis">
          <article v-for="item in kpis" :key="item.key" class="kpi" :class="`kpi--${item.tone}`">
            <span class="kpi__icon"><component :is="item.icon" /></span>
            <div class="kpi__body">
              <strong class="kpi__value">{{ item.value }}</strong>
              <span class="kpi__label">{{ item.label }}</span>
            </div>
            <span v-if="item.hint" class="kpi__hint">{{ item.hint }}</span>
          </article>
        </section>

        <section class="admin-panel">
          <el-tabs v-model="activeTab" class="admin-tabs">
            <!-- ============================ 用户 ============================ -->
            <el-tab-pane label="用户" name="users">
              <div class="admin-toolbar">
                <el-input
                  v-model="users.keyword"
                  class="admin-toolbar__search"
                  placeholder="搜索账号或昵称"
                  clearable
                  @keyup.enter="searchUsers"
                  @clear="searchUsers"
                >
                  <template #prefix><i-lucide-search /></template>
                </el-input>
                <el-select
                  v-model="users.role"
                  class="admin-toolbar__select"
                  placeholder="全部角色"
                  @change="searchUsers"
                >
                  <el-option label="全部角色" value="" />
                  <el-option label="管理员" value="admin" />
                  <el-option label="普通用户" value="user" />
                </el-select>
                <div class="admin-toolbar__spacer"></div>
                <span class="admin-toolbar__hint">共 {{ users.total }} 人</span>
                <el-button type="primary" @click="openCreateUser">
                  <i-lucide-user-plus />
                  <span>新建用户</span>
                </el-button>
              </div>

              <el-table
                v-loading="loading.users"
                :data="users.list"
                class="admin-table"
                row-key="id"
                empty-text="没有符合条件的用户"
              >
                <el-table-column label="账号" min-width="200">
                  <template #default="{ row }">
                    <div class="user-cell">
                      <img class="user-cell__avatar" :src="row.avatar || DEFAULT_AVATAR" alt="" />
                      <div class="user-cell__meta">
                        <span class="user-cell__name">
                          {{ row.username }}
                          <el-tag v-if="row.isSelf" size="small" type="info" effect="plain">你</el-tag>
                          <el-tag v-if="row.disabled" size="small" type="danger" effect="plain">
                            已停用
                          </el-tag>
                        </span>
                        <span class="user-cell__sub">{{ row.nickname }}</span>
                      </div>
                    </div>
                  </template>
                </el-table-column>
                <el-table-column label="角色" width="110">
                  <template #default="{ row }">
                    <el-tag :type="row.role === 'admin' ? 'warning' : 'info'" effect="light">
                      {{ row.role === 'admin' ? '管理员' : '普通用户' }}
                    </el-tag>
                  </template>
                </el-table-column>
                <el-table-column label="问卷数" width="100" align="right">
                  <template #default="{ row }">{{ row.surveyCount }}</template>
                </el-table-column>
                <el-table-column label="注册时间" width="170">
                  <template #default="{ row }">{{ fmtDate(row.createdAt) }}</template>
                </el-table-column>
                <el-table-column label="操作" width="210" fixed="right">
                  <template #default="{ row }">
                    <el-button link type="primary" @click="openEditUser(row)">编辑</el-button>
                    <el-button
                      link
                      :type="row.disabled ? 'success' : 'warning'"
                      :disabled="row.isSelf"
                      @click="toggleUserDisabled(row)"
                    >
                      {{ row.disabled ? '启用' : '停用' }}
                    </el-button>
                    <el-button link type="danger" :disabled="row.isSelf" @click="openDeleteUser(row)">
                      删除
                    </el-button>
                  </template>
                </el-table-column>
              </el-table>

              <div class="admin-pager">
                <el-pagination
                  v-model:current-page="users.page"
                  :page-size="users.pageSize"
                  :total="users.total"
                  layout="prev, pager, next"
                  background
                  @current-change="loadUsers"
                />
              </div>
            </el-tab-pane>

            <!-- ============================ 问卷 ============================ -->
            <el-tab-pane label="问卷" name="surveys">
              <div class="admin-toolbar">
                <el-input
                  v-model="surveys.keyword"
                  class="admin-toolbar__search"
                  placeholder="搜索标题、所有者或路径"
                  clearable
                  @keyup.enter="searchSurveys"
                  @clear="searchSurveys"
                >
                  <template #prefix><i-lucide-search /></template>
                </el-input>
                <el-select
                  v-model="surveys.status"
                  class="admin-toolbar__select"
                  placeholder="全部状态"
                  @change="searchSurveys"
                >
                  <el-option label="全部状态" value="" />
                  <el-option v-for="(label, value) in STATUS_LABEL" :key="value" :label="label" :value="value" />
                </el-select>
                <el-checkbox v-model="surveys.includeDeleted" @change="searchSurveys">
                  包含已归档
                </el-checkbox>
                <div class="admin-toolbar__spacer"></div>
                <span class="admin-toolbar__hint">共 {{ surveys.total }} 份</span>
              </div>

              <el-table
                v-loading="loading.surveys"
                :data="surveys.list"
                class="admin-table"
                row-key="id"
                empty-text="没有符合条件的问卷"
              >
                <el-table-column label="问卷" min-width="260">
                  <template #default="{ row }">
                    <div class="survey-cell">
                      <span class="survey-cell__title">
                        {{ row.title || '（无标题）' }}
                        <el-tag v-if="row.isDeleted" size="small" type="info" effect="plain">已归档</el-tag>
                      </span>
                      <span class="survey-cell__path">{{ row.surveyPath }}</span>
                    </div>
                  </template>
                </el-table-column>
                <el-table-column label="所有者" width="150">
                  <template #default="{ row }">{{ row.ownerName }}</template>
                </el-table-column>
                <el-table-column label="状态" width="110">
                  <template #default="{ row }">
                    <el-tag :type="statusTagType(row.status)" effect="light">
                      {{ STATUS_LABEL[row.status] || row.status || '—' }}
                    </el-tag>
                  </template>
                </el-table-column>
                <el-table-column label="答卷" width="90" align="right">
                  <template #default="{ row }">{{ row.responseCount }}</template>
                </el-table-column>
                <el-table-column label="创建时间" width="170">
                  <template #default="{ row }">{{ fmtDate(row.createdAt) }}</template>
                </el-table-column>
                <el-table-column label="操作" width="230" fixed="right">
                  <template #default="{ row }">
                    <el-button link type="primary" @click="openSurvey(row)">打开</el-button>
                    <el-button v-if="!row.isDeleted" link type="warning" @click="archiveSurvey(row)">
                      归档
                    </el-button>
                    <el-button v-else link type="success" @click="restoreSurvey(row)">恢复</el-button>
                    <el-button link type="danger" @click="purgeSurvey(row)">彻底删除</el-button>
                  </template>
                </el-table-column>
              </el-table>

              <div class="admin-pager">
                <el-pagination
                  v-model:current-page="surveys.page"
                  :page-size="surveys.pageSize"
                  :total="surveys.total"
                  layout="prev, pager, next"
                  background
                  @current-change="loadSurveys"
                />
              </div>
            </el-tab-pane>

            <!-- ========================== 操作日志 ========================== -->
            <el-tab-pane label="操作日志" name="audit">
              <div class="admin-toolbar">
                <el-select
                  v-model="audit.action"
                  class="admin-toolbar__select admin-toolbar__select--wide"
                  placeholder="全部动作"
                  @change="searchAudit"
                >
                  <el-option label="全部动作" value="" />
                  <el-option
                    v-for="(label, value) in AUDIT_ACTION_LABEL"
                    :key="value"
                    :label="label"
                    :value="value"
                  />
                </el-select>
                <el-select
                  v-model="audit.targetType"
                  class="admin-toolbar__select"
                  placeholder="全部对象"
                  @change="searchAudit"
                >
                  <el-option label="全部对象" value="" />
                  <el-option label="问卷" value="survey" />
                  <el-option label="答卷" value="response" />
                  <el-option label="用户" value="user" />
                  <el-option label="渠道" value="channel" />
                </el-select>
                <div class="admin-toolbar__spacer"></div>
                <span class="admin-toolbar__hint">共 {{ audit.total }} 条</span>
              </div>

              <el-table
                v-loading="loading.audit"
                :data="audit.list"
                class="admin-table"
                row-key="id"
                empty-text="没有符合条件的记录"
              >
                <el-table-column label="时间" width="170">
                  <template #default="{ row }">{{ fmtDate(row.createdAt) }}</template>
                </el-table-column>
                <el-table-column label="操作人" width="140">
                  <template #default="{ row }">{{ row.actor || '—' }}</template>
                </el-table-column>
                <el-table-column label="动作" width="180">
                  <template #default="{ row }">
                    <el-tag :type="auditTagType(row.action)" effect="light">
                      {{ auditLabel(row) }}
                    </el-tag>
                  </template>
                </el-table-column>
                <el-table-column label="对象" min-width="200">
                  <template #default="{ row }">
                    <span class="audit-target">{{ row.targetName || row.targetId || '—' }}</span>
                    <span class="audit-target__type">{{ targetLabel(row.targetType) }}</span>
                  </template>
                </el-table-column>
                <el-table-column label="结果" width="90">
                  <template #default="{ row }">
                    <span :class="row.result === 'success' ? 'is-ok' : 'is-bad'">
                      {{ row.result === 'success' ? '成功' : '失败' }}
                    </span>
                  </template>
                </el-table-column>
                <el-table-column label="IP" width="140">
                  <template #default="{ row }">{{ row.ip || '—' }}</template>
                </el-table-column>
              </el-table>

              <div class="admin-pager">
                <el-pagination
                  v-model:current-page="audit.page"
                  :page-size="audit.pageSize"
                  :total="audit.total"
                  layout="prev, pager, next"
                  background
                  @current-change="loadAudit"
                />
              </div>
            </el-tab-pane>
          </el-tabs>
        </section>
      </div>
    </div>

    <!-- ========================== 新建 / 编辑用户 ========================== -->
    <el-dialog
      v-model="userDialog.visible"
      :title="userDialog.mode === 'create' ? '新建用户' : '编辑用户'"
      width="460px"
      class="admin-dialog"
    >
      <el-form label-width="82px" @submit.prevent>
        <el-form-item label="账号">
          <el-input
            v-model="userDialog.form.username"
            :disabled="userDialog.mode === 'edit'"
            maxlength="32"
            placeholder="用于登录，不能有空格"
          />
          <div v-if="userDialog.mode === 'edit'" class="admin-dialog__tip">账号名是登录凭据，不支持修改。</div>
        </el-form-item>
        <el-form-item :label="userDialog.mode === 'create' ? '密码' : '重置密码'">
          <el-input
            v-model="userDialog.form.password"
            type="password"
            show-password
            autocomplete="new-password"
            maxlength="64"
            :placeholder="userDialog.mode === 'create' ? '可留空（内网自部署允许弱口令）' : '留空则不修改'"
          />
        </el-form-item>
        <el-form-item v-if="userDialog.mode === 'edit'" label="昵称">
          <el-input v-model="userDialog.form.nickname" maxlength="32" placeholder="留空则显示账号名" />
        </el-form-item>
        <el-form-item label="角色">
          <el-radio-group v-model="userDialog.form.role" :disabled="userDialog.form.isSelf">
            <el-radio-button value="user">普通用户</el-radio-button>
            <el-radio-button value="admin">管理员</el-radio-button>
          </el-radio-group>
          <div v-if="userDialog.form.isSelf" class="admin-dialog__tip">不能修改自己的角色。</div>
        </el-form-item>
        <el-form-item v-if="userDialog.mode === 'edit'" label="账号状态">
          <el-switch
            v-model="userDialog.form.disabled"
            :disabled="userDialog.form.isSelf"
            active-text="停用"
            inactive-text="正常"
            inline-prompt
          />
          <div class="admin-dialog__tip">停用后无法登录，已登录的会话也会在下次请求时失效。</div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="userDialog.visible = false">取消</el-button>
        <el-button type="primary" :loading="userDialog.saving" @click="submitUserDialog">
          {{ userDialog.mode === 'create' ? '创建' : '保存' }}
        </el-button>
      </template>
    </el-dialog>

    <!-- ============================ 删除用户 ============================ -->
    <el-dialog v-model="deleteDialog.visible" title="删除用户" width="440px" class="admin-dialog">
      <p class="admin-dialog__confirm">
        确定删除账号 <strong>{{ deleteDialog.user?.username }}</strong> 吗？此操作不可撤销。
      </p>
      <el-checkbox v-if="deleteDialog.user?.surveyCount" v-model="deleteDialog.deleteSurveys">
        同时删除该用户名下的 {{ deleteDialog.user?.surveyCount }} 份问卷（含答卷数据入口）
      </el-checkbox>
      <p v-else class="admin-dialog__tip">该用户名下没有问卷。</p>
      <template #footer>
        <el-button @click="deleteDialog.visible = false">取消</el-button>
        <el-button type="danger" :loading="deleteDialog.saving" @click="submitDeleteUser">
          确认删除
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import moment from 'moment'
import 'element-plus/theme-chalk/src/message.scss'
import 'element-plus/theme-chalk/src/message-box.scss'
import 'element-plus/theme-chalk/src/pagination.scss'
import 'element-plus/theme-chalk/src/tabs.scss'
import 'element-plus/theme-chalk/src/table.scss'
import 'element-plus/theme-chalk/src/tag.scss'
import 'element-plus/theme-chalk/src/dialog.scss'
import 'element-plus/theme-chalk/src/switch.scss'
import 'element-plus/theme-chalk/src/checkbox.scss'
import 'element-plus/theme-chalk/src/radio.scss'

import TopNav from '@/management/components/TopNav.vue'
import { DEFAULT_AVATAR, useUserStore } from '@/management/stores/user'
import {
  createUser,
  deleteUser,
  getAuditLogs,
  getOverview,
  getSurveys,
  getUsers,
  updateSurveyStatus,
  updateUser,
  type AdminAuditItem,
  type AdminOverview,
  type AdminSurveyItem,
  type AdminUserItem,
  type AdminUserRole
} from '@/management/api/admin'

import IconUsers from '~icons/lucide/users'
import IconClipboardList from '~icons/lucide/clipboard-list'
import IconInbox from '~icons/lucide/inbox'
import IconCalendarDays from '~icons/lucide/calendar-days'
import IconSparkles from '~icons/lucide/sparkles'

type TabName = 'users' | 'surveys' | 'audit'

const userStore = useUserStore()

const activeTab = ref<TabName>('users')
const refreshing = ref(false)
const overview = ref<AdminOverview | null>(null)

const STATUS_LABEL: Record<string, string> = {
  new: '未发布',
  published: '已发布',
  editing: '编辑中',
  finished: '已结束',
  removed: '已移除'
}

const AUDIT_ACTION_LABEL: Record<string, string> = {
  'admin.user.create': '管理员新建用户',
  'admin.user.update': '管理员修改用户',
  'admin.user.delete': '管理员删除用户',
  'admin.survey.update': '管理员归档/恢复问卷',
  'admin.survey.delete': '管理员删除问卷',
  'auth.login': '登录',
  'auth.logout': '退出登录',
  'survey.create': '创建问卷',
  'survey.delete': '删除问卷',
  'survey.complete_delete': '彻底删除问卷',
  'survey.publish': '发布问卷',
  'survey.pause': '暂停问卷',
  'survey.update': '修改问卷',
  'response.invalidate': '标记答卷无效',
  'response.validate': '恢复答卷有效',
  'response.delete': '删除答卷',
  'response.export': '导出数据',
  'ai.invoke': '调用 AI'
}

const kpis = computed(() => {
  const data = overview.value
  return [
    {
      key: 'users',
      icon: IconUsers,
      tone: 'teal',
      label: '注册用户',
      value: fmtNumber(data?.userCount),
      hint: data ? `其中管理员 ${data.adminCount} 人` : ''
    },
    {
      key: 'surveys',
      icon: IconClipboardList,
      tone: 'blue',
      label: '问卷总数',
      value: fmtNumber(data?.surveyCount),
      hint: data ? `已发布 ${data.publishedSurveyCount} 份` : ''
    },
    {
      key: 'responses',
      icon: IconInbox,
      tone: 'violet',
      label: '累计答卷',
      value: fmtNumber(data?.responseCount),
      hint: data ? `近 7 天 ${fmtNumber(data.responsesLast7d)} 份` : ''
    },
    {
      key: 'new-users',
      icon: IconCalendarDays,
      tone: 'amber',
      label: '近 7 天新增用户',
      value: fmtNumber(data?.newUsersLast7d),
      hint: data ? `停用账号 ${data.disabledUserCount} 个` : ''
    },
    {
      key: 'ai',
      icon: IconSparkles,
      tone: 'pink',
      label: 'AI 调用次数',
      value: fmtNumber(data?.aiInvokeCount),
      hint: '审计统计'
    }
  ]
})

/* ------------------------------- 用户 ------------------------------- */
const users = reactive({
  list: [] as AdminUserItem[],
  total: 0,
  page: 1,
  pageSize: 20,
  keyword: '',
  role: ''
})

const loading = reactive({ users: false, surveys: false, audit: false })

const loadOverview = async () => {
  const res = await getOverview()
  if (res?.code === 200) {
    overview.value = res.data
  }
}

const loadUsers = async () => {
  loading.users = true
  try {
    const res = await getUsers({
      keyword: users.keyword.trim(),
      role: users.role,
      page: users.page,
      pageSize: users.pageSize
    })
    if (res?.code === 200) {
      users.list = res.data.list
      users.total = res.data.total
    } else {
      ElMessage.error(errmsg(res, '加载用户失败'))
    }
  } catch (error) {
    ElMessage.error(catchMessage(error, '加载用户失败'))
  } finally {
    loading.users = false
  }
}

const searchUsers = () => {
  users.page = 1
  loadUsers()
}

/* ------------------------------- 问卷 ------------------------------- */
const surveys = reactive({
  list: [] as AdminSurveyItem[],
  total: 0,
  page: 1,
  pageSize: 20,
  keyword: '',
  status: '',
  includeDeleted: false
})

const loadSurveys = async () => {
  loading.surveys = true
  try {
    const res = await getSurveys({
      keyword: surveys.keyword.trim(),
      status: surveys.status,
      includeDeleted: surveys.includeDeleted,
      page: surveys.page,
      pageSize: surveys.pageSize
    })
    if (res?.code === 200) {
      surveys.list = res.data.list
      surveys.total = res.data.total
    } else {
      ElMessage.error(errmsg(res, '加载问卷失败'))
    }
  } catch (error) {
    ElMessage.error(catchMessage(error, '加载问卷失败'))
  } finally {
    loading.surveys = false
  }
}

const searchSurveys = () => {
  surveys.page = 1
  loadSurveys()
}

/* ------------------------------ 审计日志 ------------------------------ */
const audit = reactive({
  list: [] as AdminAuditItem[],
  total: 0,
  page: 1,
  pageSize: 20,
  action: '',
  targetType: ''
})

const loadAudit = async () => {
  loading.audit = true
  try {
    const res = await getAuditLogs({
      action: audit.action,
      targetType: audit.targetType,
      page: audit.page,
      pageSize: audit.pageSize
    })
    if (res?.code === 200) {
      audit.list = res.data.list
      audit.total = res.data.total
    } else {
      ElMessage.error(errmsg(res, '加载日志失败'))
    }
  } catch (error) {
    ElMessage.error(catchMessage(error, '加载日志失败'))
  } finally {
    loading.audit = false
  }
}

const searchAudit = () => {
  audit.page = 1
  loadAudit()
}

/* ------------------------------ 用户弹窗 ------------------------------ */
type UserDialogMode = 'create' | 'edit'

const userDialog = reactive({
  visible: false,
  saving: false,
  mode: 'create' as UserDialogMode,
  editingId: '',
  form: {
    username: '',
    password: '',
    nickname: '',
    role: 'user' as AdminUserRole,
    disabled: false,
    isSelf: false
  }
})

const openCreateUser = () => {
  userDialog.mode = 'create'
  userDialog.editingId = ''
  userDialog.form = {
    username: '',
    password: '',
    nickname: '',
    role: 'user',
    disabled: false,
    isSelf: false
  }
  userDialog.visible = true
}

const openEditUser = (row: AdminUserItem) => {
  userDialog.mode = 'edit'
  userDialog.editingId = row.id
  userDialog.form = {
    username: row.username,
    password: '',
    nickname: row.nickname === row.username ? '' : row.nickname,
    role: row.role,
    disabled: row.disabled,
    isSelf: row.isSelf
  }
  userDialog.visible = true
}

const submitUserDialog = async () => {
  const form = userDialog.form
  const username = form.username.trim()
  if (userDialog.mode === 'create') {
    if (!username) {
      ElMessage.warning('请填写账号')
      return
    }
    if (/\s/.test(username)) {
      ElMessage.warning('账号不能包含空格')
      return
    }
  }

  userDialog.saving = true
  try {
    const res =
      userDialog.mode === 'create'
        ? await createUser({
            username,
            password: form.password,
            role: form.role
          })
        : await updateUser(userDialog.editingId, {
            nickname: form.nickname.trim(),
            role: form.role,
            disabled: form.disabled,
            ...(form.password ? { password: form.password } : {})
          })
    if (res?.code === 200) {
      ElMessage.success(userDialog.mode === 'create' ? '用户已创建' : '已保存')
      userDialog.visible = false
      await refreshAll()
    } else {
      ElMessage.error(errmsg(res, '保存失败'))
    }
  } catch (error) {
    ElMessage.error(catchMessage(error, '保存失败'))
  } finally {
    userDialog.saving = false
  }
}

const toggleUserDisabled = async (row: AdminUserItem) => {
  const next = !row.disabled
  try {
    await ElMessageBox.confirm(
      next
        ? `停用后「${row.username}」将无法登录，已登录的会话也会失效。确定停用吗？`
        : `确定恢复「${row.username}」的登录权限吗？`,
      next ? '停用账号' : '启用账号',
      {
        confirmButtonText: next ? '停用' : '启用',
        cancelButtonText: '取消',
        type: 'warning'
      }
    )
  } catch {
    return
  }
  try {
    const res = await updateUser(row.id, { disabled: next })
    if (res?.code === 200) {
      ElMessage.success(next ? '已停用' : '已启用')
      await Promise.all([loadUsers(), loadOverview()])
    } else {
      ElMessage.error(errmsg(res, '操作失败'))
    }
  } catch (error) {
    ElMessage.error(catchMessage(error, '操作失败'))
  }
}

/* ------------------------------ 删除用户 ------------------------------ */
const deleteDialog = reactive({
  visible: false,
  saving: false,
  deleteSurveys: false,
  user: null as AdminUserItem | null
})

const openDeleteUser = (row: AdminUserItem) => {
  deleteDialog.user = row
  deleteDialog.deleteSurveys = false
  deleteDialog.visible = true
}

const submitDeleteUser = async () => {
  if (!deleteDialog.user) return
  deleteDialog.saving = true
  try {
    const res = await deleteUser(deleteDialog.user.id, deleteDialog.deleteSurveys)
    if (res?.code === 200) {
      ElMessage.success(
        res.data.deletedSurveys
          ? `用户已删除，同时处理了 ${res.data.deletedSurveys} 份问卷`
          : '用户已删除'
      )
      deleteDialog.visible = false
      await refreshAll()
    } else {
      ElMessage.error(errmsg(res, '删除失败'))
    }
  } catch (error) {
    ElMessage.error(catchMessage(error, '删除失败'))
  } finally {
    deleteDialog.saving = false
  }
}

/* ------------------------------ 问卷操作 ------------------------------ */
const openSurvey = (row: AdminSurveyItem) => {
  const url = `${window.location.origin}/render/${row.surveyPath}`
  window.open(url, '_blank', 'noopener')
}

const archiveSurvey = async (row: AdminSurveyItem) => {
  try {
    await ElMessageBox.confirm(
      `归档后「${row.title}」会进入回收站，答题链接不再可用。可以随时恢复。`,
      '归档问卷',
      {
        confirmButtonText: '归档',
        cancelButtonText: '取消',
        type: 'warning'
      }
    )
  } catch {
    return
  }
  await applySurveyAction(row, 'archive', '已归档')
}

const restoreSurvey = async (row: AdminSurveyItem) => {
  await applySurveyAction(row, 'restore', '已恢复')
}

const purgeSurvey = async (row: AdminSurveyItem) => {
  try {
    await ElMessageBox.confirm(
      `「${row.title}」将被彻底删除，所有者回收站里也会消失，且不可恢复。答卷数据不会被物理清除，但问卷入口会失效。`,
      '彻底删除问卷',
      {
        confirmButtonText: '彻底删除',
        cancelButtonText: '取消',
        type: 'error'
      }
    )
  } catch {
    return
  }
  await applySurveyAction(row, 'completeDelete', '已彻底删除')
}

const applySurveyAction = async (
  row: AdminSurveyItem,
  action: 'archive' | 'restore' | 'completeDelete',
  successText: string
) => {
  try {
    const res = await updateSurveyStatus(row.id, action)
    if (res?.code === 200) {
      ElMessage.success(successText)
      await Promise.all([loadSurveys(), loadOverview()])
    } else {
      ElMessage.error(errmsg(res, '操作失败'))
    }
  } catch (error) {
    ElMessage.error(catchMessage(error, '操作失败'))
  }
}

/* ------------------------------- 工具 ------------------------------- */
const refreshAll = async () => {
  refreshing.value = true
  try {
    await Promise.all([loadOverview(), loadUsers(), loadSurveys(), loadAudit()])
  } finally {
    refreshing.value = false
  }
}

const onTabChange = (name: string | number) => {
  if (name === 'users') loadUsers()
  if (name === 'surveys') loadSurveys()
  if (name === 'audit') loadAudit()
}

const fmtDate = (value?: string) => (value ? moment(value).format('YYYY-MM-DD HH:mm') : '—')
const fmtNumber = (value?: number) => (typeof value === 'number' ? value.toLocaleString('zh-CN') : '—')
const errmsg = (res: { errmsg?: string; message?: string }, fallback: string) =>
  res?.errmsg || res?.message || fallback
const catchMessage = (error: unknown, fallback: string) => {
  const message = (error as { message?: string })?.message
  return message && message !== '{}' ? message : fallback
}

const statusTagType = (status: string): 'success' | 'info' | 'warning' | 'danger' | 'primary' => {
  if (status === 'published') return 'success'
  if (status === 'finished') return 'info'
  if (status === 'removed') return 'danger'
  return 'warning'
}

const auditLabel = (row: AdminAuditItem) => {
  // 归档和恢复共用同一个 action，具体做了什么写在 detail.action 里
  if (row.action === 'admin.survey.update') {
    const detailAction = (row.detail as { action?: string } | null)?.action
    return detailAction === 'restore' ? '管理员恢复问卷' : '管理员归档问卷'
  }
  return AUDIT_ACTION_LABEL[row.action] || row.action
}
const auditTagType = (action: string): 'success' | 'info' | 'warning' => {
  if (action.startsWith('admin.')) return 'warning'
  if (action.startsWith('ai.')) return 'info'
  if (action.startsWith('response.')) return 'info'
  return 'success'
}
const TARGET_LABEL: Record<string, string> = {
  survey: '问卷',
  response: '答卷',
  user: '用户',
  channel: '渠道',
  group: '分组'
}
const targetLabel = (type: string) => TARGET_LABEL[type] || type

onMounted(() => {
  void refreshAll()
})
</script>

<style lang="scss" scoped>
.admin-page {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;

  .top {
    flex: none;
  }
}

.admin-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px 24px 56px;
}

.admin-inner {
  width: 100%;
  max-width: 1240px;
  margin: 0 auto;
}

.admin-hero {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 22px 26px;
  border: 1px solid rgba(255, 255, 255, 0.62);
  border-radius: var(--sk-r-lg, 18px);
  background:
    radial-gradient(120% 140% at 0% 0%, rgba(119, 238, 221, 0.28), transparent 58%),
    radial-gradient(100% 120% at 100% 0%, rgba(156, 196, 255, 0.22), transparent 60%),
    var(--sk-glass, rgba(255, 255, 255, 0.72));
  -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px);
  box-shadow: var(--sk-shadow-sm);

  &__text {
    min-width: 0;

    h1 {
      margin: 8px 0 6px;
      font-size: 22px;
      font-weight: 800;
      letter-spacing: 0.01em;
      color: var(--sk-ink);
    }

    p {
      margin: 0;
      font-size: 13px;
      line-height: 1.7;
      color: var(--sk-ink-3);
    }
  }

  &__badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 24px;
    padding: 0 10px;
    border: 1px solid #fed7aa;
    border-radius: var(--sk-r-pill, 999px);
    background: #fff7ed;
    color: #b45309;
    font-size: 12px;
    font-weight: 700;

    svg {
      width: 14px;
      height: 14px;
    }
  }

  &__refresh {
    flex: none;

    svg {
      width: 15px;
      height: 15px;
      margin-right: 4px;
    }
  }
}

.admin-kpis {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
  margin-top: 16px;
}

.kpi {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--sk-line, #e6e9f2);
  border-radius: var(--sk-r, 12px);
  background: var(--sk-surface, #fff);
  box-shadow: var(--sk-shadow-sm);

  &__icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 40px;
    height: 40px;
    border-radius: 12px;
    background: #eafcf9;
    color: #1f8a7d;

    svg {
      width: 19px;
      height: 19px;
    }
  }

  &__body {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  &__value {
    font-size: 22px;
    font-weight: 800;
    line-height: 1.15;
    color: var(--sk-ink);
    font-variant-numeric: tabular-nums;
  }

  &__label {
    margin-top: 2px;
    font-size: 12px;
    color: var(--sk-ink-3);
    white-space: nowrap;
  }

  &__hint {
    position: absolute;
    right: 12px;
    bottom: 10px;
    font-size: 11px;
    color: var(--sk-ink-3);
    opacity: 0.85;
  }

  &--blue &__icon {
    background: #eef4ff;
    color: #3b6fd4;
  }

  &--violet &__icon {
    background: #f3eeff;
    color: #7a5af8;
  }

  &--amber &__icon {
    background: #fff7e6;
    color: #b7791f;
  }

  &--pink &__icon {
    background: #fff0f5;
    color: #c2457d;
  }
}

.admin-panel {
  margin-top: 16px;
  padding: 6px 22px 22px;
  border: 1px solid var(--sk-line, #e6e9f2);
  border-radius: var(--sk-r-lg, 18px);
  background: var(--sk-surface, #fff);
  box-shadow: var(--sk-shadow-sm);
}

.admin-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 4px 0 14px;

  &__search {
    width: 260px;
  }

  &__select {
    width: 140px;

    &--wide {
      width: 190px;
    }
  }

  &__spacer {
    flex: 1;
  }

  &__hint {
    font-size: 12px;
    color: var(--sk-ink-3);
  }

  :deep(.el-button svg) {
    width: 15px;
    height: 15px;
    margin-right: 4px;
  }
}

.admin-table {
  width: 100%;

  :deep(.el-table__cell) {
    font-size: 13px;
  }
}

.user-cell {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;

  &__avatar {
    flex: none;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    object-fit: cover;
    background: #eef4fb;
  }

  &__meta {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  &__name {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-weight: 600;
    color: var(--sk-ink);
  }

  &__sub {
    margin-top: 1px;
    font-size: 12px;
    color: var(--sk-ink-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.survey-cell {
  display: flex;
  flex-direction: column;
  min-width: 0;

  &__title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-weight: 600;
    color: var(--sk-ink);
  }

  &__path {
    margin-top: 2px;
    font-family: var(--sk-font-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
    font-size: 11px;
    color: var(--sk-ink-3);
  }
}

.audit-target {
  font-weight: 600;
  color: var(--sk-ink);

  &__type {
    margin-left: 8px;
    font-size: 11px;
    color: var(--sk-ink-3);
  }
}

.is-ok {
  color: #1f8a7d;
  font-weight: 600;
}

.is-bad {
  color: #d14343;
  font-weight: 600;
}

.admin-pager {
  display: flex;
  justify-content: flex-end;
  padding-top: 16px;
}

.admin-dialog {
  &__tip {
    margin-top: 4px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--sk-ink-3);
  }

  &__confirm {
    margin: 0 0 14px;
    font-size: 14px;
    line-height: 1.7;
    color: var(--sk-ink-2);
  }
}

@media (max-width: 1080px) {
  .admin-kpis {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 760px) {
  .admin-scroll {
    padding: 16px 12px 40px;
  }

  .admin-kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .admin-hero {
    flex-direction: column;
  }

  .admin-toolbar__search {
    width: 100%;
  }

  .admin-panel {
    padding: 4px 12px 16px;
  }
}
</style>
