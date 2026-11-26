/**
 * 逻辑算子。
 *
 * 前四个是「按选项」的集合运算（问卷星那套 in/eq/neq/nin）；
 * 后面几个是「按数值」的比较运算 —— 用来做「评分 ≥ 4 才追问」
 * 「年龄 > 18 才显示」这类条件，原来的四个算子做不到。
 *
 * empty / notEmpty 判断「有没有答」。
 */
export enum Operator {
  Include = 'in',
  Equal = 'eq',
  NotEqual = 'neq',
  NotInclude = 'nin',
  Greater = 'gt',
  GreaterEqual = 'gte',
  Less = 'lt',
  LessEqual = 'lte',
  Between = 'between',
  Empty = 'empty',
  NotEmpty = 'notEmpty'
}

/** 需要两个数字的算子 */
export const RANGE_OPERATORS: string[] = [Operator.Between]
/** 数值比较算子 */
export const NUMERIC_OPERATORS: string[] = [
  Operator.Greater,
  Operator.GreaterEqual,
  Operator.Less,
  Operator.LessEqual,
  Operator.Between
]
/** 不需要填值的算子 */
export const NO_VALUE_OPERATORS: string[] = [Operator.Empty, Operator.NotEmpty]

/** 算子展示文案（逻辑编辑器下拉用） */
export const OPERATOR_LABELS: Record<string, string> = {
  [Operator.Include]: '选择了 · 任一',
  [Operator.Equal]: '选择了 · 全部',
  [Operator.NotEqual]: '没选择 · 全部',
  [Operator.NotInclude]: '没选择 · 任一',
  [Operator.Greater]: '大于',
  [Operator.GreaterEqual]: '大于等于',
  [Operator.Less]: '小于',
  [Operator.LessEqual]: '小于等于',
  [Operator.Between]: '介于（含两端）',
  [Operator.Empty]: '未作答',
  [Operator.NotEmpty]: '已作答'
}

export enum PrefixID {
  Rule = 'r',
  Condition = 'c'
}

export enum Scope {
  Question = 'question',
  Option = 'option'
}

export type FieldTypes = string | string[]

// 定义事实对象类型
export type Fact = {
  [key: string]: any
}
