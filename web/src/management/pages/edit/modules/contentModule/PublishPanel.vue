<template>
  <span type="primary" :loading="isPublishing" class="publish-btn" @click="handlePublish">
    发布
  </span>
</template>
<script setup lang="ts">
import { ref, computed } from 'vue'
import { useEditStore } from '@/management/stores/edit'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'
import { publishSurvey, saveSurvey } from '@/management/api/survey'
import buildData from './buildData'
import { storeToRefs } from 'pinia'
import { CODE_MAP } from '@/management/api/base'

interface Props {
  updateLogicConf: any
  updateWhiteConf: any
  seize: any
}

const props = defineProps<Props>()

const isPublishing = ref<boolean>(false)
const editStore = useEditStore()
const { getSchemaFromRemote } = editStore
const { schema, sessionId } = storeToRefs(editStore)
const saveData = computed(() => {
  return buildData(schema.value, sessionId.value)
})

const router = useRouter()

const validate = () => {
  let checked = true
  const messages: string[] = []

  const { validated, message } = props.updateLogicConf()
  if (!validated) {
    checked = false
    messages.push(`「问卷编辑 > 逻辑设置」：${message}`)
  }
  const { validated: whiteValidated, message: whiteMsg } = props.updateWhiteConf()
  if (!whiteValidated) {
    checked = false
    messages.push(`「问卷设置 > 作答限制」：${whiteMsg}`)
  }

  return {
    checked,
    // 两处都错时原来只显示后一条，用户改完又报下一个；这里合并展示
    msg: messages.join('；')
  }
}

const onSave = async () => {
  if (!saveData.value.sessionId) {
    ElMessage.error('未获取到sessionId')
    return null
  }
  if (!saveData.value.surveyId) {
    ElMessage.error('未获取到问卷id')
    return null
  }

  try {
    const res: any = await saveSurvey(saveData.value)
    if (!res) {
      return null
    }
    if (res.code === 200) {
      ElMessage.success('保存成功')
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
      return null
    } else {
      ElMessage.error(res.errmsg)
      return null
    }
  } catch (error) {
    ElMessage.error('保存问卷失败')
    return null
  }
}
const handlePublish = async () => {
  if (isPublishing.value) {
    return
  }

  // 发布检测（放前面：校验不过就不该把按钮锁住）
  const { checked, msg } = validate()
  if (!checked) {
    ElMessage.error(msg)
    return
  }

  // 发布是改变问卷生命周期的动作，原来点一下就执行、还会直接跳走，加一道确认
  const title = (schema.value?.metaData as any)?.title || '当前问卷'
  try {
    await ElMessageBox.confirm(
      `发布后「${title}」即可对外投放，并开始回收答卷。确定发布吗？`,
      '发布问卷',
      {
        confirmButtonText: '确定发布',
        cancelButtonText: '再检查一下',
        type: 'warning'
      }
    )
  } catch {
    return
  }

  isPublishing.value = true

  try {
    const saveRes: any = await onSave()
    if (!saveRes || saveRes.code !== CODE_MAP.SUCCESS) {
      return
    }
    const publishRes: any = await publishSurvey({ surveyId: saveData.value.surveyId })
    if (publishRes.code === 200) {
      ElMessage.success('发布成功')
      getSchemaFromRemote()
      router.push({ name: 'channel', params: { id: saveData.value.surveyId } })
    } else {
      ElMessage.error(`发布失败 ${publishRes.errmsg}`)
    }
  } catch (err) {
    ElMessage.error(`发布失败`)
  } finally {
    isPublishing.value = false
  }
}
</script>
<style>
.publish-btn {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  color: #fff;
  text-align: center;
  box-sizing: border-box;
  outline: none;
  transition: .1s;
  font-weight: 500;
  vertical-align: middle;
  background-color: #3fd0bd;
  border: #3fd0bd;
  border-color: #3fd0bd;
  border-radius: var(--sk-r-xs);
  width: 100px;
  font-size: 14px;
  height: 36px;
  line-height: 36px;
  padding: 0;
  font-size: 14px;
  user-select: auto!important;
}
</style>
