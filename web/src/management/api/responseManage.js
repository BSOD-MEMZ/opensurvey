import axios from './base'

/* ---------- 答卷管理（原有） ---------- */

// 概览：总量 / 今日新增 / 平均用时
export const getResponseOverview = (data) => {
  return axios.get('/survey/response/overview', { params: { ...data } })
}

// 答卷列表（分页 + 筛选）
export const getResponseList = (data) => {
  return axios.get('/survey/response/list', { params: { ...data } })
}

// 单份答卷详情
export const getResponseDetail = (data) => {
  return axios.get('/survey/response/detail', { params: { ...data } })
}

// 删除答卷（支持批量）
export const deleteResponses = (data) => {
  return axios.post('/survey/response/delete', { ...data })
}

/* ---------- 标记无效 / 恢复（P0-5） ---------- */

// 批量标记无效
export const markResponsesInvalid = (data) => {
  return axios.post('/survey/response/invalid', { ...data })
}

// 批量恢复有效
export const markResponsesValid = (data) => {
  return axios.post('/survey/response/valid', { ...data })
}

// 一键把自动检测命中的可疑答卷标为无效
export const markSuspiciousInvalid = (data) => {
  return axios.post('/survey/response/invalid/suspicious', { ...data })
}

/* ---------- 考试排行榜（P1-4） ---------- */

export const getLeaderboard = (data) => {
  return axios.get('/survey/response/leaderboard', { params: { ...data } })
}

/* ---------- 考试成绩单（P1-4） ---------- */

export const getExamReport = (data) => {
  return axios.get('/survey/response/report', { params: { ...data } })
}

/* ---------- 单份答卷 Word 导出（P1-7） ----------
   走浏览器下载而不是 axios：需要带 Authorization 头 + 拿二进制，
   所以直接拼 XHR 拿 blob。 */
export const downloadResponseWord = async ({ surveyId, id }) => {
  const token = localStorage.getItem('surveyUserInfo')
    ? JSON.parse(localStorage.getItem('surveyUserInfo') || '{}')?.userInfo?.token
    : ''
  const res = await fetch(
    `/api/survey/response/export/word?surveyId=${encodeURIComponent(surveyId)}&id=${encodeURIComponent(id)}`,
    { headers: token ? { Authorization: `Bearer ${token}` } : {} }
  )
  if (!res.ok) {
    throw new Error('导出失败')
  }
  return res.blob()
}

/* ---------- 交叉分析（P0-3） ---------- */

export const getCrossQuestions = (data) => {
  return axios.get('/survey/cross/questions', { params: { ...data } })
}

export const getCrossAnalysis = (data) => {
  return axios.get('/survey/cross/analysis', { params: { ...data } })
}

/* ---------- 公开结果页（P0-4） ---------- */

export const getShareInfo = (data) => {
  return axios.get('/survey/share/info', { params: { ...data } })
}

export const updateShare = (data) => {
  return axios.post('/survey/share/update', { ...data })
}

/* ---------- 导出（P0-2 / P1-1） ---------- */

export const createExportTask = (data) => {
  return axios.post('/downloadTask/createTask', { ...data })
}

/* ---------- 操作日志（P1-8） ---------- */

export const getAuditBySurvey = (data) => {
  return axios.get('/audit/survey', { params: { ...data } })
}

export const getAuditMine = (data) => {
  return axios.get('/audit/mine', { params: { ...data } })
}

export const getAuditActions = () => {
  return axios.get('/audit/actions')
}
