<template>
  <div class="question-catalog-wrapper">
    <!-- 批量操作栏：教学场景里一个班 40 人的问卷常常要「全部设为必答」或「删掉一整段」 -->
    <div class="batch-toolbar">
      <div class="batch-toolbar__row">
        <el-checkbox
          :model-value="allSelected"
          :indeterminate="someSelected"
          @change="toggleAll"
        >
          全选
        </el-checkbox>
        <span class="batch-toolbar__count">
          {{ selectedFields.length ? `已选 ${selectedFields.length} 题` : '勾选题目后可批量操作' }}
        </span>
      </div>
      <div class="batch-toolbar__row batch-toolbar__row--actions">
        <el-button size="small" :disabled="!selectedFields.length" @click="setRequired(true)">
          设为必答
        </el-button>
        <el-button size="small" :disabled="!selectedFields.length" @click="setRequired(false)">
          取消必答
        </el-button>
        <el-button size="small" :disabled="!selectedFields.length" @click="copySelected">
          批量复制
        </el-button>
        <el-button
          size="small"
          type="danger"
          plain
          :disabled="!selectedFields.length"
          @click="deleteSelected"
        >
          批量删除
        </el-button>
        <el-button size="small" link :disabled="!selectedFields.length" @click="clearSelection">
          取消选择
        </el-button>
      </div>
    </div>

    <el-collapse>
      <el-collapse-item v-for="(v, i) in renderData" :key="v" :title="`第${i + 1}页`" :name="i + 1">
        <draggable
          v-model="renderData[i]"
          itemKey="field"
          :group="QUESTION_CATALOG"
          handle=".draggHandle"
          host-class="catalog-item-ghost"
        >
          <template #item="{ element }">
            <CatalogItem
              :title="element.title"
              :indexNumber="element.indexNumber"
              :showIndex="element.showIndex"
              :checked="selectedFields.includes(element.field)"
              @select="setPageOneEdit(element.qIndex, i + 1)"
              @toggle="toggleSelect(element.field)"
            />
          </template>
        </draggable>
      </el-collapse-item>
    </el-collapse>
  </div>
</template>
<script setup lang="ts">
import { watch, ref, computed } from 'vue'
import { storeToRefs } from 'pinia'
import { ElMessage, ElMessageBox } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'
import 'element-plus/theme-chalk/src/message-box.scss'
import { useEditStore } from '@/management/stores/edit'
import draggable from 'vuedraggable'

import CatalogItem from './CatalogItem.vue'
import { QUESTION_CATALOG } from '@/management/config/dnd'

const editStore = useEditStore()
const { questionDataList, pageConf } = storeToRefs(editStore)
const {
  setCurrentEditOne,
  getPageQuestionData,
  updatePageEditOne,
  setPage,
  compareQuestionSeq,
  changeSchema,
  copyQuestion,
  deleteQuestion
} = editStore

const renderData: any = ref([])

/* ---------- 批量选择 ---------- */
const selectedFields = ref<string[]>([])

/** 当前所有能选的题（说明题/隐藏题也可以批量删，所以不排除） */
const allFields = computed(() =>
  (questionDataList.value as any[]).map((item: any) => item.field)
)

const allSelected = computed(
  () => allFields.value.length > 0 && selectedFields.value.length === allFields.value.length
)
const someSelected = computed(
  () => selectedFields.value.length > 0 && selectedFields.value.length < allFields.value.length
)

const toggleAll = (checked: any) => {
  selectedFields.value = checked ? [...allFields.value] : []
}

const toggleSelect = (field: string) => {
  const index = selectedFields.value.indexOf(field)
  if (index >= 0) {
    selectedFields.value.splice(index, 1)
  } else {
    selectedFields.value.push(field)
  }
}

const clearSelection = () => {
  selectedFields.value = []
}

/** 批量改某个布尔属性（目前用于「必答」） */
const setRequired = (required: boolean) => {
  let changed = 0
  const list = questionDataList.value as any[]
  for (const item of list) {
    if (!selectedFields.value.includes(item.field)) {
      continue
    }
    // 说明题 / 分页符没有必答概念，跳过
    if (/section|hidden/i.test(item.type || '')) {
      continue
    }
    item.isRequired = required
    changed++
  }
  // 用 changeSchema 走一次，把自动保存的防抖计时器点着
  changeSchema({ key: 'questionDataList', value: list })
  ElMessage.success(`已把 ${changed} 道题设为${required ? '必答' : '非必答'}`)
}

/**
 * 批量复制。
 *
 * 走 store 的 copyQuestion 而不是自己拼数组 —— 它会重新生成 field、
 * 并把 pageConf / 题目计数一起维护好。自己 splice 的话分页会错位，
 * 复制出来的题在编辑器里根本不显示。
 *
 * 按下标倒序处理，避免前面的插入把后面的下标顶掉。
 */
const copySelected = () => {
  const list = questionDataList.value as any[]
  const indexes = list
    .map((item, index) => ({ field: item.field, index }))
    .filter((item) => selectedFields.value.includes(item.field))
    .map((item) => item.index)
    .sort((a, b) => b - a)
  if (!indexes.length) {
    return
  }
  const count = indexes.length
  indexes.forEach((index) => copyQuestion({ index }))
  // 复制出来的题 field 是新生成的，无从预知，直接清空选择
  selectedFields.value = []
  ElMessage.success(`已复制 ${count} 道题（插入在各自原题之前）`)
}

/** 批量删除，同样按下标倒序，避免下标失效 */
const deleteSelected = async () => {
  const list = questionDataList.value as any[]
  const indexes = list
    .map((item, index) => ({ field: item.field, index }))
    .filter((item) => selectedFields.value.includes(item.field))
    .map((item) => item.index)
    .sort((a, b) => b - a)
  const count = indexes.length
  if (!count) {
    return
  }
  try {
    await ElMessageBox.confirm(
      `确定删除选中的 ${count} 道题？删除后题号会重新排列。`,
      '批量删除题目',
      { type: 'warning', confirmButtonText: '确定删除', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  indexes.forEach((index) => deleteQuestion({ index }))
  selectedFields.value = []
  setCurrentEditOne(null)
  ElMessage.success(`已删除 ${count} 道题`)
}

const setPageOneEdit = (qIndex: number, pageIndex: number) => {
  updatePageEditOne(pageIndex)
  setCurrentEditOne(qIndex)
}

watch(
  () => [pageConf.value, questionDataList.value],
  () => {
    renderData.value = []
    for (let index = 0; index < pageConf.value.length; index++) {
      renderData.value.push(getPageQuestionData(index + 1))
    }
    // 题目被删掉后，选择集里可能残留已不存在的 field
    const existing = new Set(allFields.value)
    selectedFields.value = selectedFields.value.filter((field) => existing.has(field))
  },
  {
    deep: true,
    immediate: true
  }
)

watch(
  () => renderData.value,
  (newVal) => {
    if (newVal.length == 0) return
    let pageData: Array<number> = []
    let questionList: Array<any> = []
    newVal.map((v: any) => {
      pageData.push(v.length)
      questionList.push(...v)
    })
    setPage(pageData)
    compareQuestionSeq(questionList)
  },
  {
    deep: true
  }
)
</script>
<style lang="scss" scoped>
.question-catalog-wrapper {
  padding-bottom: 400px; // 考试题有个上拉框会盖住，改成和题型一致的

  .batch-toolbar {
    padding: 8px 4px 10px;
    margin-bottom: 6px;
    border-bottom: 1px dashed #ebebeb;

    &__row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;

      &--actions {
        margin-top: 8px;
      }
    }

    &__count {
      font-size: 12px;
      color: #92949d;
    }
  }

  .catelog-first-page {
    font-size: 12px;
    color: #999999;
    padding-bottom: 8px;
  }

  .catalog-item-ghost {
    &.question-catalog-item {
      .catalog-item {
        color: $normal-color-light;

        .draggHandle {
          color: $normal-color-light;
        }
      }
    }
  }

  :deep(.el-collapse-item__header) {
    font-size: 14px;
    color: #6e707c;
    font-weight: 500;
  }

  .catalog-item-dragging {
    opacity: 1;
    background: #ffffff;
  }
}
</style>
