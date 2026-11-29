/**
 * 用户角色。
 *
 * 目前只有两级：普通用户和管理员。
 * 老数据没有 `role` 字段，一律按 `user` 处理（见 `normalizeRole`）。
 */
export enum USER_ROLE {
  ADMIN = 'admin',
  USER = 'user',
}

/** 兜底成合法角色：未知值/空值都按普通用户算，避免「拼错一个字母就提权」 */
export function normalizeRole(role?: string | null): USER_ROLE {
  return role === USER_ROLE.ADMIN ? USER_ROLE.ADMIN : USER_ROLE.USER;
}
