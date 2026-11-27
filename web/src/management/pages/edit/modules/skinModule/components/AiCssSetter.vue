<template>
  <div class="ai-css-setter">
    <div class="ai-css-setter__bar">
      <span class="ai-css-setter__label">CSS 代码</span>
      <el-button class="ai-css-setter__btn" size="small" @click="openDialog">
        <i-lucide-sparkles class="ai-css-setter__btn-icon" />
        <span>AI 生成 CSS</span>
      </el-button>
    </div>

    <el-input
      class="code-input"
      v-model="inputValue"
      type="textarea"
      :rows="rows"
      :placeholder="placeholder"
      spellcheck="false"
      resize="vertical"
    />
    <div v-if="hint" class="code-hint">{{ hint }}</div>

    <el-dialog
      :model-value="visible"
      title="AI 生成问卷样式"
      width="640px"
      top="8vh"
      append-to-body
      :close-on-click-modal="!generating"
      @update:model-value="(val) => (visible = val)"
    >
      <div v-if="!configured" class="ai-css__config">
        <i-lucide-settings class="ai-css__config-icon" />
        <h3>还没有配置 AI 服务</h3>
        <p>填入你自己的 API Key 就能用 AI 写样式。支持 DeepSeek、OpenAI、Claude、通义千问，也能接本地 Ollama。</p>
        <el-button type="primary" @click="goSettings">去配置</el-button>
      </div>

      <template v-else>
        <p class="ai-css__intro">
          用一句话说想要的风格，AI 会写一段只作用于<strong>答题页</strong>的 CSS。
          生成结果会先填进下面的输入框，你确认没问题再保存。
        </p>

        <div class="ai-css__presets">
          <button
            v-for="preset in PRESETS"
            :key="preset"
            type="button"
            class="ai-css__preset"
            @click="instruction = preset"
          >
            {{ preset }}
          </button>
        </div>

        <el-input
          v-model="instruction"
          type="textarea"
          :rows="3"
          resize="none"
          maxlength="300"
          show-word-limit
          placeholder="例：清新的校园风，题目卡片用大地色，圆角大一点，按钮做成胶囊"
        />

        <el-checkbox v-model="refineCurrent" class="ai-css__refine" :disabled="!currentCss">
          在现有样式基础上调整（当前{{ currentCss ? '已有' : '还没有' }}自定义 CSS）
        </el-checkbox>

        <el-alert
          v-if="errorMessage"
          class="ai-css__error"
          type="error"
          :closable="false"
          show-icon
          :title="errorMessage"
        />

        <div v-if="generating" class="ai-css__loading" v-loading="true" element-loading-text="AI 正在写样式…"></div>

        <template v-else-if="resultCss">
          <div class="ai-css__preview-head">
            <span>生成结果（{{ resultCss.split('\n').length }} 行）</span>
            <span class="ai-css__preview-meta">{{ resultModel }}</span>
          </div>
          <pre class="ai-css__preview">{{ resultCss }}</pre>
          <p class="ai-css__footnote">
            已自动滤掉 @import 与外链 url()，避免受访者浏览器向第三方发请求。
          </p>
        </template>

        <div class="ai-css__actions">
          <el-button v-if="resultCss" @click="generate">重新生成</el-button>
          <div class="ai-css__actions-right">
            <el-button @click="visible = false">取消</el-button>
            <el-button
              v-if="resultCss"
              type="primary"
              @click="applyResult"
            >
              用这段 CSS
            </el-button>
            <el-button v-else type="primary" :loading="generating" @click="generate">
              开始生成
            </el-button>
          </div>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'
import 'element-plus/theme-chalk/src/alert.scss'

import { FORM_CHANGE_EVENT_KEY } from '@/materials/setters/constant'
import { getAiConfig, aiGenerateStyleCss } from '@/management/api/ai'
import { useEditStore } from '@/management/stores/edit'

interface IProps {
  formConfig: any
}

const props = defineProps<IProps>()
const emit = defineEmits([FORM_CHANGE_EVENT_KEY])

const editStore = useEditStore()
const router = useRouter()

const inputValue = ref(props.formConfig.value || '')

const rows = computed(() => props.formConfig.rows || 10)
const placeholder = computed(() => props.formConfig.placeholder || '')
const hint = computed(() => props.formConfig.hint || '')

const visible = ref(false)
const configured = ref(false)
const generating = ref(false)
const errorMessage = ref('')
const instruction = ref('')
const refineCurrent = ref(false)
const resultCss = ref('')
const resultModel = ref('')

const PRESETS = [
  '清爽的校园风，题目卡片白底大圆角',
  '极简杂志风，去掉卡片阴影，只用细线分隔',
  '暖色系，卡片米黄底、棕色文字',
  '夜间深色模式，深蓝底浅色字',
  '手账风，卡片带虚线边框和淡彩背景'
]

const currentCss = computed(() => String(inputValue.value || '').trim())

watch(inputValue, (newValue) => {
  emit(FORM_CHANGE_EVENT_KEY, { key: props.formConfig.key, value: newValue })
})

watch(
  () => props.formConfig.value,
  (newValue) => {
    if (newValue !== inputValue.value) inputValue.value = newValue || ''
  }
)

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

const openDialog = async () => {
  visible.value = true
  errorMessage.value = ''
  resultCss.value = ''
  refineCurrent.value = Boolean(currentCss.value)
  await refreshConfigured()
}

const generate = async () => {
  if (generating.value) return
  if (instruction.value.trim().length < 2) {
    errorMessage.value = '先用一句话说说想要的风格'
    return
  }
  const surveyId = String(editStore.surveyId || '')
  if (!surveyId) {
    errorMessage.value = '没有拿到问卷 ID，请刷新页面后重试'
    return
  }
  generating.value = true
  errorMessage.value = ''
  resultCss.value = ''
  try {
    const res: any = await aiGenerateStyleCss({
      surveyId,
      instruction: instruction.value.trim(),
      currentCss: refineCurrent.value ? currentCss.value : undefined,
      title:
        (editStore.schema as any)?.bannerConf?.titleConfig?.mainTitle?.replace(/<[^>]+>/g, '') || '',
      themeColor: (editStore.schema as any)?.skinConf?.themeConf?.color || ''
    })
    if (res.code === 200 && res.data?.css) {
      resultCss.value = res.data.css
      resultModel.value = res.data.model || ''
    } else {
      errorMessage.value = res?.errmsg || 'AI 没有返回可用的 CSS，换个说法再试'
    }
  } catch (error: any) {
    errorMessage.value = error?.message || '生成失败，请稍后重试'
  } finally {
    generating.value = false
  }
}

const applyResult = () => {
  if (!resultCss.value) return
  inputValue.value = resultCss.value
  visible.value = false
  ElMessage.success('已填入 CSS，确认无误后点右上角「保存」')
}
</script>

<style lang="scss" scoped>
.ai-css-setter {
  width: 100%;

  &__bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 6px;
  }

  &__label {
    font-size: 13px;
    color: var(--sk-ink-2, #5d5d80);
  }

  &__btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--sk-teal-deep, #2fa596);
    border-color: #cdeee8;
    background: #f5fdfc;
  }

  &__btn-icon {
    width: 13px;
    height: 13px;
  }
}

.code-input {
  :deep(textarea) {
    font-family: 'Cascadia Code', Consolas, 'SF Mono', Menlo, Monaco, monospace;
    font-size: 12px;
    line-height: 1.6;
    color: #2f3a5c;
    background: #fbfcfe;
  }
}

.code-hint {
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.6;
  color: #8a8aa8;
}

.ai-css {
  &__config {
    padding: 26px 20px 30px;
    text-align: center;

    &-icon {
      width: 32px;
      height: 32px;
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
      max-width: 420px;
      font-size: 13px;
      line-height: 1.8;
      color: var(--sk-ink-3);
    }
  }

  &__intro {
    margin: 0 0 10px;
    font-size: 12px;
    line-height: 1.8;
    color: var(--sk-ink-3);
  }

  &__presets {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 10px;
  }

  &__preset {
    padding: 3px 10px;
    font-family: inherit;
    font-size: 11px;
    line-height: 1.7;
    color: var(--sk-teal-ink, #1f8a7d);
    background: rgba(119, 238, 221, 0.14);
    border: 1px solid transparent;
    border-radius: var(--sk-r-pill);
    cursor: pointer;
    transition: border-color var(--sk-dur) var(--sk-ease);

    &:hover {
      border-color: rgba(119, 238, 221, 0.8);
    }
  }

  &__refine {
    margin-top: 10px;
  }

  &__error {
    margin-top: 12px;
  }

  &__loading {
    height: 120px;
  }

  &__preview-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin: 12px 0 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--sk-ink);
  }

  &__preview-meta {
    font-size: 11px;
    font-weight: 400;
    color: var(--sk-ink-3);
  }

  &__preview {
    max-height: 34vh;
    overflow: auto;
    margin: 0;
    padding: 12px 14px;
    font-family: 'Cascadia Code', Consolas, 'SF Mono', Menlo, Monaco, monospace;
    font-size: 12px;
    line-height: 1.7;
    color: #2f3a5c;
    background: #fbfcfe;
    border: 1px solid var(--sk-line);
    border-radius: var(--sk-r-sm);
    white-space: pre-wrap;
    word-break: break-word;
  }

  &__footnote {
    margin: 8px 0 0;
    font-size: 11px;
    line-height: 1.7;
    color: var(--sk-ink-3);
  }

  &__actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 16px;
  }

  &__actions-right {
    margin-left: auto;
    display: flex;
    gap: 8px;
  }
}
</style>
