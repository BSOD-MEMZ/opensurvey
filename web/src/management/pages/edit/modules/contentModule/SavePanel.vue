<template>
  <div
    class="btn"
    title="保存（手动保存会同时校验逻辑与作答限制；日常改动也会自动保存）"
    @click="handleSave"
    v-loading="isSaving"
  >
    <LucideIcon name="save" />
    <span class="btn-txt">保存</span>
    <transition name="fade">
      <div class="auto-save-wrapper" v-if="isShowAutoSave">
        <span class="sv-text">
          {{ saveText }}
        </span>
        <i-lucide-loader-circle class="icon" v-if="autoSaveStatus === 'saving'" />
        <i-lucide-check class="icon succeed" v-if="autoSaveStatus === 'succeed'" />
      </div>
    </transition>
  </div>
</template>
<script setup lang="ts">
import LucideIcon from '@/common/components/LucideIcon.vue'
import { ref, computed, nextTick, watch } from 'vue'
import { useRoute } from 'vue-router'
import { storeToRefs } from 'pinia'
import { useEditStore } from '@/management/stores/edit'
import { ElMessage, ElMessageBox } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'

import { saveSurvey } from '@/management/api/survey'
import buildData from './buildData'

interface Props {
  updateLogicConf: any
  updateWhiteConf: any
  seize: any
}

const route = useRoute()
const props = defineProps<Props>()
const isSaving = ref<boolean>(false)
const isShowAutoSave = ref<boolean>(false)
const autoSaveStatus = ref<'succeed' | 'saving' | 'failed'>('succeed')
// schema 每变一次记一版；保存成功只结算它开始保存时那一版。
// 这样保存期间又改了内容也不会被当成"已保存"。
const schemaVersion = ref(0)
const savedVersion = ref(0)
const saveText = computed(
  () =>
    ({
      saving: '保存中',
      succeed: '保存成功',
      failed: '保存失败'
    })[autoSaveStatus.value]
)

const editStore = useEditStore()
const { schemaUpdateTime, schema, sessionId } = storeToRefs(editStore)

/**
 * 校验。
 * full = true 时做「全量」校验（逻辑 + 白名单都查）——
 * 手动点「保存」时用，避免出现「保存成功、点发布却报逻辑/白名单错」的割裂。
 * 自动保存仍只校验当前子页，否则在皮肤页打字会因为别处的逻辑没配好而反复弹错。
 */
const validate = (full = false) => {
  let checked = true
  let msg = ''
  const inLogic = route.path.includes('edit/logic')
  const inSetting = route.path.includes('edit/setting')

  if (full || inLogic) {
    const { validated, message } = props.updateLogicConf()
    if (!validated) {
      checked = false
      msg = `「显示逻辑 / 跳转逻辑」：${message}`
    }
  }

  if (full || inSetting) {
    const { validated, message } = props.updateWhiteConf()
    if (!validated) {
      checked = false
      msg = msg || `「问卷设置 > 作答限制」：${message}`
    }
  }

  return {
    checked,
    msg
  }
}

const onSave = async () => {
  const saveData = buildData(schema.value, sessionId.value)
  if (!saveData.sessionId) {
    ElMessage.error('sessionId有误')
    return null
  }

  if (!saveData.surveyId) {
    ElMessage.error('未获取到问卷id')
    return null
  }

  const res: Record<string, any> = await saveSurvey(saveData)
  return res
}

const timerHandle = ref<NodeJS.Timeout | number | null>(null)
const triggerAutoSave = () => {
  if (autoSaveStatus.value === 'saving') {
    setTimeout(() => triggerAutoSave(), 1000)
  } else {
    if (timerHandle.value) {
      clearTimeout(timerHandle.value)
      timerHandle.value = null
    }

    timerHandle.value = setTimeout(() => {
      autoSaveStatus.value = 'saving'
      isShowAutoSave.value = true
      nextTick(async () => {
        try {
          const res: any = await doSave()
          if (res !== undefined) {
            if (res.code === 200) {
              autoSaveStatus.value = 'succeed'
            } else {
              autoSaveStatus.value = 'failed'
            }
            isShowAutoSave.value = true
          }
        } catch (err) {
          autoSaveStatus.value = 'failed'
          isShowAutoSave.value = true
        } finally {
          setTimeout(() => {
            isShowAutoSave.value = false
            timerHandle.value = null
          }, 300)
        }
      })
    }, 2000)
  }
}

const handleSave = async () => {
  // 手动保存走全量校验
  const res: any = await doSave(true)
  if (res !== undefined && res.code === 200) {
    isShowAutoSave.value = true
    autoSaveStatus.value = 'succeed'
    setTimeout(() => {
      isShowAutoSave.value = false
    }, 300)
  }
}

/**
 * 保存问卷
 * @param full 是否做全量校验（手动保存 / 发布前为 true，自动保存为 false）
 * @return 无返回时说明保存失败并由函数内部完成统一提示，有返回时，code为200为保存成功，不为200时，使用errmsg由外部实现错误信息展示
 */
const doSave = async (full = false) => {
  if (isSaving.value) {
    return
  }

  isShowAutoSave.value = false

  // 保存检测
  const { checked, msg } = validate(full)
  if (!checked) {
    ElMessage.error(msg)
    return
  }

  isSaving.value = true
  const version = schemaVersion.value

  try {
    const res: any = await onSave()
    if (!res) {
      return
    }
    if (res.code === 200) {
      savedVersion.value = Math.max(savedVersion.value, version)
      return res
    } else if (res.code === 3006) {
      ElMessageBox.alert(res.errmsg, '提示', {
        confirmButtonText: '刷新同步',
        callback: (action: string) => {
          if (action === 'confirm') {
            props.seize(sessionId.value)
          }
        }
      })
    } else {
      ElMessage.error(res.errmsg)
    }
  } catch (error) {
    ElMessage.error('保存问卷失败')
  } finally {
    isSaving.value = false
  }
}

const waitForIdle = () => {
  if (!isSaving.value) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const stop = watch(isSaving, (value) => {
      if (!value) {
        stop()
        resolve()
      }
    })
  })
}

// 把还没落库的改动立即存掉（预览前/离开前）；没有新改动时不重复写库
const flush = async () => {
  await waitForIdle()
  while (savedVersion.value < schemaVersion.value) {
    if (isSaving.value) {
      await waitForIdle()
      continue
    }
    const before = savedVersion.value
    await doSave()
    if (savedVersion.value === before && !isSaving.value) {
      break
    }
  }
  // 已经手动存过，取消还在排队的自动保存，避免预览/离开后马上又写一次
  if (timerHandle.value) {
    clearTimeout(timerHandle.value)
    timerHandle.value = null
  }
}
defineExpose({ flush })

watch(schemaUpdateTime, () => {
  schemaVersion.value += 1
  triggerAutoSave()
})
</script>
<style lang="scss" scoped>
@import url('@/management/styles/edit-btn.scss');

.auto-save-wrapper {
  position: fixed;
  top: 13px;
  right: 280px;
  width: 90px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: #fff;
  box-shadow: 0 0 10px 0 rgba(0, 0, 0, 0.12);
  border-radius: var(--sk-r-xs);
  opacity: 1;

  .sv-text {
    vertical-align: middle;
    height: 30px;
    line-height: 30px;
    color: #666;
    font-size: 12px;
    margin-right: 6px;
  }

  .icon {
    font-size: 14px;

    &.succeed {
      animation: move 0.6s linear forwards;
      color: green;
    }
  }
}

.fade-enter-active {
  transition: all 0.5s;
}

.fade-leave-active {
  transition: all 0.5s 2s;
}

.fade-enter,
.fade-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}

@keyframes move {
  0% {
    opacity: 0;
  }

  100% {
    opacity: 100%;
  }
}
</style>
