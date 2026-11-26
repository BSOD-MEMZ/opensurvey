/**
 * 创建问卷时可选的问卷类型。
 *
 * 说明：这里曾经有一个 `img` 字段指向 `/imgs/create/*-icon.webp`（角色头像位图），
 * 与全站的线性图标语言不一致，已改为在 `TypeList.vue` 里按 type 映射 Lucide 图标。
 * 现在这个文件只描述「有哪些类型 / 叫什么 / 适合干什么」。
 */
export const SURVEY_TYPE_LIST = [
  {
    type: 'normal',
    title: '基础调查',
    desc: '市场调研 / 用户分析 / 产品测评 / 需求调研'
  },
  // {
  //   type: 'nps',
  //   title: 'NPS评分',
  //   desc: '司机评分 / 服务评价 / 满意评价 / 推荐指数',
  // },
  {
    type: 'vote',
    title: '投票评选',
    desc: '才艺比赛 / 优秀员工 / 最佳人气 / 投票选举'
  },
  {
    type: 'register',
    title: '在线报名',
    desc: '活动报名 / 会议报名'
  }
]
