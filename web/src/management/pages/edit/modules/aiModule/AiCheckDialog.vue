<template>
  <div class="ai-check">
    <el-button
      class="ai-check__trigger"
      :loading="loading"
      size="small"
      @click="open"
    >
      <i-lucide-sparkles class="ai-check__icon" />
      <span>AI 体检</span>
    </el-button>

    <el-dialog
      v-model="visible"
      title="AI 问卷体检"
      width="760px"
      top="6vh"
      class="ai-check__dialog"
    >
      <!-- 未配置：引导去设置 -->
      <div v-if="!configured" class="ai-check__config">
        <i-lucide-settings class="ai-check__config-icon" />
        <h3>还没有配置 AI 服务</h3>
        <p>填入你自己的 API Key 就能用问卷体检。支持 DeepSeek、OpenAI、Claude、Kimi、GLM、通义千问，也可以接本地 Ollama。</p>
        <el-button type="primary" @click="goSettings">去配置</el-button>
      </div>

      <template v-else>
        <div class="ai-check__intro">
          <span>检查错别字、诱导性表述、双重问题、选项不互斥/不穷尽、必答设置不合理、重复题目。</span>
          <el-button size="small" :loading="loading" @click="run">
            {{ result ? '重新体检' : '开始体检' }}
          </el-button>
        </div>

        <el-alert
          v-if="errorMessage"
          class="ai-check__error"
          type="error"
          :closable="false"
          show-icon
          :title="errorMessage"
        />

        <div v-if="loading" class="ai-check__loading" v-loading="true" element-loading-text="AI 正在阅读你的问卷…"></div>

        <template v-else-if="result">
          <div class="ai-check__summary">
            <div class="ai-check__score">
              <span class="ai-check__score-value">{{ result.issueCount }}</span>
              <span class="ai-check__score-label">个问题</span>
            </div>
            <p class="ai-check__headline">{{ result.summary || '检查完成' }}</p>
            <span class="ai-check__meta">已检查 {{ result.checkedQuestionCount }} 道题 · {{ result.model }}</span>
          </div>

          <div v-if="!result.issues.length" class="ai-check__clean">
            <i-lucide-circle-check class="ai-check__clean-icon" />
            <p>没发现明显问题。可以放心发布了。</p>
          </div>

          <div v-else class="ai-check__issues">
            <div
              v-for="(issue, index) in result.issues"
              :key="index"
              class="ai-issue"
              :class="`is-${issue.level}`"
            >
              <div class="ai-issue__head">
                <el-tag :type="levelTagType(issue.level)" size="small" effect="dark">
                  {{ levelText(issue.level) }}
                </el-tag>
                <span class="ai-issue__title">{{ issue.title }}</span>
                <span v-if="issue.questionTitle" class="ai-issue__question">
                  {{ issue.questionTitle }}
                </span>
              </div>
              <p class="ai-issue__detail">{{ issue.detail }}</p>
              <p v-if="issue.suggestion" class="ai-issue__suggestion">
                <i-lucide-lightbulb class="ai-issue__bulb" />
                {{ issue.suggestion }}
              </p>
            </div>
          </div>

          <p class="ai-check__footnote">
            AI 的建议仅供参考，是否采纳由你判断。体检不发送任何答卷数据，只发送题目结构。
          </p>
        </template>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'
import 'element-plus/theme-chalk/src/alert.scss'
import 'element-plus/theme-chalk/src/tag.scss'

import { getAiConfig, aiCleanSurvey } from '@/management/api/ai'

const props = defineProps({
  /** 当前编辑中的题目；传了就按未保存的内容体检 */
  dataList: {
    type: Array,
    default: () => []
  },
  title: {
    type: String,
    default: ''
  }
})

const route = useRoute()
const router = useRouter()
const surveyId = computed(() => String(route.params.id || ''))

const visible = ref(false)
const loading = ref(false)
const result = ref<any>(null)
const errorMessage = ref('')
const configured = ref(false)

const levelTagType = (level: string) =>
  level === 'high' ? 'danger' : level === 'medium' ? 'warning' : 'info'
const levelText = (level: string) =>
  level === 'high' ? '严重' : level === 'medium' ? '建议改' : '可选'

const refreshConfigured = async () => {
  try {
    const res: any = await getAiConfig()
    if (res.code === 200) {
      configured.value = Boolean(res.data?.enabled && res.data?.activeProvider)
    }
  } catch {
    configured.value = false
  }
}

const goSettings = () => {
  visible.value = false
  router.push({ name: 'aiSettings' })
}

const run = async () => {
  loading.value = true
  errorMessage.value = ''
  result.value = null
  try {
    const res: any = await aiCleanSurvey({
      surveyId: surveyId.value,
      dataList: props.dataList,
      title: props.title
    })
    if (res.code === 200) {
      result.value = res.data
    } else {
      errorMessage.value = res?.errmsg || '体检失败'
    }
  } catch (error: any) {
    errorMessage.value = error?.message || '体检失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

const open = async () => {
  visible.value = true
  await refreshConfigured()
  if (configured.value && !result.value) {
    await run()
  }
}

onMounted(refreshConfigured)
</script>

<style lang="scss" scoped>
.ai-check {
  display: inline-flex;

  &__trigger {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--sk-teal-deep, #2fa596);
    border-color: #cdeee8;
    background: #f5fdfc;
  }

  &__icon {
    width: 14px;
    height: 14px;
  }

  &__config {
    padding: 32px 20px 40px;
    text-align: center;

    &-icon {
      width: 34px;
      height: 34px;
      margin-bottom: 12px;
      color: var(--sk-teal-deep, #2fa596);
    }

    h3 {
      margin: 0 0 8px;
      font-size: 16px;
      color: var(--sk-ink);
    }

    p {
      margin: 0 auto 18px;
      max-width: 460px;
      font-size: 13px;
      line-height: 1.8;
      color: var(--sk-ink-3);
    }
  }

  &__intro {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 10px 14px;
    margin-bottom: 14px;
    font-size: 12px;
    line-height: 1.7;
    color: var(--sk-ink-3);
    background: #f7fdfc;
    border-radius: var(--sk-r-sm);
  }

  &__error {
    margin-bottom: 12px;
  }

  &__loading {
    height: 160px;
  }

  &__summary {
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
    padding: 14px 18px;
    margin-bottom: 14px;
    background: linear-gradient(135deg, #f2fdfb, #f7fbfd);
    border: 1px solid #d9f2ee;
    border-radius: var(--sk-r-lg);
  }

  &__score {
    display: flex;
    align-items: baseline;
    gap: 4px;
  }

  &__score-value {
    font-size: 30px;
    font-weight: 800;
    line-height: 1;
    color: var(--sk-teal-deep, #2fa596);
  }

  &__score-label {
    font-size: 12px;
    color: var(--sk-ink-3);
  }

  &__headline {
    flex: 1;
    min-width: 200px;
    margin: 0;
    font-size: 13px;
    color: var(--sk-ink);
  }

  &__meta {
    font-size: 11px;
    color: var(--sk-ink-3);
  }

  &__clean {
    padding: 30px 0;
    text-align: center;

    &-icon {
      width: 32px;
      height: 32px;
      margin-bottom: 10px;
      color: #2fa596;
    }

    p {
      margin: 0;
      font-size: 13px;
      color: var(--sk-ink-3);
    }
  }

  &__issues {
    max-height: 50vh;
    overflow-y: auto;
    padding-right: 4px;
  }

  &__footnote {
    margin: 14px 0 0;
    font-size: 11px;
    color: var(--sk-ink-3);
  }
}

.ai-issue {
  padding: 12px 14px;
  margin-bottom: 10px;
  background: #fbfdfe;
  border: 1px solid var(--sk-line);
  border-left-width: 3px;
  border-radius: var(--sk-r-sm);

  &.is-high {
    border-left-color: #d64545;
    background: #fffafa;
  }

  &.is-medium {
    border-left-color: #e6a23c;
  }

  &.is-low {
    border-left-color: #9aa4b2;
  }

  &__head {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  &__title {
    font-size: 13px;
    font-weight: 600;
    color: var(--sk-ink);
  }

  &__question {
    font-size: 11px;
    color: var(--sk-ink-3);
    padding: 1px 6px;
    background: #eef4f7;
    border-radius: 4px;
    max-width: 260px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__detail {
    margin: 8px 0 0;
    font-size: 12px;
    line-height: 1.8;
    color: var(--sk-ink-2);
  }

  &__suggestion {
    display: flex;
    gap: 6px;
    margin: 8px 0 0;
    padding: 8px 10px;
    font-size: 12px;
    line-height: 1.8;
    color: #1f8a7d;
    background: #f1fbf9;
    border-radius: var(--sk-r-xs);
  }

  &__bulb {
    width: 14px;
    height: 14px;
    flex: none;
    margin-top: 4px;
  }
}
</style>
