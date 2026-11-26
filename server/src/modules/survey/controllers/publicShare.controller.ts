import { Controller, Get, HttpCode, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import * as Joi from 'joi';

import { HttpException } from 'src/exceptions/httpException';
import { EXCEPTION_CODE } from 'src/enums/exceptionCode';
import { Logger } from 'src/logger';
import { ShareResultService } from '../services/shareResult.service';

/**
 * 公开结果页（**不需要登录**）。
 *
 * 只暴露两件事：问卷标题 + 选择题类的聚合统计。
 * 不出任何一份答卷明细，也不出自由文本题的答案 —— 这是公开页的红线。
 */
@ApiTags('share')
@Controller('/api/share')
export class PublicShareController {
  constructor(
    private readonly shareResultService: ShareResultService,
    private readonly logger: Logger,
  ) {}

  /** 分享页基础信息（先探一下需不需要密码） */
  @Get('/:token/info')
  @HttpCode(200)
  async info(@Param('token') token: string) {
    if (!token || token.length < 8) {
      throw new HttpException('链接无效', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const share = await this.shareResultService.getByToken(token);
    if (!share || !share.enabled) {
      throw new HttpException('分享已关闭或链接无效', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    return {
      code: 200,
      data: {
        title: share.title || '',
        needPassword: Boolean(share.password),
        allowDetail: Boolean(share.allowDetail),
      },
    };
  }

  /** 公开统计结果 */
  @Get('/:token/result')
  @HttpCode(200)
  async result(@Param('token') token: string, @Query() queryInfo) {
    const { value, error } = Joi.object({
      password: Joi.string().allow('', null).max(64),
    }).validate(queryInfo);
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const res = await this.shareResultService.buildPublicResult({
      token,
      password: value.password || '',
    });
    if (res.error === 'NOT_FOUND') {
      throw new HttpException('分享已关闭或链接无效', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    if (res.error === 'NEED_PASSWORD') {
      throw new HttpException('需要访问密码', EXCEPTION_CODE.NO_PERMISSION);
    }
    return { code: 200, data: res.data };
  }
}
