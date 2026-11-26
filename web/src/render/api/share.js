import axios from './base'

/**
 * 公开结果页接口（**免登录**）。
 * 只读，不改任何数据。
 */

export const getShareInfo = ({ token }) => {
  return axios.get(`/share/${token}/info`)
}

export const getShareResult = ({ token, password = '' }) => {
  return axios.get(`/share/${token}/result`, {
    params: { password }
  })
}
