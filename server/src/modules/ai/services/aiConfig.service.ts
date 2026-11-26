import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MongoRepository } from 'typeorm';

import { AIConfig } from 'src/models/aiConfig.entity';
import { Logger } from 'src/logger';
import { AI_PROTOCOL, AI_PROVIDER_PRESETS } from 'src/enums/ai';
import {
  decryptApiKey,
  encryptApiKey,
  maskApiKey,
} from 'src/utils/aiCrypto';
import { AIClientService, type AICallResult } from './aiClient.service';

/** 前端能看到的服务商配置（**不含明文 Key**） */
export interface PublicProviderConfig {
  provider: string;
  protocol: string;
  baseUrl: string;
  model: string;
  /** 尾部 4 位掩码，如 ********abcd */
  apiKeyMask: string;
  hasApiKey: boolean;
  temperature?: number;
  maxTokens?: number;
  updatedAt?: string;
}

export interface PublicAIConfig {
  enabled: boolean;
  activeProvider: string;
  allowFreeText: boolean;
  providers: PublicProviderConfig[];
}

@Injectable()
export class AIConfigService {
  constructor(
    @InjectRepository(AIConfig)
    private readonly aiConfigRepository: MongoRepository<AIConfig>,
    private readonly aiClientService: AIClientService,
    private readonly logger: Logger,
  ) {}

  private async findByUser(userId: string): Promise<AIConfig | null> {
    const list = await this.aiConfigRepository.find({
      where: { userId },
      take: 1,
    });
    return list[0] || null;
  }

  /** 转成前端可见的形状：密文与明文都不出服务端 */
  private toPublic(entity: AIConfig | null): PublicAIConfig {
    if (!entity) {
      return {
        enabled: false,
        activeProvider: '',
        allowFreeText: false,
        providers: [],
      };
    }
    const providers = (entity.providers || []).map((item) => ({
      provider: item.provider,
      protocol: item.protocol,
      baseUrl: item.baseUrl,
      model: item.model,
      apiKeyMask: item.apiKeyLast4
        ? `${'*'.repeat(8)}${item.apiKeyLast4}`
        : '',
      hasApiKey: Boolean(item.apiKeyEnc),
      temperature: item.temperature,
      maxTokens: item.maxTokens,
      updatedAt: item.updatedAt,
    }));
    return {
      enabled: Boolean(entity.enabled),
      activeProvider: entity.activeProvider || '',
      allowFreeText: Boolean(entity.allowFreeText),
      providers,
    };
  }

  async getPublicConfig(userId: string): Promise<PublicAIConfig> {
    return this.toPublic(await this.findByUser(userId));
  }

  /**
   * 保存某个服务商的配置。
   *
   * 关键点：`apiKey` 传空字符串表示「保持原有 Key 不变」。
   * 因为前端只拿到掩码，再次保存表单时不可能把明文回传 ——
   * 如果空值就当成「清空」，用户每改一次模型名就得重新填一次 Key。
   */
  async saveProvider({
    userId,
    provider,
    protocol,
    baseUrl,
    model,
    apiKey,
    temperature,
    maxTokens,
  }: {
    userId: string;
    provider: string;
    protocol?: string;
    baseUrl: string;
    model: string;
    apiKey?: string;
    temperature?: number;
    maxTokens?: number;
  }): Promise<PublicAIConfig> {
    let entity = await this.findByUser(userId);
    if (!entity) {
      entity = this.aiConfigRepository.create({
        userId,
        enabled: true,
        activeProvider: provider,
        allowFreeText: false,
        providers: [],
      });
    }

    const providers = Array.isArray(entity.providers)
      ? [...entity.providers]
      : [];
    const index = providers.findIndex((item) => item.provider === provider);
    const existing = index >= 0 ? providers[index] : null;

    // 空字符串 = 不改 Key
    const keepExistingKey = !apiKey || !String(apiKey).trim();
    const encKey = keepExistingKey
      ? existing?.apiKeyEnc || ''
      : encryptApiKey(String(apiKey).trim(), this.logger);
    const last4 = keepExistingKey
      ? existing?.apiKeyLast4 || ''
      : String(apiKey).trim().slice(-4);

    const preset = AI_PROVIDER_PRESETS.find((item) => item.id === provider);
    const resolvedProtocol =
      protocol || preset?.protocol || AI_PROTOCOL.OPENAI;

    const record = {
      provider,
      protocol: resolvedProtocol,
      baseUrl: String(baseUrl || '').trim().replace(/\/+$/, ''),
      model: String(model || '').trim(),
      apiKeyEnc: encKey,
      apiKeyLast4: last4,
      temperature:
        typeof temperature === 'number' ? temperature : existing?.temperature,
      maxTokens:
        typeof maxTokens === 'number' ? maxTokens : existing?.maxTokens,
      updatedAt: new Date().toISOString(),
    };

    if (index >= 0) {
      providers[index] = record;
    } else {
      providers.push(record);
    }

    entity.providers = providers;
    entity.activeProvider = provider;
    // 首次保存视为启用，之后由用户显式开关
    if (entity.enabled === undefined || entity.enabled === null) {
      entity.enabled = true;
    }
    await this.aiConfigRepository.save(entity);
    return this.toPublic(entity);
  }

  /** 删除某个服务商的配置（连带把 Key 一起丢掉） */
  async removeProvider({
    userId,
    provider,
  }: {
    userId: string;
    provider: string;
  }): Promise<PublicAIConfig> {
    const entity = await this.findByUser(userId);
    if (!entity) {
      return this.toPublic(null);
    }
    entity.providers = (entity.providers || []).filter(
      (item) => item.provider !== provider,
    );
    if (entity.activeProvider === provider) {
      entity.activeProvider = entity.providers[0]?.provider || '';
    }
    await this.aiConfigRepository.save(entity);
    return this.toPublic(entity);
  }

  /** 全局开关与合规选项 */
  async updateSettings({
    userId,
    enabled,
    activeProvider,
    allowFreeText,
  }: {
    userId: string;
    enabled?: boolean;
    activeProvider?: string;
    allowFreeText?: boolean;
  }): Promise<PublicAIConfig> {
    let entity = await this.findByUser(userId);
    if (!entity) {
      entity = this.aiConfigRepository.create({
        userId,
        enabled: false,
        activeProvider: '',
        allowFreeText: false,
        providers: [],
      });
    }
    if (typeof enabled === 'boolean') {
      entity.enabled = enabled;
    }
    if (typeof activeProvider === 'string') {
      entity.activeProvider = activeProvider;
    }
    if (typeof allowFreeText === 'boolean') {
      entity.allowFreeText = allowFreeText;
    }
    await this.aiConfigRepository.save(entity);
    return this.toPublic(entity);
  }

  /**
   * 取「可用的调用凭据」。
   * 业务侧只调这个 —— 不用关心 Key 是加密存的还是怎么来的。
   */
  async resolveCredential(userId: string): Promise<{
    protocol: string;
    baseUrl: string;
    model: string;
    apiKey: string;
    temperature?: number;
    maxTokens?: number;
    allowFreeText: boolean;
  }> {
    const entity = await this.findByUser(userId);
    if (!entity) {
      throw new Error('尚未配置 AI 服务，请先到「AI 设置」里填入 API Key');
    }
    if (!entity.enabled) {
      throw new Error('AI 功能已被停用，请到「AI 设置」里重新开启');
    }
    const provider = entity.activeProvider;
    if (!provider) {
      throw new Error('未选择启用的 AI 服务商');
    }
    const record = (entity.providers || []).find(
      (item) => item.provider === provider,
    );
    if (!record) {
      throw new Error('当前启用的服务商缺少配置，请重新保存');
    }
    const apiKey = decryptApiKey(record.apiKeyEnc, this.logger);
    const preset = AI_PROVIDER_PRESETS.find((item) => item.id === provider);
    if (!apiKey && (preset?.keyRequired ?? true)) {
      throw new Error('该服务商需要 API Key，但读取失败或未填写，请重新保存密钥');
    }
    if (!record.baseUrl || !record.model) {
      throw new Error('接口地址或模型名为空，请到「AI 设置」里补全');
    }
    return {
      protocol: record.protocol || preset?.protocol || AI_PROTOCOL.OPENAI,
      baseUrl: record.baseUrl,
      model: record.model,
      apiKey,
      temperature: record.temperature,
      maxTokens: record.maxTokens,
      allowFreeText: Boolean(entity.allowFreeText),
    };
  }

  /** 业务调用入口：解析凭据 + 发起请求 */
  async call({
    userId,
    system,
    user,
    temperature,
    maxTokens,
  }: {
    userId: string;
    system?: string;
    user: string;
    temperature?: number;
    maxTokens?: number;
  }): Promise<AICallResult> {
    const credential = await this.resolveCredential(userId);
    return this.aiClientService.call({
      protocol: credential.protocol,
      baseUrl: credential.baseUrl,
      apiKey: credential.apiKey,
      model: credential.model,
      system,
      user,
      temperature: temperature ?? credential.temperature,
      maxTokens: maxTokens ?? credential.maxTokens,
    });
  }
}
