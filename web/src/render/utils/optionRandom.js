/**
 * 选项随机
 *
 * 三种模式（与问卷星对齐）：
 *   none  —— 不随机
 *   all   —— 全部随机
 *   tail  —— 随机，但末尾 N 项固定（「其他 / 以上都不是」这类要留在最后）
 *   group —— 分组随机：每 N 个一组，组内随机、组间顺序不动
 *
 * 关键点：**必须把实际展示顺序回报给服务端**（optionOrder），
 * 否则选项随机之后无法还原「这个受访者看到的是什么顺序」，
 * 数据就不可复现了 —— 研究场景里这是硬要求。
 */

/** Fisher-Yates 洗牌（不用 sort(() => Math.random()-0.5)，那样分布不均匀） */
export function shuffleArray(list) {
  const arr = [...list]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

/** 取某道题的随机模式；兼容历史字段 randomSort: true */
export function resolveRandomMode(question) {
  if (!question) {
    return 'none'
  }
  const mode = question.randomSortMode
  if (mode && mode !== 'none') {
    return mode
  }
  return question.randomSort ? 'all' : 'none'
}

/**
 * 原地打乱 questionData 里所有需要随机的题的 options。
 * @returns {Record<string, string[]>} field → 实际展示顺序的 option hash 数组
 */
export function applyOptionRandom(questionData) {
  const optionOrder = {}
  if (!questionData || typeof questionData !== 'object') {
    return optionOrder
  }
  for (const field of Object.keys(questionData)) {
    const question = questionData[field]
    if (!question || !Array.isArray(question.options) || question.options.length < 2) {
      continue
    }
    const mode = resolveRandomMode(question)
    if (mode === 'none') {
      continue
    }

    const options = question.options
    if (mode === 'tail') {
      // 末项固定：最后 N 项不参与随机
      const fixedCount = Math.min(
        options.length,
        Math.max(0, Number(question.randomFixedTail) || 0)
      )
      const movable = fixedCount ? options.slice(0, options.length - fixedCount) : options.slice()
      const fixed = fixedCount ? options.slice(options.length - fixedCount) : []
      question.options = [...shuffleArray(movable), ...fixed]
    } else if (mode === 'group') {
      // 分组随机：组内打乱，组的顺序保持
      const groupSize = Math.max(1, Number(question.randomGroupSize) || 2)
      const grouped = []
      for (let i = 0; i < options.length; i += groupSize) {
        grouped.push(...shuffleArray(options.slice(i, i + groupSize)))
      }
      question.options = grouped
    } else {
      question.options = shuffleArray(options)
    }

    optionOrder[field] = question.options.map((option) => option.hash)
  }
  return optionOrder
}
