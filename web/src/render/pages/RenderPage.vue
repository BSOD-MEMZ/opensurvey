<template>
  <div class="index">
    <ProgressBar />
    <div class="wrapper" ref="boxRef">
      <HeaderContent v-if="pageIndex == 1" :bannerConf="bannerConf" :readonly="true" />
      <div class="content">
        <MainTitle v-if="pageIndex == 1" :bannerConf="bannerConf" :readonly="true"></MainTitle>
        <MainRenderer ref="mainRef"></MainRenderer>
        <SubmitButton
          :validate="validate"
          :submitConf="submitConf"
          :readonly="true"
          :isFinallyPage="isFinallyPage"
          :renderData="renderData"
          @submit="handleSubmit"
        ></SubmitButton>
      </div>
      <LogoIcon :logo-conf="logoConf" :readonly="true" />
      <VerifyDialog />
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
// @ts-ignore
import communalLoader from '@materials/communals/communalLoader.js'

import useCommandComponent from '../hooks/useCommandComponent'
import MainRenderer from '../components/MainRenderer.vue'
import AlertDialog from '../components/AlertDialog.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import VerifyDialog from '../components/VerifyDialog/index.vue'

import ProgressBar from '../components/ProgressBar.vue'

import { useSurveyStore } from '../stores/survey'
import { useQuestionStore } from '../stores/question'
import { submitForm } from '../api/survey'
import encrypt from '../utils/encrypt'
import {
  clearSurveyData,
  setSurveyData,
  clearSurveySubmit,
  setSurveySubmit,
  setSurveyAnswered,
  getRespondentId
} from '../utils/storage'

interface Props {
  questionInfo?: any
  isMobile?: boolean
}

withDefaults(defineProps<Props>(), {
  questionInfo: {},
  isMobile: false
})

const HeaderContent = communalLoader.loadComponent('HeaderContent')
const MainTitle = communalLoader.loadComponent('MainTitle')
const SubmitButton = communalLoader.loadComponent('SubmitButton')
const LogoIcon = communalLoader.loadComponent('LogoIcon')

const mainRef = ref<any>()
const boxRef = ref<HTMLElement>()

const alert = useCommandComponent(AlertDialog)
const confirm = useCommandComponent(ConfirmDialog)

const router = useRouter()
const surveyStore = useSurveyStore()
const questionStore = useQuestionStore()

const renderData = computed(() => questionStore.renderData)
const isFinallyPage = computed(() => questionStore.isFinallyPage)
const pageIndex = computed(() => questionStore.pageIndex)
const { bannerConf, submitConf, bottomConf: logoConf, whiteData } = storeToRefs(surveyStore)
const surveyPath = computed(() => surveyStore.surveyPath || '')

const validate = (callback: (v: boolean) => void) => {
  const index = 0
  mainRef.value.$refs.formGroup[index].validate(callback)
}

const normalizationRequestBody = () => {
  const enterTime = surveyStore.enterTime
  const encryptInfo: any = surveyStore.encryptInfo
  const formValues = surveyStore.formValues
  const baseConf: any = surveyStore.baseConf

  const result: any = {
    surveyPath: surveyPath.value,
    data: JSON.stringify(formValues),
    diffTime: Date.now() - enterTime,
    clientTime: Date.now(),
    // 服务端据此判断「同一人是否已经提交过」（作者没放开重复作答时生效）
    respondentId: getRespondentId(),
    // 选项随机的实际展示顺序：不记录就无法还原受访者看到的顺序
    optionOrder: questionStore.getOptionOrder?.() || {},
    ...whiteData.value
  }

  // 自动回填开启时，记录数据
  if (baseConf.fillSubmitAnswer) {
    clearSurveyData(surveyPath.value)
    clearSurveySubmit(surveyPath.value)

    setSurveyData(surveyPath.value, formValues)
    setSurveySubmit(surveyPath.value, 1)
  }

  // 数据加密
  if (encryptInfo?.encryptType) {
    result.encryptType = encryptInfo.encryptType

    result.data = encrypt[result.encryptType as 'rsa']({
      data: result.data,
      secretKey: encryptInfo?.data?.secretKey
    })

    if (encryptInfo?.data?.sessionId) {
      result.sessionId = encryptInfo.data.sessionId
    }
  } else {
    result.data = JSON.stringify(result.data)
  }

  return result
}

const submitSurvey = async () => {
  if (surveyPath.value.length > 8) {
    router.push({ name: 'successPage' })
    return
  }
  try {
    const params = normalizationRequestBody()
    const res: any = await submitForm(params)
    if (res.code === 200) {
      // 记下「这份问卷这台设备已经交过了」，用于「是否允许重复作答」的判定
      setSurveyAnswered(surveyPath.value)
      // 考试模式：服务端会带回 score / fullScore / accuracy，成功页展示
      if (res.data && typeof res.data.score === 'number') {
        surveyStore.setExamResult(res.data)
      }
      router.replace({ name: 'successPage' })
    } else {
      alert({
        title: res.errmsg || '提交失败'
      })
      if (res.code === 9003 && res.data) {
        // 选项配额满了：清掉该题重选
        surveyStore.changeData({ key: res.data.field, value: null })
        questionStore.initOptionCountInfo()
      }
      if (res.code === 9003 && !res.data) {
        // 服务端判定「你已经提交过这份问卷」（本机可能清过缓存）：
        // 补上本地标记，之后再打开就是已提交提示页
        setSurveyAnswered(surveyPath.value)
      }
    }
  } catch (error) {
    console.log(error)
  }
}

const handleSubmit = () => {
  const confirmAgain = (surveyStore.submitConf as any).confirmAgain
  const { again_text, is_again } = confirmAgain
  if (!isFinallyPage.value) {
    questionStore.addPageIndex()
    return
  }
  if (is_again) {
    confirm({
      title: again_text,
      onConfirm: async () => {
        try {
          submitSurvey()
        } catch (error) {
          console.log(error)
        } finally {
          confirm.close()
        }
      }
    })
  } else {
    submitSurvey()
  }
}
</script>
<style scoped lang="scss">
.index {
  min-height: 100%;

  .wrapper {
    min-height: 100%;
    display: flex;
    flex-direction: column;

    .content {
      flex: 1;
      background: rgba(255, 255, 255, var(--opacity));
      border-radius: var(--sk-r-sm) var(--sk-r-sm) 0 0;
      height: 100%;
    }
  }
}
</style>
