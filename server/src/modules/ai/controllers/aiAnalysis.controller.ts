/**
 * AI 业务控制器。
 *
 * 放在 SurveyModule 里注册（而不是 AIModule），因为它依赖
 * ResponseSchemaService / DataStatisticService / SurveyGuard，
 * 那些都在 SurveyModule 中；反向 import 会形成循环依赖。
 *
 * AIModule 只负责「Key 怎么加密存、怎么调模型」，业务能力在这边拼装。
 */
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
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
import { AI_TASK } from 'src/enums/ai';
import { ResponseSchemaService } from '../../surveyResponse/services/responseScheme.service';
import { AIAnalysisService } from '../services/aiAnalysis.service';
import { AuditLogService } from '../../audit/services/auditLog.service';
import { AUDIT_ACTION, AUDIT_TARGET } from 'src/enums/audit';

@ApiTags('ai')
@ApiBearerAuth()
@Controller('/api/ai')
export class AIAnalysisController {
  constructor(
    private readonly responseSchemaService: ResponseSchemaService,
    private readonly aiAnalysisService: AIAnalysisService,
    private readonly auditLogService: AuditLogService,
    private readonly logger: Logger,
  ) {}

  /**
   * 问卷体检 / 清洗。
   *
   * 只把题目结构发给模型，不发答卷数据 —— 这一步不需要答卷，
   * 少发数据就少一分泄露风险。
   */
  @Post('/survey/clean')
  @HttpCode(200)
  @UseGuards(SurveyGuard)
  @SetMetadata('surveyId', 'body.surveyId')
  @SetMetadata('surveyPermission', [SURVEY_PERMISSION.SURVEY_CONF_MANAGE])
  @UseGuards(Authentication)
  async cleanSurvey(@Body() reqBody, @Req() req) {
    const { value, error } = Joi.object({
      surveyId: Joi.string().required(),
      // 编辑器里可以直接送当前未保存的题目，省掉「先存盘再体检」这一步
      dataList: Joi.array().allow(null),
      title: Joi.string().allow(null, '').max(300),
    }).validate(reqBody);
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const responseSchema =
      await this.responseSchemaService.getResponseSchemaByPageId(
        value.surveyId,
      );
    if (!responseSchema) {
      throw new HttpException('问卷不存在', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    try {
      const data = await this.aiAnalysisService.cleanSurvey({
        userId: req.user._id.toString(),
        responseSchema,
        surveyId: value.surveyId,
        dataList: value.dataList || undefined,
        title: value.title || undefined,
      });
      await this.auditLogService.record({
        action: AUDIT_ACTION.AI_INVOKE,
        targetType: AUDIT_TARGET.SURVEY,
        targetId: value.surveyId,
        targetName: responseSchema?.title,
        req,
        detail: {
          task: AI_TASK.SURVEY_CLEAN,
          issueCount: data.issueCount,
          model: data.model,
        },
      });
      return { code: 200, data };
    } catch (err) {
      // AI 调用失败多数是配置问题（Key 错、地址错），
      // 用 400 + 明确文案回，比 500 更容易让用户自己修好
      this.logger.error(`AI 问卷体检失败：${err?.message}`);
      throw new HttpException(
        err?.message || 'AI 调用失败',
        EXCEPTION_CODE.PARAMETER_ERROR,
      );
    }
  }

  /** 数据洞察：把统计结果写成可读结论 */
  @Post('/data/insight')
  @HttpCode(200)
  @UseGuards(SurveyGuard)
  @SetMetadata('surveyId', 'body.surveyId')
  @SetMetadata('surveyPermission', [SURVEY_PERMISSION.SURVEY_RESPONSE_MANAGE])
  @UseGuards(Authentication)
  async analyzeData(@Body() reqBody, @Req() req) {
    const { value, error } = Joi.object({
      surveyId: Joi.string().required(),
      // 可选的交叉分析结果（前端算好后一起提交，避免服务端重算）
      crossResult: Joi.object().allow(null),
    }).validate(reqBody);
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const responseSchema =
      await this.responseSchemaService.getResponseSchemaByPageId(
        value.surveyId,
      );
    if (!responseSchema) {
      throw new HttpException('问卷不存在', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    try {
      const data = await this.aiAnalysisService.analyzeData({
        userId: req.user._id.toString(),
        responseSchema,
        surveyId: value.surveyId,
        crossResult: value.crossResult || undefined,
      });
      await this.auditLogService.record({
        action: AUDIT_ACTION.AI_INVOKE,
        targetType: AUDIT_TARGET.SURVEY,
        targetId: value.surveyId,
        targetName: responseSchema?.title,
        req,
        detail: {
          task: AI_TASK.DATA_INSIGHT,
          sampleSize: data.sampleSize,
          model: data.model,
        },
      });
      return { code: 200, data };
    } catch (err) {
      this.logger.error(`AI 数据洞察失败：${err?.message}`);
      throw new HttpException(
        err?.message || 'AI 调用失败',
        EXCEPTION_CODE.PARAMETER_ERROR,
      );
    }
  }

  /**
   * 开放题主题编码。
   * 会外发自由文本，所以要求用户先显式授权（allowFreeText）。
   */
  @Post('/text/coding')
  @HttpCode(200)
  @UseGuards(SurveyGuard)
  @SetMetadata('surveyId', 'body.surveyId')
  @SetMetadata('surveyPermission', [SURVEY_PERMISSION.SURVEY_RESPONSE_MANAGE])
  @UseGuards(Authentication)
  async codeText(@Body() reqBody, @Req() req) {
    const { value, error } = Joi.object({
      surveyId: Joi.string().required(),
      field: Joi.string().required(),
    }).validate(reqBody);
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const responseSchema =
      await this.responseSchemaService.getResponseSchemaByPageId(
        value.surveyId,
      );
    if (!responseSchema) {
      throw new HttpException('问卷不存在', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    try {
      const data = await this.aiAnalysisService.codeTextAnswers({
        userId: req.user._id.toString(),
        responseSchema,
        surveyId: value.surveyId,
        field: value.field,
      });
      await this.auditLogService.record({
        action: AUDIT_ACTION.AI_INVOKE,
        targetType: AUDIT_TARGET.SURVEY,
        targetId: value.surveyId,
        targetName: responseSchema?.title,
        req,
        detail: {
          task: AI_TASK.TEXT_CODING,
          field: value.field,
          total: data.total,
          model: data.model,
          freeTextSent: true,
        },
      });
      return { code: 200, data };
    } catch (err) {
      this.logger.error(`AI 开放题编码失败：${err?.message}`);
      throw new HttpException(
        err?.message || 'AI 调用失败',
        EXCEPTION_CODE.PARAMETER_ERROR,
      );
    }
  }

  /** 按主题生成问卷草稿（不直接建问卷，让用户先看） */
  @Post('/survey/generate')
  @HttpCode(200)
  @UseGuards(Authentication)
  async generateSurvey(@Body() reqBody, @Req() req) {
    const { value, error } = Joi.object({
      topic: Joi.string().required().max(300),
      count: Joi.number().min(3).max(25).allow(null),
      audience: Joi.string().allow(null, '').max(120),
    }).validate(reqBody);
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    try {
      const data = await this.aiAnalysisService.generateSurvey({
        userId: req.user._id.toString(),
        topic: value.topic,
        count: value.count ?? undefined,
        audience: value.audience || undefined,
      });
      await this.auditLogService.record({
        action: AUDIT_ACTION.AI_INVOKE,
        targetType: AUDIT_TARGET.USER,
        targetId: req.user._id.toString(),
        req,
        detail: {
          task: AI_TASK.SURVEY_GENERATE,
          questionCount: data.questionCount,
          model: data.model,
        },
      });
      return { code: 200, data };
    } catch (err) {
      this.logger.error(`AI 生成问卷失败：${err?.message}`);
      throw new HttpException(
        err?.message || 'AI 调用失败',
        EXCEPTION_CODE.PARAMETER_ERROR,
      );
    }
  }

  /**
   * 生成问卷皮肤 CSS。
   *
   * 编辑器「皮肤设置 → 自定义 CSS」里的「AI 生成」按钮。
   * 只发标题 / 主题色 / 风格诉求，不发题目与答卷。
   * 返回的 CSS 已经过与前端渲染同规则的过滤（@import / 外链 url 一律去掉）。
   */
  @Post('/style/css')
  @HttpCode(200)
  @UseGuards(SurveyGuard)
  @SetMetadata('surveyId', 'body.surveyId')
  @SetMetadata('surveyPermission', [SURVEY_PERMISSION.SURVEY_CONF_MANAGE])
  @UseGuards(Authentication)
  async generateStyleCss(@Body() reqBody, @Req() req) {
    const { value, error } = Joi.object({
      surveyId: Joi.string().required(),
      // 用户对风格的一句话描述，例如「清爽的校园风，圆角大一点」
      instruction: Joi.string().trim().min(2).max(300).required(),
      // 编辑器里当前未保存的 CSS：传了就让模型在它基础上改
      currentCss: Joi.string().allow(null, '').max(8000),
      title: Joi.string().allow(null, '').max(300),
      themeColor: Joi.string().allow(null, '').max(32),
    }).validate(reqBody);
    if (error) {
      throw new HttpException(
        error.message.includes('instruction')
          ? '请先描述想要的风格（至少 2 个字）'
          : '参数有误',
        EXCEPTION_CODE.PARAMETER_ERROR,
      );
    }
    const responseSchema =
      await this.responseSchemaService.getResponseSchemaByPageId(
        value.surveyId,
      );
    if (!responseSchema) {
      throw new HttpException('问卷不存在', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    try {
      const data = await this.aiAnalysisService.generateStyleCss({
        userId: req.user._id.toString(),
        surveyId: value.surveyId,
        title: value.title || responseSchema?.title,
        themeColor: value.themeColor || undefined,
        instruction: value.instruction,
        currentCss: value.currentCss || undefined,
      });
      await this.auditLogService.record({
        action: AUDIT_ACTION.AI_INVOKE,
        targetType: AUDIT_TARGET.SURVEY,
        targetId: value.surveyId,
        targetName: responseSchema?.title,
        req,
        detail: {
          task: AI_TASK.STYLE_CSS,
          cssLength: data.css.length,
          model: data.model,
        },
      });
      return { code: 200, data };
    } catch (err) {
      this.logger.error(`AI 生成皮肤 CSS 失败：${err?.message}`);
      throw new HttpException(
        err?.message || 'AI 调用失败',
        EXCEPTION_CODE.PARAMETER_ERROR,
      );
    }
  }

  /** 列出可作为开放题编码的字段 */
  @Get('/text/fields')
  @HttpCode(200)
  @UseGuards(SurveyGuard)
  @SetMetadata('surveyId', 'query.surveyId')
  @SetMetadata('surveyPermission', [SURVEY_PERMISSION.SURVEY_RESPONSE_MANAGE])
  @UseGuards(Authentication)
  async textFields(@Query() queryInfo) {
    const { value, error } = Joi.object({
      surveyId: Joi.string().required(),
    }).validate(queryInfo);
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const responseSchema =
      await this.responseSchemaService.getResponseSchemaByPageId(
        value.surveyId,
      );
    const dataList: any[] = responseSchema?.code?.dataConf?.dataList || [];
    const TEXT_TYPES = [
      'text',
      'textarea',
      'multi-fill',
      'matrix-input',
    ];
    const list = dataList
      .filter((item) => TEXT_TYPES.includes(item.type))
      .map((item) => ({
        field: item.field,
        title: item.title,
        type: item.type,
      }));
    return { code: 200, data: { list } };
  }
}
