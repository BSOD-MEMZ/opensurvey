<template>
  <div class="tableview-root">
    <div class="filter-wrap">
      <h2>回收站</h2>
      <div class="search">
        <TextSearch placeholder="请输入问卷标题" :value="searchVal" @search="onSearchText" />
      </div>
    </div>
    <div class="list-wrapper" v-if="total || loading">
      <el-table
        v-if="total"
        ref="multipleListTable"
        class="list-table"
        :data="dataList"
        empty-text="暂无数据"
        row-key="_id"
        header-row-class-name="tableview-header"
        row-class-name="tableview-row"
        cell-class-name="tableview-cell"
        style="width: 100%"
        v-loading="loading"
      >
        <el-table-column column-key="space" width="20" />

        <el-table-column
          v-for="field in fieldList"
          :key="field.key"
          :label="field.title"
          :column-key="field.key"
          :width="field.width"
          :min-width="field.width || field.minWidth"
        >
          <template #default="scope">
            <template v-if="field.comp">
              <component
                :is="currentComponent(field.comp)"
                type="table"
                :value="unref(scope.row)"
              />
            </template>
            <template v-else>
              <span class="cell-span">{{ formatField(field.key, scope.row[field.key]) }}</span>
            </template>
          </template>
        </el-table-column>

        <el-table-column label="操作" :width="230" class-name="table-options" fixed="right">
          <template #default="scope">
            <ToolBar
              :data="scope.row"
              type="list"
              :tools="getToolConfig(scope.row)"
              :tool-width="50"
              @click="handleClick"
            />
          </template>
        </el-table-column>
      </el-table>

      <!-- 首屏骨架：占住表格高度，避免「暂无数据」→表格 的跳动 -->
      <SkTableSkeleton v-else :rows="6" min-height="560px" />
    </div>

    <div class="list-pagination" v-if="total">
      <el-pagination
        background
        layout="prev, pager, next"
        :total="total"
        v-model:current-page="currentPage"
        @current-change="handleCurrentChange"
      >
      </el-pagination>
    </div>

    <div v-else-if="!loading">
      <EmptyIndex :data="!searchVal ? recycleBinEmptyConfig : noSearchDataConfig" />
    </div>

    <ModifyDialog
      :type="modifyType"
      :visible="showModify"
      :question-info="questionInfo"
      :group-all-list="groupAllList"
      :menu-type="menuType"
      @on-close-codify="onCloseModify"
    />
  </div>
</template>

<script setup>
import { ref, computed, unref } from 'vue'
import { useRouter } from 'vue-router'
import { get, map } from 'lodash-es'
import { storeToRefs } from 'pinia'
import moment from 'moment'

import { ElMessage, ElMessageBox } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'
import 'element-plus/theme-chalk/src/message-box.scss'

import EmptyIndex from '@/management/components/EmptyIndex.vue'
import SkTableSkeleton from '@/management/components/SkTableSkeleton.vue'
import { CODE_MAP } from '@/management/api/base'
import { QOP_MAP } from '@/management/utils/constant.ts'
import { deleteSurvey, pausingSurvey, recoverSurvey, completeDeleteSurvey } from '@/management/api/survey'
import { useWorkSpaceStore } from '@/management/stores/workSpace'
import { useSurveyListStore } from '@/management/stores/surveyList'
import ModifyDialog from './ModifyDialog.vue'
import TagModule from './TagModule.vue'
import StateModule from './StateModule.vue'
import ToolBar from './ToolBar.vue'
import TextSearch from './TextSearch.vue'
import TextSelect from './TextSelect.vue'
import TextButton from './TextButton.vue'

import {
  fieldConfig,
  recycleBinEmptyConfig,
  noSearchDataConfig,
  selectOptionsDict,
  buttonOptionsDict,
  curStatus,
  subStatus,
  recycleBinFieldConfig
} from '@/management/config/listConfig'
import { color } from 'echarts'

const surveyListStore = useSurveyListStore()
const workSpaceStore = useWorkSpaceStore()
const { groupAllList, menuType } = storeToRefs(workSpaceStore)
const router = useRouter()
const props = defineProps({
  loading: {
    type: Boolean,
    default: false
  },
  data: {
    type: Array,
    default: () => []
  },
  total: {
    type: Number,
    default: 0
  }
})
const emit = defineEmits(['refresh'])
const fields = ['type', 'title', 'remark', 'state', 'createdAt', 'updatedAt', 'deletedAt', 'owner']
const showModify = ref(false)
const modifyType = ref('')
const questionInfo = ref({})
const currentPage = ref(1)
const { searchVal, selectValueMap, buttonValueMap } = storeToRefs(surveyListStore)

const currentComponent = computed(() => {
  return (componentName) => {
    switch (componentName) {
      case 'TagModule':
        return TagModule
      case 'StateModule':
        return StateModule
      default:
        return null
    }
  }
})

const fieldList = computed(() => {
  return map(fields, (f) => {
    return get(recycleBinFieldConfig, f, null)
  }).filter(field => field !== null)
})
const data = computed(() => {
  return props.data
})
const total = computed(() => {
  return props.total
})
const dataList = computed(() => {
  return data.value.map((item) => {
    return {
      ...item,
      'curStatus.date': item.curStatus ? item.curStatus.date : '',
      'subStatus.date': item.subStatus ? item.subStatus.date : ''
    }
  })
})

const formatField = (key, value) => {
  if (key === 'deletedAt' && value) {
    return moment(value).format('YYYY-MM-DD HH:mm:ss')
  }
  return value
}

const order = computed(() => {
  const formatOrder = Object.entries(buttonValueMap.value)
    .filter(([, effectValue]) => effectValue)
    .reduce((prev, item) => {
      const [effectKey, effectValue] = item
      prev.push({ field: effectKey, value: effectValue })
      return prev
    }, [])
  return JSON.stringify(formatOrder)
})

const onRefresh = async () => {
  let params = {
    curPage: currentPage.value,
    order: order.value
  }
  emit('refresh', params)
}

const getToolConfig = (row) => {
  let funcList = []
  funcList.push({
    key: 'recover',
    label: '恢复'
  },
  {
    key: 'complete_delete',
    label: '彻底删除',
      width: 70,
      color: 'red'
  })
  const order = ['recover', 'complete_delete']
  const result = funcList.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))

  return result
}
const handleClick = (key, data) => {
  switch (key) {
    case 'recover':
      onRecover(data)
      return
    case 'complete_delete':
      onCompleteDelete(data)
      return
    case QOP_MAP.EDIT:
      onModify(data, QOP_MAP.EDIT)
      return
    case QOP_MAP.COPY:
      onModify(data, QOP_MAP.COPY)
      return
    case 'analysis':
      router.push({
        name: 'analysisPage',
        params: {
          id: data._id
        }
      })
      return
    case 'release':
      router.push({
        name: 'channel',
        params: {
          id: data._id
        }
      })
      return
    case 'delete':
      onDelete(data)
      return
    case 'pausing':
      onPausing(data)
      return
    default:
      return
  }
}
const onDelete = async (row) => {
  try {
    await ElMessageBox.confirm(
      `确定删除问卷「${row.title}」吗？删除后可在回收站找回。`,
      '删除问卷',
      {
        confirmButtonText: '删除',
        cancelButtonText: '取消',
        type: 'warning'
      }
    )
  } catch (error) {
    return
  }

  const res = await deleteSurvey(row._id)
  if (res.code === CODE_MAP.SUCCESS) {
    ElMessage.success('删除成功')
    onRefresh()
    workSpaceStore.getGroupList()
  } else {
    ElMessage.error(res.errmsg || '删除失败')
  }
}

const onRecover = async (row) => {
  // 恢复也加一次确认：原来「恢复」直接执行、「彻底删除」却要确认，一轻一重不对等
  try {
    await ElMessageBox.confirm(
      `确定把「${row.title}」恢复到问卷列表吗？`,
      '恢复问卷',
      {
        confirmButtonText: '恢复',
        cancelButtonText: '取消',
        type: 'info'
      }
    )
  } catch (error) {
    return
  }
  const res = await recoverSurvey(row._id)
  if (res.code === CODE_MAP.SUCCESS) {
    ElMessage.success('恢复成功')
    onRefresh()
    workSpaceStore.getGroupList()
    workSpaceStore.getRecycleBinCount()
  } else {
    ElMessage.error(res.errmsg || '恢复失败')
  }
}

const onCompleteDelete = async (row) => {
  try {
    await ElMessageBox.confirm(
      `将从回收站中永久删除「${row.title}」，删除后无法恢复，是否继续？`,
      '彻底删除',
      {
        confirmButtonText: '永久删除',
        cancelButtonText: '取消',
        type: 'warning'
      }
    )
  } catch (error) {
    return
  }

  const res = await completeDeleteSurvey(row._id)
  if (res.code === CODE_MAP.SUCCESS) {
    ElMessage.success('删除成功')
    onRefresh()
    workSpaceStore.getGroupList()
    workSpaceStore.getRecycleBinCount()
  } else {
    ElMessage.error(res.errmsg || '删除失败')
  }
}

const onPausing = async (row) => {
  try {
    await ElMessageBox.confirm('“暂停回收”后问卷将不能填写，是否继续？', '提示', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning'
    })
  } catch (error) {
    console.log('取消暂停')
    return
  }
  const res = await pausingSurvey(row._id)
  if (res.code === CODE_MAP.SUCCESS) {
    ElMessage.success('暂停成功')
    onRefresh()
  } else {
    ElMessage.error(res.errmsg || '暂停失败')
  }
}
const handleCurrentChange = (current) => {
  currentPage.value = current
  onRefresh()
}
const onModify = (data, type = QOP_MAP.EDIT) => {
  showModify.value = true
  modifyType.value = type
  questionInfo.value = data
}
const onCloseModify = (type) => {
  showModify.value = false
  questionInfo.value = {}
  if (type === 'update') {
    onRefresh()
    workSpaceStore.getGroupList()
  }
}
// 原来每次点行都弹「该问卷已被删除，无法继续访问」，但按钮写了「返回问卷列表」又不跳转，
// 纯打断操作。回收站里能做的就是「恢复」或「彻底删除」，行点击已去掉。
const onSearchText = (e) => {
  searchVal.value = e
  currentPage.value = 1
  onRefresh()
}
const onSelectChange = (selectKey, selectValue) => {
  surveyListStore.changeSelectValueMap(selectKey, selectValue)
  currentPage.value = 1
  onRefresh()
}
const onButtonChange = (effectKey, effectValue) => {
  surveyListStore.resetButtonValueMap()
  surveyListStore.changeButtonValueMap(effectKey, effectValue)
  onRefresh()
}

const resetCurrentPage = () => {
  currentPage.value = 1
  onRefresh()
}

defineExpose({
  resetCurrentPage
})
</script>

<style lang="scss" scoped>
.tableview-root {
  .filter-wrap {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 20px;

    .select {
      display: flex;
    }

    .search {
      display: flex;
    }
  }

  .list-wrapper {
    padding: 10px 20px;
    background: #fff;

    .list-table {
      min-height: 620px;
    }
  }

  .list-pagination {
    margin-top: 20px;

    :deep(.el-pagination) {
      display: flex;
      justify-content: flex-end;
    }
  }

  :deep(.el-table__header) {
    .tableview-header .el-table__cell {
      .cell {
        height: 24px;
        color: #4a4c5b;
        font-size: 14px;
      }
    }
  }

  :deep(.tableview-row) {
    .tableview-cell {
      padding: 5px 0;

      &.link {
        cursor: pointer;
      }

      .cell .cell-span {
        font-size: 14px;
      }
    }
  }
}

.el-select-dropdown__wrap {
  background: #eee;
}

.el-select-dropdown__item.hover {
  background: #fff;
}
</style>
