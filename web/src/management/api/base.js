import axios from 'axios'
import router from '@/management/router/index'
import { get as _get } from 'lodash-es'
import { useUserStore } from '../stores/user'

export const CODE_MAP = {
  SUCCESS: 200,
  ERROR: 500,
  // 服务端只用 1001（未授权）表示登录态失效，见 server/src/enums/exceptionCode.ts。
  // 1003（没有操作权限）/3001（没有问卷权限）是业务权限问题，**不应该登出**。
  ERR_AUTH: 1001
}

const instance = axios.create({
  baseURL: '/api',
  timeout: 10000
})

// 只有显式传 retry 的请求才会自动重试（目前是 AI 接口），普通请求行为不变。
// 超时/网络断开/网关临时故障可以重试；4xx 是明确拒绝，重试没有意义。
const RETRYABLE_ERROR_CODES = ['ECONNABORTED', 'ETIMEDOUT', 'ERR_NETWORK']
const RETRYABLE_STATUS = [408, 425, 429, 500, 502, 503, 504]

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const isRetryableError = (err) => {
  if (err?.response) {
    return RETRYABLE_STATUS.includes(err.response.status)
  }
  return RETRYABLE_ERROR_CODES.includes(err?.code)
}

instance.interceptors.response.use(
  (response) => {
    if (response.status !== 200) {
      throw new Error('http请求出错')
    }
    const res = response.data
    if (res.code === CODE_MAP.ERR_AUTH) {
      // 必须连本地登录态一起清掉。
      // 只 router.replace 不清 token 的话，hasLogin 仍是 true，
      // 路由守卫会再次放行受保护页面 → 页面又发请求 → 又 1001 → 又被弹回登录页，
      // 表现就是"动不动跳登录页、来回弹"。
      try {
        useUserStore().logout()
      } catch (e) {
        /* store 还没就绪时忽略，下面的跳转仍然生效 */
      }
      if (router.currentRoute.value.name !== 'login') {
        router.replace({
          name: 'login'
        })
      }
      return res
    } else {
      return res
    }
  },
  async (err) => {
    const config = err?.config
    const retryLimit = Number(config?.retry) || 0
    const retryCount = Number(config?.retryCount) || 0
    if (config && retryCount < retryLimit && isRetryableError(err)) {
      config.retryCount = retryCount + 1
      await sleep(1000 * config.retryCount)
      return instance.request(config)
    }
    throw new Error(err)
  }
)

instance.interceptors.request.use((config) => {
  const userStore = useUserStore()
  const hasLogin = _get(userStore, 'hasLogin')
  const token = _get(userStore, 'userInfo.token')
  if (hasLogin && token) {
    if (!config.headers) {
      config.headers = {}
    }
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

export default instance
