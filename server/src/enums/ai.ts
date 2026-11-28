/**
 * AI 能力的公共枚举与「服务商预设」。
 *
 * 为什么要有预设：用户自己填 API Key 的时候，最容易被三件事挡住 ——
 *   1. baseUrl 到底填 https://api.openai.com/v1 还是不带 /v1
 *   2. Anthropic 和 OpenAI 的报文格式根本不一样（system 是顶层字段 vs 一条消息）
 *   3. 模型名记不住
 * 所以这里把常见服务商的协议、地址、模型都内置成预设，用户选一下、只填 Key 即可。
 *
 * 但**模型名一定可编辑**：模型迭代太快，写死会在半年后变成 bug。
 */

/** 调用协议：报文格式，不是服务商 */
export enum AI_PROTOCOL {
  /** OpenAI Chat Completions：POST {baseUrl}/chat/completions */
  OPENAI = 'openai',
  /** Anthropic Messages：POST {baseUrl}/v1/messages，system 是顶层字段 */
  ANTHROPIC = 'anthropic',
}

/** AI 任务类型（用于审计与用量统计） */
export enum AI_TASK {
  /** 问卷体检 / 清洗：找错别字、诱导性表述、重复选项、缺失「其他」 */
  SURVEY_CLEAN = 'survey.clean',
  /** 数据洞察：把统计结果写成可读的分析结论 */
  DATA_INSIGHT = 'data.insight',
  /** 开放题编码：把自由文本归类成主题 */
  TEXT_CODING = 'text.coding',
  /** 按主题生成问卷 */
  SURVEY_GENERATE = 'survey.generate',
  /** 生成问卷皮肤 CSS */
  STYLE_CSS = 'style.css',
  /** 连通性测试 */
  PING = 'ping',
}

export interface AIModelPreset {
  /** 模型名（可编辑） */
  id: string;
  label: string;
  /** 备注，比如「便宜快」 */
  hint?: string;
}

export interface AIProviderPreset {
  /** 预设 id，落库时只存这个 + 用户改过的字段 */
  id: string;
  label: string;
  protocol: AI_PROTOCOL;
  /** baseUrl，不含末尾斜杠 */
  baseUrl: string;
  /** 是否需要 API Key（本地 Ollama 通常不需要） */
  keyRequired: boolean;
  /** 申请 Key 的页面，前端给出可点链接 */
  keyUrl?: string;
  /** 模型建议列表 */
  models: AIModelPreset[];
  /** 该服务商的额外说明 */
  note?: string;
}

/**
 * 内置预设。
 *
 * 地址与协议依据各官方文档（**模型名会被官方下线，务必随 changelog 复核**；
 * 最近一次核对：2026-11）：
 *  - OpenAI：`https://api.openai.com/v1`，POST /chat/completions
 *  - DeepSeek：`https://api.deepseek.com`，OpenAI 兼容（另有 `/anthropic` 兼容端点）
 *  - Anthropic：`https://api.anthropic.com`，POST /v1/messages
 *  - Moonshot Kimi：`https://api.moonshot.cn/v1`，OpenAI 兼容
 *  - 智谱 GLM：`https://open.bigmodel.cn/api/paas/v4`，OpenAI 兼容
 *  - 阿里云百炼 Qwen：`https://dashscope.aliyuncs.com/compatible-mode/v1`
 *  - Ollama 本地：`http://localhost:11434/v1`，OpenAI 兼容，无需 Key
 *
 * 已下线的旧模型名（不要再写回来）：
 *  - `deepseek-chat` / `deepseek-reasoner` —— 2026-07-24 停用，改用 `deepseek-flash`
 *    并通过 `thinking` 参数切换思考模式
 *  - `moonshot-v1-*` —— 全系列已废弃，改用 `kimi-k3*`
 *  - `claude-opus-4-1` —— 已退役；`claude-sonnet-4-5` 亦已进入退役窗口
 *  - `gpt-4o` / `gpt-4.1` 系列 —— 已弃用，改用 `gpt-5.4*`
 */
export const AI_PROVIDER_PRESETS: AIProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    protocol: AI_PROTOCOL.OPENAI,
    baseUrl: 'https://api.deepseek.com',
    keyRequired: true,
    keyUrl: 'https://platform.deepseek.com/api_keys',
    models: [
      { id: 'deepseek-flash', label: 'deepseek-flash', hint: 'V4.1 Flash，便宜快' },
      { id: 'deepseek-v4-pro', label: 'deepseek-v4-pro', hint: 'V4 Pro，更强更贵' },
    ],
    note:
      '国内直连较快，价格低，做问卷体检与数据洞察性价比最高。' +
      '注意思考模式默认开启（effort=high），且思考模式下 temperature 不生效；' +
      '若觉得慢或结果不稳定，可在请求里关掉 thinking。',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    protocol: AI_PROTOCOL.OPENAI,
    baseUrl: 'https://api.openai.com/v1',
    keyRequired: true,
    keyUrl: 'https://platform.openai.com/api-keys',
    models: [
      { id: 'gpt-5.4-mini', label: 'gpt-5.4-mini', hint: '便宜快，推荐默认' },
      { id: 'gpt-5.4', label: 'gpt-5.4', hint: '旗舰' },
      { id: 'gpt-5.4-nano', label: 'gpt-5.4-nano', hint: '最便宜' },
    ],
    note: '国内访问可能需要代理，baseUrl 可改成你自己的中转地址。',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    protocol: AI_PROTOCOL.ANTHROPIC,
    baseUrl: 'https://api.anthropic.com',
    keyRequired: true,
    keyUrl: 'https://platform.claude.com/settings/keys',
    models: [
      { id: 'claude-sonnet-5-5', label: 'claude-sonnet-5-5', hint: '平衡，推荐默认' },
      { id: 'claude-opus-5-5', label: 'claude-opus-5-5', hint: '最强，贵' },
      { id: 'claude-haiku-5-5', label: 'claude-haiku-5-5', hint: '最快最便宜' },
    ],
    note: '报文格式与 OpenAI 不同（system 是顶层字段），本系统已自动适配。',
  },
  {
    id: 'moonshot',
    label: 'Moonshot Kimi',
    protocol: AI_PROTOCOL.OPENAI,
    baseUrl: 'https://api.moonshot.cn/v1',
    keyRequired: true,
    keyUrl: 'https://platform.kimi.com/console/api-keys',
    models: [
      { id: 'kimi-k3.1-pro', label: 'kimi-k3.1-pro', hint: '旗舰' },
      { id: 'kimi-k3', label: 'kimi-k3', hint: '上一代旗舰' },
    ],
    note: '中文长文本表现好，适合超长问卷的体检。旧的 moonshot-v1 系列已全线下线。',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    protocol: AI_PROTOCOL.OPENAI,
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    keyRequired: true,
    keyUrl: 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',
    models: [
      { id: 'glm-5.3-flash', label: 'glm-5.3-flash', hint: '便宜快' },
      { id: 'glm-5.3', label: 'glm-5.3', hint: '旗舰' },
      { id: 'glm-5.4', label: 'glm-5.4', hint: '最新旗舰' },
    ],
    note: '注意 baseUrl 是 /api/paas/v4，不是 /v1。',
  },
  {
    id: 'qwen',
    label: '阿里云百炼 Qwen',
    protocol: AI_PROTOCOL.OPENAI,
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    keyRequired: true,
    keyUrl: 'https://bailian.console.aliyun.com/',
    models: [
      { id: 'qwen3.7-plus', label: 'qwen3.7-plus', hint: '均衡，推荐默认' },
      { id: 'qwen3.7-max', label: 'qwen3.7-max', hint: '旗舰' },
      { id: 'qwen3.7-flash', label: 'qwen3.7-flash', hint: '便宜快' },
    ],
    note:
      'Key 按地域绑定，跨地域调用会 401。新账号也可改用业务空间专属域名' +
      '（https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1）。',
  },
  {
    id: 'ollama',
    label: 'Ollama（本地部署）',
    protocol: AI_PROTOCOL.OPENAI,
    baseUrl: 'http://localhost:11434/v1',
    keyRequired: false,
    models: [
      { id: 'qwen3.5:9b', label: 'qwen3.5:9b' },
      { id: 'gemma3:12b', label: 'gemma3:12b' },
    ],
    note: '完全离线，数据不出内网 —— 校园场景最稳妥的选择。不需要 API Key。',
  },
  {
    id: 'custom',
    label: '自定义（OpenAI 兼容）',
    protocol: AI_PROTOCOL.OPENAI,
    baseUrl: '',
    keyRequired: true,
    models: [],
    note: '任何 OpenAI 兼容的网关都行：填到 /v1 那一层，例如 https://your-gateway/v1。',
  },
];

/** 各类任务的系统提示词。集中放便于审阅与调整。 */
export const AI_SYSTEM_PROMPTS: Record<string, string> = {
  [AI_TASK.SURVEY_CLEAN]: `你是一位资深的问卷设计评审专家，为高校师生审阅问卷。
你的任务是找出问卷中的具体问题，并给出可直接采用的修改建议。

请重点检查：
1. 错别字、标点、语句不通顺
2. 诱导性/倾向性表述（如「您是否赞同这个明显正确的观点」）
3. 双重问题（一句话问了两件事）
4. 选项互斥性与穷尽性（是否缺「其他 / 说不清 / 不适用」）
5. 选项过多或过少、量表刻度不一致
6. 必答设置不合理（敏感问题强制必答）
7. 概念重复的题目

严格只输出 JSON，不要任何解释文字，格式：
{"issues":[{"field":"题目的 field","level":"high|medium|low","type":"typo|leading|double|options|scale|required|duplicate","title":"问题标题（不超过20字）","detail":"具体说明","suggestion":"建议改成什么，尽量给出可直接替换的文案"}],"summary":"一句话总体评价"}`,

  [AI_TASK.DATA_INSIGHT]: `你是一位数据分析顾问，为高校师生解读问卷统计结果。
根据给出的题目统计与交叉分析结果，写出研究结论。

要求：
1. 先给 3-5 条核心发现（必须有具体数字支撑）
2. 指出值得注意的差异或异常（如某群体显著不同）
3. 明确指出数据局限（样本量小、期望频数不足等），不要把相关说成因果
4. 语言简洁专业，适合写进论文或报告

严格只输出 JSON：
{"headline":"一句话总结论","findings":[{"title":"发现标题","detail":"说明，含关键数字","evidence":"支撑的具体数据"}],"caveats":["局限性说明"],"suggestions":["后续可深入的调查方向"]}`,

  [AI_TASK.TEXT_CODING]: `你是一位质性研究编码员，负责对问卷开放题的答案做主题归类。
输入是一批自由文本回答，请归纳出主题（theme）并把它们归类。

要求：
1. 主题数量控制在 3-8 个，尽量互斥
2. 每个主题给出简短命名与定义
3. 把每一条原文归到最贴切的主题（无法归类的放「其他」）
4. 不要臆造原文没有的内容

严格只输出 JSON：
{"themes":[{"id":"t1","name":"主题名","definition":"这个主题包含什么","count":0}],"assignments":[{"index":0,"themeId":"t1"}]}`,

  [AI_TASK.SURVEY_GENERATE]: `你是一位问卷设计专家，根据用户给定的主题设计一份结构合理的问卷。

要求：
1. 题目数量控制在 8-15 道，从易到难，敏感问题靠后
2. 题型只用这几种：radio（单选）、checkbox（多选）、text（单行填空）、textarea（多行填空）、radio-star（评分）
3. 选择题必须给出 2-7 个选项，需要时加「其他」并标 others=true
4. 至少要有一道开放题
5. 题目要具体可答，不要「您对本主题有什么看法」这种空泛问题

严格只输出 JSON：
{"title":"问卷标题","remark":"一句话说明","questions":[{"type":"radio","title":"题目文案","isRequired":true,"options":[{"text":"选项文案","others":false}],"scaleMax":5}]}`,

  [AI_TASK.STYLE_CSS]: `你是一位前端视觉设计师，为在线问卷的答题页写自定义 CSS。

这个页面已有的 DOM 结构和类名（**只能用这些，不要臆造新类名**）：
- .content —— 答题内容容器（上下留白，padding: 0.2rem 0.24rem）
- .main-title-warp / .mainTitle / .titlePanel —— 顶部标题区（富文本，含 h1~h3、p）
- .progress-outer / .progress-inner-bar / .progress-inner-pc / .progress-inner-mobile —— 顶部进度条
- .question-wrapper —— 每一道题的卡片容器（这是最值得改的元素）
- .module-title / .m-title —— 题干标题区
- .choice-wrapper / .choice-box / .choice-item / .choice-outer / .item-title —— 单选/多选/投票的选项
- .input-wrapper / .input-box —— 填空输入框
- .rate-wrapper-main —— 评分题（radio-star）
- .nps-wrapper-main —— NPS 评分题
- .matrix-wrapper —— 矩阵题（含 table）
- .sort-wrapper —— 排序题
- .slider-wrapper —— 滑块题
- .vote-detail —— 投票结果区
- .submit-warp —— 底部提交按钮容器
- .success-page / .error-page / .empty-page —— 提交成功 / 已结束 / 空页面

可用的 CSS 变量（已由系统注入，直接引用即可）：
- --primary-color —— 当前问卷主题色
- --sk-primary —— 同主题色（带缺省值）
- --sk-ink / --sk-ink-2 / --sk-ink-3 —— 三级文字色
- --sk-surface —— 卡片底色（白）
- --sk-r / --sk-r-lg / --sk-r-pill —— 圆角（12px / 18px / 圆形）
- --sk-shadow / --sk-shadow-sm —— 阴影

硬性要求：
1. **只输出 CSS**，不要 markdown 代码块标记，不要任何解释文字
2. 不要写 html、body、#app 这类全局选择器，作用范围限制在答题内容里
3. **禁止** @import、url(http://…)、url(https://…)、url(//…)：会向第三方发请求，渲染时会被自动删掉
4. 不要用 expression()、behavior:、-moz-binding:
5. 优先用 CSS 变量取色，这样换主题色时样式会跟着变；确需固定颜色时用具体色值
6. 简洁克制，控制在 60 行以内，不要为了炫技堆滤镜和动画
7. 可以加 @media 做移动端适配，答题页是 750px 宽的移动优先布局`,
};
