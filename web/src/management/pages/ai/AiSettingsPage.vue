<template>
  <div class="ai-settings-page">
    <TopNav class="top" />

    <div class="ai-body">
      <header class="ai-hero">
        <div class="ai-hero__main">
          <i-lucide-sparkles class="ai-hero__icon" />
          <div>
            <h1>AI 助手设置</h1>
            <p>
              填入你自己的大模型 API Key，就能用「问卷体检」「数据洞察」「开放题编码」。
              费用走你自己的账户，我们不代收也不转存明文。
            </p>
          </div>
        </div>
        <el-switch
          v-model="settings.enabled"
          size="large"
          active-text="启用 AI"
          @change="saveSettings"
        />
      </header>

      <!-- 安全说明：这是用户最关心的，放最前面说清楚 -->
      <el-alert class="ai-security" type="success" :closable="false" show-icon>
        <template #title>你的 Key 怎么存的</template>
        <ul class="ai-security__list">
          <li>落库前用 <strong>AES-256-GCM</strong> 加密，库里没有明文。</li>
          <li>接口只回传尾部 4 位掩码，任何页面都读不回完整 Key。</li>
          <li>每次调用都有审计记录（谁、何时、哪份问卷、用了什么模型）。</li>
          <li>
            答卷的自由文本默认<strong>不会</strong>外发；要开「开放题编码」需在这里显式授权，
            且发送前会做手机号/身份证/邮箱脱敏。
          </li>
        </ul>
      </el-alert>

      <div class="ai-layout">
        <!-- 左侧：服务商列表 -->
        <aside class="ai-providers">
          <div class="ai-providers__head">
            <span>服务商</span>
            <el-tag v-if="activeProvider" size="small" effect="dark">使用中</el-tag>
          </div>
          <button
            v-for="preset in presets"
            :key="preset.id"
            type="button"
            class="ai-provider"
            :class="{
              'is-active': form.provider === preset.id,
              'is-configured': hasConfig(preset.id)
            }"
            @click="selectPreset(preset)"
          >
            <div class="ai-provider__row">
              <span class="ai-provider__name">{{ preset.label }}</span>
              <i-lucide-check v-if="hasConfig(preset.id)" class="ai-provider__ok" />
            </div>
            <span class="ai-provider__meta">
              {{ preset.protocol === 'anthropic' ? 'Anthropic 协议' : 'OpenAI 兼容' }}
              <template v-if="hasConfig(preset.id)">
                · {{ configOf(preset.id)?.model }}
              </template>
            </span>
          </button>
        </aside>

        <!-- 右侧：表单 -->
        <section class="ai-form">
          <h2 class="ai-form__title">
            {{ currentPreset?.label || '选择服务商' }}
            <a
              v-if="currentPreset?.keyUrl"
              class="ai-form__keylink"
              :href="currentPreset.keyUrl"
              target="_blank"
              rel="noreferrer noopener"
            >
              去申请 Key
              <i-lucide-external-link />
            </a>
          </h2>

          <p v-if="currentPreset?.note" class="ai-form__note">{{ currentPreset.note }}</p>

          <el-form :model="form" label-width="110px" label-position="left">
            <el-form-item label="接口地址" required>
              <el-input v-model="form.baseUrl" placeholder="https://api.example.com/v1" />
              <div class="ai-form__tip">
                一般填到 <code>/v1</code> 这一层。填错会报 404，改这里即可。
              </div>
            </el-form-item>

            <el-form-item label="模型" required>
              <el-select
                v-model="form.model"
                allow-create
                filterable
                default-first-option
                placeholder="选择或直接输入模型名"
                class="ai-form__model"
              >
                <el-option
                  v-for="model in currentPreset?.models || []"
                  :key="model.id"
                  :label="model.hint ? `${model.label}（${model.hint}）` : model.label"
                  :value="model.id"
                />
              </el-select>
              <div class="ai-form__tip">
                模型名迭代很快，列表只是建议 —— 也可以直接手动输入。
              </div>
            </el-form-item>

            <el-form-item label="API Key">
              <el-input
                v-model="form.apiKey"
                type="password"
                show-password
                :placeholder="
                  hasConfig(form.provider)
                    ? `已保存（${configOf(form.provider)?.apiKeyMask}），留空表示不修改`
                    : currentPreset?.keyRequired === false
                      ? '本地模型通常不需要 Key，可留空'
                      : '粘贴你的 API Key'
                "
              />
              <div class="ai-form__tip">
                只在这里提交一次，之后服务端只回传掩码。换 Key 时直接贴新的即可。
              </div>
            </el-form-item>

            <el-form-item label="温度">
              <el-slider v-model="form.temperature" :min="0" :max="2" :step="0.1" class="ai-form__slider" />
              <span class="ai-form__value">{{ form.temperature }}</span>
              <div class="ai-form__tip">越低越稳定。问卷体检建议 0.2，生成问卷建议 0.7。</div>
            </el-form-item>

            <el-form-item>
              <el-button type="primary" :loading="saving" @click="saveProvider">保存</el-button>
              <el-button :loading="pinging" :disabled="!hasConfig(form.provider)" @click="testConnection">
                测试连通性
              </el-button>
              <el-button
                v-if="hasConfig(form.provider)"
                type="danger"
                plain
                @click="removeProvider"
              >
                删除此配置
              </el-button>
            </el-form-item>
          </el-form>

          <!-- 连通性测试结果 -->
          <el-alert
            v-if="pingResult"
            class="ai-form__result"
            :type="pingResult.ok ? 'success' : 'error'"
            :closable="false"
            show-icon
            :title="pingResult.ok ? '连接成功' : '连接失败'"
          >
            <div v-if="pingResult.ok" class="ai-form__result-body">
              模型回复：{{ pingResult.reply }} · 用时 {{ pingResult.elapsedMs }}ms ·
              {{ pingResult.model }}
            </div>
            <div v-else class="ai-form__result-body">{{ pingResult.message }}</div>
          </el-alert>

          <div class="ai-form__divider"></div>

          <h3 class="ai-form__subtitle">数据合规</h3>
          <div class="ai-conf-row">
            <div class="ai-conf-row__text">
              <strong>允许把开放题的自由文本发给模型</strong>
              <p>
                默认关闭。开放题里常有姓名、电话、学号，打开后「开放题主题编码」才能用，
                发送前会自动脱敏手机号 / 身份证 / 邮箱。
              </p>
            </div>
            <el-switch v-model="settings.allowFreeText" @change="saveSettings" />
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'
import 'element-plus/theme-chalk/src/message-box.scss'
import 'element-plus/theme-chalk/src/alert.scss'
import 'element-plus/theme-chalk/src/tag.scss'
import 'element-plus/theme-chalk/src/slider.scss'

import TopNav from '@/management/components/TopNav.vue'
import {
  getAiPresets,
  getAiConfig,
  saveAiProvider,
  removeAiProvider,
  updateAiSettings,
  pingAi
} from '@/management/api/ai'

const presets = ref<any[]>([])
const publicConfig = ref<any>({
  enabled: false,
  activeProvider: '',
  allowFreeText: false,
  providers: []
})

const settings = reactive({
  enabled: false,
  allowFreeText: false
})

const form = reactive({
  provider: 'deepseek',
  protocol: 'openai',
  baseUrl: '',
  model: '',
  apiKey: '',
  temperature: 0.3
})

const saving = ref(false)
const pinging = ref(false)
const pingResult = ref<any>(null)

const activeProvider = computed(() => publicConfig.value?.activeProvider || '')

const currentPreset = computed(() =>
  presets.value.find((item) => item.id === form.provider)
)

const hasConfig = (providerId: string) =>
  (publicConfig.value.providers || []).some((item: any) => item.provider === providerId)

const configOf = (providerId: string) =>
  (publicConfig.value.providers || []).find((item: any) => item.provider === providerId)

/** 切换服务商：把已保存的配置回填到表单，没保存过的用预设默认值 */
const selectPreset = (preset: any) => {
  pingResult.value = null
  form.provider = preset.id
  form.protocol = preset.protocol
  const saved = configOf(preset.id)
  form.baseUrl = saved?.baseUrl || preset.baseUrl
  form.model = saved?.model || preset.models?.[0]?.id || ''
  // Key 永远不回填 —— 前端只有掩码
  form.apiKey = ''
  form.temperature = typeof saved?.temperature === 'number' ? saved.temperature : 0.3
}

const applyConfig = (data: any) => {
  publicConfig.value = data || {}
  settings.enabled = Boolean(data?.enabled)
  settings.allowFreeText = Boolean(data?.allowFreeText)
}

const load = async () => {
  try {
    const [presetRes, configRes] = await Promise.all([getAiPresets(), getAiConfig()])
    presets.value = presetRes?.data || []
    applyConfig(configRes?.data)
    // 默认选中「正在使用」的，或第一个预设
    const initial =
      presets.value.find((item) => item.id === publicConfig.value.activeProvider) ||
      presets.value[0]
    if (initial) {
      selectPreset(initial)
    }
  } catch (error: any) {
    ElMessage.error(error?.message || '加载 AI 配置失败')
  }
}

const saveProvider = async () => {
  if (!form.baseUrl.trim()) {
    ElMessage.warning('请填写接口地址')
    return
  }
  if (!form.model.trim()) {
    ElMessage.warning('请选择或填写模型名')
    return
  }
  saving.value = true
  try {
    const res: any = await saveAiProvider({
      provider: form.provider,
      protocol: form.protocol,
      baseUrl: form.baseUrl.trim(),
      model: form.model.trim(),
      // 空串 = 不改 Key，服务端会保留原来的
      apiKey: form.apiKey,
      temperature: form.temperature
    })
    if (res.code === 200) {
      applyConfig(res.data)
      // 存完清空输入框，避免明文停留在页面状态里
      form.apiKey = ''
      ElMessage.success('已保存')
      // 保存后自动测一次，让用户立刻知道配得对不对
      await testConnection()
    } else {
      ElMessage.error(res?.errmsg || '保存失败')
    }
  } catch (error: any) {
    ElMessage.error(error?.message || '保存失败')
  } finally {
    saving.value = false
  }
}

const testConnection = async () => {
  pinging.value = true
  pingResult.value = null
  try {
    const res = await pingAi()
    pingResult.value = res?.data || { ok: false, message: '无返回' }
    if (pingResult.value.ok) {
      ElMessage.success('连接成功')
    }
  } catch (error: any) {
    pingResult.value = { ok: false, message: error?.message || '测试失败' }
  } finally {
    pinging.value = false
  }
}

const removeProvider = async () => {
  try {
    await ElMessageBox.confirm(
      `将删除「${currentPreset.value?.label}」的配置与已保存的 Key，此操作不可撤销。`,
      '删除配置',
      { type: 'warning', confirmButtonText: '确定删除', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  try {
    const res: any = await removeAiProvider({ provider: form.provider })
    if (res.code === 200) {
      applyConfig(res.data)
      form.apiKey = ''
      pingResult.value = null
      ElMessage.success('已删除')
    }
  } catch (error: any) {
    ElMessage.error(error?.message || '删除失败')
  }
}

const saveSettings = async () => {
  try {
    const res: any = await updateAiSettings({
      enabled: settings.enabled,
      allowFreeText: settings.allowFreeText
    })
    if (res.code === 200) {
      applyConfig(res.data)
    }
  } catch (error: any) {
    ElMessage.error(error?.message || '保存失败')
  }
}

onMounted(load)
</script>

<style lang="scss" scoped>
.ai-settings-page {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;

  .top {
    flex: none;
  }
}

.ai-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 20px 28px 56px;
  max-width: 1180px;
  margin: 0 auto;
  width: 100%;
}

.ai-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  flex-wrap: wrap;
  padding: 20px 24px;
  margin-bottom: 14px;
  background: var(--sk-glass, rgba(255, 255, 255, 0.75));
  border: 1px solid rgba(255, 255, 255, 0.6);
  border-radius: var(--sk-r-xl, 20px);
  box-shadow: var(--sk-shadow-sm);

  &__main {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    min-width: 0;
  }

  &__icon {
    width: 28px;
    height: 28px;
    flex: none;
    margin-top: 2px;
    color: var(--sk-teal-deep, #2fa596);
  }

  h1 {
    margin: 0 0 6px;
    font-size: 20px;
    font-weight: 800;
    color: var(--sk-ink);
  }

  p {
    margin: 0;
    font-size: 13px;
    line-height: 1.7;
    color: var(--sk-ink-3);
    max-width: 720px;
  }
}

.ai-security {
  margin-bottom: 16px;

  &__list {
    margin: 0;
    padding-left: 18px;
    font-size: 12px;
    line-height: 1.9;

    strong {
      color: #1f8a7d;
    }
  }
}

.ai-layout {
  display: grid;
  grid-template-columns: 260px 1fr;
  gap: 16px;
  align-items: start;
}

.ai-providers {
  padding: 12px;
  background: var(--sk-surface, #fff);
  border: 1px solid var(--sk-line);
  border-radius: var(--sk-r-lg);
  box-shadow: var(--sk-shadow-sm);

  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 6px 10px;
    font-size: 12px;
    font-weight: 600;
    color: var(--sk-ink-3);
  }
}

.ai-provider {
  display: flex;
  flex-direction: column;
  gap: 3px;
  width: 100%;
  padding: 10px 12px;
  margin-bottom: 6px;
  text-align: left;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--sk-r-sm);
  cursor: pointer;
  transition: background var(--sk-dur, 0.2s) var(--sk-ease, ease);

  &:hover {
    background: #f5fbfa;
  }

  &.is-active {
    background: #eafcf9;
    border-color: #9fe4d8;
  }

  &__row {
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

  &__ok {
    width: 14px;
    height: 14px;
    color: #2fa596;
  }

  &__meta {
    font-size: 11px;
    color: var(--sk-ink-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.ai-form {
  padding: 20px 24px;
  background: var(--sk-surface, #fff);
  border: 1px solid var(--sk-line);
  border-radius: var(--sk-r-lg);
  box-shadow: var(--sk-shadow-sm);

  &__title {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 0 0 8px;
    font-size: 16px;
    font-weight: 700;
    color: var(--sk-ink);
  }

  &__keylink {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    font-weight: 400;
    color: var(--sk-teal-deep, #2fa596);
    text-decoration: none;

    &:hover {
      text-decoration: underline;
    }
  }

  &__note {
    margin: 0 0 16px;
    font-size: 12px;
    line-height: 1.7;
    color: var(--sk-ink-3);
    padding: 8px 12px;
    background: #f7fdfc;
    border-radius: var(--sk-r-sm);
  }

  &__tip {
    font-size: 11px;
    line-height: 1.6;
    color: var(--sk-ink-3);
    margin-top: 2px;

    code {
      padding: 1px 4px;
      background: #eef4f7;
      border-radius: 3px;
    }
  }

  &__model {
    width: 100%;
  }

  &__slider {
    flex: 1;
    margin-right: 12px;
  }

  &__value {
    font-size: 13px;
    color: var(--sk-ink);
    font-variant-numeric: tabular-nums;
  }

  &__result {
    margin-top: 8px;
  }

  &__result-body {
    font-size: 12px;
    line-height: 1.7;
    word-break: break-all;
  }

  &__divider {
    height: 1px;
    margin: 20px 0;
    background: var(--sk-line);
  }

  &__subtitle {
    margin: 0 0 12px;
    font-size: 14px;
    font-weight: 700;
    color: var(--sk-ink);
  }
}

.ai-conf-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;

  &__text {
    min-width: 0;

    strong {
      font-size: 13px;
      color: var(--sk-ink);
    }

    p {
      margin: 6px 0 0;
      font-size: 12px;
      line-height: 1.7;
      color: var(--sk-ink-3);
    }
  }
}

@media (max-width: 900px) {
  .ai-layout {
    grid-template-columns: 1fr;
  }
}
</style>
