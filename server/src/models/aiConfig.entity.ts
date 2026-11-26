import { Entity, Column } from 'typeorm';
import { BaseEntity } from './base.entity';

/**
 * 用户的 AI 配置。
 *
 * 一个用户一条记录（按 userId 唯一），里面可以存**多个服务商**的配置，
 * 但只有一个处于启用状态 —— 简化前端选择，也避免「到底用哪个」的歧义。
 *
 * 安全：`apiKeyEnc` 存的是 AES-256-GCM 密文（见 utils/aiCrypto.ts），
 * 明文永不落库、永不回传给前端。
 */
@Entity({ name: 'aiConfig' })
export class AIConfig extends BaseEntity {
  @Column()
  userId: string;

  /** 当前启用的服务商预设 id（deepseek / openai / anthropic / custom ...） */
  @Column({ nullable: true })
  activeProvider?: string;

  /**
   * 所有已配置的服务商。
   * 结构：Array<{
   *   provider: string;        预设 id
   *   protocol: string;        openai | anthropic
   *   baseUrl: string;
   *   model: string;
   *   apiKeyEnc: string;       密文
   *   apiKeyLast4: string;     仅用于展示掩码
   *   temperature?: number;
   *   maxTokens?: number;
   *   updatedAt?: string;
   * }>
   */
  @Column('jsonb', { nullable: true })
  providers?: Array<Record<string, any>>;

  /** 全局开关：关掉后所有 AI 入口都不再调用（合规场景需要能一键停用） */
  @Column({ nullable: true })
  enabled?: boolean;

  /**
   * 是否允许把答卷的自由文本发给第三方模型。
   * 默认 false —— 开放题里经常含手机号、姓名，默认外发是不负责任的。
   */
  @Column({ nullable: true })
  allowFreeText?: boolean;
}
