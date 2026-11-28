import axios from './base'

/**
 * 用户中心相关接口。
 *
 * 与 `auth.js` 的分工：`auth` 只管登录态，这里管「登录之后对账号本身的修改」。
 */

/** 个人资料（昵称 / 头像；不含密码） */
export const getProfile = () => {
  return axios.get('/user/profile')
}

/** 修改昵称 / 头像 */
export const updateProfile = (data: { nickname?: string; avatar?: string }) => {
  return axios.post('/user/profile', data)
}

/** 修改密码：必须提供旧密码 */
export const changePassword = (data: { oldPassword: string; newPassword: string }) => {
  return axios.post('/user/password', data)
}
