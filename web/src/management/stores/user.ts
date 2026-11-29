import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import { getUserInfo, setUserInfo, clearUserInfo } from '@/management/utils/storage'
import { getProfile } from '@/management/api/user'

type IUserInfo = {
  username: string
  token: string
}

/** 用户中心的资料（服务端 `/api/user/profile` 的形状） */
export type IProfile = {
  userId: string
  username: string
  nickname: string
  avatar: string
  /** 角色；老后端/老数据可能没有这个字段，按普通用户处理 */
  role?: 'admin' | 'user'
  isAdmin?: boolean
  disabled?: boolean
}

/** 没上传头像时的兜底图，与 TopNav 原来写死的路径保持一致 */
export const DEFAULT_AVATAR = '/imgs/avatar.webp'

// 服务端 OPENSURVEY_JWT_EXPIRES_IN = 8h（见 server/.env*）。
// 前端本地登录态按同一个值判定，留 60s 裕量避免「本地还认、服务端已过期」的边界抖动。
const TOKEN_TTL_MS = 8 * 3600000 - 60000

export const useUserStore = defineStore('user', () => {
  const userInfo = ref<IUserInfo | null>({
    username: '',
    token: ''
  })
  const hasLogin = ref(false)
  const loginTime = ref<number | null>(null)
  const initialized = ref(false)
  /** 昵称 / 头像。登录后异步补拉，拿不到就回落到 username + 默认头像 */
  const profile = ref<IProfile | null>(null)

  const displayName = computed(
    () => profile.value?.nickname || profile.value?.username || userInfo.value?.username || ''
  )
  const avatarUrl = computed(() => profile.value?.avatar || DEFAULT_AVATAR)
  /**
   * 是否管理员。
   * 只用于「显示不显示入口」；真正的权限校验在服务端 AdminGuard。
   * 两个字段都认，是为了兼容只回了 role 的旧接口。
   */
  const isAdmin = computed(
    () => profile.value?.isAdmin === true || profile.value?.role === 'admin'
  )

  /**
   * 拉一次个人资料。
   * 失败不抛错：顶栏只是少个昵称，不该因为它把整页拦住。
   */
  const loadProfile = async () => {
    if (!hasLogin.value) return null
    try {
      const res: any = await getProfile()
      if (res?.code === 200 && res.data) {
        profile.value = res.data as IProfile
        return profile.value
      }
    } catch (error) {
      /* 静默：头像/昵称属于装饰性信息 */
    }
    return null
  }

  const init = () => {
    const localData = getUserInfo()
    try {
      const { userInfo: info, loginTime: time } = (localData || {}) as any
      // 只有确实存过 token 且登录态未过期，才算已登录。
      // 注意：getUserInfo() 在全新浏览器上返回的是 {}（真值），
      // 旧逻辑只判断 if (localData)，且 Date.now() - undefined 会算成 NaN，
      // 而 NaN > x 恒为 false，于是走 else 执行 login(undefined)，
      // 把 hasLogin 置为 true —— 未登录用户被当成已登录，
      // 导致先加载整个问卷列表页、等接口 401 后才被弹回登录页（首屏空白一大截）。
      if (info?.token && typeof time === 'number' && Date.now() - time <= TOKEN_TTL_MS) {
        login(info)
      } else {
        clearUserInfo()
      }
    } catch (error) {
      console.log(error)
      clearUserInfo()
    }
    initialized.value = true
  }
  const login = (data: IUserInfo) => {
    userInfo.value = data
    hasLogin.value = true
    loginTime.value = Date.now()
    setUserInfo({
      userInfo: data,
      // 必须取 .value！写 loginTime 会把 ref 对象本身序列化进 localStorage:
      // {"__v_isRef":true,"_rawValue":...,"_value":...}，
      // 于是 init() 里 `typeof time === 'number'` 判定为 false，
      // 每次整页加载（F5 / 直接开链接 / vite 整页刷新）都会走 clearUserInfo() 被踢回登录页。
      loginTime: loginTime.value
    })
    // 昵称头像不阻塞登录，异步补
    void loadProfile()
  }
  const logout = () => {
    userInfo.value = null
    hasLogin.value = false
    profile.value = null
    clearUserInfo()
  }

  return {
    userInfo,
    hasLogin,
    loginTime,
    initialized,
    profile,
    displayName,
    avatarUrl,
    isAdmin,
    init,
    login,
    logout,
    loadProfile
  }
})
