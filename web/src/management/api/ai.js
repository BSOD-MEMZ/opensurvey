import axios from './base'

/**
 * AI 能力接口。
 *
 * 所有密钥都在**服务端**：前端只提交一次明文 Key（走 HTTPS），
 * 之后只会拿到尾部 4 位掩码。所以这里没有任何「读回 Key」的方法。
 */

/* ---------- 配置 ---------- */

// 内置服务商预设（协议 / 地址 / 模型建议）
export const getAiPresets = () => {
  return axios.get('/ai/config/presets')
}

// 当前用户的 AI 配置（含各服务商掩码）
export const getAiConfig = () => {
  return axios.get('/ai/config')
}

// 保存某个服务商的配置；apiKey 传空串表示保持原 Key 不变
export const saveAiProvider = (data) => {
  return axios.post('/ai/config/provider', { ...data })
}

export const removeAiProvider = (data) => {
  return axios.post('/ai/config/provider/remove', { ...data })
}

export const updateAiSettings = (data) => {
  return axios.post('/ai/config/settings', { ...data })
}

// 连通性测试（失败也是 200，看 data.ok）
export const pingAi = () => {
  return axios.post('/ai/config/ping', {})
}

/* ---------- 能力 ---------- */

// 问卷体检 / 清洗
export const aiCleanSurvey = (data) => {
  return axios.post('/ai/survey/clean', { ...data })
}

// 数据洞察（可带上交叉分析结果）
export const aiDataInsight = (data) => {
  return axios.post('/ai/data/insight', { ...data })
}

// 开放题主题编码
export const aiTextCoding = (data) => {
  return axios.post('/ai/text/coding', { ...data })
}

// 可作为编码对象的填空题列表
export const getAiTextFields = (data) => {
  return axios.get('/ai/text/fields', { params: { ...data } })
}

// 按主题生成问卷草稿
export const aiGenerateSurvey = (data) => {
  return axios.post('/ai/survey/generate', { ...data })
}

// 生成问卷皮肤 CSS（返回已过滤的 CSS 源码）
export const aiGenerateStyleCss = (data) => {
  return axios.post('/ai/style/css', { ...data })
}
