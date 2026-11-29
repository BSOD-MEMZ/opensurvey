/** 审计动作类型 */
export enum AUDIT_ACTION {
  /** 创建问卷 */
  SURVEY_CREATE = 'survey.create',
  /** 复制问卷 */
  SURVEY_CLONE = 'survey.clone',
  /** 删除问卷（进回收站） */
  SURVEY_DELETE = 'survey.delete',
  /** 彻底删除问卷 */
  SURVEY_COMPLETE_DELETE = 'survey.complete_delete',
  /** 发布 */
  SURVEY_PUBLISH = 'survey.publish',
  /** 暂停 */
  SURVEY_PAUSE = 'survey.pause',
  /** 修改配置（含题目/逻辑/皮肤） */
  SURVEY_UPDATE = 'survey.update',
  /** 答卷标记无效 */
  RESPONSE_INVALIDATE = 'response.invalidate',
  /** 答卷恢复有效 */
  RESPONSE_VALIDATE = 'response.validate',
  /** 删除答卷 */
  RESPONSE_DELETE = 'response.delete',
  /** 导出数据 */
  RESPONSE_EXPORT = 'response.export',
  /** 开启/关闭公开结果页 */
  SURVEY_SHARE = 'survey.share',
  /** 渠道操作 */
  CHANNEL_CREATE = 'channel.create',
  CHANNEL_UPDATE = 'channel.update',
  CHANNEL_DELETE = 'channel.delete',
  /** 团队/协作者 */
  COLLABORATOR_UPDATE = 'collaborator.update',
  /** 调用 AI 能力（体检 / 洞察 / 编码 / 生成） */
  AI_INVOKE = 'ai.invoke',
  /** 管理员在后台建用户 */
  ADMIN_USER_CREATE = 'admin.user.create',
  /** 管理员改用户（角色 / 停用 / 重置密码 / 昵称） */
  ADMIN_USER_UPDATE = 'admin.user.update',
  /** 管理员删用户 */
  ADMIN_USER_DELETE = 'admin.user.delete',
  /** 管理员归档 / 恢复问卷 */
  ADMIN_SURVEY_UPDATE = 'admin.survey.update',
  /** 管理员彻底删除问卷 */
  ADMIN_SURVEY_DELETE = 'admin.survey.delete',
  /** 登录 / 登出 */
  AUTH_LOGIN = 'auth.login',
  AUTH_LOGOUT = 'auth.logout',
}

/** 审计目标类型 */
export enum AUDIT_TARGET {
  SURVEY = 'survey',
  RESPONSE = 'response',
  CHANNEL = 'channel',
  USER = 'user',
  GROUP = 'group',
}

/** 审计结果 */
export enum AUDIT_RESULT {
  SUCCESS = 'success',
  FAILED = 'failed',
}
