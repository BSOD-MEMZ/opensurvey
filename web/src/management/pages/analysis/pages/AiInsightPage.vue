<template>
  <div class="ai-insight-page">
    <!-- 未配置 -->
    <div v-if="!configured" class="ai-empty">
      <i-lucide-sparkles class="ai-empty__icon" />
      <h2>用 AI 读懂这份问卷</h2>
      <p>
        配置你自己的 API Key 后，AI 会读统计结果，写出带数字支撑的研究结论，
        并指出数据局限。答卷明细不会外发，只发聚合后的计数。
      </p>
      <el-button type="primary" @click="goSettings">去配置 AI 服务</el-button>
    </div>

    <template v-else>
      <!-- 操作条 -->
      <div class="ai-bar">
        <div class="ai-bar__text">
          <i-lucide-brain class="ai-bar__icon" />
          <span>
            AI 会基于<strong>有效答卷</strong>的聚合统计写结论；样本量、期望频数不足等问题会写进「数据局限」。
          </span>
        </div>
        <el-button type="primary" :loading="loading" @click="runInsight">
          {{ result ? '重新分析' : '生成洞察' }}
        </el-button>
      </div>

      <el-alert
        v-if="errorMessage"
        class="ai-error"
        type="error"
        :closable="false"
        show-icon
        :title="errorMessage"
      />

      <div v-if="loading" class="ai-loading" v-loading="true" element-loading-text="正在阅读统计结果…"></div>

      <template v-else-if="result">
        <!-- 结论 -->
        <div class="ai-headline">
          <i-lucide-lightbulb class="ai-headline__icon" />
          <div>
            <p class="ai-headline__text">{{ result.headline }}</p>
            <span class="ai-headline__meta">
              有效样本 {{ result.sampleSize }} 份 · {{ result.model }}
            </span>
          </div>
        </div>

        <!-- 发现 -->
        <section class="ai-section">
          <h3 class="ai-section__title">核心发现</h3>
          <div class="ai-findings">
            <article v-for="(item, index) in result.findings" :key="index" class="ai-finding">
              <div class="ai-finding__index">{{ index + 1 }}</div>
              <div class="ai-finding__body">
                <h4>{{ item.title }}</h4>
                <p>{{ item.detail }}</p>
                <p v-if="item.evidence" class="ai-finding__evidence">
                  <span>数据支撑</span>{{ item.evidence }}
                </p>
              </div>
            </article>
          </div>
        </section>

        <!-- 局限 -->
        <section v-if="result.caveats?.length" class="ai-section">
          <h3 class="ai-section__title">
            <i-lucide-shield-check class="ai-section__icon" />
            数据局限
          </h3>
          <ul class="ai-list ai-list--warn">
            <li v-for="(item, index) in result.caveats" :key="index">{{ item }}</li>
          </ul>
        </section>

        <!-- 建议 -->
        <section v-if="result.suggestions?.length" class="ai-section">
          <h3 class="ai-section__title">可以进一步查的方向</h3>
          <ul class="ai-list">
            <li v-for="(item, index) in result.suggestions" :key="index">{{ item }}</li>
          </ul>
        </section>

        <p class="ai-footnote">
          AI 生成的结论需要你自己核对后再写进论文或报告。所有调用都记在「操作日志」里。
        </p>
      </template>

      <div v-else-if="!loading" class="ai-empty ai-empty--inline">
        <i-lucide-sparkles class="ai-empty__icon" />
        <p>还没有生成洞察。点上方「生成洞察」开始。</p>
      </div>

      <!-- 开放题编码 -->
      <section class="ai-coding">
        <div class="ai-coding__head">
          <div>
            <h3 class="ai-section__title">开放题主题编码</h3>
            <p class="ai-coding__desc">
              把自由文本回答归纳成主题。会外发原文，所以需要先在「AI 设置」里授权，
              发送前自动脱敏手机号 / 身份证 / 邮箱。
            </p>
          </div>
        </div>
        <div class="ai-coding__controls">
          <el-select
            v-model="codingField"
            placeholder="选择一道填空题"
            class="ai-coding__select"
            :disabled="!textFields.length"
          >
            <el-option
              v-for="item in textFields"
              :key="item.field"
              :label="cleanTitle(item.title)"
              :value="item.field"
            />
          </el-select>
          <el-button :disabled="!codingField" :loading="codingLoading" @click="runCoding">
            开始编码
          </el-button>
          <span v-if="!textFields.length" class="ai-coding__hint">这份问卷没有填空题</span>
        </div>

        <el-alert
          v-if="codingError"
          class="ai-error"
          type="error"
          :closable="false"
          show-icon
          :title="codingError"
        />

        <template v-if="codingResult">
          <div class="ai-themes">
            <div v-for="theme in codingResult.themes" :key="theme.id" class="ai-theme">
              <div class="ai-theme__head">
                <span class="ai-theme__name">{{ theme.name }}</span>
                <span class="ai-theme__count">{{ theme.count }} 条</span>
              </div>
              <p class="ai-theme__def">{{ theme.definition }}</p>
            </div>
          </div>
          <p class="ai-coding__total">
            共 {{ codingResult.total }} 条回答，归入 {{ codingResult.themes.length }} 个主题。
          </p>
          <div class="ai-assignments">
            <div v-for="item in codingResult.assignments" :key="item.index" class="ai-assignment">
              <el-tag size="small" effect="plain">{{ item.themeName }}</el-tag>
              <span class="ai-assignment__text">{{ item.text }}</span>
            </div>
          </div>
        </template>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'
import 'element-plus/theme-chalk/src/alert.scss'
import 'element-plus/theme-chalk/src/tag.scss'
import { cleanRichTextWithMediaTag } from '@/common/xss'

import {
  getAiConfig,
  aiDataInsight,
  aiTextCoding,
  getAiTextFields
} from '@/management/api/ai'

const route = useRoute()
const router = useRouter()
const surveyId = computed(() => String(route.params.id || ''))

const configured = ref(false)
const loading = ref(false)
const result = ref<any>(null)
const errorMessage = ref('')

const textFields = ref<any[]>([])
const codingField = ref('')
const codingLoading = ref(false)
const codingResult = ref<any>(null)
const codingError = ref('')

/** 题干是富文本，展示前要去掉标签（复用项目已有的清洗函数） */
const cleanTitle = (title: string) => cleanRichTextWithMediaTag(title)

const goSettings = () => router.push({ name: 'aiSettings' })

const checkConfigured = async () => {
  try {
    const res: any = await getAiConfig()
    configured.value = Boolean(
      res?.code === 200 && res.data?.enabled && res.data?.activeProvider
    )
  } catch {
    configured.value = false
  }
}

const runInsight = async () => {
  loading.value = true
  errorMessage.value = ''
  try {
    const res: any = await aiDataInsight({ surveyId: surveyId.value })
    if (res.code === 200) {
      result.value = res.data
    } else {
      errorMessage.value = res?.errmsg || '分析失败'
    }
  } catch (error: any) {
    errorMessage.value = error?.message || '分析失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

const loadTextFields = async () => {
  try {
    const res: any = await getAiTextFields({ surveyId: surveyId.value })
    if (res.code === 200) {
      textFields.value = res.data?.list || []
      if (textFields.value.length === 1) {
        codingField.value = textFields.value[0].field
      }
    }
  } catch {
    // 没有填空题就算了，不影响主流程
  }
}

const runCoding = async () => {
  codingLoading.value = true
  codingError.value = ''
  codingResult.value = null
  try {
    const res: any = await aiTextCoding({
      surveyId: surveyId.value,
      field: codingField.value
    })
    if (res.code === 200) {
      codingResult.value = res.data
    } else {
      codingError.value = res?.errmsg || '编码失败'
    }
  } catch (error: any) {
    codingError.value = error?.message || '编码失败，请稍后重试'
  } finally {
    codingLoading.value = false
  }
}

onMounted(async () => {
  await checkConfigured()
  if (configured.value) {
    await loadTextFields()
  }
})
</script>

<style lang="scss" scoped>
.ai-insight-page {
  height: 100%;
  padding: 18px 24px 48px;
  overflow-y: auto;
  background: transparent;
}

.ai-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 70px 20px;
  text-align: center;

  &__icon {
    width: 38px;
    height: 38px;
    margin-bottom: 14px;
    color: var(--sk-teal-deep, #2fa596);
  }

  h2 {
    margin: 0 0 10px;
    font-size: 18px;
    font-weight: 700;
    color: var(--sk-ink);
  }

  p {
    margin: 0 auto 20px;
    max-width: 520px;
    font-size: 13px;
    line-height: 1.8;
    color: var(--sk-ink-3);
  }

  &--inline {
    padding: 40px 20px;
  }
}

.ai-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 12px 18px;
  margin-bottom: 14px;
  background: var(--sk-glass, rgba(255, 255, 255, 0.72));
  border: 1px solid rgba(255, 255, 255, 0.55);
  border-radius: var(--sk-r-lg);
  box-shadow: var(--sk-shadow-sm);

  &__text {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 12px;
    line-height: 1.7;
    color: var(--sk-ink-3);
    max-width: 720px;

    strong {
      color: var(--sk-teal-deep, #2fa596);
    }
  }

  &__icon {
    width: 18px;
    height: 18px;
    flex: none;
    color: var(--sk-teal-deep, #2fa596);
  }
}

.ai-error {
  margin-bottom: 12px;
}

.ai-loading {
  height: 180px;
}

.ai-headline {
  display: flex;
  gap: 14px;
  padding: 18px 20px;
  margin-bottom: 16px;
  background: linear-gradient(135deg, #f2fdfb, #f7fbfd);
  border: 1px solid #d9f2ee;
  border-radius: var(--sk-r-xl, 18px);

  &__icon {
    width: 24px;
    height: 24px;
    flex: none;
    margin-top: 2px;
    color: var(--sk-teal-deep, #2fa596);
  }

  &__text {
    margin: 0 0 8px;
    font-size: 15px;
    font-weight: 700;
    line-height: 1.7;
    color: var(--sk-ink);
  }

  &__meta {
    font-size: 11px;
    color: var(--sk-ink-3);
  }
}

.ai-section {
  margin-bottom: 18px;
  padding: 16px 20px;
  background: var(--sk-surface, #fff);
  border: 1px solid var(--sk-line);
  border-radius: var(--sk-r-lg);
  box-shadow: var(--sk-shadow-sm);

  &__title {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 0 12px;
    font-size: 14px;
    font-weight: 700;
    color: var(--sk-ink);
  }

  &__icon {
    width: 15px;
    height: 15px;
    color: #e6a23c;
  }
}

.ai-findings {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ai-finding {
  display: flex;
  gap: 12px;
  padding: 12px 14px;
  background: #fbfdfe;
  border-radius: var(--sk-r-sm);

  &__index {
    flex: none;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: #e3f6f2;
    color: var(--sk-teal-deep, #2fa596);
    font-size: 12px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  &__body {
    min-width: 0;

    h4 {
      margin: 0 0 5px;
      font-size: 13px;
      font-weight: 600;
      color: var(--sk-ink);
    }

    p {
      margin: 0;
      font-size: 12px;
      line-height: 1.8;
      color: var(--sk-ink-2);
    }
  }

  &__evidence {
    margin-top: 8px !important;
    padding: 6px 10px;
    background: #f2f8fb;
    border-radius: var(--sk-r-xs);
    color: #4a6b7c !important;
    font-size: 11px !important;

    span {
      display: inline-block;
      margin-right: 6px;
      padding: 0 5px;
      background: #dceef7;
      border-radius: 3px;
      font-weight: 600;
    }
  }
}

.ai-list {
  margin: 0;
  padding-left: 20px;
  font-size: 12px;
  line-height: 2;
  color: var(--sk-ink-2);

  &--warn li::marker {
    color: #e6a23c;
  }
}

.ai-footnote {
  margin: 0;
  font-size: 11px;
  color: var(--sk-ink-3);
}

/* 开放题编码 */
.ai-coding {
  margin-top: 6px;
  padding: 16px 20px;
  background: var(--sk-surface, #fff);
  border: 1px solid var(--sk-line);
  border-radius: var(--sk-r-lg);
  box-shadow: var(--sk-shadow-sm);

  &__desc {
    margin: 0 0 12px;
    font-size: 12px;
    line-height: 1.7;
    color: var(--sk-ink-3);
  }

  &__controls {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 14px;
  }

  &__select {
    min-width: 280px;
  }

  &__hint {
    font-size: 12px;
    color: var(--sk-ink-3);
  }

  &__total {
    margin: 12px 0;
    font-size: 12px;
    color: var(--sk-ink-3);
  }
}

.ai-themes {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 10px;
}

.ai-theme {
  padding: 10px 12px;
  background: #f7fdfc;
  border: 1px solid #e2f4f0;
  border-radius: var(--sk-r-sm);

  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  &__name {
    font-size: 13px;
    font-weight: 600;
    color: var(--sk-ink);
  }

  &__count {
    font-size: 11px;
    color: var(--sk-teal-deep, #2fa596);
  }

  &__def {
    margin: 6px 0 0;
    font-size: 11px;
    line-height: 1.7;
    color: var(--sk-ink-3);
  }
}

.ai-assignments {
  max-height: 320px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ai-assignment {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  font-size: 12px;
  line-height: 1.7;

  &__text {
    color: var(--sk-ink-2);
    word-break: break-word;
  }
}
</style>
