import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import * as Joi from 'joi';

import { Authentication } from 'src/guards/authentication.guard';
import { HttpException } from 'src/exceptions/httpException';
import { EXCEPTION_CODE } from 'src/enums/exceptionCode';
import { Logger } from 'src/logger';
import { AI_PROVIDER_PRESETS } from 'src/enums/ai';
import { AIConfigService } from '../services/aiConfig.service';
import { AIAnalysisService } from '../services/aiAnalysis.service';

/**
 * AI 设置：每个用户自己的 API Key。
 *
 * 安全约束：所有出参都经过 `toPublic()`，**任何接口都不会回传明文 Key**，
 * 前端只能看到尾部 4 位掩码。
 */
@ApiTags('ai')
@ApiBearerAuth()
@Controller('/api/ai/config')
export class AIConfigController {
  constructor(
    private readonly aiConfigService: AIConfigService,
    private readonly aiAnalysisService: AIAnalysisService,
    private readonly logger: Logger,
  ) {}

  /** 内置服务商预设（公开信息，不含任何密钥） */
  @Get('/presets')
  @HttpCode(200)
  presets() {
    return { code: 200, data: AI_PROVIDER_PRESETS };
  }

  /** 当前用户的 AI 配置（Key 只出掩码） */
  @Get('')
  @HttpCode(200)
  @UseGuards(Authentication)
  async getConfig(@Req() req) {
    const data = await this.aiConfigService.getPublicConfig(
      req.user._id.toString(),
    );
    return { code: 200, data };
  }

  /** 保存某个服务商的配置 */
  @Post('/provider')
  @HttpCode(200)
  @UseGuards(Authentication)
  async saveProvider(@Body() reqBody, @Req() req) {
    const { value, error } = Joi.object({
      provider: Joi.string().required(),
      protocol: Joi.string().valid('openai', 'anthropic').allow(null, ''),
      baseUrl: Joi.string().required().max(500),
      model: Joi.string().required().max(120),
      // 允许空串：表示「保持原有 Key 不变」，前端拿不到明文，不可能回填
      apiKey: Joi.string().allow(null, '').max(500),
      temperature: Joi.number().min(0).max(2).allow(null),
      maxTokens: Joi.number().min(16).max(32000).allow(null),
    }).validate(reqBody);
    if (error) {
      this.logger.error(error.message);
      throw new HttpException(
        `参数有误：${error.message}`,
        EXCEPTION_CODE.PARAMETER_ERROR,
      );
    }
    // baseUrl 只允许 http/https，挡住 file:// 之类的怪协议
    if (!/^https?:\/\//i.test(value.baseUrl.trim())) {
      throw new HttpException(
        '接口地址必须以 http:// 或 https:// 开头',
        EXCEPTION_CODE.PARAMETER_ERROR,
      );
    }
    const data = await this.aiConfigService.saveProvider({
      userId: req.user._id.toString(),
      provider: value.provider,
      protocol: value.protocol || undefined,
      baseUrl: value.baseUrl,
      model: value.model,
      apiKey: value.apiKey || '',
      temperature: value.temperature ?? undefined,
      maxTokens: value.maxTokens ?? undefined,
    });
    return { code: 200, data };
  }

  /** 删除某个服务商配置（Key 一并丢弃） */
  @Post('/provider/remove')
  @HttpCode(200)
  @UseGuards(Authentication)
  async removeProvider(@Body() reqBody, @Req() req) {
    const { value, error } = Joi.object({
      provider: Joi.string().required(),
    }).validate(reqBody);
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const data = await this.aiConfigService.removeProvider({
      userId: req.user._id.toString(),
      provider: value.provider,
    });
    return { code: 200, data };
  }

  /** 全局开关 / 启用哪个服务商 / 是否允许外发自由文本 */
  @Post('/settings')
  @HttpCode(200)
  @UseGuards(Authentication)
  async updateSettings(@Body() reqBody, @Req() req) {
    const { value, error } = Joi.object({
      enabled: Joi.boolean().allow(null),
      activeProvider: Joi.string().allow(null, ''),
      allowFreeText: Joi.boolean().allow(null),
    }).validate(reqBody);
    if (error) {
      throw new HttpException('参数有误', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const data = await this.aiConfigService.updateSettings({
      userId: req.user._id.toString(),
      enabled: value.enabled ?? undefined,
      activeProvider: value.activeProvider ?? undefined,
      allowFreeText: value.allowFreeText ?? undefined,
    });
    return { code: 200, data };
  }

  /**
   * 连通性测试。
   *
   * 失败是**预期内**的结果（Key 填错了），所以用 200 + ok:false 回，
   * 让前端把具体原因显示在表单里，而不是弹一个系统故障的红条。
   */
  @Post('/ping')
  @HttpCode(200)
  @UseGuards(Authentication)
  async ping(@Req() req) {
    try {
      const data = await this.aiAnalysisService.ping({
        userId: req.user._id.toString(),
      });
      return { code: 200, data };
    } catch (error) {
      this.logger.info(`AI 连通性测试失败：${error?.message}`);
      return {
        code: 200,
        data: { ok: false, message: error?.message || '调用失败' },
      };
    }
  }
}
