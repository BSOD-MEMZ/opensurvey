import { Entity, Column } from 'typeorm';
import { BaseEntity } from './base.entity';

/**
 * 公开结果页的分享配置。
 *
 * 独立成一张表而不是塞进问卷 schema，原因有两个：
 *   1. 开关 / 改密码不需要重新发布问卷（schema 是发布时快照）
 *   2. 按 token 反查问卷只需要一张小表 + 一个索引，不必扫 surveyPublish
 */
@Entity({ name: 'shareResult' })
export class ShareResult extends BaseEntity {
  @Column()
  surveyId: string;

  /** 问卷路径（渲染页跳转用） */
  @Column({ nullable: true })
  surveyPath?: string;

  /** 分享 token（URL 里那串随机码） */
  @Column()
  token: string;

  /** 是否开启 */
  @Column()
  enabled: boolean;

  /** 访问密码（空 = 不需要） */
  @Column({ nullable: true })
  password?: string;

  /** 是否允许看答题明细（默认 false，只出统计） */
  @Column({ nullable: true })
  allowDetail?: boolean;

  /** 展示标题，空则用问卷标题 */
  @Column({ nullable: true })
  title?: string;

  @Column({ nullable: true })
  creatorId?: string;

  @Column({ nullable: true })
  creator?: string;
}
