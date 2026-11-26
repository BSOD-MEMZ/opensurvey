import { Entity, Column, BeforeInsert, AfterLoad } from 'typeorm';
import pluginManager from '../securityPlugin/pluginManager';
import { BaseEntity } from './base.entity';

@Entity({ name: 'surveySubmit' })
export class SurveyResponse extends BaseEntity {
  @Column()
  pageId: string;

  @Column()
  surveyPath: string;

  @Column('jsonb')
  data: Record<string, any>;

  @Column()
  diffTime: number;

  @Column()
  clientTime: number;

  @Column('jsonb')
  secretKeys: Array<string>;

  @Column('jsonb')
  optionTextAndId: Record<string, any>;

  @Column()
  channelId: string;

  /** 考试模式下的得分（未开启考试模式时不写入） */
  @Column({ nullable: true })
  score?: number;

  /** 考试模式下每题的对错明细 */
  @Column('jsonb', { nullable: true })
  examDetail?: any;

  /** 作答者标识（浏览器本地生成的 uuid），用于「同一人只能填一次」的判定 */
  @Column({ nullable: true })
  respondentId?: string;

  /**
   * 答卷有效性标记。
   * 研究场景里需要把「乱填 / 机器刷 / 逻辑矛盾」的样本剔出统计，但又要留档可追溯，
   * 所以不删数据，只打标记。true = 已判为无效。
   */
  @Column({ nullable: true })
  isInvalid?: boolean;

  /** 判无效的原因（人工备注或自动检测命中的规则名） */
  @Column({ nullable: true })
  invalidReason?: string;

  /** 标记无效的时间 */
  @Column({ nullable: true })
  invalidatedAt?: Date;

  /** 标记人（用户名），自动检测置为 'system' */
  @Column({ nullable: true })
  invalidatedBy?: string;

  /**
   * 选项随机时的实际展示顺序。
   * 结构：{ [questionField]: [optionHash, ...] }
   * 必须在提交时落库 —— 否则选项随机后无法还原「这个人看到的是哪个顺序」，
   * 数据就不可复现了。
   */
  @Column('jsonb', { nullable: true })
  optionOrder?: Record<string, string[]>;

  /** 来源 IP（数据质量检测要用；属个人信息，需在隐私政策声明） */
  @Column({ nullable: true })
  ip?: string;

  /** 作答设备/浏览器指纹（用于重复填写限制与机器刷检测） */
  @Column({ nullable: true })
  deviceId?: string;

  @BeforeInsert()
  async onDataInsert() {
    return await pluginManager.triggerHook('encryptResponseData', this);
  }

  @AfterLoad()
  async onDataLoaded() {
    return await pluginManager.triggerHook('decryptResponseData', this);
  }
}
