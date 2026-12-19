<template>
  <div class="edit-index">
    <!-- 第一层：全局顶栏（问卷列表 / 下载中心 / 用户） -->
    <TopNav class="top" />

    <!-- 第二层：问卷内顶栏（返回 / 标题 / 五个板块 / 右侧操作） -->
    <SurveyNav class="survey" :beforeLeave="beforeLeave">
      <template #actions>
        <AiCheckDialog
          :data-list="questionDataList"
          :title="String(schema.bannerConf?.titleConfig?.mainTitle || '')"
        />
        <PreviewPanel :before-preview="flushSave" />
        <HistoryPanel />
        <SavePanel
          ref="saveRef"
          :updateLogicConf="updateLogicConf"
          :updateWhiteConf="updateWhiteConf"
          :seize="seize"
        />
        <PublishPanel
          :updateLogicConf="updateLogicConf"
          :updateWhiteConf="updateWhiteConf"
          :seize="seize"
        />
      </template>
    </SurveyNav>

    <div class="content">
      <router-view></router-view>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useEditStore } from '@/management/stores/edit'
import { useRouter, useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'

import TopNav from '@/management/components/TopNav.vue'
import SurveyNav from '@/management/components/SurveyNav.vue'
import AiCheckDialog from './modules/aiModule/AiCheckDialog.vue'
import PreviewPanel from './modules/contentModule/PreviewPanel.vue'
import HistoryPanel from './modules/contentModule/HistoryPanel.vue'
import SavePanel from './modules/contentModule/SavePanel.vue'
import PublishPanel from './modules/contentModule/PublishPanel.vue'
import { seizeSession } from '@/management/api/survey'
import { applySkinVars } from '@/common/skinVars'

const editStore = useEditStore()
const { init, setSurveyId, schema, changeSchema } = editStore
const { showLogicEngine, jumpLogicEngine, questionDataList } = storeToRefs(editStore)

const router = useRouter()
const route = useRoute()

const saveRef = ref<any>(null)
const flushSave = async () => {
  await saveRef.value?.flush?.()
}
// 点「返回问卷列表」前先把最近的改动落盘，避免自动保存防抖窗口里丢数据
const beforeLeave = async () => {
  await flushSave()
}

watch(
  () => schema.skinConf,
  (skinConfig) => {
    // 与答题端共用同一份逻辑：作者没设背景时，预演区那层半透明白也会一起让开，
    // 这样编辑器里看到的背景和真实答题页一致
    applySkinVars(skinConfig)
  },
  {
    deep: true,
    immediate: true
  }
)

/* ------------------------------------------------------------------
   以下三个「校验 / 夺权」函数原来放在 ModuleNavbar.vue 里。
   顶部栏合并后 ModuleNavbar 已删除，逻辑挪到这里，
   由 SavePanel / PublishPanel 通过 props 调用。
------------------------------------------------------------------ */

// 校验 - 逻辑
//
// 现在显示逻辑与跳转逻辑**可以共存**（原来强制二选一，稍微复杂一点的问卷
// 就设计不出来）。两者语义独立：
//   - 显示逻辑：某条件成立 → 目标题出现
//   - 跳转逻辑：某条件成立 → 跳过中间题直接到目标题
// 答题端两者分别求值，互不覆盖。所以这里只需要各自校验 + 一起落库。
const updateLogicConf = () => {
  const res = {
    validated: true,
    message: ''
  }

  // 1) 显示逻辑
  const showList = showLogicEngine.value?.rules || []
  if (showList.length) {
    try {
      showLogicEngine.value.validateSchema()
    } catch (error) {
      const reason = (error as any)?.errors?.[0] || (error as any)?.message || ''
      return {
        validated: false,
        message: reason ? `显示逻辑配置有误：${reason}` : '显示逻辑配置不能为空'
      }
    }
  }

  // 2) 跳转逻辑
  const jumpList = jumpLogicEngine.value?.rules || []
  if (jumpList.length) {
    try {
      jumpLogicEngine.value.validateSchema()
    } catch (error) {
      const reason = (error as any)?.errors?.[0] || (error as any)?.message || ''
      return {
        validated: false,
        message: reason ? `跳转逻辑配置有误：${reason}` : '跳转逻辑配置不能为空'
      }
    }
  }

  // 3) 两份配置一次写入（changeSchema 的 value 会做深合并，分两次写会互相覆盖）
  const showLogicConf = showLogicEngine.value?.toJson?.() || []
  const jumpLogicConf = jumpLogicEngine.value?.toJson?.() || []
  const currentShow = schema.logicConf?.showLogicConf || []
  const currentJump = schema.logicConf?.jumpLogicConf || []
  if (
    JSON.stringify(currentShow) !== JSON.stringify(showLogicConf) ||
    JSON.stringify(currentJump) !== JSON.stringify(jumpLogicConf)
  ) {
    changeSchema({ key: 'logicConf', value: { showLogicConf, jumpLogicConf } })
  }

  return res
}

// 校验 - 白名单
const updateWhiteConf = () => {
  let res = {
    validated: true,
    message: ''
  }
  const baseConf = (schema?.baseConf as any) || {}
  if (baseConf.passwordSwitch && !baseConf.password) {
    res = {
      validated: false,
      message: '访问密码不能为空'
    }
    return res
  }
  if (baseConf.whitelistType != 'ALL' && !baseConf.whitelist?.length) {
    res = {
      validated: false,
      message: '白名单不能为空'
    }
    return res
  }
  return res
}

// 重新获取sessionid
const seize = async (sessionId: string) => {
  const seizeRes: Record<string, any> = await seizeSession({ sessionId })
  if (seizeRes.code === 200) {
    location.reload()
  } else {
    ElMessage.error('获取权限失败，请重试')
  }
}

onMounted(async () => {
  const surveyId = route.params.id as string
  setSurveyId(surveyId)

  try {
    await init()
  } catch (err: any) {
    ElMessage.error(err.message)

    setTimeout(() => {
      router.replace({ name: 'survey' })
    }, 1000)
  }
})
</script>
<style lang="scss" scoped>
.edit-index {
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  /* 整页透明，让 pjsk 渐变三角背景直接透上来 */
  background: transparent;

  .top,
  .survey {
    flex: none;
  }

  .content {
    flex: 1;
    min-height: 0;
    /*
     * 这里原来是 min-width: 1300px —— 三栏编辑器（360 + 弹性预览 + 360）确实需要这么宽，
     * 但它被挂在了**所有**子路由共用的容器上，于是单栏的「问卷设置」也被强制按 1300px 排版：
     * 窄一点的分辨率下整页右侧被 overflow:hidden 裁掉，居中计算也对不上视口。
     *
     * 现在把这条约束下放到真正需要它的三栏外壳（CommonTemplate 的 .body），
     * 内容区本身允许收窄，单栏页面就能正常随窗口自适应。
     */
    min-width: 0;
    overflow: hidden;
    background: transparent;
  }
}
</style>
