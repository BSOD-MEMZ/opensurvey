import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import * as Joi from 'joi';

import { Authentication } from 'src/guards/authentication.guard';
import { AdminGuard } from 'src/guards/admin.guard';
import { HttpException } from 'src/exceptions/httpException';
import { EXCEPTION_CODE } from 'src/enums/exceptionCode';
import { USER_ROLE } from 'src/enums/user';
import { RECORD_STATUS } from 'src/enums';
import { AUDIT_TARGET } from 'src/enums/audit';

import { AdminService, AdminSurveyAction } from '../services/admin.service';

const OBJECT_ID = Joi.string()
  .regex(/^[0-9a-fA-F]{24}$/)
  .required();

const PAGE = {
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(20),
};

/**
 * 管理员接口。
 *
 * 整个控制器都挂 `Authentication + AdminGuard`：先验 token，再验角色。
 * 注意 token 是无状态的，但 `Authentication` 每次都会回查用户，
 * 所以「被降级 / 被停用」的账号下一次请求就会失效，不用等 JWT 过期。
 */
@ApiTags('admin')
@ApiBearerAuth()
@Controller('/api/admin')
@UseGuards(Authentication, AdminGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('/overview')
  @HttpCode(200)
  async overview() {
    return { code: 200, data: await this.adminService.getOverview() };
  }

  @Get('/users')
  @HttpCode(200)
  async listUsers(@Query() queryInfo, @Request() req) {
    const { value, error } = Joi.object({
      keyword: Joi.string().allow('', null).max(64).default(''),
      role: Joi.string().allow('', null).valid(USER_ROLE.ADMIN, USER_ROLE.USER),
      ...PAGE,
    }).validate(queryInfo);
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const data = await this.adminService.listUsers({
      keyword: value.keyword,
      role: value.role || undefined,
      pageNum: value.page,
      pageSize: value.pageSize,
      currentUserId: req.user?._id?.toString(),
    });
    return { code: 200, data };
  }

  @Post('/users')
  @HttpCode(200)
  async createUser(@Body() reqBody, @Request() req) {
    const { value, error } = Joi.object({
      username: Joi.string()
        .trim()
        .min(1)
        .max(32)
        .pattern(/^\S+$/)
        .required(),
      password: Joi.string().allow('').max(64).default(''),
      role: Joi.string()
        .valid(USER_ROLE.ADMIN, USER_ROLE.USER)
        .default(USER_ROLE.USER),
    }).validate(reqBody);
    if (error) {
      throw new HttpException(
        `参数有误：${error.message}`,
        EXCEPTION_CODE.PARAMETER_ERROR,
      );
    }
    const data = await this.adminService.createUser({
      username: value.username,
      password: value.password,
      role: value.role,
      req,
    });
    return { code: 200, data };
  }

  @Patch('/users/:id')
  @HttpCode(200)
  async updateUser(@Param('id') id: string, @Body() reqBody, @Request() req) {
    const { value, error } = Joi.object({
      userId: OBJECT_ID,
      nickname: Joi.string().allow('').max(32),
      role: Joi.string().valid(USER_ROLE.ADMIN, USER_ROLE.USER),
      password: Joi.string().min(1).max(64),
      disabled: Joi.boolean(),
    }).validate({ ...reqBody, userId: id });
    if (error) {
      throw new HttpException(
        `参数有误：${error.message}`,
        EXCEPTION_CODE.PARAMETER_ERROR,
      );
    }
    const data = await this.adminService.updateUser({
      userId: value.userId,
      nickname: value.nickname,
      role: value.role,
      password: value.password,
      disabled: value.disabled,
      req,
    });
    return { code: 200, data };
  }

  @Delete('/users/:id')
  @HttpCode(200)
  async deleteUser(@Param('id') id: string, @Query() queryInfo, @Request() req) {
    const { value, error } = Joi.object({
      userId: OBJECT_ID,
      deleteSurveys: Joi.boolean().default(false),
    }).validate({ ...queryInfo, userId: id });
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const data = await this.adminService.deleteUser({
      userId: value.userId,
      deleteSurveys: value.deleteSurveys,
      req,
    });
    return { code: 200, data };
  }

  @Get('/surveys')
  @HttpCode(200)
  async listSurveys(@Query() queryInfo) {
    const { value, error } = Joi.object({
      keyword: Joi.string().allow('', null).max(64).default(''),
      ownerId: Joi.string()
        .allow('', null)
        .regex(/^[0-9a-fA-F]{24}$/),
      status: Joi.string()
        .allow('', null)
        .valid(...Object.values(RECORD_STATUS)),
      includeDeleted: Joi.boolean().default(false),
      ...PAGE,
    }).validate(queryInfo);
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const data = await this.adminService.listSurveys({
      keyword: value.keyword,
      ownerId: value.ownerId || undefined,
      status: value.status || undefined,
      includeDeleted: value.includeDeleted,
      pageNum: value.page,
      pageSize: value.pageSize,
    });
    return { code: 200, data };
  }

  @Patch('/surveys/:id')
  @HttpCode(200)
  async updateSurvey(@Param('id') id: string, @Body() reqBody, @Request() req) {
    const { value, error } = Joi.object({
      surveyId: OBJECT_ID,
      action: Joi.string()
        .valid('archive', 'restore', 'completeDelete')
        .required(),
    }).validate({ ...reqBody, surveyId: id });
    if (error) {
      throw new HttpException(
        `参数有误：${error.message}`,
        EXCEPTION_CODE.PARAMETER_ERROR,
      );
    }
    await this.adminService.changeSurveyStatus({
      surveyId: value.surveyId,
      action: value.action as AdminSurveyAction,
      req,
    });
    return { code: 200, data: true };
  }

  @Delete('/surveys/:id')
  @HttpCode(200)
  async deleteSurvey(@Param('id') id: string, @Request() req) {
    const { value, error } = Joi.object({ surveyId: OBJECT_ID }).validate({
      surveyId: id,
    });
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    await this.adminService.changeSurveyStatus({
      surveyId: value.surveyId,
      action: 'completeDelete',
      req,
    });
    return { code: 200, data: true };
  }

  @Get('/audit-logs')
  @HttpCode(200)
  async listAuditLogs(@Query() queryInfo) {
    const { value, error } = Joi.object({
      action: Joi.string().allow('', null).max(64),
      actorId: Joi.string().allow('', null).max(64),
      targetType: Joi.string()
        .allow('', null)
        .valid(...Object.values(AUDIT_TARGET)),
      ...PAGE,
    }).validate(queryInfo);
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const data = await this.adminService.listAuditLogs({
      action: value.action || undefined,
      actorId: value.actorId || undefined,
      targetType: value.targetType || undefined,
      pageNum: value.page,
      pageSize: value.pageSize,
    });
    return { code: 200, data };
  }
}
