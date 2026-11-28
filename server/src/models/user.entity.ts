import { Entity, Column } from 'typeorm';
import { BaseEntity } from './base.entity';

@Entity({ name: 'user' })
export class User extends BaseEntity {
  @Column()
  username: string;

  @Column()
  password: string;

  /**
   * 昵称：只用于界面展示，登录仍用 `username`。
   * 老数据没有这个字段（`nullable`），读取时统一兜底成 username。
   */
  @Column({ nullable: true })
  nickname?: string;

  /**
   * 头像地址。存的是上传后拿到的 URL（本地上传走 `/api/file/upload`），
   * 为空时前端回落到内置的 `/imgs/avatar.webp`。
   */
  @Column({ nullable: true })
  avatar?: string;
}
