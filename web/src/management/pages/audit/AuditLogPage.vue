<template>
  <div class="audit-page">
    <TopNav class="top" />
    <SurveyNav class="survey" />

    <div class="audit-body">
      <div class="audit-bar">
        <div class="audit-bar__title">
          <i-lucide-scroll-text class="audit-bar__icon" />
          <h2>操作日志</h2>
          <span class="audit-bar__hint">记录谁在什么时候对这份问卷做了什么</span>
        </div>

        <div class="audit-bar__filters">
          <el-select v-model="action" placeholder="全部操作" clearable @change="reload(1)">
            <el-option v-for="item in actions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
          <el-button :loading="loading" @click="reload(1)">刷新</el-button>
        </div>
      </div>

      <el-table v-loading="loading" :data="list" class="audit-table" empty-text="暂无操作记录">
        <el-table-column label="时间" width="180">
          <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作人" width="140">
          <template #default="{ row }">{{ row.actor || '—' }}</template>
        </el-table-column>
        <el-table-column label="操作" min-width="160">
          <template #default="{ row }">
            <span class="audit-action">{{ actionName(row.action) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="结果" width="100">
          <template #default="{ row }">
            <span :class="['audit-result', row.result === 'success' ? 'is-ok' : 'is-fail']">
              {{ row.result === 'success' ? '成功' : '失败' }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="详情" min-width="240">
          <template #default="{ row }">
            <span class="audit-detail">{{ detailText(row) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="IP" width="140">
          <template #default="{ row }">{{ row.ip || '—' }}</template>
        </el-table-column>
      </el-table>

      <div class="audit-pager">
        <el-pagination
          background
          layout="prev, pager, next, total"
          :total="total"
          :page-size="pageSize"
          :current-page="page"
          @current-change="reload"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'
import moment from 'moment'

import TopNav from '@/management/components/TopNav.vue'
import SurveyNav from '@/management/components/SurveyNav.vue'
import { getAuditBySurvey, getAuditActions } from '@/management/api/responseManage'

const route = useRoute()
const surveyId = String(route.params.id || '')

const list = ref<any[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = 20
const loading = ref(false)
const action = ref('')
const actions = ref<Array<{ value: string; label: string }>>([])

/** 动作名映射（后端 /audit/actions 拉取，避免前端维护第二份） */
const actionNameMap = ref<Record<string, string>>({})
const actionName = (value: string) => actionNameMap.value[value] || value

const formatTime = (value: string) => (value ? moment(value).format('YYYY-MM-DD HH:mm:ss') : '—')

/** 把 detail 里的结构化信息压成一行人类可读文本 */
const detailText = (row: any) => {
  const detail = row.detail || {}
  const parts: string[] = []
  if (detail.count !== undefined) parts.push(`${detail.count} 条`)
  if (detail.reason) parts.push(`原因：${detail.reason}`)
  if (detail.format) parts.push(`格式 ${detail.format}`)
  if (detail.auto) parts.push('自动标记')
  if (row.message) parts.push(row.message)
  return parts.length ? parts.join(' · ') : '—'
}

const reload = async (nextPage = page.value) => {
  page.value = nextPage
  loading.value = true
  try {
    const res: any = await getAuditBySurvey({
      surveyId,
      page: page.value,
      pageSize,
      action: action.value || ''
    })
    if (res.code === 200) {
      list.value = res.data?.list || []
      total.value = res.data?.total || 0
    } else {
      ElMessage.error(res?.errmsg || '查询失败')
    }
  } catch (error: any) {
    ElMessage.error(error?.message || '查询失败')
  } finally {
    loading.value = false
  }
}

const loadActions = async () => {
  try {
    const res: any = await getAuditActions()
    if (res.code === 200) {
      actions.value = res.data || []
      actionNameMap.value = Object.fromEntries(
        (res.data || []).map((item: any) => [item.value, item.label])
      )
    }
  } catch {
    /* 拉不到就退化成显示原始 action 值 */
  }
}

onMounted(() => {
  loadActions()
  reload(1)
})
</script>

<style lang="scss" scoped>
.audit-page {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;

  .top,
  .survey {
    flex: none;
  }
}

.audit-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 24px 40px;
}

.audit-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 14px 18px;
  margin-bottom: 16px;
  background: var(--sk-glass, rgba(255, 255, 255, 0.72));
  border: 1px solid rgba(255, 255, 255, 0.55);
  border-radius: var(--sk-r-lg);
  box-shadow: var(--sk-shadow-sm);

  &__title {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  &__icon {
    width: 20px;
    height: 20px;
    color: var(--sk-teal-deep);
  }

  h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
    color: var(--sk-ink);
  }

  &__hint {
    font-size: 12px;
    color: var(--sk-ink-3);
  }

  &__filters {
    display: flex;
    align-items: center;
    gap: 10px;
  }
}

.audit-table {
  border-radius: var(--sk-r-lg);
  overflow: hidden;
}

.audit-action {
  font-weight: 600;
  color: var(--sk-ink);
}

.audit-result {
  font-weight: 600;

  &.is-ok {
    color: #2fa596;
  }

  &.is-fail {
    color: #d64545;
  }
}

.audit-detail {
  color: var(--sk-ink-3);
  font-size: 12px;
}

.audit-pager {
  display: flex;
  justify-content: flex-end;
  padding-top: 16px;
}
</style>
