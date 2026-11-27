/**
 * 把「精简题目描述」变成完整的题目 schema。
 *
 * 两个场景共用：
 *   1. 创建页的预设模板（模板里只写 type/title/options，其余字段走题型默认值）
 *   2. 首页「AI 创建问卷」（服务端返回的草稿同样只有这几个字段）
 *
 * 为什么不直接调 `getQuestionByType`：它依赖 `questionLoader` 里已经缓存好的
 * meta（`questionLoader.init()` 是异步的、在 utils 模块 import 时启动但没 await），
 * 创建页一进来就用模板的话 meta 很可能还没到位，`meta.attrs` 为 undefined 会直接抛
 * 「该题目配置不存在」。而且 `utils/index.js` 自身会初始化 questionLoader，
 * 从它 import 容易绕出循环依赖。
 *
 * 所以这里显式 `await loadMeta(type, path)` 拿 attrs，自己按 defaultValue 铺一份
 * 默认值 —— 与 `getQuestionByType` 的规则一致（默认值 + 唯一 field + 唯一 hash）。
 */
import questionLoader from '@/materials/questions/questionLoader'
import moduleList from '@/materials/questions/common/config/moduleList'
import { getNewHash } from '@/materials/questions/common/utils'

export interface QuestionSpec {
  type: string
  title: string
  isRequired?: boolean
  placeholder?: string
  options?: Array<{ text: string; others?: boolean }>
  /** 评分题的最大分值（3–10） */
  scaleMax?: number
  /** NPS 两端的说明文案 */
  minMsg?: string
  maxMsg?: string
}

/** 模板/草稿里允许出现的题型 —— 其余一律跳过，避免渲染端拿不到组件 */
const SUPPORTED_TYPES = new Set([
  'text',
  'textarea',
  'radio',
  'checkbox',
  'binary-choice',
  'radio-star',
  'radio-nps',
  'vote',
  'select',
  'sort',
  'slider',
  'section'
])

const genField = () => `data${Math.floor(Math.random() * 1000)}`

const uniqueField = (fields: string[]) => {
  let field = genField()
  let guard = 0
  while (fields.includes(field) && guard < 200) {
    field = genField()
    guard++
  }
  return field
}

export async function buildQuestionsFromSpecs(
  specs: QuestionSpec[]
): Promise<Array<Record<string, any>>> {
  const built: Array<Record<string, any>> = []
  const fields: string[] = []

  for (const spec of Array.isArray(specs) ? specs : []) {
    const type = String(spec?.type || '').trim()
    if (!SUPPORTED_TYPES.has(type)) continue

    const path = (moduleList as Record<string, string>)[type]
    if (!path) continue

    // meta 是按题型动态 import 的，必须等它到位
    const meta: any = await questionLoader.loadMeta(type, path)
    if (!meta?.attrs) continue

    // 按 attrs 的 defaultValue 铺默认值。要深拷贝：defaultValue 往往是
    // meta 里那个共享对象，直接引用会让所有题目共用一个 options 数组
    const question: Record<string, any> = {}
    for (const attr of meta.attrs) {
      if (!attr?.name) continue
      question[attr.name] = attr.defaultValue == null ? attr.defaultValue : JSON.parse(
        JSON.stringify(attr.defaultValue)
      )
    }

    question.field = uniqueField(fields)

    const title = String(spec.title || '').trim()
    if (title) question.title = title
    if (typeof spec.isRequired === 'boolean') question.isRequired = spec.isRequired
    if (spec.placeholder) question.placeholder = spec.placeholder

    // 选项要重新发 hash，否则从模板来的几道题会共用同一批 hash
    if (Array.isArray(spec.options) && spec.options.length) {
      const hashMap: Record<string, boolean> = {}
      question.options = spec.options
        .map((option) => {
          const hash = getNewHash(hashMap)
          hashMap[hash] = true
          return {
            text: String(option?.text || '').trim(),
            others: Boolean(option?.others),
            mustOthers: false,
            othersKey: '',
            placeholderDesc: '',
            hash
          }
        })
        // 空文案的选项没有意义，直接丢掉（不然渲染出一个空行）
        .filter((option) => option.text)
    }

    if (type === 'radio-star' && Number(spec.scaleMax)) {
      question.starMax = Math.min(Math.max(Number(spec.scaleMax), 3), 10)
    }
    if (type === 'radio-nps') {
      if (spec.minMsg) question.minMsg = spec.minMsg
      if (spec.maxMsg) question.maxMsg = spec.maxMsg
    }

    fields.push(question.field)
    built.push(question)
  }

  return built
}
