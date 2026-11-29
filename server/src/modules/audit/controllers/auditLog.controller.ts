import {
  Controller,
  Get,
  HttpCode,
  Query,
  Request,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import * as Joi from 'joi';

import { Authentication } from 'src/guards/authentication.guard';
import { SurveyGuard } from 'src/guards/survey.guard';
import { SURVEY_PERMISSION } from 'src/enums/surveyPermission';
import { HttpException } from 'src/exceptions/httpException';
import { EXCEPTION_CODE } from 'src/enums/exceptionCode';
import { Logger } from 'src/logger';
import { AuditLogService } from '../services/auditLog.service';
import { AUDIT_ACTION } from 'src/enums/audit';

@ApiTags('audit')
@ApiBearerAuth()
@Controller('/api/audit')
export class AuditLogController {
  constructor(
    private readonly auditLogService: AuditLogService,
    private readonly logger: Logger,
  ) {}

  /** 某份问卷的操作记录（需要有该问卷的分析权限） */
  @Get('/survey')
  @HttpCode(200)
  @UseGuards(SurveyGuard)
  @SetMetadata('surveyId', 'query.surveyId')
  @SetMetadata('surveyPermission', [SURVEY_PERMISSION.SURVEY_RESPONSE_MANAGE])
  @UseGuards(Authentication)
  async bySurvey(@Query() queryInfo) {
    const { value, error } = Joi.object({
      surveyId: Joi.string().required(),
      page: Joi.number().default(1),
      pageSize: Joi.number().max(100).default(20),
      action: Joi.string().allow('', null),
    }).validate(queryInfo);
    if (error) {
      this.logger.error(error.message);
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const { list, total } = await this.auditLogService.listBySurvey({
      surveyId: value.surveyId,
      pageNum: value.page,
      pageSize: value.pageSize,
      action: value.action || undefined,
    });
    return {
      code: 200,
      data: {
        total,
        list: list.map((item) => ({
          id: item._id.toString(),
          action: item.action,
          actor: item.actor || '',
          result: item.result,
          message: item.message || '',
          detail: item.detail || null,
          ip: item.ip || '',
          createdAt: item.createdAt,
        })),
      },
    };
  }

  /** 我自己的操作记录 */
  @Get('/mine')
  @HttpCode(200)
  @UseGuards(Authentication)
  async mine(@Query() queryInfo, @Request() req) {
    const { value, error } = Joi.object({
      page: Joi.number().default(1),
      pageSize: Joi.number().max(100).default(20),
      action: Joi.string().allow('', null),
      beginTime: Joi.string().allow('', null),
      endTime: Joi.string().allow('', null),
    }).validate(queryInfo);
    if (error) {
      this.logger.error(error.message);
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const { list, total } = await this.auditLogService.listByActor({
      actorId: req.user._id.toString(),
      pageNum: value.page,
      pageSize: value.pageSize,
      action: value.action || undefined,
      beginTime: value.beginTime || undefined,
      endTime: value.endTime || undefined,
    });
    return {
      code: 200,
      data: {
        total,
        list: list.map((item) => ({
          id: item._id.toString(),
          action: item.action,
          actionName: ACTION_NAME[item.action] || item.action,
          targetType: item.targetType,
          targetId: item.targetId || '',
          targetName: item.targetName || '',
          result: item.result,
          message: item.message || '',
          detail: item.detail || null,
          ip: item.ip || '',
          createdAt: item.createdAt,
        })),
      },
    };
  }

  /** 动作名映射，前端下拉直接用 */
  @Get('/actions')
  @HttpCode(200)
  @UseGuards(Authentication)
  async actions() {
    return {
      code: 200,
      data: Object.keys(ACTION_NAME).map((key) => ({
        value: key,
        label: ACTION_NAME[key],
      })),
    };
  }
}

/** 动作的中文名 —— 前端日志页直接展示，避免前端再维护一份 */
export const ACTION_NAME: Record<string, string> = {
  [AUDIT_ACTION.SURVEY_CREATE]: '创建问卷',
  [AUDIT_ACTION.SURVEY_CLONE]: '复制问卷',
  [AUDIT_ACTION.SURVEY_DELETE]: '删除问卷',
  [AUDIT_ACTION.SURVEY_COMPLETE_DELETE]: '彻底删除问卷',
  [AUDIT_ACTION.SURVEY_PUBLISH]: '发布问卷',
  [AUDIT_ACTION.SURVEY_PAUSE]: '暂停问卷',
  [AUDIT_ACTION.SURVEY_UPDATE]: '修改问卷配置',
  [AUDIT_ACTION.RESPONSE_INVALIDATE]: '标记答卷无效',
  [AUDIT_ACTION.RESPONSE_VALIDATE]: '恢复答卷有效',
  [AUDIT_ACTION.RESPONSE_DELETE]: '删除答卷',
  [AUDIT_ACTION.RESPONSE_EXPORT]: '导出数据',
  [AUDIT_ACTION.SURVEY_SHARE]: '公开结果页设置',
  [AUDIT_ACTION.CHANNEL_CREATE]: '创建渠道',
  [AUDIT_ACTION.CHANNEL_UPDATE]: '修改渠道',
  [AUDIT_ACTION.CHANNEL_DELETE]: '删除渠道',
  [AUDIT_ACTION.COLLABORATOR_UPDATE]: '修改协作者',
  [AUDIT_ACTION.AI_INVOKE]: '调用 AI',
  [AUDIT_ACTION.ADMIN_USER_CREATE]: '管理员新建用户',
  [AUDIT_ACTION.ADMIN_USER_UPDATE]: '管理员修改用户',
  [AUDIT_ACTION.ADMIN_USER_DELETE]: '管理员删除用户',
  [AUDIT_ACTION.ADMIN_SURVEY_UPDATE]: '管理员归档/恢复问卷',
  [AUDIT_ACTION.ADMIN_SURVEY_DELETE]: '管理员删除问卷',
  [AUDIT_ACTION.AUTH_LOGIN]: '登录',
  [AUDIT_ACTION.AUTH_LOGOUT]: '退出登录',
};
