import {
  Controller,
  Get,
  HttpCode,
  Query,
  Res,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import * as Joi from 'joi';
import moment from 'moment';

import { Authentication } from 'src/guards/authentication.guard';
import { SurveyGuard } from 'src/guards/survey.guard';
import { SURVEY_PERMISSION } from 'src/enums/surveyPermission';
import { HttpException } from 'src/exceptions/httpException';
import { EXCEPTION_CODE } from 'src/enums/exceptionCode';
import { Logger } from 'src/logger';
import { ResponseSchemaService } from '../../surveyResponse/services/responseScheme.service';
import { SurveyResponseManageService } from '../services/surveyResponseManage.service';
import { buildResponseDocx } from '../utils/responseDocx';

/**
 * 单份答卷导出（Word / PDF 里的 Word 版）。
 *
 * 走直接下载而不是「下载任务」：单份答卷很小，当场生成比排队更快，
 * 用户体验也好（点一下就存下来，不用再去下载中心找）。
 */
@ApiTags('survey')
@ApiBearerAuth()
@Controller('/api/survey/response')
export class ResponseExportController {
  constructor(
    private readonly responseSchemaService: ResponseSchemaService,
    private readonly surveyResponseManageService: SurveyResponseManageService,
    private readonly logger: Logger,
  ) {}

  @Get('/export/word')
  @HttpCode(200)
  @UseGuards(SurveyGuard)
  @SetMetadata('surveyId', 'query.surveyId')
  @SetMetadata('surveyPermission', [SURVEY_PERMISSION.SURVEY_RESPONSE_MANAGE])
  @UseGuards(Authentication)
  async exportWord(@Query() queryInfo, @Res() res) {
    const { value, error } = Joi.object({
      surveyId: Joi.string().required(),
      id: Joi.string().required(),
    }).validate(queryInfo);
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }

    const responseSchema =
      await this.responseSchemaService.getResponseSchemaByPageId(
        value.surveyId,
      );
    const detail = await this.surveyResponseManageService.getDetail({
      surveyId: value.surveyId,
      id: value.id,
      responseSchema,
    });
    if (!detail) {
      throw new HttpException('答卷不存在', EXCEPTION_CODE.PARAMETER_ERROR);
    }

    // 考试明细按 field 索引，便于给每道题补分数
    const examDetailList: any[] =
      (detail as any).examDetail?.detail ||
      (Array.isArray((detail as any).examDetail)
        ? (detail as any).examDetail
        : []);
    const examMap = new Map<string, any>();
    for (const item of examDetailList) {
      if (item?.field) {
        examMap.set(item.field, item);
      }
    }

    const items = (detail.items || []).map((item: any) => {
      const exam = examMap.get(item.field);
      return {
        title: item.title,
        type: item.type,
        answerText: item.text,
        score: exam ? exam.score : null,
        fullScore: exam ? exam.fullScore : null,
        correct: exam ? exam.correct : null,
      };
    });

    const buffer = await buildResponseDocx({
      surveyTitle: responseSchema?.title || '',
      responseId: detail.id,
      submittedAt: detail.createdAt
        ? moment(detail.createdAt).format('YYYY-MM-DD HH:mm:ss')
        : '',
      durationSeconds: detail.diffTime || 0,
      channelId: detail.channelId,
      respondentId: (detail as any).respondentId,
      isInvalid: (detail as any).isInvalid,
      invalidReason: (detail as any).invalidReason,
      examScore: (detail as any).score,
      examFullScore: (detail as any).examDetail?.fullScore,
      items,
    });

    const filename = encodeURIComponent(
      `答卷-${responseSchema?.title || value.surveyId}-${value.id}.docx`,
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="response.docx"; filename*=UTF-8''${filename}`,
    );
    res.setHeader('Content-Length', String(buffer.length));
    res.end(buffer);
  }
}
