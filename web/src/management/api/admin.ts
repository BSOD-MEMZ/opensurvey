import axios from './base'

/**
 * 管理员面板接口。
 *
 * 服务端整个 `/api/admin/**` 都挂了 Authentication + AdminGuard，
 * 普通用户即使拿到这里的 URL 也只会收到 1003。前端的隐藏/跳转只是体验。
 */

export type AdminUserRole = 'admin' | 'user'

export interface AdminOverview {
  userCount: number
  adminCount: number
  disabledUserCount: number
  newUsersLast7d: number
  surveyCount: number
  publishedSurveyCount: number
  responseCount: number
  responsesLast7d: number
  aiInvokeCount: number
}

export interface AdminUserItem {
  id: string
  username: string
  nickname: string
  avatar: string
  role: AdminUserRole
  disabled: boolean
  createdAt: string
  surveyCount: number
  isSelf: boolean
}

export interface AdminSurveyItem {
  id: string
  title: string
  remark: string
  surveyPath: string
  owner: string
  ownerId: string
  ownerName: string
  status: string
  subStatus: string
  isDeleted: boolean
  createdAt: string
  updatedAt: string
  responseCount: number
}

export interface AdminAuditItem {
  id: string
  action: string
  targetType: string
  targetId: string
  targetName: string
  actor: string
  actorId: string
  result: string
  message: string
  ip: string
  detail: Record<string, unknown> | null
  createdAt: string
}

export interface Paged<T> {
  list: T[]
  total: number
}

export interface ApiResult<T> {
  code: number
  data: T
  errmsg?: string
  message?: string
}

export const getOverview = (): Promise<ApiResult<AdminOverview>> => axios.get('/admin/overview')

export const getUsers = (params: {
  keyword?: string
  role?: string
  page?: number
  pageSize?: number
}): Promise<ApiResult<Paged<AdminUserItem>>> => axios.get('/admin/users', { params })

export const createUser = (data: {
  username: string
  password?: string
  role?: AdminUserRole
}): Promise<ApiResult<AdminUserItem>> => axios.post('/admin/users', data)

export const updateUser = (
  userId: string,
  data: {
    nickname?: string
    role?: AdminUserRole
    password?: string
    disabled?: boolean
  }
): Promise<ApiResult<AdminUserItem>> => axios.patch(`/admin/users/${userId}`, data)

export const deleteUser = (
  userId: string,
  deleteSurveys = false
): Promise<ApiResult<{ deletedSurveys: number }>> =>
  axios.delete(`/admin/users/${userId}`, { params: { deleteSurveys } })

export const getSurveys = (params: {
  keyword?: string
  ownerId?: string
  status?: string
  includeDeleted?: boolean
  page?: number
  pageSize?: number
}): Promise<ApiResult<Paged<AdminSurveyItem>>> => axios.get('/admin/surveys', { params })

export const updateSurveyStatus = (
  surveyId: string,
  action: 'archive' | 'restore' | 'completeDelete'
): Promise<ApiResult<boolean>> => axios.patch(`/admin/surveys/${surveyId}`, { action })

export const getAuditLogs = (params: {
  action?: string
  actorId?: string
  targetType?: string
  page?: number
  pageSize?: number
}): Promise<ApiResult<Paged<AdminAuditItem>>> => axios.get('/admin/audit-logs', { params })
