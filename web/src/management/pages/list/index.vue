<template>
  <div class="question-list-root">
    <TopNav></TopNav>
    <div class="content-wrap">
      <SliderBar :menus="spaceMenus" :activeValue="activeValue" @select="handleMenuSelect" />
      <div class="list-content">
        <div class="top" v-if="menuType !== MenuType.RecycleBin">
          <h2>
            {{ tableTitle }}
          </h2>
          <div class="operation">
            <!-- 显式的 AI 入口：不再藏在「创建方式」弹窗里，首页直接可见 -->
            <el-button
              v-if="menuType !== MenuType.RecycleBin"
              class="btn ai-create-btn"
              type="primary"
              @click="showAiCreate = true"
            >
              <i-lucide-sparkles class="ai-create-btn__icon" />
              <span>AI 创建问卷</span>
            </el-button>
            <el-button
              class="btn create-btn"
              type="default"
              @click="onGroupCreate"
              v-if="menuType === MenuType.PersonalGroup && !groupId"
            >
              <LucideIcon name="plus" />
              <span>创建分组</span>
            </el-button>
            <el-button
              class="btn create-btn"
              type="default"
              @click="onCreate"
              v-if="groupId"
            >
              <LucideIcon name="plus" />
              <span>创建问卷</span>
            </el-button>
          </div>
        </div>
        <BaseList
          :loading="loading"
          :data="surveyList"
          :total="surveyTotal"
          @refresh="fetchSurveyList"
          ref="listRef"
          v-if="menuType === MenuType.PersonalGroup && groupId"
        ></BaseList>
        <RecycleBinList
          :loading="loading"
          :data="surveyList"
          :total="surveyTotal"
          @refresh="fetchSurveyList"
          ref="listRef"
          v-if="menuType === MenuType.RecycleBin"
        ></RecycleBinList>
        <GroupList
          ref="groupListRef"
          @refresh="fetchGroupList"
          :loading="groupLoading"
          :data="groupList"
          :total="groupListTotal"
          v-if="menuType === MenuType.PersonalGroup && !groupId"
        ></GroupList>
  
      </div>
    </div>
    <GroupModify
      v-if="showGroupModify"
      type="add"
      :visible="showGroupModify"
      @on-close-codify="onCloseGroupModify"
    />

    <el-dialog
      title="请选择创建方式"
      v-model="showCreateMethod"
      :before-close="handleCloseCreateDialog"
      :width="515"
    >
      <div class="create-method-list">
        <div class="create-method-item" @click="toCreate">
          <div class="icon">
            <LucideIcon name="file-plus" />
          </div>
          <span>空白创建</span>
        </div>
        <div class="create-method-item" @click="openTextImport">
          <div class="icon">
            <LucideIcon name="file-text" />
          </div>
          <span>文本导入</span>
        </div>
        <div class="create-method-item" @click="openExcelImport">
          <div class="icon">
            <LucideIcon name="file-spreadsheet" />
          </div>
          <span>Excel导入</span>
        </div>
        <div class="create-method-item" @click="openAiCreate">
          <div class="icon">
            <LucideIcon name="sparkles" />
          </div>
          <span>AI 创建</span>
        </div>
      </div>
    </el-dialog>

    <!-- AI 创建问卷：首页右上角有个显式按钮，这里也留一个入口 -->
    <AiCreateDialog v-if="showAiCreate" v-model="showAiCreate" />
    <div class="fiexed-text-import-wrapper" v-if="showTextImport">
      <div class="text-import-header">
        <SekaiBackButton size="sm" plain title="返回列表" @click="showTextImport = false" />
        <div class="title">文本导入</div>
        <el-button type="primary" class="publish-btn" @click="onShowCreateForm">
          创建
        </el-button>
      </div>
      <TextImport @change="onTextImportChange"></TextImport>
    </div>
    <el-dialog
      v-model="showCreateForm"
      title="确定创建"
      width="500"
    >
      <CreateForm @cancel="showCreateForm = false" @confirm="onConfirmCreate"></CreateForm>
    </el-dialog>
    <ExcelImport
      v-if="showExcelImport"
      :visible="showExcelImport"
      @on-close-excel-import="onCloseExcelImport"
      @on-excel-upload-success="onExcelUploadSuccess"
      @on-show-create-form-excel-import="onShowCreateFormExcelImport"
    />
  </div>
</template>

<script setup lang="ts">
import LucideIcon from '@/common/components/LucideIcon.vue'
import { ref, computed, onMounted, defineAsyncComponent } from 'vue'
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import BaseList from './components/BaseList.vue'
import RecycleBinList from './components/RecycleBinList.vue'
import GroupList from './components/GroupList.vue'
import SliderBar from './components/SliderBar.vue'

import TopNav from '@/management/components/TopNav.vue'
import SekaiBackButton from '@/management/components/SekaiBackButton.vue'
import { MenuType } from '@/management/utils/workSpace'

// 下面四个都藏在弹窗 / 遮罩后面（v-if 或 el-dialog），用户不点就不会渲染。
// 但**静态 import 依旧会把它们的整棵依赖树拖进列表页首屏** ——
// 实测文本导入那条链会连带拉进全部题型模块、物料面板和 wangeditor（dev 下 1MB+）。
// 改成异步组件后列表页首屏不再加载它们，点开时按需拉取。
const GroupModify = defineAsyncComponent(() => import('./components/GroupModify.vue'))
const TextImport = defineAsyncComponent(() => import('./components/TextImport.vue'))
const ExcelImport = defineAsyncComponent(() => import('./components/ExcelImport.vue'))
const CreateForm = defineAsyncComponent(() => import('@/management/components/CreateForm.vue'))
// AI 创建问卷同理：弹窗不点不渲染，没必要把题型模块、questionLoader
// 这一整条链拖进列表页首屏
const AiCreateDialog = defineAsyncComponent(() => import('./components/AiCreateDialog.vue'))

import { useWorkSpaceStore } from '@/management/stores/workSpace'
import { useSurveyListStore } from '@/management/stores/surveyList'
import { createSurvey } from '@/management/api/survey'

const workSpaceStore = useWorkSpaceStore()
const surveyListStore = useSurveyListStore()

const { surveyList, surveyTotal } = storeToRefs(surveyListStore)
const { spaceMenus, groupId, menuType, groupList, groupListTotal } =
  storeToRefs(workSpaceStore)
const router = useRouter()

const tableTitle = computed(() => {
  if (menuType.value === MenuType.RecycleBin) {
    return ''
  }
  if (!groupId.value) {
    return '我的空间'
  }
  const currentGroup = groupList.value.find((item: any) => item._id === groupId.value)
  return currentGroup?.name || '问卷列表'
})

interface BaseListInstance {
  resetCurrentPage: () => void
}

const activeValue = ref('')
const listRef = ref<BaseListInstance | null>(null)

// 首屏就是「加载中」：列表数据要等接口 + 分组列表先拉完，
// 初始为 false 会先闪一下「暂无数据」再换成表格/骨架，观感很跳
const loading = ref(true)

const groupLoading = ref(true)

const showCreateMethod = ref(false)
const showTextImport = ref(false)
const showExcelImport = ref(false)
const showCreateForm = ref(false)
const showAiCreate = ref(false)
const questionList = ref<Array<any>>([])
const createMethod = ref('')
const isRecycleBin = computed(() => menuType.value === MenuType.RecycleBin)

const fetchGroupList = async (params?: any) => {
  groupLoading.value = true
  await workSpaceStore.getGroupList(params)
  groupLoading.value = false
}

const getRecycleBinCount = async (params?: any) => {
  await workSpaceStore.getRecycleBinCount(params)
}

const handleMenuSelect = async (id: string) => {
  if (activeValue.value === id) {
    return void 0
  }
  activeValue.value = id
  switch (id) {
    case MenuType.PersonalGroup:
      workSpaceStore.changeMenuType(MenuType.PersonalGroup)
      // 点「我的空间」回分组列表视图（groupId 置空）。
      // 之前这里只切了 menuType，挂载时 groupId 已被设成 'all'，
      // 于是「分组列表」这个视图永远进不去、「创建分组」按钮的条件也永远为假。
      workSpaceStore.changeGroup('')
      await fetchGroupList()
      break
    case MenuType.RecycleBin:
      workSpaceStore.changeMenuType(MenuType.RecycleBin)
      await fetchSurveyList()
      break
    default: {
      const parentMenu = spaceMenus.value.find((parent: any) =>
        parent.children.find((children: any) => children.id.toString() === id)
      )
      if (parentMenu != undefined) {
        workSpaceStore.changeMenuType(parentMenu.id)
        if (parentMenu.id === MenuType.PersonalGroup) {
          workSpaceStore.changeGroup(id)
        }
      }
      listRef?.value?.resetCurrentPage()
      await fetchSurveyList()
      break
    }
  }
}

const fetchSurveyList = async (params?: any) => {
  if (!params) {
    params = {
      pageSize: 10,
      curPage: 1
    }
  }
  params.isRecycleBin = isRecycleBin.value
  loading.value = true
  await surveyListStore.getSurveyList(params)
  loading.value = false
}

onMounted(async () => {
  await fetchGroupList()
  // 异步获取回收站数量
  getRecycleBinCount()
  activeValue.value = 'all'
  workSpaceStore.changeGroup('all')
  await fetchSurveyList()
})

const showGroupModify = ref<boolean>(false)

const onCloseGroupModify = () => {
  showGroupModify.value = false
  fetchGroupList()
}

const onGroupCreate = () => {
  showGroupModify.value = true
}

const onCreate = () => {
  showCreateMethod.value = true
}

const handleCloseCreateDialog = () => {
  showCreateMethod.value = false
}

const toCreate = () => {
  router.push('/create')
}

const openTextImport = () => {
  showCreateMethod.value = false;
  showTextImport.value = true;
  createMethod.value = 'textImport'
}

const openAiCreate = () => {
  showCreateMethod.value = false
  showAiCreate.value = true
}

const onShowCreateForm = () => {
  if (questionList.value.length <= 0) {
    ElMessage({
      type: 'error',
      message: '请导入题目'
    })
    return
  }
  showCreateForm.value = true
}

const onConfirmCreate = async (formValue: { title: string; remark?: string; surveyType: string; groupId?: string }, callback: (success: boolean) => void) => {
  try {
    switch(createMethod.value) {
      case 'ExcelImport':
      case 'textImport':{
        const payload: any = {
          ...formValue,
          createMethod: createMethod.value,
          questionList: questionList.value,
        }
        const res: any = await createSurvey(payload)
        if (res?.code === 200 && res?.data?.id) {
          callback(true)
          const id = res.data.id
          router.push({
            name: 'QuestionEditIndex',
            params: {
              id
            }
          })
          showCreateForm.value = false
        } else {
          ElMessage.error(res?.errmsg || '创建失败')
          callback(false)
        }
        break;
      }
      default:
        callback(false)
        break;
    }
  } catch (error) {
    console.error('创建问卷失败:', error)
    ElMessage.error('创建失败，请稍后重试')
    callback(false)
  }
}

const onTextImportChange = (newQuestionList: Array<any>) => {
  questionList.value = newQuestionList
}


const openExcelImport = () => {
  showCreateMethod.value = false;
  showExcelImport.value = true;
  createMethod.value = 'ExcelImport'
}

const onCloseExcelImport = () => {
  showExcelImport.value = false
}

const onExcelUploadSuccess = (newQuestionList: Array<any>) => {
  questionList.value = newQuestionList
}

const onShowCreateFormExcelImport = () => {
  showCreateForm.value = true
}

</script>

<style lang="scss" scoped>
.question-list-root {
  height: 100%;
  background-color: #f6f7f9;
  .content-wrap {
    position: relative;
    height: calc(100% - 56px);
  }
  .list-content {
    position: relative;
    height: 100%;
    width: 100%;
    padding: 32px 32px 32px 232px;
    -webkit-box-sizing: border-box;
    box-sizing: border-box;
    overflow: scroll;

    .top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 24px;
      .operation {
        flex: 0 1 auto;
        display: flex;
      }

      h2 {
        font-size: 18px;
      }

      .create-btn {
        background: #4a4c5b;
        color: #fff;
      }

      .ai-create-btn {
        margin-right: 10px;
        /* 文案比「创建问卷」长，别继承 .btn 的固定 132px */
        width: auto;
        padding: 0 16px;
        background: linear-gradient(135deg, #5fd8c6, #77eedd);
        border: none;
        color: #17324a;
        font-weight: 700;
        box-shadow: 0 4px 14px rgba(119, 238, 221, 0.45);

        &:hover,
        &:focus {
          background: linear-gradient(135deg, #77eedd, #8ff5e6);
          color: #17324a;
        }

        &__icon {
          width: 14px;
          height: 14px;
          margin-right: 5px;
        }
      }

      .btn {
        width: 132px;
        height: 32px;
        display: flex;
        justify-content: center;
        align-items: center;

        .icon-shujuliebiao,
        .icon-chuangjian {
          padding-right: 5px;
          font-size: 14px;
        }

        span {
          font-size: 14px;
        }
      }
    }
  }
}
.create-method-list {
  display: grid;
  // 原来写死 2x2 是给 4 个入口（含 AI）准备的，去掉 AI 后剩 3 个，
  // 改成自适应列数，避免右下角空一块、也避免以后再增减入口时又要改栅格
  grid-template-columns: repeat(auto-fit, minmax(116px, 1fr));
  grid-auto-rows: 60px;
  grid-gap: 16px;
  width: 100%;
  padding: 10px 16px 26px 16px;
  .create-method-item {
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: flex-start;
    padding-left: 14px;
    background-color: #f4f6fb;
    border: 1px solid #e6e9f2;
    border-radius: var(--sk-r);
    cursor: pointer;
    transition: border-color 0.16s ease, background-color 0.16s ease;
    &:hover {
      background-color: #f1fdfc;
      border-color: #a9ebdf;
    }
    .icon {
      width: 30px;
      height: 30px;
      line-height: 30px;
      text-align: center;
      background-color: #fff;
      margin-right: 10px;
      border-radius: var(--sk-r-sm);
      box-shadow: 1px 1px 5px 0 rgba(119, 238, 221, 0.85);
      .lucide-icon {
        color: $primary-color;
      }
    }
    span {
      font-weight: 600;
      white-space: nowrap;
    }
  }
}
.fiexed-text-import-wrapper {
  position: fixed;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  background-color: #fff;
  z-index: 999;
  display: flex;
  flex-direction: column;
  .text-import-header {
    width: 100%;
    padding: 0 30px;
    height: 55px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    box-shadow: 0 4px 8px 0 rgba(74, 76, 91, 0.08);
    .title {
      font-size: 16px;
    }
  }
}
</style>
