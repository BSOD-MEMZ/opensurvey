import axios from './base'

/**
 * Webhook（出站推送）管理。
 *
 * 后端路由挂在 /api/messagePushingTasks 下，
 * 这是历史命名（早期叫「消息推送任务」），功能上就是 Webhook。
 */

/** 列表接口的 surveyId / triggerHook 都是必填 */
export const getWebhookList = ({ surveyId, triggerHook = 'response_inserted' }) => {
  return axios.get('/messagePushingTasks', { params: { surveyId, triggerHook } })
}

export const getWebhook = (id) => {
  return axios.get(`/messagePushingTasks/${id}`)
}

export const createWebhook = (data) => {
  return axios.post('/messagePushingTasks', { ...data })
}

export const updateWebhook = (id, data) => {
  return axios.put(`/messagePushingTasks/${id}`, { ...data })
}

export const deleteWebhook = (id) => {
  return axios.delete(`/messagePushingTasks/${id}`)
}
