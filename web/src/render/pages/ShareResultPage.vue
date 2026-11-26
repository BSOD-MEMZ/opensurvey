<template>
  <div class="share-page">
    <div class="share-card">
      <!-- 加载 -->
      <div v-if="loading" class="share-state" v-loading="true" element-loading-text="加载中"></div>

      <!-- 需要密码 -->
      <div v-else-if="needPassword" class="share-state">
        <i-lucide-lock class="share-state__icon" />
        <h2>该结果页需要访问密码</h2>
        <p class="share-state__desc">请输入作者提供的访问密码</p>
        <div class="share-password">
          <el-input
            v-model="password"
            type="password"
            placeholder="访问密码"
            show-password
            @keyup.enter="submitPassword"
          />
          <el-button type="primary" :loading="loading" @click="submitPassword">查看</el-button>
        </div>
        <p v-if="errorMessage" class="share-state__error">{{ errorMessage }}</p>
      </div>

      <!-- 分享已关闭 / 不存在 -->
      <div v-else-if="errorMessage" class="share-state">
        <i-lucide-link-2-off class="share-state__icon" />
        <h2>链接已失效</h2>
        <p class="share-state__desc">{{ errorMessage }}</p>
      </div>

      <!-- 正常展示 -->
      <template v-else-if="result">
        <header class="share-head">
          <h1>{{ result.title }}</h1>
          <p class="share-head__meta">
            已收集 <strong>{{ result.responseCount }}</strong> 份有效答卷 ·
            统计 {{ result.statCount }} 道题
          </p>
        </header>

        <div v-if="!result.questions.length" class="share-state">
          <i-lucide-chart-pie class="share-state__icon" />
          <h2>还没有可公开的统计结果</h2>
          <p class="share-state__desc">
            公开页只展示选择题类题目的汇总数据；填空题涉及个人隐私，不在此展示。
          </p>
        </div>

        <section v-for="(question, index) in result.questions" :key="question.field" class="share-question">
          <h3 class="share-question__title">
            <span class="share-question__index">{{ index + 1 }}.</span>
            <span v-html="cleanTitle(question.title)"></span>
          </h3>
          <p class="share-question__meta">{{ question.submitionCount }} 份作答</p>

          <div class="share-bars">
            <div
              v-for="cell in question.aggregation"
              :key="cell.id"
              class="share-bar"
            >
              <span class="share-bar__label" :title="cell.text">{{ cell.text }}</span>
              <span class="share-bar__track">
                <span class="share-bar__fill" :style="{ width: percent(cell.count, question) }"></span>
              </span>
              <span class="share-bar__value">
                {{ cell.count }}
                <em>{{ percentText(cell.count, question) }}</em>
              </span>
            </div>
          </div>
        </section>

        <footer class="share-foot">
          <span>数据由 OpenSurvey 生成 · 仅含汇总统计，不含任何单份答卷</span>
        </footer>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { getShareInfo, getShareResult } from '@/render/api/share'
import { cleanRichTextWithMediaTag } from '@/common/xss'

const route = useRoute()
const token = String(route.params.token || '')

const loading = ref(true)
const needPassword = ref(false)
const password = ref('')
const errorMessage = ref('')
const result = ref<any>(null)

const cleanTitle = (title: string) => cleanRichTextWithMediaTag(title || '')

/** 该题的作答总量（多选题按人数算，用 submitionCount 更准） */
const totalOf = (question: any) =>
  Number(question?.submitionCount) ||
  (question?.aggregation || []).reduce((sum: number, cell: any) => sum + Number(cell.count || 0), 0) ||
  0

const percent = (count: number, question: any) => {
  const total = totalOf(question)
  if (!total) {
    return '0%'
  }
  return `${Math.min(100, Math.round((Number(count) / total) * 100))}%`
}

const percentText = (count: number, question: any) => percent(count, question)

const loadResult = async () => {
  loading.value = true
  errorMessage.value = ''
  try {
    const res: any = await getShareResult({ token, password: password.value })
    if (res.code === 200) {
      result.value = res.data
      needPassword.value = false
    } else if (res.code === 1003) {
      // 需要密码
      needPassword.value = true
      if (password.value) {
        errorMessage.value = '密码不正确'
      }
    } else {
      errorMessage.value = res?.errmsg || '链接无效或分享已关闭'
      needPassword.value = false
    }
  } catch (error: any) {
    errorMessage.value = '加载失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

const submitPassword = async () => {
  if (!password.value) {
    errorMessage.value = '请输入访问密码'
    return
  }
  await loadResult()
}

onMounted(async () => {
  try {
    const info: any = await getShareInfo({ token })
    if (info.code !== 200) {
      errorMessage.value = info?.errmsg || '链接无效或分享已关闭'
      loading.value = false
      return
    }
    if (info.data?.needPassword) {
      needPassword.value = true
      loading.value = false
      return
    }
  } catch {
    /* info 失败也让 result 再试一次 */
  }
  await loadResult()
})
</script>

<style lang="scss" scoped>
.share-page {
  min-height: 100vh;
  padding: 40px 16px 64px;
  background: linear-gradient(180deg, #eefaf8 0%, #f7fbfd 40%, #fdf7f9 100%);
}

.share-card {
  max-width: 760px;
  margin: 0 auto;
  padding: 32px 34px 26px;
  background: rgba(255, 255, 255, 0.9);
  border: 1px solid rgba(255, 255, 255, 0.7);
  border-radius: var(--sk-r-xl, 22px);
  box-shadow: 0 18px 46px rgb(31 138 125 / 10%);
}

.share-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 48px 0;
  text-align: center;

  &__icon {
    width: 34px;
    height: 34px;
    margin-bottom: 14px;
    color: var(--sk-teal-deep, #2fa596);
  }

  h2 {
    margin: 0 0 8px;
    font-size: 17px;
    font-weight: 700;
    color: #33363d;
  }

  &__desc {
    margin: 0;
    font-size: 13px;
    color: #7c7f8a;
    max-width: 420px;
  }

  &__error {
    margin-top: 10px;
    font-size: 13px;
    color: #d64545;
  }
}

.share-password {
  display: flex;
  gap: 10px;
  margin-top: 18px;
  width: 100%;
  max-width: 320px;
}

.share-head {
  padding-bottom: 18px;
  border-bottom: 1px solid #eef1f5;

  h1 {
    margin: 0 0 8px;
    font-size: 22px;
    font-weight: 800;
    color: #2c2f36;
  }

  &__meta {
    margin: 0;
    font-size: 13px;
    color: #7c7f8a;

    strong {
      color: var(--sk-teal-deep, #2fa596);
    }
  }
}

.share-question {
  padding: 22px 0;
  border-bottom: 1px dashed #eef1f5;

  &__title {
    display: flex;
    gap: 6px;
    margin: 0 0 6px;
    font-size: 15px;
    font-weight: 700;
    color: #2c2f36;
  }

  &__meta {
    margin: 0 0 12px;
    font-size: 12px;
    color: #92949d;
  }
}

.share-bars {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.share-bar {
  display: grid;
  grid-template-columns: 160px 1fr 96px;
  align-items: center;
  gap: 12px;

  &__label {
    font-size: 13px;
    color: #4a4d57;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__track {
    height: 12px;
    background: #f0f4f6;
    border-radius: 999px;
    overflow: hidden;
  }

  &__fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, #3fd0bd, #2fa596);
    transition: width var(--sk-dur, 0.24s) var(--sk-ease, ease);
  }

  &__value {
    font-size: 13px;
    color: #2c2f36;
    text-align: right;
    white-space: nowrap;

    em {
      margin-left: 4px;
      font-style: normal;
      color: #92949d;
    }
  }
}

.share-foot {
  padding-top: 18px;
  font-size: 12px;
  color: #a3a6b0;
  text-align: center;
}

@media (max-width: 640px) {
  .share-card {
    padding: 22px 18px;
  }

  .share-bar {
    grid-template-columns: 110px 1fr 78px;
  }
}
</style>
