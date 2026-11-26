<template>
  <div
    class="condition-wrapper"
    :class="{ 'is-last': isLastCondition }"
    :data-content-before="!isLastCondition ? '且' : ''"
  >
    <span class="desc">如果</span>
    <el-form-item
      :prop="`conditions[${index}].field`"
      :rules="[{ required: true, message: '请选择题目', trigger: 'change' }]"
    >
      <el-select
        class="select field-select"
        v-model="conditionField"
        placeholder="请选择题目"
        @change="(val: any) => handleChange(conditionNode, 'field', val)"
      >
        <el-option v-for="{ label, value } in fieldList" :key="value" :label="label" :value="value">
        </el-option>
        <template #empty> 无数据 </template>
      </el-select>
    </el-form-item>

    <!-- 算子：原来这里写死「选择了…中的任一选项」，用户碰不到 eq/neq/nin；现在可选 -->
    <el-form-item class="operator-item">
      <el-select
        class="select operator-select"
        v-model="conditionOperator"
        placeholder="条件"
        @change="(val: any) => handleChange(conditionNode, 'operator', val)"
      >
        <el-option
          v-for="op in operatorList"
          :key="op.value"
          :label="op.label"
          :value="op.value"
        />
      </el-select>
    </el-form-item>

    <!-- 选项类算子：多选选项 -->
    <el-form-item
      v-if="isOptionOperator"
      class="select value-select"
      :prop="`conditions[${index}].value`"
      :rules="[{ required: true, message: '请选择选项', trigger: 'change' }]"
    >
      <el-select
        v-model="conditionValue as any"
        placeholder="请选择选项"
        multiple
        @change="(val: any) => handleChange(conditionNode, 'value', val)"
      >
        <el-option
          v-for="{ label, value } in getRelyOptions"
          :key="value"
          :label="label"
          :value="value"
        ></el-option>
        <template #empty> 无数据 </template>
      </el-select>
    </el-form-item>

    <!-- 数值算子：单个数字 -->
    <el-form-item v-else-if="isSingleNumberOperator" class="value-select">
      <el-input-number
        :model-value="numberValue"
        :min="numberMin"
        :max="numberMax"
        controls-position="right"
        @update:model-value="(val: any) => setNumbers([val])"
      />
    </el-form-item>

    <!-- between：两个数字 -->
    <template v-else-if="isRangeOperator">
      <el-form-item class="value-select value-select--num">
        <el-input-number
          :model-value="numberValue"
          :min="numberMin"
          :max="numberMax"
          controls-position="right"
          @update:model-value="(val: any) => setNumbers([val, rangeHigh])"
        />
      </el-form-item>
      <span class="desc">到</span>
      <el-form-item class="value-select value-select--num">
        <el-input-number
          :model-value="rangeHigh"
          :min="numberMin"
          :max="numberMax"
          controls-position="right"
          @update:model-value="(val: any) => setNumbers([numberValue, val])"
        />
      </el-form-item>
    </template>

    <span class="opt">
      <i-lucide-plus class="opt-icon opt-icon-plus" @click="handleAdd" />
      <i-lucide-minus
        class="opt-icon"
        v-if="index > 0"
        :size="14"
        @click="() => handleDelete(conditionNode.id)"
      />
    </span>
  </div>
</template>
<script setup lang="ts">
import { computed, inject, ref, type ComputedRef } from 'vue'
import { ConditionNode, RuleNode } from '@/common/logicEngine/RuleBuild'
import {
  Operator,
  OPERATOR_LABELS,
  NUMERIC_OPERATORS,
  RANGE_OPERATORS,
  NO_VALUE_OPERATORS
} from '@/common/logicEngine/BasicType'
import { CHOICES } from '@/common/typeEnum'
import { cleanRichTextWithMediaTag } from '@/common/xss'

/** 能当数值条件源的题型（答案是数字的） */
const NUMERIC_TYPES = ['radio-star', 'radio-nps', 'slider', 'calculation']

const renderData = inject<ComputedRef<Array<any>>>('renderData') || ref([])
const props = defineProps({
  index: {
    type: Number,
    default: 0
  },
  ruleNode: {
    type: RuleNode,
    default: () => {
      return {}
    }
  },
  conditionNode: {
    type: ConditionNode,
    default: () => {
      return {
        field: '',
        operator: '',
        value: ''
      }
    }
  }
})

/** 当前条件源题 */
const currentQuestion = computed(() =>
  renderData.value.find((item: any) => item.field === props.conditionNode.field)
)

/** 源题是不是数值题 */
const isNumericField = computed(() => {
  const type = currentQuestion.value?.type
  return NUMERIC_TYPES.includes(type)
})

const fieldList = computed(() => {
  const currentIndex = renderData.value.findIndex((item) => item.field === props.ruleNode.target)
  return renderData.value
    .slice(0, currentIndex)
    // 选项题（按选项运算）+ 数值题（按数值运算）都能当条件源
    .filter((question: any) => CHOICES.includes(question.type) || NUMERIC_TYPES.includes(question.type))
    .map((item: any) => {
      return {
        label: `${item.showIndex ? item.indexNumber + '.' : ''} ${cleanRichTextWithMediaTag(item.title)}`,
        value: item.field
      }
    })
})

const getRelyOptions = computed(() => {
  const { field } = props.conditionNode
  if (!field) {
    return []
  }
  const question = renderData.value.find((item: any) => item.field === field)
  return (
    question?.options?.map((item: any) => {
      return {
        label: cleanRichTextWithMediaTag(item.text),
        value: item.hash
      }
    }) || []
  )
})

/** 可用的算子：选项题给集合算子，数值题给数值算子 */
const operatorList = computed(() => {
  const optionOps = [
    Operator.Include,
    Operator.Equal,
    Operator.NotEqual,
    Operator.NotInclude,
    Operator.Empty,
    Operator.NotEmpty
  ]
  const numericOps = [
    Operator.Greater,
    Operator.GreaterEqual,
    Operator.Less,
    Operator.LessEqual,
    Operator.Between,
    Operator.Empty,
    Operator.NotEmpty
  ]
  const list = isNumericField.value ? numericOps : optionOps
  return list.map((value) => ({ value, label: OPERATOR_LABELS[value] || value }))
})

const conditionField = computed(() => props.conditionNode.field)
const conditionOperator = computed(() => props.conditionNode.operator)

/** 数值范围：按题型给合理的 min/max */
const numberMin = computed(() => {
  const q = currentQuestion.value
  if (q?.type === 'radio-nps') return 0
  if (q?.type === 'slider') return Number(q.sliderMin ?? 0)
  return 0
})
const numberMax = computed(() => {
  const q = currentQuestion.value
  if (q?.type === 'radio-star') return Number(q.star ?? 5)
  if (q?.type === 'radio-nps') return 10
  if (q?.type === 'slider') return Number(q.sliderMax ?? 100)
  return 100
})

const valueArray = computed<string[]>(() => {
  const value = props.conditionNode.value
  if (Array.isArray(value)) {
    return value.map(String)
  }
  return value === undefined || value === null || value === '' ? [] : [String(value)]
})

const conditionValue = computed(() => valueArray.value)
const numberValue = computed(() => {
  const num = Number(valueArray.value[0])
  return Number.isFinite(num) ? num : numberMin.value
})
const rangeHigh = computed(() => {
  const num = Number(valueArray.value[1])
  return Number.isFinite(num) ? num : numberMax.value
})

const isOptionOperator = computed(
  () => !isNumericField.value && !NO_VALUE_OPERATORS.includes(props.conditionNode.operator)
)
const isSingleNumberOperator = computed(
  () =>
    NUMERIC_OPERATORS.includes(props.conditionNode.operator) &&
    !RANGE_OPERATORS.includes(props.conditionNode.operator)
)
const isRangeOperator = computed(() => RANGE_OPERATORS.includes(props.conditionNode.operator))

const setNumbers = (values: number[]) => {
  props.conditionNode.setValue(values.map((v) => String(v === undefined || v === null ? '' : v)))
}

const isLastCondition = computed(() => {
  return props.index === props.ruleNode.conditions.length - 1
})

const handleChange = (conditionNode: ConditionNode, key: string, value: any) => {
  switch (key) {
    case 'field': {
      conditionNode.setField(value)
      // 换题目后算子和值都要重置：类型可能从选项题变数值题
      const question = renderData.value.find((item: any) => item.field === value)
      const numeric = NUMERIC_TYPES.includes(question?.type)
      conditionNode.setOperator(numeric ? Operator.GreaterEqual : Operator.Include)
      conditionNode.setValue([])
      break
    }
    case 'operator':
      conditionNode.setOperator(value)
      // 从选项算子切到数值算子（或反过来）时清空旧值，避免残留 hash
      conditionNode.setValue([])
      break
    case 'value':
      conditionNode.setValue(value)
      break
  }
}

const handleAdd = () => {
  props.ruleNode.addCondition(new ConditionNode())
}

const emit = defineEmits(['delete'])
const handleDelete = (id: any) => {
  emit('delete', id)
}
</script>

<style lang="scss" scoped>
.condition-wrapper {
  width: 100%;
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  padding: 24px 0;
  &.is-last::before,
  &.is-last::after {
    content: '';
    display: block;
    width: calc(100% - 32px);
    border-top: 1px dashed #e3e4e8;
    position: absolute;
    left: 32px;
    bottom: 0;
  }
  &:not(.is-last)::before {
    content: attr(data-content-before);
    bottom: 0px;
    width: 20px;
    height: 20px;
    background: #eafcf9;
    border-radius: var(--sk-r-xs);
    color: #3fd0bd;
    font-size: 12px;
    display: flex;
    justify-content: center;
    align-items: center;
    position: absolute;
    bottom: -8px;
  }
  &:not(.is-last)::after {
    content: '';
    display: block;
    width: calc(100% - 32px);
    border-top: 1px dashed #e3e4e8;
    position: absolute;
    left: 32px;
    bottom: 0;
  }
  .desc {
    display: inline-block;
    margin-right: 12px;
    color: #333;
    line-height: 32px;
  }
  .opt {
    display: flex;
    align-items: center;
    .opt-icon {
      cursor: pointer;
      font-size: 12px;
    }

    .opt-icon-plus {
      margin-right: 10px;
    }
  }
  .el-form-item {
    display: inline-block;
    vertical-align: top !important;
    margin-right: 12px;
    margin-bottom: 0px;
  }
}
.select {
  width: 200px;
}
.operator-select {
  width: 160px;
}
.value-select--num :deep(.el-input-number) {
  width: 120px;
}
</style>
