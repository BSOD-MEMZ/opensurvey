<template>
  <div class="response-manage-page">
    <!-- 概览 -->
    <div class="stat-cards">
      <div class="stat-card">
        <div class="stat-card__label">回收总量</div>
        <div class="stat-card__value">{{ overview.total }}<span class="unit">份</span></div>
      </div>
      <div class="stat-card">
        <div class="stat-card__label">今日新增</div>
        <div class="stat-card__value">{{ overview.todayTotal }}<span class="unit">份</span></div>
      </div>
      <div class="stat-card">
        <div class="stat-card__label">平均用时</div>
        <div class="stat-card__value">{{ overview.avgDuration }}<span class="unit">秒</span></div>
      </div>
      <div v-if="overview.avgScore !== null && overview.avgScore !== undefined" class="stat-card">
        <div class="stat-card__label">平均分</div>
        <div class="stat-card__value">
          {{ overview.avgScore }}<span class="unit">分</span>
          <em class="sub">最高 {{ overview.maxScore }}</em>
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-card__label">最近提交</div>
        <div class="stat-card__value stat-card__value--time">{{ formatTime(overview.lastSubmitAt) }}</div>
      </div>
    </div>

    <!-- 工具栏 -->
    <div class="toolbar">
      <div class="toolbar__row">
        <span class="toolbar__label">筛选</span>
        <el-select
          v-model="filterForm.field"
          class="filter-field"
          placeholder="选择题目"
          @change="onFilterFieldChange"
        >
          <el-option
            v-for="q in filterableQuestions"
            :key="q.field"
            :label="q.title"
            :value="q.field"
          />
        </el-select>
        <el-select
          v-model="filterForm.values"
          class="filter-values"
          multiple
          collapse-tags
          collapse-tags-tooltip
          placeholder="选择选项"
          :disabled="!filterForm.field"
        >
          <el-option
            v-for="opt in filterOptions"
            :key="opt.hash"
            :label="opt.text"
            :value="opt.hash"
          />
        </el-select>
        <el-button type="primary" plain :disabled="!canAddFilter" @click="addFilter">
          添加条件
        </el-button>
        <div class="toolbar__spacer"></div>
        <el-input
          v-model="keyword"
          class="keyword-input"
          placeholder="搜索答案内容"
          clearable
          @keyup.enter="reload(1)"
        />
        <el-checkbox v-model="onlySuspicious" @change="reload(1)">只看可疑答卷</el-checkbox>
        <el-select v-model="validFilter" class="valid-filter" @change="reload(1)">
          <el-option label="全部答卷" value="all" />
          <el-option label="仅有效" value="valid" />
          <el-option label="仅无效" value="invalid" />
        </el-select>
        <el-button @click="reload(1)">刷新</el-button>
      </div>

      <div class="toolbar__row toolbar__row--actions">
        <span class="toolbar__label">数据清洗</span>
        <el-button size="small" @click="handleMarkSuspicious">
          一键标记可疑答卷为无效
        </el-button>
        <el-button v-if="hasScore" size="small" @click="openLeaderboard">考试排行榜</el-button>
        <span class="toolbar__hint">
          标记不删除数据，统计与导出默认排除，可随时恢复
        </span>
      </div>

      <div v-if="filters.length" class="toolbar__row toolbar__row--tags">
        <span class="toolbar__label">条件</span>
        <el-tag
          v-for="(f, idx) in filters"
          :key="idx"
          class="filter-tag"
          closable
          @close="removeFilter(idx)"
        >
          {{ filterText(f) }}
        </el-tag>
        <el-button link type="danger" @click="clearFilters">清空全部</el-button>
      </div>
    </div>

    <!-- 批量操作条 -->
    <div v-if="selectedIds.length" class="batch-bar">
      <span>已选 <b>{{ selectedIds.length }}</b> 份答卷</span>
      <el-button type="warning" size="small" @click="handleBatchMark(true)">
        标记无效
      </el-button>
      <el-button size="small" @click="handleBatchMark(false)">恢复有效</el-button>
      <el-button type="danger" size="small" @click="handleBatchDelete">批量删除</el-button>
      <el-button size="small" @click="clearSelection">取消选择</el-button>
    </div>

    <!-- 列表 -->
    <div v-if="loading" class="loading-box" v-loading="loading" element-loading-text="加载中"></div>
    <template v-else-if="rows.length">
      <el-table
        ref="tableRef"
        :data="rows"
        class="response-table"
        row-key="id"
        @selection-change="onSelectionChange"
      >
        <el-table-column type="selection" width="46" />
        <el-table-column label="#" width="60">
          <template #default="{ $index }">
            {{ (currentPage - 1) * pageSize + $index + 1 }}
          </template>
        </el-table-column>
        <el-table-column label="提交时间" width="170">
          <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="用时" width="90">
          <template #default="{ row }">
            <span :class="{ 'warn-text': row.diffTime < 30 }">{{ row.diffTime }}s</span>
          </template>
        </el-table-column>
        <el-table-column label="作答" width="80">
          <template #default="{ row }">{{ row.answerCount }} 题</template>
        </el-table-column>
        <el-table-column v-if="hasScore" label="得分" width="82">
          <template #default="{ row }">
            <span :class="['score-cell', { 'is-low': row.score !== null && row.score < lowLine }]">
              {{ row.score === null ? '—' : row.score }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="答案摘要" min-width="300">
          <template #default="{ row }">
            <div v-if="row.preview.length" class="preview">
              <div v-for="p in row.preview" :key="p.field" class="preview__item">
                <span class="preview__q">{{ p.title }}</span>
                <span class="preview__a">{{ p.text || '（空）' }}</span>
              </div>
            </div>
            <span v-else class="muted">（未作答）</span>
          </template>
        </el-table-column>
        <el-table-column label="质量" width="190">
          <template #default="{ row }">
            <el-tag
              v-for="f in row.flags"
              :key="f.code"
              class="flag-tag"
              type="warning"
              effect="light"
              size="small"
            >
              {{ f.label }}
            </el-tag>
            <span v-if="!row.flags.length" class="muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="有效性" width="110">
          <template #default="{ row }">
            <el-tag v-if="row.isInvalid" type="danger" effect="light" size="small">已判无效</el-tag>
            <el-tag v-else type="success" effect="light" size="small">有效</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="230" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row)">查看</el-button>
            <el-button link type="primary" @click="exportWord(row)">Word</el-button>
            <el-button v-if="row.score !== null" link type="primary" @click="openReport(row)">
              成绩单
            </el-button>
            <el-button
              link
              :type="row.isInvalid ? 'success' : 'warning'"
              @click="toggleInvalid(row)"
            >
              {{ row.isInvalid ? '恢复' : '判无效' }}
            </el-button>
            <el-button link type="danger" @click="handleDelete(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>

      <el-pagination
        background
        layout="total, prev, pager, next"
        :total="total"
        :current-page="currentPage"
        :page-size="pageSize"
        @current-change="reload"
      />
    </template>
    <EmptyIndex v-else :data="emptyConfig" />

    <!-- 考试排行榜（P1-4） -->
    <el-dialog v-model="leaderboardVisible" title="考试排行榜" width="620px">
      <div v-if="leaderboard" class="leaderboard">
        <div class="leaderboard__summary">
          <span>参与 <b>{{ leaderboard.total }}</b> 份</span>
          <span>平均 <b>{{ leaderboard.average }}</b> 分</span>
          <span>最高 <b>{{ leaderboard.max }}</b> 分</span>
          <span>最低 <b>{{ leaderboard.min }}</b> 分</span>
        </div>
        <el-table :data="leaderboard.list" max-height="420" empty-text="暂无成绩">
          <el-table-column label="名次" width="72">
            <template #default="{ row }">{{ row.rank ?? '—' }}</template>
          </el-table-column>
          <el-table-column label="得分" width="90">
            <template #default="{ row }">
              <b class="leaderboard__score">{{ row.score }}</b>
            </template>
          </el-table-column>
          <el-table-column label="用时" width="100">
            <template #default="{ row }">{{ row.diffTime }}s</template>
          </el-table-column>
          <el-table-column label="提交时间" min-width="160">
            <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
          </el-table-column>
        </el-table>
        <p class="leaderboard__tip">
          同分按用时升序排名；并列名次显示为「—」
        </p>
      </div>
    </el-dialog>

    <!-- 成绩单（P1-4）：可以发给考生的那版 -->
    <el-dialog v-model="reportVisible" title="成绩单" width="720px" top="6vh">
      <div v-if="report" class="report">
        <div class="report__head">
          <h3 class="report__title">{{ report.surveyTitle }}</h3>
          <div class="report__score">
            <span class="report__score-value">{{ report.score }}</span>
            <span class="report__score-total">/ {{ report.fullScore }}</span>
          </div>
          <div class="report__verdict">
            <el-tag v-if="report.passed === true" type="success" effect="dark">通过</el-tag>
            <el-tag v-else-if="report.passed === false" type="danger" effect="dark">未通过</el-tag>
            <el-tag v-else type="info" effect="plain">未设及格线</el-tag>
            <span class="report__meta">
              答对 {{ report.correctCount }} / {{ report.gradedCount }} 题 · 正确率
              {{ report.accuracy }}%
              <template v-if="report.passScore > 0"> · 及格线 {{ report.passScore }} 分</template>
            </span>
          </div>
          <div class="report__sub">
            答卷编号 {{ report.responseId }} · 提交于 {{ formatTime(report.submittedAt) }} ·
            用时 {{ report.durationSeconds }} 秒
          </div>
        </div>

        <div class="report__list">
          <div
            v-for="(item, index) in report.questions"
            :key="item.field"
            class="report-item"
            :class="{ 'is-wrong': !item.correct }"
          >
            <div class="report-item__head">
              <span class="report-item__mark">{{ item.correct ? '✓' : '✗' }}</span>
              <span class="report-item__index">{{ index + 1 }}.</span>
              <span class="report-item__title" v-html="cleanTitle(item.title)"></span>
              <span class="report-item__score">{{ item.score }} / {{ item.fullScore }}</span>
            </div>
            <div class="report-item__answers">
              <div class="report-item__row">
                <span class="report-item__label">你的答案</span>
                <span class="report-item__value">{{ item.gotText || '（未作答）' }}</span>
              </div>
              <div v-if="!item.correct" class="report-item__row">
                <span class="report-item__label">正确答案</span>
                <span class="report-item__value report-item__value--right">
                  {{ item.answerText || '—' }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <template #footer>
        <el-button @click="reportVisible = false">关闭</el-button>
        <el-button type="primary" @click="printReport">打印 / 另存为 PDF</el-button>
        <el-button @click="exportReportWord">导出 Word</el-button>
      </template>
    </el-dialog>

    <!-- 详情 -->
    <el-dialog v-model="detailVisible" title="答卷详情" width="720px" top="6vh">
      <div v-if="detail" class="detail">
        <div class="detail__meta">
          <span>提交时间：{{ formatTime(detail.createdAt) }}</span>
          <span>用时：{{ detail.diffTime }} 秒</span>
          <span>作答：{{ detail.items.filter((i) => i.answered).length }} / {{ detail.items.length }} 题</span>
        </div>
        <el-alert
          v-if="detail.flags.length"
          class="detail__alert"
          type="warning"
          :closable="false"
          show-icon
          :title="detail.flags.map((f) => f.label + '：' + f.detail).join('；')"
        />
        <div v-if="detail.examDetail && detail.examDetail.length" class="exam-detail">
          <div class="exam-detail__head">
            得分 <b>{{ detail.score }}</b> / {{ detail.examDetail.reduce((s, d) => s + d.fullScore, 0) }}
            · 答对 {{ detail.examDetail.filter((d) => d.correct).length }} / {{ detail.examDetail.length }} 题
          </div>
          <div
            v-for="d in detail.examDetail"
            :key="d.field"
            class="exam-detail__row"
            :class="{ 'is-wrong': !d.correct }"
          >
            <span class="exam-detail__mark">{{ d.correct ? '✓' : '✗' }}</span>
            <span class="exam-detail__field">{{ d.field }}</span>
            <span class="exam-detail__score">{{ d.score }} / {{ d.fullScore }}</span>
          </div>
        </div>
        <div class="detail__list">
          <div
            v-for="(item, idx) in detail.items"
            :key="item.field"
            class="detail__item"
            :class="{ 'is-empty': !item.answered }"
          >
            <div class="detail__title">
              <span class="detail__index">{{ idx + 1 }}.</span>
              <span v-html="cleanTitle(item.title)"></span>
              <span class="detail__type">{{ item.type }}</span>
              <span v-if="item.isRequired" class="detail__required">*</span>
            </div>
            <div class="detail__answer">{{ item.text || '（未作答）' }}</div>
          </div>
        </div>
      </div>
    </el-dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, toRefs } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'
import 'element-plus/theme-chalk/src/message-box.scss'
import 'element-plus/theme-chalk/src/tag.scss'
import 'element-plus/theme-chalk/src/alert.scss'
import EmptyIndex from '@/management/components/EmptyIndex.vue'
import { getSurveyById } from '@/management/api/survey'
import {
  deleteResponses,
  getResponseDetail,
  getResponseList,
  getResponseOverview
} from '@/management/api/analysis'
import {
  markResponsesInvalid,
  markResponsesValid,
  markSuspiciousInvalid,
  downloadResponseWord,
  getLeaderboard,
  getExamReport
} from '@/management/api/responseManage'

const route = useRoute()
const surveyId = route.params.id

const emptyConfig = {
  title: '暂无答卷',
  desc: '这份问卷还没有收到答卷，去投放页分享出去吧！',
  img: '/imgs/icons/analysis-empty.webp'
}

const state = reactive({
  loading: false,
  rows: [],
  total: 0,
  currentPage: 1,
  pageSize: 10,
  keyword: '',
  onlySuspicious: false,
  // 有效性筛选：all 全部 / valid 仅有效 / invalid 仅无效
  validFilter: 'all',
  filters: [],
  overview: {
    total: 0,
    todayTotal: 0,
    avgDuration: 0,
    lastSubmitAt: null
  },
  questions: []
})
const {
  loading,
  rows,
  total,
  currentPage,
  pageSize,
  keyword,
  onlySuspicious,
  validFilter,
  filters,
  overview,
  questions
} = toRefs(state)

/** 是否为考试模式（有任意一行带分数就认为是） */
const hasScore = computed(
  () => state.rows.some((r) => typeof r.score === 'number') || state.overview.avgScore !== null
)
const lowLine = computed(() => {
  const max = state.overview.maxScore
  return typeof max === 'number' ? max / 2 : 0
})

const filterForm = reactive({ field: '', values: [] })
const selectedIds = ref([])
const tableRef = ref(null)
const detailVisible = ref(false)
const detail = ref(null)

/** 能作为筛选条件的题：有选项的题 */
const filterableQuestions = computed(() =>
  state.questions.filter((q) => Array.isArray(q.options) && q.options.length)
)

const filterOptions = computed(() => {
  const q = state.questions.find((item) => item.field === filterForm.field)
  return q?.options || []
})

const canAddFilter = computed(
  () => filterForm.field && filterForm.values.length > 0
)

function fieldTitle(field) {
  return state.questions.find((q) => q.field === field)?.title || field
}

function optionText(field, hash) {
  const q = state.questions.find((item) => item.field === field)
  return q?.options?.find((o) => o.hash === hash)?.text || hash
}

/** 筛选条件展示文案：题目：选项1、选项2 */
function filterText(f) {
  const texts = f.values.map((hash) => optionText(f.field, hash)).join('、')
  return `${fieldTitle(f.field)}：${texts}`
}

function onFilterFieldChange() {
  filterForm.values = []
}

function addFilter() {
  if (!canAddFilter.value) {
    return
  }
  const exist = state.filters.find((f) => f.field === filterForm.field)
  if (exist) {
    exist.values = Array.from(new Set([...exist.values, ...filterForm.values]))
  } else {
    state.filters.push({
      field: filterForm.field,
      values: [...filterForm.values]
    })
  }
  filterForm.field = ''
  filterForm.values = []
  reload(1)
}

function removeFilter(idx) {
  state.filters.splice(idx, 1)
  reload(1)
}

function clearFilters() {
  state.filters = []
  reload(1)
}

function onSelectionChange(selection) {
  selectedIds.value = selection.map((item) => item.id)
}

function clearSelection() {
  tableRef.value?.clearSelection()
  selectedIds.value = []
}

function formatTime(value) {
  if (!value) {
    return '—'
  }
  const d = new Date(value)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 题干里可能带富文本标签，列表里去掉标签只留文字 */
function cleanTitle(title) {
  if (!title) {
    return ''
  }
  return String(title)
    .replace(/<[^>]+>/g, '')
    .slice(0, 120)
}

async function loadOverview() {
  const res = await getResponseOverview({ surveyId })
  if (res?.code === 200) {
    state.overview = { ...state.overview, ...res.data }
  }
}

async function loadQuestions() {
  try {
    const res = await getSurveyById(surveyId)
    const dataList = res?.data?.surveyConfRes?.code?.dataConf?.dataList || []
    state.questions = dataList
  } catch (e) {
    state.questions = []
  }
}

async function reload(page = state.currentPage) {
  state.currentPage = page
  state.loading = true
  try {
    const params = {
      surveyId,
      page,
      pageSize: state.pageSize,
      onlySuspicious: state.onlySuspicious
    }
    if (state.validFilter === 'valid') {
      params.onlyValid = true
    } else if (state.validFilter === 'invalid') {
      params.onlyInvalid = true
    }
    if (state.keyword) {
      params.keyword = state.keyword
    }
    if (state.filters.length) {
      params.filters = JSON.stringify(state.filters)
    }
    const res = await getResponseList(params)
    if (res?.code === 200) {
      state.rows = res.data.list || []
      state.total = res.data.total || 0
    }
  } catch (e) {
    ElMessage.error('加载答卷失败')
  } finally {
    state.loading = false
  }
}

async function openDetail(row) {
  detailVisible.value = true
  detail.value = null
  const res = await getResponseDetail({ surveyId, id: row.id })
  if (res?.code === 200) {
    detail.value = res.data
  } else {
    ElMessage.error('加载详情失败')
    detailVisible.value = false
  }
}

async function handleDelete(row) {
  try {
    await ElMessageBox.confirm(
      '删除后该答卷将不再出现在统计与导出中，确定删除？',
      '删除答卷',
      { type: 'warning', confirmButtonText: '确定删除', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  const res = await deleteResponses({ surveyId, ids: [row.id] })
  if (res?.code === 200) {
    ElMessage.success(`已删除 ${res.data?.deleted ?? 0} 份`)
    await Promise.all([reload(), loadOverview()])
  } else {
    ElMessage.error('删除失败')
  }
}

async function handleBatchDelete() {
  const ids = [...selectedIds.value]
  try {
    await ElMessageBox.confirm(
      `确定删除选中的 ${ids.length} 份答卷？删除后不计入统计与导出。`,
      '批量删除',
      { type: 'warning', confirmButtonText: '确定删除', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  const res = await deleteResponses({ surveyId, ids })
  if (res?.code === 200) {
    ElMessage.success(`已删除 ${res.data?.deleted ?? 0} 份`)
    clearSelection()
    await Promise.all([reload(1), loadOverview()])
  } else {
    ElMessage.error('删除失败')
  }
}

/** 批量标记无效 / 恢复有效 */
async function handleBatchMark(invalid) {
  const ids = [...selectedIds.value]
  if (!ids.length) {
    return
  }
  let reason = ''
  if (invalid) {
    try {
      const result = await ElMessageBox.prompt(
        `将把选中的 ${ids.length} 份答卷标记为无效（不删除数据，统计与导出默认排除）。`,
        '标记无效',
        {
          type: 'warning',
          confirmButtonText: '确定标记',
          cancelButtonText: '取消',
          inputPlaceholder: '原因（可选），例如：用时过短 / 规律作答',
          inputValue: ''
        }
      )
      reason = result?.value || ''
    } catch {
      return
    }
  } else {
    try {
      await ElMessageBox.confirm(`恢复选中的 ${ids.length} 份答卷为有效？`, '恢复有效', {
        type: 'info',
        confirmButtonText: '确定恢复',
        cancelButtonText: '取消'
      })
    } catch {
      return
    }
  }

  try {
    const res = invalid
      ? await markResponsesInvalid({ surveyId, ids, reason })
      : await markResponsesValid({ surveyId, ids })
    if (res?.code === 200) {
      ElMessage.success(`已${invalid ? '标记' : '恢复'} ${res.data?.updated ?? 0} 份`)
      clearSelection()
      await Promise.all([reload(state.currentPage), loadOverview()])
    } else {
      ElMessage.error(res?.errmsg || '操作失败')
    }
  } catch (e) {
    ElMessage.error('操作失败')
  }
}

/** 单行快速切换有效性 */
async function toggleInvalid(row) {
  await handleBatchMarkFor([row.id], !row.isInvalid)
}

async function handleBatchMarkFor(ids, invalid) {
  try {
    const res = invalid
      ? await markResponsesInvalid({ surveyId, ids, reason: '人工判无效' })
      : await markResponsesValid({ surveyId, ids })
    if (res?.code === 200) {
      ElMessage.success(invalid ? '已标记无效' : '已恢复有效')
      await Promise.all([reload(state.currentPage), loadOverview()])
    } else {
      ElMessage.error(res?.errmsg || '操作失败')
    }
  } catch (e) {
    ElMessage.error('操作失败')
  }
}

/** 一键把自动检测命中的可疑答卷标为无效 */
async function handleMarkSuspicious() {
  try {
    await ElMessageBox.confirm(
      '将把所有命中质量检测（用时过短 / 直线作答 / 规律作答 / 逻辑矛盾）且尚未标记的答卷标为无效。标记可撤销。',
      '一键标记可疑答卷',
      { type: 'warning', confirmButtonText: '开始标记', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  try {
    const res = await markSuspiciousInvalid({ surveyId })
    if (res?.code === 200) {
      ElMessage.success(`已标记 ${res.data?.updated ?? 0} 份`)
      await Promise.all([reload(1), loadOverview()])
    } else {
      ElMessage.error(res?.errmsg || '操作失败')
    }
  } catch (e) {
    ElMessage.error('操作失败')
  }
}

/** 单份答卷导出 Word */
async function exportWord(row) {
  try {
    const blob = await downloadResponseWord({ surveyId, id: row.id })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `答卷-${row.id}.docx`
    a.click()
    URL.revokeObjectURL(url)
  } catch (e) {
    ElMessage.error('导出失败')
  }
}

/* ---------- 考试排行榜 ---------- */
const leaderboardVisible = ref(false)
const leaderboard = ref(null)

async function openLeaderboard() {
  leaderboardVisible.value = true
  try {
    const res = await getLeaderboard({ surveyId, limit: 50 })
    if (res.code === 200) {
      leaderboard.value = res.data
    } else {
      ElMessage.error(res?.errmsg || '获取排行榜失败')
    }
  } catch (e) {
    ElMessage.error('获取排行榜失败')
  }
}

/* ---------- 考试成绩单 ---------- */
const reportVisible = ref(false)
const report = ref(null)

async function openReport(row) {
  reportVisible.value = true
  report.value = null
  try {
    const res = await getExamReport({ surveyId, id: row.id })
    if (res.code === 200) {
      report.value = res.data
    } else {
      ElMessage.error(res?.errmsg || '获取成绩单失败')
    }
  } catch (e) {
    ElMessage.error('获取成绩单失败')
  }
}

/** 打印：借用浏览器打印，用户可以直接「另存为 PDF」 */
function printReport() {
  if (!report.value) {
    return
  }
  const win = window.open('', '_blank', 'width=900,height=700')
  if (!win) {
    ElMessage.warning('浏览器拦截了新窗口，请允许弹窗后重试')
    return
  }
  const rows = report.value.questions
    .map(
      (item, index) => `
      <tr class="${item.correct ? '' : 'wrong'}">
        <td>${index + 1}</td>
        <td>${item.title}</td>
        <td>${escapeHtml(item.gotText || '（未作答）')}</td>
        <td>${item.correct ? '—' : escapeHtml(item.answerText || '—')}</td>
        <td>${item.score} / ${item.fullScore}</td>
      </tr>`
    )
    .join('')
  win.document.write(`<!doctype html><html><head><meta charset="utf-8">
    <title>成绩单 - ${escapeHtml(report.value.surveyTitle)}</title>
    <style>
      body { font-family: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; padding: 32px; color: #2c2f36; }
      h1 { font-size: 20px; margin: 0 0 6px; }
      .meta { color: #7c7f8a; font-size: 12px; margin-bottom: 18px; }
      .score { font-size: 34px; font-weight: 800; color: #2fa596; }
      .score small { font-size: 15px; color: #92949d; font-weight: 400; }
      table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 16px; }
      th, td { border: 1px solid #e3e6ec; padding: 8px 10px; text-align: left; vertical-align: top; }
      th { background: #f7fdfc; }
      tr.wrong td { background: #fff7f7; }
      .tag { display: inline-block; padding: 1px 8px; border-radius: 10px; font-size: 12px; }
      .pass { background: #e6f8f4; color: #1f8a7d; }
      .fail { background: #fdeaea; color: #c0392b; }
    </style></head><body>
      <h1>${escapeHtml(report.value.surveyTitle)}</h1>
      <div class="meta">答卷编号 ${report.value.responseId} · 提交于 ${formatTime(report.value.submittedAt)} · 用时 ${report.value.durationSeconds} 秒</div>
      <div class="score">${report.value.score} <small>/ ${report.value.fullScore} 分</small>
        ${report.value.passed === true ? '<span class="tag pass">通过</span>' : report.value.passed === false ? '<span class="tag fail">未通过</span>' : ''}
      </div>
      <div class="meta">答对 ${report.value.correctCount} / ${report.value.gradedCount} 题 · 正确率 ${report.value.accuracy}%${report.value.passScore > 0 ? ` · 及格线 ${report.value.passScore} 分` : ''}</div>
      <table>
        <thead><tr><th style="width:44px">#</th><th>题目</th><th style="width:180px">你的答案</th><th style="width:180px">正确答案</th><th style="width:90px">得分</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </body></html>`)
  win.document.close()
  win.focus()
  setTimeout(() => win.print(), 300)
}

function escapeHtml(text) {
  return String(text || '').replace(/[&<>"']/g, (ch) => {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  })
}

async function exportReportWord() {
  if (!report.value) {
    return
  }
  await exportWord({ id: report.value.responseId })
}

onMounted(async () => {
  await loadQuestions()
  await Promise.all([reload(1), loadOverview()])
})
</script>

<style lang="scss" scoped>
.response-manage-page {
  height: 100%;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-right: 4px;
}

.stat-cards {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 16px;
  flex: none;

  .stat-card {
    background: #fff;
    border-radius: var(--sk-r-sm);
    padding: 16px 20px;
    box-shadow: 0 1px 3px rgb(68 68 102 / 8%);

    &__label {
      font-size: 13px;
      color: #92949d;
      margin-bottom: 8px;
    }

    &__value {
      font-size: 26px;
      font-weight: 700;
      color: #444466;
      line-height: 1.2;

      &--time {
        font-size: 16px;
        font-weight: 500;
      }

      .unit {
        font-size: 13px;
        font-weight: 400;
        color: #92949d;
        margin-left: 4px;
      }
    }
  }
}

.toolbar {
  flex: none;
  background: #fff;
  border-radius: var(--sk-r-sm);
  padding: 14px 20px 10px;
  box-shadow: 0 1px 3px rgb(68 68 102 / 8%);

  &__row {
    display: flex;
    align-items: center;
    gap: 10px;

    &--tags {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px dashed #e6e9f2;
      flex-wrap: wrap;
    }

    &--actions {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px dashed #e6e9f2;
      flex-wrap: wrap;
    }
  }

  &__hint {
    font-size: 12px;
    color: #92949d;
  }

  .valid-filter {
    width: 120px;
  }

  &__label {
    font-size: 13px;
    color: #92949d;
    flex: none;
  }

  &__spacer {
    flex: auto;
  }

  .filter-field {
    width: 200px;
  }

  .filter-values {
    width: 280px;
  }

  .keyword-input {
    width: 200px;
  }
}

/* 成绩单 */
.report {
  &__head {
    padding: 16px 18px;
    background: linear-gradient(135deg, #f2fdfb, #f7fbfd);
    border: 1px solid #d9f2ee;
    border-radius: var(--sk-r-lg);
  }

  &__title {
    margin: 0 0 8px;
    font-size: 17px;
    font-weight: 700;
    color: #2c2f36;
  }

  &__score {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }

  &__score-value {
    font-size: 34px;
    font-weight: 800;
    line-height: 1;
    color: var(--sk-teal-deep, #2fa596);
  }

  &__score-total {
    font-size: 14px;
    color: #92949d;
  }

  &__verdict {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 10px;
  }

  &__meta {
    font-size: 12px;
    color: #5a5d68;
  }

  &__sub {
    margin-top: 8px;
    font-size: 12px;
    color: #92949d;
  }

  &__list {
    margin-top: 14px;
    max-height: 46vh;
    overflow-y: auto;
  }
}

.report-item {
  padding: 12px 14px;
  margin-bottom: 10px;
  background: #f9fdfc;
  border: 1px solid #e6f2f0;
  border-radius: var(--sk-r-sm);

  &.is-wrong {
    background: #fffafa;
    border-color: #f6dede;
  }

  &__head {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }

  &__mark {
    font-weight: 700;
    color: #2fa596;
  }

  &.is-wrong &__mark {
    color: #d64545;
  }

  &__index {
    color: #92949d;
  }

  &__title {
    flex: 1;
    font-size: 13px;
    font-weight: 600;
    color: #2c2f36;
  }

  &__score {
    font-size: 12px;
    color: #5a5d68;
    white-space: nowrap;
  }

  &__answers {
    margin-top: 8px;
    padding-left: 20px;
  }

  &__row {
    display: flex;
    gap: 10px;
    font-size: 13px;
    line-height: 1.8;
  }

  &__label {
    flex: none;
    width: 64px;
    color: #92949d;
  }

  &__value {
    color: #2c2f36;

    &--right {
      color: #1f8a7d;
    }
  }
}

.leaderboard {
  &__summary {
    display: flex;
    gap: 18px;
    flex-wrap: wrap;
    padding: 10px 14px;
    margin-bottom: 12px;
    font-size: 13px;
    color: #5a5d68;
    background: #f7fdfc;
    border: 1px solid #d9f2ee;
    border-radius: var(--sk-r-sm);

    b {
      color: var(--sk-teal-deep, #2fa596);
    }
  }

  &__score {
    color: var(--sk-teal-deep, #2fa596);
  }

  &__tip {
    margin: 10px 0 0;
    font-size: 12px;
    color: #92949d;
  }
}

.batch-bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 20px;
  background: #eafcf9;
  border: 1px solid #b8ece4;
  border-radius: var(--sk-r-sm);
  font-size: 13px;
  color: #2fa596;
}

.loading-box {
  height: 240px;
}

.response-table {
  flex: none;
  background: #fff;
  border-radius: var(--sk-r-sm);
  overflow: hidden;
}

.preview {
  &__item {
    display: flex;
    gap: 8px;
    line-height: 20px;
    font-size: 13px;
  }

  &__q {
    color: #92949d;
    flex: none;
    max-width: 140px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__a {
    color: #444466;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.flag-tag {
  margin-right: 4px;
}

.stat-card__value .sub {
  margin-left: 8px;
  font-size: 12px;
  font-style: normal;
  font-weight: 400;
  color: #92949d;
}

.score-cell {
  font-weight: 600;
  color: #2fa596;

  &.is-low {
    color: #ec4e29;
  }
}

.exam-detail {
  margin-bottom: 12px;
  border: 1px solid #e6e9f2;
  border-radius: var(--sk-r-sm);
  overflow: hidden;

  &__head {
    padding: 8px 12px;
    background: #f7f9fb;
    font-size: 13px;
    color: #444466;

    b {
      color: #2fa596;
      font-size: 15px;
    }
  }

  &__row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 12px;
    font-size: 12px;
    color: #6e707c;
    border-top: 1px solid #eef1f6;

    &.is-wrong {
      background: #fff8f6;
    }
  }

  &__mark {
    flex: none;
    width: 14px;
    font-weight: 700;
    color: #2fa596;
  }

  &__row.is-wrong &__mark {
    color: #ec4e29;
  }

  &__field {
    flex: 1;
    min-width: 0;
  }

  &__score {
    flex: none;
    font-variant-numeric: tabular-nums;
  }
}

.warn-text {
  color: #e6a23c;
  font-weight: 600;
}

.muted {
  color: #c8c9cd;
}

.detail {
  &__meta {
    display: flex;
    gap: 20px;
    font-size: 13px;
    color: #92949d;
    margin-bottom: 12px;
  }

  &__alert {
    margin-bottom: 12px;
  }

  &__list {
    max-height: 56vh;
    overflow-y: auto;
    padding-right: 6px;
  }

  &__item {
    padding: 12px 14px;
    border-radius: var(--sk-r-sm);
    background: #fafbfe;
    margin-bottom: 8px;

    &.is-empty {
      opacity: 0.6;
    }
  }

  &__title {
    font-size: 14px;
    font-weight: 600;
    color: #444466;
    display: flex;
    align-items: baseline;
    gap: 6px;

    .detail__index {
      flex: none;
    }

    .detail__type {
      font-size: 11px;
      font-weight: 400;
      color: #92949d;
      background: #eef1f6;
      border-radius: var(--sk-r-xs);
      padding: 0 5px;
      flex: none;
    }

    .detail__required {
      color: #ec4e29;
      flex: none;
    }
  }

  &__answer {
    margin-top: 6px;
    margin-left: 20px;
    font-size: 13px;
    color: #292a36;
    word-break: break-all;
    white-space: pre-wrap;
  }
}
</style>
