import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MongoRepository } from 'typeorm';
import { randomBytes } from 'crypto';

import { ShareResult } from 'src/models/shareResult.entity';
import { ResponseSchema } from 'src/models/responseSchema.entity';
import { ResponseSchemaService } from 'src/modules/surveyResponse/services/responseScheme.service';
import { DataStatisticService } from './dataStatistic.service';
import { QUESTION_TYPE } from 'src/enums/question';
import { DataItem } from 'src/interfaces/survey';

/** 可以公开统计结果的题型（不暴露自由文本，避免泄露个人信息） */
const PUBLIC_STAT_TYPES: string[] = [
  QUESTION_TYPE.RADIO,
  QUESTION_TYPE.CHECKBOX,
  QUESTION_TYPE.BINARY_CHOICE,
  QUESTION_TYPE.VOTE,
  QUESTION_TYPE.SELECT,
  QUESTION_TYPE.IMAGE_RADIO,
  QUESTION_TYPE.IMAGE_CHECKBOX,
  QUESTION_TYPE.RADIO_STAR,
  QUESTION_TYPE.RADIO_NPS,
  QUESTION_TYPE.PROPORTION,
  QUESTION_TYPE.SORT,
  QUESTION_TYPE.MATRIX_RADIO,
  QUESTION_TYPE.MATRIX_SCALE,
  QUESTION_TYPE.MATRIX_CHECKBOX,
  QUESTION_TYPE.SLIDER,
];

@Injectable()
export class ShareResultService {
  constructor(
    @InjectRepository(ShareResult)
    private readonly shareResultRepository: MongoRepository<ShareResult>,
    private readonly responseSchemaService: ResponseSchemaService,
    private readonly dataStatisticService: DataStatisticService,
  ) {}

  /** 生成一个不可猜的 token（16 字节 = 32 位十六进制） */
  private createToken(): string {
    return randomBytes(16).toString('hex');
  }

  async getBySurveyId(surveyId: string): Promise<ShareResult | null> {
    const list = await this.shareResultRepository.find({
      where: { surveyId },
      order: { createdAt: -1 },
      take: 1,
    });
    return list[0] || null;
  }

  /** 开启 / 更新分享配置。每次改都换新 token 会把旧链接打死，所以只在「第一次开启」时生成。 */
  async upsert({
    surveyId,
    surveyPath,
    password,
    allowDetail,
    title,
    creatorId,
    creator,
    regenerateToken,
  }: {
    surveyId: string;
    surveyPath?: string;
    password?: string;
    allowDetail?: boolean;
    title?: string;
    creatorId?: string;
    creator?: string;
    regenerateToken?: boolean;
  }): Promise<ShareResult> {
    const existing = await this.getBySurveyId(surveyId);
    if (existing) {
      existing.enabled = true;
      existing.password = password === undefined ? existing.password : password;
      existing.allowDetail =
        allowDetail === undefined ? existing.allowDetail : allowDetail;
      existing.title = title === undefined ? existing.title : title;
      if (surveyPath) {
        existing.surveyPath = surveyPath;
      }
      if (regenerateToken) {
        existing.token = this.createToken();
      }
      return this.shareResultRepository.save(existing);
    }
    const entity = this.shareResultRepository.create({
      surveyId,
      surveyPath: surveyPath || '',
      token: this.createToken(),
      enabled: true,
      password: password || '',
      allowDetail: Boolean(allowDetail),
      title: title || '',
      creatorId,
      creator,
    });
    return this.shareResultRepository.save(entity);
  }

  /** 关闭分享（保留 token 记录，重新开启时链接还能用） */
  async disable(surveyId: string) {
    const existing = await this.getBySurveyId(surveyId);
    if (!existing) {
      return null;
    }
    existing.enabled = false;
    return this.shareResultRepository.save(existing);
  }

  /** 按 token 找分享配置 */
  async getByToken(token: string): Promise<ShareResult | null> {
    const list = await this.shareResultRepository.find({
      where: { token },
      take: 1,
    });
    return list[0] || null;
  }

  /**
   * 公开结果页的统计数据。
   *
   * 三条安全约束（公开页面必须守住）：
   *   1. 只出「能枚举选项」的题型统计，自由文本题（填空/多行）一律不出 ——
   *      否则任何人都可能从公开页读到别人填的手机号、身份证。
   *   2. 只有聚合结果，不出任何一份答卷的明细。
   *   3. 关闭的分享、密码不匹配的一律拒绝。
   */
  async buildPublicResult({
    token,
    password,
  }: {
    token: string;
    password?: string;
  }) {
    const share = await this.getByToken(token);
    if (!share || !share.enabled) {
      return { error: 'NOT_FOUND' as const };
    }
    if (share.password) {
      if (!password || password !== share.password) {
        return { error: 'NEED_PASSWORD' as const, title: share.title };
      }
    }

    const responseSchema: ResponseSchema =
      await this.responseSchemaService.getResponseSchemaByPageId(
        share.surveyId,
      );
    if (!responseSchema) {
      return { error: 'NOT_FOUND' as const };
    }

    const dataList: DataItem[] =
      responseSchema?.code?.dataConf?.dataList || [];
    const statList = dataList.filter((item) =>
      PUBLIC_STAT_TYPES.includes(item.type),
    );
    const aggregation = await this.dataStatisticService.aggregationStatisAll({
      surveyId: share.surveyId,
      dataList: statList,
      onlyValid: true,
    });

    // shapeAggregation 的形状是 { field, title, type, data: { aggregation, submitionCount } }
    // submissionCount 就是参与统计的有效答卷量，取任意一题都行
    const first = aggregation[0] as any;
    const responseCount = Number(first?.data?.submitionCount) || 0;

    return {
      error: null,
      data: {
        title: share.title || responseSchema.title,
        surveyPath: responseSchema.surveyPath,
        allowDetail: Boolean(share.allowDetail),
        // 问卷说明（不含题目正文的自由文本）
        totalQuestions: dataList.length,
        statCount: statList.length,
        responseCount,
        questions: aggregation.map((item: any) => ({
          field: item.field,
          title: item.title,
          type: item.type,
          submitionCount: Number(item.data?.submitionCount) || 0,
          summary: item.data?.summary ?? null,
          aggregation: item.data?.aggregation || [],
        })),
        generatedAt: new Date(),
      },
    };
  }
}
