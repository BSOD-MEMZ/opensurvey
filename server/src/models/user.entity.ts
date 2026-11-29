import { Entity, Column } from 'typeorm';
import { BaseEntity } from './base.entity';
import { USER_ROLE } from '../enums/user';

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

  /**
   * 角色：`admin` / `user`。
   *
   * 老数据没有这个字段 —— 读取侧必须用 `normalizeRole` 兜底，
   * 不能直接 `if (user.role)`：历史上所有用户都是普通用户。
   * 提权只走两条路：启动时按 `OPENSURVEY_ADMIN_USERNAMES` 自动提升，
   * 或管理员在面板里操作；没有「注册时选角色」这回事。
   */
  @Column({ nullable: true })
  role?: USER_ROLE;

  /**
   * 是否停用。停用后不能登录，已签发的 token 也会在鉴权时被拒
   * （`AuthService.verifyToken` 每次都回查用户）。
   */
  @Column({ nullable: true })
  disabled?: boolean;
}
