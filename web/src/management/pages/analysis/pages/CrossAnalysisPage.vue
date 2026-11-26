<template>
  <div class="cross-page">
    <!-- 选择维度 -->
    <div class="cross-bar">
      <div class="cross-bar__field">
        <label>行（分组）</label>
        <el-select v-model="rowField" placeholder="选择题目" @change="reload">
          <el-option v-for="q in questions" :key="q.field" :label="q.title" :value="q.field" />
        </el-select>
      </div>
      <span class="cross-bar__times">×</span>
      <div class="cross-bar__field">
        <label>列（对比）</label>
        <el-select v-model="colField" placeholder="选择题目" @change="reload">
          <el-option v-for="q in questions" :key="q.field" :label="q.title" :value="q.field" />
        </el-select>
      </div>
      <el-checkbox v-model="onlyValid" class="cross-bar__valid" @change="reload">
        只统计有效答卷
      </el-checkbox>
      <el-button type="primary" :loading="loading" @click="reload">分析</el-button>
    </div>

    <div v-if="!questions.length" class="cross-empty">
      <EmptyIndex :data="emptyConfig" />
    </div>

    <template v-else-if="result">
      <!-- 卡方摘要 -->
      <div class="cross-cards">
        <div class="cross-card">
          <span class="cross-card__label">样本量</span>
          <strong class="cross-card__value">{{ result.sampleSize }}</strong>
          <span class="cross-card__hint">参与交叉的答卷数（两题都答）</span>
        </div>
        <div class="cross-card">
          <span class="cross-card__label">卡方值 χ²</span>
          <strong class="cross-card__value">{{ result.chiSquare.statistic }}</strong>
          <span class="cross-card__hint">自由度 {{ result.chiSquare.degreesOfFreedom }}</span>
        </div>
        <div class="cross-card" :class="{ 'is-significant': isSignificant }">
          <span class="cross-card__label">p 值</span>
          <strong class="cross-card__value">{{ result.chiSquare.pValue }}</strong>
          <span class="cross-card__hint">
            {{ isSignificant ? 'p < 0.05，两题显著相关' : 'p ≥ 0.05，未达显著' }}
          </span>
        </div>
        <div class="cross-card">
          <span class="cross-card__label">Cramér's V</span>
          <strong class="cross-card__value">{{ result.chiSquare.cramersV }}</strong>
          <span class="cross-card__hint">关联强度（0~1）</span>
        </div>
      </div>

      <el-alert
        v-if="result.chiSquare.warning"
        class="cross-warning"
        type="warning"
        :closable="false"
        show-icon
        :title="result.chiSquare.warning"
      />

      <!-- 列联表 -->
      <div class="cross-table-wrap">
        <table class="cross-table">
          <thead>
            <tr>
              <th class="corner">
                <span>{{ result.row.title }}</span>
                <span class="corner__div">＼</span>
                <span>{{ result.col.title }}</span>
              </th>
              <th v-for="col in result.col.options" :key="col.id">{{ col.text }}</th>
              <th class="total">合计</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in result.row.options" :key="row.id">
              <th class="row-head">{{ row.text }}</th>
              <td v-for="col in result.col.options" :key="col.id">
                <template v-if="cellOf(row.id, col.id)">
                  <span class="cell__count">{{ cellOf(row.id, col.id).count }}</span>
                  <span class="cell__percent">{{ cellOf(row.id, col.id).rowPercent }}%</span>
                </template>
              </td>
              <td class="total">{{ totalOfRow(row.id) }}</td>
            </tr>
            <tr class="foot">
              <th class="row-head">合计</th>
              <td v-for="col in result.col.options" :key="col.id">{{ totalOfCol(col.id) }}</td>
              <td class="total">{{ result.total }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="cross-tip">
        格内 <strong>上方是份数</strong>，<strong>下方是该行内的占比</strong>。
        多选题一个人可能落在多个格子，所以合计可能大于样本量。
      </p>
    </template>

    <div v-else-if="!loading" class="cross-empty">
      <EmptyIndex :data="emptyConfig" />
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'
import EmptyIndex from '@/management/components/EmptyIndex.vue'
import { getCrossQuestions, getCrossAnalysis } from '@/management/api/responseManage'

const route = useRoute()
const surveyId = computed(() => String(route.params.id || ''))

const questions = ref([])
const rowField = ref('')
const colField = ref('')
const onlyValid = ref(true)
const loading = ref(false)
const result = ref(null)

const emptyConfig = {
  title: '暂无可交叉分析的题目',
  desc: '交叉分析只支持选择题类（单选 / 多选 / 下拉 / 图片题 / 评分 / 矩阵等）'
}

const isSignificant = computed(() => Number(result.value?.chiSquare?.pValue) < 0.05)

const cellOf = (rowId, colId) =>
  result.value?.cells?.find((cell) => cell.rowId === rowId && cell.colId === colId)

const totalOfRow = (rowId) =>
  result.value?.rowTotals?.find((item) => item.id === rowId)?.count ?? 0

const totalOfCol = (colId) =>
  result.value?.colTotals?.find((item) => item.id === colId)?.count ?? 0

const reload = async () => {
  if (!rowField.value || !colField.value) {
    return
  }
  if (rowField.value === colField.value) {
    ElMessage.warning('行和列请选择不同的题目')
    return
  }
  loading.value = true
  try {
    const res = await getCrossAnalysis({
      surveyId: surveyId.value,
      rowField: rowField.value,
      colField: colField.value,
      onlyValid: onlyValid.value
    })
    if (res.code === 200) {
      result.value = res.data
    } else {
      result.value = null
      ElMessage.error(res?.errmsg || '分析失败')
    }
  } catch (error) {
    result.value = null
    ElMessage.error(error?.message || '分析失败，请重试')
  } finally {
    loading.value = false
  }
}

const initQuestions = async () => {
  try {
    const res = await getCrossQuestions({ surveyId: surveyId.value })
    if (res.code === 200) {
      questions.value = res.data?.list || []
      if (questions.value.length >= 2) {
        rowField.value = questions.value[0].field
        colField.value = questions.value[1].field
        await reload()
      }
    }
  } catch (error) {
    ElMessage.error(error?.message || '获取题目失败')
  }
}

onMounted(initQuestions)
</script>

<style lang="scss" scoped>
.cross-page {
  height: 100%;
  padding: 18px 24px 40px;
  overflow-y: auto;
  background: transparent;
}

.cross-bar {
  display: flex;
  align-items: flex-end;
  gap: 12px;
  flex-wrap: wrap;
  padding: 14px 18px;
  margin-bottom: 16px;
  background: var(--sk-glass, rgba(255, 255, 255, 0.72));
  border: 1px solid rgba(255, 255, 255, 0.55);
  border-radius: var(--sk-r-lg);
  box-shadow: var(--sk-shadow-sm);

  &__field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 220px;

    label {
      font-size: 12px;
      color: var(--sk-ink-3);
    }
  }

  &__times {
    padding-bottom: 10px;
    font-size: 18px;
    color: var(--sk-ink-3);
  }

  &__valid {
    margin-bottom: 4px;
  }
}

.cross-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}

.cross-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px 16px;
  background: var(--sk-surface, #fff);
  border: 1px solid var(--sk-line);
  border-radius: var(--sk-r-lg);
  box-shadow: var(--sk-shadow-sm);

  &__label {
    font-size: 12px;
    color: var(--sk-ink-3);
  }

  &__value {
    font-size: 22px;
    font-weight: 700;
    color: var(--sk-ink);
  }

  &__hint {
    font-size: 12px;
    color: var(--sk-ink-3);
  }

  &.is-significant .cross-card__value {
    color: var(--sk-teal-ink, #1f8a7d);
  }
}

.cross-warning {
  margin-bottom: 14px;
}

.cross-table-wrap {
  overflow-x: auto;
  background: var(--sk-surface, #fff);
  border: 1px solid var(--sk-line);
  border-radius: var(--sk-r-lg);
  box-shadow: var(--sk-shadow-sm);
}

.cross-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;

  th,
  td {
    padding: 10px 12px;
    border-bottom: 1px solid var(--sk-line);
    text-align: center;
    white-space: nowrap;
  }

  thead th {
    background: #f7fdfc;
    font-weight: 700;
    color: var(--sk-ink);
  }

  .corner {
    text-align: left;
    color: var(--sk-ink-3);
    font-weight: 400;

    &__div {
      margin: 0 6px;
      color: var(--sk-line);
    }
  }

  .row-head {
    text-align: left;
    font-weight: 600;
    color: var(--sk-ink);
  }

  .cell__count {
    display: block;
    font-weight: 600;
    color: var(--sk-ink);
  }

  .cell__percent {
    display: block;
    font-size: 11px;
    color: var(--sk-ink-3);
  }

  .total {
    background: #fbfdff;
    font-weight: 700;
  }

  .foot th,
  .foot td {
    border-top: 2px solid var(--sk-line);
    background: #fbfdff;
  }
}

.cross-tip {
  margin-top: 12px;
  font-size: 12px;
  color: var(--sk-ink-3);
}

.cross-empty {
  padding-top: 40px;
}
</style>
