import { Entity, Column } from 'typeorm';
import { BaseEntity } from './base.entity';
import {
  MESSAGE_PUSHING_TYPE,
  MESSAGE_PUSHING_HOOK,
} from 'src/enums/messagePushing';

@Entity({ name: 'messagePushingTask' })
export class MessagePushingTask extends BaseEntity {
  @Column()
  name: string;

  @Column()
  type: MESSAGE_PUSHING_TYPE;

  @Column()
  pushAddress: string; // 如果是http推送，则是http的链接

  /**
   * 签名密钥。设置后每次推送会带 X-OpenSurvey-Signature: sha256=<hex>，
   * 接收端用同一密钥对 raw body 做 HMAC-SHA256 校验即可确认来源与完整性。
   */
  @Column({ nullable: true })
  secret?: string;

  /** 失败重试次数（不含首次），默认 2 */
  @Column({ nullable: true })
  retryCount?: number;

  @Column()
  triggerHook: MESSAGE_PUSHING_HOOK;

  @Column('jsonb')
  surveys: Array<string>;

  @Column()
  creatorId: string;

  @Column()
  ownerId: string;

  @Column()
  isDeleted: boolean;

  @Column()
  deletedAt: Date;

  @Column()
  operator: string;

  @Column()
  operatorId: string;
}
