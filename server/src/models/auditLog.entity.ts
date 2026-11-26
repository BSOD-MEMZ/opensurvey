import { Entity, Column } from 'typeorm';
import { BaseEntity } from './base.entity';

/**
 * 操作日志（审计）。
 *
 * 记什么：谁、什么时候、对哪份问卷/哪条数据、做了什么、结果如何、从哪来。
 * 不记什么：答卷内容明文、密码、token —— 审计表本身不该成为新的数据泄露面。
 *
 * 写入策略：业务代码调用 AuditLogService.record()，内部吞掉异常 ——
 * 审计失败不能反过来让业务失败。
 */
@Entity({ name: 'auditLog' })
export class AuditLog extends BaseEntity {
  /** 操作类型，见 AUDIT_ACTION */
  @Column()
  action: string;

  /** 目标类型：survey / response / channel / user / group */
  @Column()
  targetType: string;

  /** 目标 id（问卷 id / 答卷 id …） */
  @Column({ nullable: true })
  targetId?: string;

  /** 目标的人类可读名字（问卷标题等），方便日志页直接展示 */
  @Column({ nullable: true })
  targetName?: string;

  /** 操作者 userId */
  @Column({ nullable: true })
  actorId?: string;

  /** 操作者用户名 */
  @Column({ nullable: true })
  actor?: string;

  /** 结果：success / failed */
  @Column()
  result: string;

  /** 失败原因或补充说明 */
  @Column({ nullable: true })
  message?: string;

  /** 来源 IP */
  @Column({ nullable: true })
  ip?: string;

  /** User-Agent（截断到 500 字符） */
  @Column({ nullable: true })
  userAgent?: string;

  /** 结构化补充信息（如删除了几条答卷、导出多少行） */
  @Column('jsonb', { nullable: true })
  detail?: Record<string, any>;
}
