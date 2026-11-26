<template>
  <div class="webhook-page">
    <TopNav class="top" />
    <SurveyNav class="survey" />

    <div class="webhook-body">
      <div class="webhook-bar">
        <div class="webhook-bar__title">
          <i-lucide-webhook class="webhook-bar__icon" />
          <h2>Webhook 推送</h2>
          <span class="webhook-bar__hint">
            每收到一份答卷就向你配置的地址 POST 一份 JSON；签名头可校验来源与完整性
          </span>
        </div>
        <el-button type="primary" @click="openCreate">新建 Webhook</el-button>
      </div>

      <el-alert
        class="webhook-note"
        type="info"
        :closable="false"
        show-icon
        title="接收端如何校验签名"
      >
        <p>
          设置密钥后，我们会在请求头带上
          <code>X-OpenSurvey-Signature: sha256=&lt;hex&gt;</code>。把收到的<strong>原始 body 字符串</strong>
          用同一密钥做 HMAC-SHA256，结果与签名值比对即可。另带
          <code>X-OpenSurvey-Timestamp</code> 与 <code>X-OpenSurvey-Event</code>。
        </p>
        <p>
          推送失败会自动重试（仅在网络异常或 5xx 时），指数退避 0 / 1 / 3 / 6 / 10 秒；
          4xx 不重试。
        </p>
      </el-alert>

      <el-table v-loading="loading" :data="list" class="webhook-table" empty-text="还没有配置 Webhook">
        <el-table-column label="名称" min-width="160">
          <template #default="{ row }">{{ row.name }}</template>
        </el-table-column>
        <el-table-column label="推送地址" min-width="260">
          <template #default="{ row }">
            <span class="webhook-url">{{ row.pushAddress }}</span>
          </template>
        </el-table-column>
        <el-table-column label="签名" width="110">
          <template #default="{ row }">
            <el-tag v-if="row.secret" type="success" effect="light" size="small">已启用</el-tag>
            <el-tag v-else type="info" effect="light" size="small">未签名</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="重试" width="90">
          <template #default="{ row }">{{ row.retryCount ?? 2 }} 次</template>
        </el-table-column>
        <el-table-column label="操作" width="160" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
            <el-button link type="danger" @click="handleDelete(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-dialog v-model="dialogVisible" :title="editingId ? '编辑 Webhook' : '新建 Webhook'" width="560">
      <el-form :model="form" label-width="110px" label-position="left">
        <el-form-item label="名称" required>
          <el-input v-model="form.name" placeholder="例如：同步到班级数据库" />
        </el-form-item>
        <el-form-item label="推送地址" required>
          <el-input v-model="form.pushAddress" placeholder="https://example.com/hook" />
        </el-form-item>
        <el-form-item label="触发时机">
          <el-select v-model="form.triggerHook" class="hook-select">
            <el-option label="收到新答卷时" value="response_inserted" />
          </el-select>
        </el-form-item>
        <el-form-item label="签名密钥">
          <el-input
            v-model="form.secret"
            placeholder="留空表示不签名；建议用随机长串"
            show-password
          />
          <div class="form-tip">
            设置后每次推送都会带 <code>X-OpenSurvey-Signature</code> 头，接收端可验签。
          </div>
        </el-form-item>
        <el-form-item label="失败重试">
          <el-input-number v-model="form.retryCount" :min="0" :max="5" controls-position="right" />
          <span class="form-tip form-tip--inline">次（不含首次）</span>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'
import 'element-plus/theme-chalk/src/message-box.scss'
import 'element-plus/theme-chalk/src/tag.scss'
import 'element-plus/theme-chalk/src/alert.scss'

import TopNav from '@/management/components/TopNav.vue'
import SurveyNav from '@/management/components/SurveyNav.vue'
import {
  getWebhookList,
  createWebhook,
  updateWebhook,
  deleteWebhook
} from '@/management/api/webhook'

const route = useRoute()
const surveyId = String(route.params.id || '')

const list = ref<any[]>([])
const loading = ref(false)
const saving = ref(false)
const dialogVisible = ref(false)
/** 空串表示新建 */
const editingId = ref('')

const form = reactive({
  name: '',
  pushAddress: '',
  triggerHook: 'response_inserted',
  secret: '',
  retryCount: 2
})

const resetForm = () => {
  form.name = ''
  form.pushAddress = ''
  form.triggerHook = 'response_inserted'
  form.secret = ''
  form.retryCount = 2
}

const load = async () => {
  loading.value = true
  try {
    const res: any = await getWebhookList({ surveyId })
    if (res.code === 200) {
      list.value = res.data || []
    } else {
      ElMessage.error(res?.errmsg || '加载失败')
    }
  } catch (e: any) {
    ElMessage.error(e?.message || '加载失败')
  } finally {
    loading.value = false
  }
}

const openCreate = () => {
  editingId.value = ''
  resetForm()
  dialogVisible.value = true
}

const openEdit = (row: any) => {
  editingId.value = row._id || row.id
  form.name = row.name || ''
  form.pushAddress = row.pushAddress || ''
  form.triggerHook = row.triggerHook || 'response_inserted'
  form.secret = row.secret || ''
  form.retryCount = typeof row.retryCount === 'number' ? row.retryCount : 2
  dialogVisible.value = true
}

const validate = () => {
  if (!form.name.trim()) {
    ElMessage.warning('请填写名称')
    return false
  }
  if (!/^https?:\/\//i.test(form.pushAddress.trim())) {
    ElMessage.warning('推送地址需要以 http:// 或 https:// 开头')
    return false
  }
  return true
}

const save = async () => {
  if (!validate()) {
    return
  }
  saving.value = true
  try {
    const payload = {
      name: form.name.trim(),
      type: 'http',
      pushAddress: form.pushAddress.trim(),
      triggerHook: form.triggerHook,
      secret: form.secret,
      retryCount: form.retryCount
    }
    const res: any = editingId.value
      ? await updateWebhook(editingId.value, payload)
      : await createWebhook({ ...payload, surveys: [surveyId] })
    if (res.code === 200) {
      ElMessage.success('已保存')
      dialogVisible.value = false
      await load()
    } else {
      ElMessage.error(res?.errmsg || '保存失败')
    }
  } catch (e: any) {
    ElMessage.error(e?.message || '保存失败')
  } finally {
    saving.value = false
  }
}

const handleDelete = async (row: any) => {
  try {
    await ElMessageBox.confirm(`确定删除 Webhook「${row.name}」？`, '删除', {
      type: 'warning',
      confirmButtonText: '确定删除',
      cancelButtonText: '取消'
    })
  } catch {
    return
  }
  try {
    const res: any = await deleteWebhook(row._id || row.id)
    if (res.code === 200) {
      ElMessage.success('已删除')
      await load()
    } else {
      ElMessage.error(res?.errmsg || '删除失败')
    }
  } catch (e: any) {
    ElMessage.error(e?.message || '删除失败')
  }
}

onMounted(load)
</script>

<style lang="scss" scoped>
.webhook-page {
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

.webhook-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 24px 40px;
}

.webhook-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 14px 18px;
  margin-bottom: 14px;
  background: var(--sk-glass, rgba(255, 255, 255, 0.72));
  border: 1px solid rgba(255, 255, 255, 0.55);
  border-radius: var(--sk-r-lg);
  box-shadow: var(--sk-shadow-sm);

  &__title {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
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
}

.webhook-note {
  margin-bottom: 14px;

  p {
    margin: 4px 0;
    font-size: 12px;
    line-height: 1.7;
  }

  code {
    padding: 1px 5px;
    font-size: 12px;
    background: #eef4f7;
    border-radius: 4px;
  }
}

.webhook-table {
  border-radius: var(--sk-r-lg);
  overflow: hidden;
}

.webhook-url {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  color: #4a4d57;
  word-break: break-all;
}

.hook-select {
  width: 100%;
}

.form-tip {
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--sk-ink-3);

  &--inline {
    margin: 0 0 0 8px;
  }

  code {
    padding: 1px 5px;
    background: #eef4f7;
    border-radius: 4px;
  }
}
</style>
