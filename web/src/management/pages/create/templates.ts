/**
 * 创建问卷时的预设模板。
 *
 * 定位：不是「一整套行业方案」，而是**省掉从空白开始敲的十分钟** ——
 * 每个模板都是十来道题、结构完整、改改文案就能发。
 *
 * 写法约束：
 *   - 只写 type / title / options / isRequired 这类业务字段，
 *     其余（field、hash、showIndex…）由 `buildQuestionsFromSpecs` 补默认值，
 *     这样题目默认属性永远跟题型定义（meta.js）保持一致，不会写死一份副本。
 *   - type 必须在 `questionBuilder` 的白名单里，否则会被静默跳过。
 */
import type { QuestionSpec } from '@/management/utils/questionBuilder'

export interface SurveyTemplate {
  /** 稳定 id，用于选择态与埋点 */
  id: string
  title: string
  desc: string
  /** 建议的问卷标题，选中后可一键带进右侧表单 */
  surveyTitle: string
  remark: string
  /** Lucide 图标名，TypeList 里按名字渲染 */
  icon: string
  /** 卡片上的标签，帮用户快速判断适不适合 */
  tags: string[]
  questions: QuestionSpec[]
}

export const SURVEY_TEMPLATES: SurveyTemplate[] = [
  {
    id: 'course-feedback',
    title: '课程教学反馈',
    desc: '期末评教、课程满意度，覆盖讲授质量、作业量与改进建议',
    surveyTitle: '课程教学反馈调查',
    remark: '匿名收集学生对课程的真实感受，用于改进教学',
    icon: 'graduation-cap',
    tags: ['匿名', '评教', '10 题'],
    questions: [
      {
        type: 'radio',
        title: '你所在年级',
        options: [{ text: '大一' }, { text: '大二' }, { text: '大三' }, { text: '大四及以上' }]
      },
      {
        type: 'radio-star',
        title: '请对这门课的整体满意度打分',
        scaleMax: 5
      },
      {
        type: 'radio',
        title: '教师讲授的清晰程度',
        options: [
          { text: '非常清晰，基本不用课后再问' },
          { text: '比较清晰，个别地方需要自己补' },
          { text: '一般，需要大量自学' },
          { text: '不太清晰' }
        ]
      },
      {
        type: 'radio',
        title: '课程作业量对你来说',
        options: [
          { text: '偏少，希望多做一点' },
          { text: '适中' },
          { text: '偏多，挤占了其他课的时间' },
          { text: '过多，明显影响休息' }
        ]
      },
      {
        type: 'radio',
        title: '课程内容与课程大纲的匹配度',
        options: [
          { text: '完全一致' },
          { text: '大致一致' },
          { text: '有明显出入' },
          { text: '基本不一致' }
        ]
      },
      {
        type: 'checkbox',
        title: '你认为这门课最有价值的部分是（可多选）',
        options: [
          { text: '知识体系完整' },
          { text: '案例贴近实际' },
          { text: '课堂互动充分' },
          { text: '作业能巩固所学' },
          { text: '考核方式合理' },
          { text: '暂时没感受到', others: true }
        ]
      },
      {
        type: 'radio',
        title: '你是否愿意推荐学弟学妹选这门课',
        options: [
          { text: '非常愿意' },
          { text: '愿意' },
          { text: '看情况' },
          { text: '不愿意' }
        ]
      },
      {
        type: 'textarea',
        title: '你觉得这门课最需要改进的地方是什么？',
        isRequired: false
      },
      {
        type: 'textarea',
        title: '还有什么想对老师说的？（可匿名）',
        isRequired: false
      }
    ]
  },
  {
    id: 'activity-signup',
    title: '活动报名登记',
    desc: '讲座、社团活动、比赛报名，含联系方式与场次选择',
    surveyTitle: '活动报名登记表',
    remark: '报名成功后我们会通过你留下的联系方式通知具体安排',
    icon: 'calendar-check',
    tags: ['报名', '含联系方式', '9 题'],
    questions: [
      {
        type: 'text',
        title: '你的姓名',
        placeholder: '请填写真实姓名，用于签到核对'
      },
      {
        type: 'text',
        title: '学号 / 工号',
        placeholder: '例如 2023010101'
      },
      {
        type: 'text',
        title: '手机号',
        placeholder: '用于接收活动通知',
        isRequired: false
      },
      {
        type: 'radio',
        title: '你的身份',
        options: [
          { text: '本科生' },
          { text: '研究生' },
          { text: '教职工' },
          { text: '校外人员' }
        ]
      },
      {
        type: 'radio',
        title: '你希望参加哪一场',
        options: [
          { text: '第一场（周五 19:00）' },
          { text: '第二场（周六 14:00）' },
          { text: '两场都行，听安排' }
        ]
      },
      {
        type: 'checkbox',
        title: '你对哪些环节更感兴趣（可多选）',
        options: [
          { text: '主题分享' },
          { text: '动手实操' },
          { text: '自由交流' },
          { text: '茶歇与社交' }
        ],
        isRequired: false
      },
      {
        type: 'textarea',
        title: '你希望在活动中听到什么内容？',
        isRequired: false
      },
      {
        type: 'radio',
        title: '你是否需要开具参与证明',
        options: [{ text: '需要' }, { text: '不需要' }]
      }
    ]
  },
  {
    id: 'satisfaction',
    title: '服务满意度调查',
    desc: '食堂、图书馆、后勤服务等，含 NPS 推荐值与分维度评价',
    surveyTitle: '服务满意度调查',
    remark: '用于了解同学们对这项服务的真实评价',
    icon: 'smile',
    tags: ['满意度', 'NPS', '8 题'],
    questions: [
      {
        type: 'radio',
        title: '你使用这项服务的频率',
        options: [
          { text: '每天都用' },
          { text: '每周几次' },
          { text: '偶尔用' },
          { text: '几乎不用' }
        ]
      },
      {
        type: 'radio-nps',
        title: '你有多大可能把它推荐给同学？',
        minMsg: '完全不会推荐',
        maxMsg: '一定会推荐'
      },
      {
        type: 'radio-star',
        title: '整体满意度',
        scaleMax: 5
      },
      {
        type: 'radio',
        title: '服务人员的态度',
        options: [
          { text: '很热情' },
          { text: '正常' },
          { text: '比较冷淡' },
          { text: '遇到过失礼情况' }
        ]
      },
      {
        type: 'radio',
        title: '等待时间是否可以接受',
        options: [
          { text: '基本不用等' },
          { text: '可以接受' },
          { text: '高峰时偏长' },
          { text: '经常要等很久' }
        ]
      },
      {
        type: 'checkbox',
        title: '你觉得最需要优先改进的是（最多选 2 项）',
        options: [
          { text: '卫生状况' },
          { text: '价格' },
          { text: '种类丰富度' },
          { text: '排队效率' },
          { text: '服务态度' },
          { text: '其他', others: true }
        ]
      },
      {
        type: 'textarea',
        title: '具体说说你遇到的问题（可留空）',
        isRequired: false
      },
      {
        type: 'radio',
        title: '总体而言，这项服务相比上学期',
        options: [
          { text: '明显变好' },
          { text: '略有好转' },
          { text: '没有变化' },
          { text: '变差了' }
        ]
      }
    ]
  },
  {
    id: 'vote',
    title: '投票评选',
    desc: '优秀作品、人气选手、班委选举，一人一票并可限制重复投票',
    surveyTitle: '投票评选',
    remark: '每人限投一次，请慎重选择',
    icon: 'vote',
    tags: ['投票', '单选', '5 题'],
    questions: [
      {
        type: 'section',
        title: '投票说明',
        isRequired: false
      },
      {
        type: 'vote',
        title: '请选出你心目中的最佳作品',
        options: [
          { text: '作品 A：晨光' },
          { text: '作品 B：城市边缘' },
          { text: '作品 C：雨后的操场' },
          { text: '作品 D：旧书桌' }
        ]
      },
      {
        type: 'textarea',
        title: '说说你投票的理由（可留空）',
        isRequired: false
      },
      {
        type: 'radio',
        title: '你是通过什么渠道知道这次评选的',
        options: [
          { text: '班级群通知' },
          { text: '公众号推送' },
          { text: '同学转发' },
          { text: '线下海报' }
        ],
        isRequired: false
      }
    ]
  },
  {
    id: 'event-review',
    title: '活动效果回访',
    desc: '活动结束后收集反馈，评估内容、组织与下次参与意愿',
    surveyTitle: '活动效果回访',
    remark: '你的反馈会直接影响下一次活动的策划',
    icon: 'clipboard-check',
    tags: ['回访', '评估', '8 题'],
    questions: [
      {
        type: 'radio',
        title: '你参加了本次活动的哪个环节',
        options: [
          { text: '全程参与' },
          { text: '只参加了上半场' },
          { text: '只参加了下半场' },
          { text: '中途离场' }
        ]
      },
      {
        type: 'radio-star',
        title: '内容对你的帮助程度',
        scaleMax: 5
      },
      {
        type: 'radio-star',
        title: '现场组织的流畅程度',
        scaleMax: 5
      },
      {
        type: 'checkbox',
        title: '哪些部分让你觉得有收获（可多选）',
        options: [
          { text: '嘉宾分享' },
          { text: '互动环节' },
          { text: '资料发放' },
          { text: '同学之间的交流' }
        ],
        isRequired: false
      },
      {
        type: 'radio',
        title: '活动时长',
        options: [
          { text: '偏短，意犹未尽' },
          { text: '刚好' },
          { text: '偏长，后半段有点走神' }
        ]
      },
      {
        type: 'radio',
        title: '下次同类活动你还愿意参加吗',
        options: [
          { text: '一定参加' },
          { text: '看主题' },
          { text: '大概率不参加' }
        ]
      },
      {
        type: 'textarea',
        title: '如果只能改进一件事，你会改什么？',
        isRequired: false
      }
    ]
  },
  {
    id: 'blank',
    title: '空白问卷',
    desc: '不放任何预设题目，从零开始自己搭',
    surveyTitle: '',
    remark: '',
    icon: 'file-plus',
    tags: ['从零开始'],
    questions: []
  }
]
