import {
  Controller,
  Get,
  HttpCode,
  Query,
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
import { ResponseSchemaService } from '../../surveyResponse/services/responseScheme.service';
import { CrossAnalysisService } from '../services/crossAnalysis.service';

@ApiTags('survey')
@ApiBearerAuth()
@Controller('/api/survey/cross')
export class CrossAnalysisController {
  constructor(
    private readonly responseSchemaService: ResponseSchemaService,
    private readonly crossAnalysisService: CrossAnalysisService,
    private readonly logger: Logger,
  ) {}

  /** 可做交叉分析的题目清单 */
  @Get('/questions')
  @HttpCode(200)
  @UseGuards(SurveyGuard)
  @SetMetadata('surveyId', 'query.surveyId')
  @SetMetadata('surveyPermission', [SURVEY_PERMISSION.SURVEY_RESPONSE_MANAGE])
  @UseGuards(Authentication)
  async questions(@Query() queryInfo) {
    const { value, error } = Joi.object({
      surveyId: Joi.string().required(),
    }).validate(queryInfo);
    if (error) {
      this.logger.error(error.message);
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const responseSchema =
      await this.responseSchemaService.getResponseSchemaByPageId(
        value.surveyId,
      );
    const list = this.crossAnalysisService.getCrossableQuestions(responseSchema);
    return { code: 200, data: { list } };
  }

  /** 交叉分析：行 × 列 + 卡方 */
  @Get('/analysis')
  @HttpCode(200)
  @UseGuards(SurveyGuard)
  @SetMetadata('surveyId', 'query.surveyId')
  @SetMetadata('surveyPermission', [SURVEY_PERMISSION.SURVEY_RESPONSE_MANAGE])
  @UseGuards(Authentication)
  async analysis(@Query() queryInfo) {
    const { value, error } = Joi.object({
      surveyId: Joi.string().required(),
      rowField: Joi.string().required(),
      colField: Joi.string().required(),
      onlyValid: Joi.boolean().default(true),
    }).validate(queryInfo);
    if (error) {
      this.logger.error(error.message);
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const responseSchema =
      await this.responseSchemaService.getResponseSchemaByPageId(
        value.surveyId,
      );
    try {
      const data = await this.crossAnalysisService.crossAnalysis({
        surveyId: value.surveyId,
        rowField: value.rowField,
        colField: value.colField,
        responseSchema,
        onlyValid: value.onlyValid,
      });
      return { code: 200, data };
    } catch (err) {
      this.logger.error(err.message);
      throw new HttpException(err.message, EXCEPTION_CODE.PARAMETER_ERROR);
    }
  }
}
