import {
  Controller,
  Get,
  HttpCode,
  Post,
  Body,
  Query,
  SetMetadata,
  Req,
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
import { ResponseSchemaService } from '../../surveyResponse/services/responseScheme.service';
import { ShareResultService } from '../services/shareResult.service';

/**
 * 作者侧：开关 / 配置（需要登录 + 问卷配置权限）
 */
@ApiTags('survey')
@ApiBearerAuth()
@Controller('/api/survey/share')
export class ShareResultController {
  constructor(
    private readonly responseSchemaService: ResponseSchemaService,
    private readonly shareResultService: ShareResultService,
    private readonly logger: Logger,
  ) {}

  /** 当前分享配置 */
  @Get('/info')
  @HttpCode(200)
  @UseGuards(SurveyGuard)
  @SetMetadata('surveyId', 'query.surveyId')
  @SetMetadata('surveyPermission', [SURVEY_PERMISSION.SURVEY_CONF_MANAGE])
  @UseGuards(Authentication)
  async info(@Query() queryInfo) {
    const { value, error } = Joi.object({
      surveyId: Joi.string().required(),
    }).validate(queryInfo);
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const share = await this.shareResultService.getBySurveyId(value.surveyId);
    return {
      code: 200,
      data: share
        ? {
            enabled: Boolean(share.enabled),
            token: share.token,
            password: share.password || '',
            allowDetail: Boolean(share.allowDetail),
            title: share.title || '',
          }
        : {
            enabled: false,
            token: '',
            password: '',
            allowDetail: false,
            title: '',
          },
    };
  }

  /** 开启 / 更新分享 */
  @Post('/update')
  @HttpCode(200)
  @UseGuards(SurveyGuard)
  @SetMetadata('surveyId', 'body.surveyId')
  @SetMetadata('surveyPermission', [SURVEY_PERMISSION.SURVEY_CONF_MANAGE])
  @UseGuards(Authentication)
  async update(@Body() reqBody, @Req() req) {
    const { value, error } = Joi.object({
      surveyId: Joi.string().required(),
      enabled: Joi.boolean().default(true),
      password: Joi.string().allow('', null).max(64),
      allowDetail: Joi.boolean().allow(null),
      title: Joi.string().allow('', null).max(120),
      regenerateToken: Joi.boolean().allow(null).default(false),
    }).validate(reqBody);
    if (error) {
      this.logger.error(error.message);
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }

    if (!value.enabled) {
      await this.shareResultService.disable(value.surveyId);
      return { code: 200, data: { enabled: false } };
    }

    const responseSchema =
      await this.responseSchemaService.getResponseSchemaByPageId(
        value.surveyId,
      );

    const share = await this.shareResultService.upsert({
      surveyId: value.surveyId,
      surveyPath: responseSchema?.surveyPath,
      password: value.password === null ? '' : value.password,
      allowDetail: Boolean(value.allowDetail),
      title: value.title === null ? '' : value.title,
      creatorId: req.user?._id?.toString(),
      creator: req.user?.username,
      regenerateToken: Boolean(value.regenerateToken),
    });

    return {
      code: 200,
      data: {
        enabled: true,
        token: share.token,
        password: share.password || '',
        allowDetail: Boolean(share.allowDetail),
        title: share.title || '',
      },
    };
  }
}
