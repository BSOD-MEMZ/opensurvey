<template>
  <div class="right-side">
    <p class="type-title">{{ title }}</p>

    <!-- 预设模板：省掉从空白开始敲的十分钟。选中后题目会一起带进新问卷 -->
    <TemplatePicker :selected-id="selectedTemplateId" @select="onSelectTemplate" />

    <el-form
      class="new-form"
      label-position="top"
      ref="ruleForm"
      :model="form"
      :rules="rules"
      @submit.prevent
    >
      <el-form-item prop="title" label="问卷名称">
        <el-input v-model="form.title" placeholder="请输入问卷名称" clearable />
        <p class="form-item-tip">该标题可在打开问卷的浏览器顶部展示</p>
      </el-form-item>
      <el-form-item prop="remark" label="问卷备注">
        <el-input v-model="form.remark" placeholder="请输入备注" clearable />
        <p class="form-item-tip">备注仅自己可见</p>
      </el-form-item>
      <el-form-item prop="groupId" label="分组" v-if="menuType === MenuType.PersonalGroup">
        <el-select v-model="form.groupId" placeholder="未分组" clearable>
          <el-option
            v-for="item in groupAllList"
            :key="item?._id"
            :label="item?.name"
            :value="item?._id"
          />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button class="create-btn" type="primary" @click="submit" :loading="!canSubmit">
          开始创建
        </el-button>
      </el-form-item>
    </el-form>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, toRefs } from 'vue'
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'
import { createSurvey } from '@/management/api/survey'
import { SURVEY_TYPE_LIST } from '../types'
import { MenuType, GroupState } from '@/management/utils/workSpace'
import { useWorkSpaceStore } from '@/management/stores/workSpace'
import { buildQuestionsFromSpecs } from '@/management/utils/questionBuilder'
import TemplatePicker from './TemplatePicker.vue'
import type { SurveyTemplate } from '../templates'

interface Props {
  selectType?: string
}

const props = withDefaults(defineProps<Props>(), {
  selectType: 'normal'
})

const workSpaceStore = useWorkSpaceStore()
workSpaceStore.getGroupList()
const { groupAllList, menuType, groupId } = storeToRefs(workSpaceStore)

const ruleForm = ref<any>(null)

const state = reactive({
  rules: {
    title: [{ required: true, message: '请输入问卷标题', trigger: 'blur' }]
  },
  canSubmit: true,
  form: {
    // 默认留空，走 placeholder，别再默认成「问卷调研」
    title: '',
    remark: '',
    groupId:
      groupId.value === GroupState.All || groupId.value === GroupState.Not ? '' : groupId.value
  }
})
const { rules, canSubmit, form } = toRefs(state)

const title = computed(() => {
  return SURVEY_TYPE_LIST.find((item) => item.type === props.selectType)?.title
})

/* ---------------- 预设模板 ---------------- */

const selectedTemplateId = ref('')
const selectedTemplate = ref<SurveyTemplate | null>(null)
// 标题/备注是不是模板自动带进来的：只有自动填的才允许被下一个模板覆盖，
// 免得用户自己敲了半天的名字，换模板时被冲掉
const titleFromTemplate = ref(false)
const remarkFromTemplate = ref(false)

const onSelectTemplate = (template: SurveyTemplate) => {
  // 再点一次同一个 = 取消选择
  if (selectedTemplateId.value === template.id) {
    selectedTemplateId.value = ''
    selectedTemplate.value = null
    if (titleFromTemplate.value) {
      state.form.title = ''
      titleFromTemplate.value = false
    }
    if (remarkFromTemplate.value) {
      state.form.remark = ''
      remarkFromTemplate.value = false
    }
    return
  }

  selectedTemplateId.value = template.id
  selectedTemplate.value = template.questions.length ? template : null

  if (template.surveyTitle && (!state.form.title || titleFromTemplate.value)) {
    state.form.title = template.surveyTitle
    titleFromTemplate.value = true
  }
  if (template.remark && (!state.form.remark || remarkFromTemplate.value)) {
    state.form.remark = template.remark
    remarkFromTemplate.value = true
  }
}

const checkForm = (fn: Function) => {
  ruleForm.value?.validate?.((valid: boolean) => {
    valid && typeof fn === 'function' && fn()
  })
}

const router = useRouter()
const submit = () => {
  if (!state.canSubmit) {
    return
  }
  checkForm(async () => {
    const { selectType } = props
    if (!state.canSubmit) {
      return
    }
    state.canSubmit = false
    try {
      // 模板题目要先按题型默认值补全（field / hash / 展示项…），
      // 不能把模板里那份精简描述直接丢给服务端
      const questionList = selectedTemplate.value
        ? await buildQuestionsFromSpecs(selectedTemplate.value.questions)
        : []

      const payload: any = {
        surveyType: selectType,
        ...state.form,
        groupId:
          state.form.groupId === GroupState.All || state.form.groupId === GroupState.Not
            ? ''
            : state.form.groupId,
        ...(questionList.length ? { questionList } : {})
      }
      const res: any = await createSurvey(payload)
      if (res?.code === 200 && res?.data?.id) {
        const id = res.data.id
        router.push({
          name: 'QuestionEditIndex',
          params: {
            id
          }
        })
      } else {
        ElMessage.error(res?.errmsg || '创建失败')
      }
    } catch (error: any) {
      ElMessage.error(error?.message || '创建失败，请稍后重试')
    } finally {
      state.canSubmit = true
    }
  })
}
</script>

<style lang="scss" scoped>
.right-side {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 48px 24px;

  .type-title {
    width: 100%;
    max-width: 520px;
    margin: 0 0 24px;
    font-size: 24px;
    font-weight: 700;
    color: var(--sk-ink);
    letter-spacing: 0;
  }
}

.new-form {
  width: 100%;
  max-width: 520px;

  :deep(.el-form-item) {
    margin-bottom: 22px;
  }

  :deep(.el-form-item__label) {
    padding-bottom: 6px;
    font-size: 13px;
    line-height: 1.4;
  }

  .create-btn {
    height: 40px;
    padding: 0 28px;
    font-size: 15px;
  }
}

.form-item-tip {
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--sk-ink-3);
}
</style>
