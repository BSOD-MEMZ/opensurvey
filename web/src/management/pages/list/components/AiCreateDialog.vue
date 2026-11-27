<template>
  <div class="ai-create">
    <el-dialog
      :model-value="modelValue"
      title="AI 创建问卷"
      width="720px"
      top="7vh"
      :close-on-click-modal="!loading"
      @update:model-value="(val) => emit('update:modelValue', val)"
    >
      <!-- 没配置：引导去设置 -->
      <div v-if="!configured" class="ai-create__config">
        <i-lucide-settings class="ai-create__config-icon" />
        <h3>还没有配置 AI 服务</h3>
        <p>
          填入你自己的 API Key 就能用 AI 出题。支持 DeepSeek、OpenAI、Claude、Kimi、GLM、
          通义千问，也可以接本地 Ollama（数据完全不出内网）。
        </p>
        <el-button type="primary" @click="goSettings">去配置</el-button>
      </div>

      <template v-else>
        <!-- 第一步：描述主题 -->
        <div class="ai-create__form">
          <el-form label-position="top" @submit.prevent>
            <el-form-item label="想让 AI 出一份什么问卷？" required>
              <el-input
                v-model="topic"
                type="textarea"
                :rows="3"
                resize="none"
                maxlength="300"
                show-word-limit
                placeholder="例：面向大二学生的图书馆使用情况调查，想了解使用频率、最常用的区域和不足之处"
                @keyup.ctrl.enter="generate"
              />
            </el-form-item>

            <div class="ai-create__row">
              <el-form-item label="调查对象（可留空）" class="ai-create__row-item">
                <el-input v-model="audience" placeholder="例：大二学生 / 新生家长" maxlength="120" />
              </el-form-item>
              <el-form-item label="题目数量" class="ai-create__row-item ai-create__row-item--narrow">
                <el-input-number
                  v-model="count"
                  :min="3"
                  :max="25"
                  :step="1"
                  controls-position="right"
                />
              </el-form-item>
            </div>

            <div class="ai-create__actions">
              <span class="ai-create__hint">
                生成的是<strong>草稿</strong>，你可以先看再决定要不要用它建问卷。
                只发主题与调查对象，不发任何已有答卷。
              </span>
              <el-button type="primary" :loading="loading" @click="generate">
                {{ draft ? '重新生成' : '开始生成' }}
              </el-button>
            </div>
          </el-form>
        </div>

        <el-alert
          v-if="errorMessage"
          class="ai-create__error"
          type="error"
          :closable="false"
          show-icon
          :title="errorMessage"
        />

        <div
          v-if="loading"
          class="ai-create__loading"
          v-loading="true"
          element-loading-text="AI 正在出题…"
        ></div>

        <!-- 第二步：预览草稿 -->
        <template v-else-if="draft">
          <div class="ai-create__draft-head">
            <div>
              <p class="ai-create__draft-title">{{ draft.title }}</p>
              <p v-if="draft.remark" class="ai-create__draft-remark">{{ draft.remark }}</p>
            </div>
            <span class="ai-create__draft-meta">
              {{ draft.questions.length }} 道题 · {{ draft.model }}
            </span>
          </div>

          <div class="ai-create__questions">
            <article
              v-for="(question, index) in draft.questions"
              :key="index"
              class="ai-question"
            >
              <div class="ai-question__head">
                <span class="ai-question__index">{{ index + 1 }}</span>
                <span class="ai-question__title">{{ cleanTitle(question.title) }}</span>
                <span class="ai-question__type">{{ typeLabel(question.type) }}</span>
                <el-tag v-if="question.isRequired" size="small" type="warning" effect="plain">
                  必答
                </el-tag>
              </div>
              <ul v-if="question.options?.length" class="ai-question__options">
                <li v-for="(option, optionIndex) in question.options" :key="optionIndex">
                  {{ option.text }}
                  <span v-if="option.others" class="ai-question__other">（其他，可自填）</span>
                </li>
              </ul>
            </article>
          </div>

          <div class="ai-create__footer">
            <p class="ai-create__footnote">
              AI 出的题不一定可直接使用，建议在编辑器里再改一轮文案。创建后可随时增删改。
            </p>
            <div class="ai-create__footer-actions">
              <el-button @click="emit('update:modelValue', false)">取消</el-button>
              <el-button type="primary" :loading="creating" @click="createFromDraft">
                用它创建问卷
              </el-button>
            </div>
          </div>
        </template>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'
import 'element-plus/theme-chalk/src/alert.scss'
import 'element-plus/theme-chalk/src/tag.scss'
import 'element-plus/theme-chalk/src/input-number.scss'

import { getAiConfig, aiGenerateSurvey } from '@/management/api/ai'
import { createSurvey } from '@/management/api/survey'
import { buildQuestionsFromSpecs } from '@/management/utils/questionBuilder'
import { typeTagLabels } from '@/common/typeEnum'
import type { QuestionSpec } from '@/management/utils/questionBuilder'

interface Props {
  modelValue: boolean
}

const props = withDefaults(defineProps<Props>(), {
  modelValue: false
})

const emit = defineEmits<{
  (ev: 'update:modelValue', value: boolean): void
}>()

const router = useRouter()

const loading = ref(false)
const creating = ref(false)
const configured = ref(false)
const errorMessage = ref('')
const topic = ref('')
const audience = ref('')
const count = ref(10)

interface Draft {
  title: string
  remark: string
  questions: Array<QuestionSpec>
  model: string
}

const draft = ref<Draft | null>(null)

const typeLabel = (type: string) => (typeTagLabels as Record<string, string>)[type] || type || '题目'

/** 题干可能是富文本，预览里只要纯文字 */
const cleanTitle = (html?: string) =>
  String(html || '')
    .replace(/<[^>]+>/g, '')
    .trim()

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
  emit('update:modelValue', false)
  router.push({ name: 'aiSettings' })
}

// 每次打开都重新取一次配置：用户可能刚在另一个标签页把 Key 配好了
watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    errorMessage.value = ''
    refreshConfigured()
  },
  { immediate: true }
)

const generate = async () => {
  if (loading.value) return
  if (!topic.value.trim()) {
    errorMessage.value = '先写下这份问卷想了解什么'
    return
  }
  loading.value = true
  errorMessage.value = ''
  draft.value = null
  try {
    const res: any = await aiGenerateSurvey({
      topic: topic.value.trim(),
      count: count.value,
      audience: audience.value.trim() || undefined
    })
    if (res.code === 200 && res.data?.questions?.length) {
      draft.value = res.data
    } else {
      errorMessage.value = res?.errmsg || 'AI 没有生成出题目，换个说法再试'
    }
  } catch (error: any) {
    errorMessage.value = error?.message || '生成失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

/**
 * 用草稿建问卷。
 *
 * 服务端返回的是**精简题目**（type/title/options/scaleMax），
 * 必须补全 field / hash / 展示项之后才能落库 —— 否则编辑器打开渲染不出题目。
 */
const createFromDraft = async () => {
  if (!draft.value || creating.value) return
  creating.value = true
  try {
    const questionList = await buildQuestionsFromSpecs(draft.value.questions)
    if (!questionList.length) {
      ElMessage.error('这份草稿里没有可用的题目，请重新生成')
      return
    }
    const res: any = await createSurvey({
      title: draft.value.title || topic.value.trim() || '未命名问卷',
      remark: draft.value.remark || '',
      surveyType: 'normal',
      groupId: '',
      questionList
    })
    if (res?.code === 200 && res?.data?.id) {
      emit('update:modelValue', false)
      router.push({
        name: 'QuestionEditIndex',
        params: { id: res.data.id }
      })
    } else {
      ElMessage.error(res?.errmsg || '创建失败')
    }
  } catch (error: any) {
    ElMessage.error(error?.message || '创建失败，请稍后重试')
  } finally {
    creating.value = false
  }
}
</script>

<style lang="scss" scoped>
.ai-create {
  &__config {
    padding: 30px 20px 36px;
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

  &__row {
    display: flex;
    gap: 14px;

    &-item {
      flex: 1;
      min-width: 0;

      &--narrow {
        flex: 0 0 140px;
      }
    }
  }

  &__actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin-top: 2px;
  }

  &__hint {
    flex: 1;
    font-size: 12px;
    line-height: 1.7;
    color: var(--sk-ink-3);
  }

  &__error {
    margin-top: 12px;
  }

  &__loading {
    height: 140px;
  }

  &__draft-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding: 12px 16px;
    margin-top: 14px;
    background: linear-gradient(135deg, #f2fdfb, #f7fbfd);
    border: 1px solid #d9f2ee;
    border-radius: var(--sk-r);
  }

  &__draft-title {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    color: var(--sk-ink);
  }

  &__draft-remark {
    margin: 4px 0 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--sk-ink-3);
  }

  &__draft-meta {
    flex: none;
    font-size: 11px;
    color: var(--sk-ink-3);
  }

  &__questions {
    max-height: 42vh;
    overflow-y: auto;
    margin-top: 12px;
    padding-right: 4px;
  }

  &__footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px dashed var(--sk-line);
  }

  &__footnote {
    flex: 1;
    margin: 0;
    font-size: 11px;
    line-height: 1.7;
    color: var(--sk-ink-3);
  }

  &__footer-actions {
    flex: none;
    display: flex;
    gap: 8px;
  }
}

.ai-question {
  padding: 10px 14px;
  margin-bottom: 8px;
  background: #fbfdfe;
  border: 1px solid var(--sk-line);
  border-radius: var(--sk-r-sm);

  &__head {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  &__index {
    flex: none;
    width: 18px;
    font-size: 11px;
    font-weight: 700;
    color: var(--sk-teal-ink, #1f8a7d);
  }

  &__title {
    font-size: 13px;
    color: var(--sk-ink);
  }

  &__type {
    margin-left: auto;
    padding: 1px 6px;
    font-size: 10px;
    color: var(--sk-ink-3);
    background: #eef4f7;
    border-radius: 4px;
  }

  &__options {
    margin: 6px 0 0 26px;
    padding: 0;
    list-style: none;

    li {
      position: relative;
      padding-left: 12px;
      font-size: 12px;
      line-height: 1.8;
      color: var(--sk-ink-2);

      &::before {
        content: '';
        position: absolute;
        left: 0;
        top: 0.72em;
        width: 4px;
        height: 4px;
        border-radius: 50%;
        background: #c3ccdd;
      }
    }
  }

  &__other {
    color: var(--sk-ink-3);
  }
}
</style>
