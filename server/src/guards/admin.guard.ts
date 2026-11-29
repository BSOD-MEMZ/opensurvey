import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';

import { AuthenticationException } from '../exceptions/authException';
import { NoPermissionException } from '../exceptions/noPermissionException';
import { USER_ROLE, normalizeRole } from 'src/enums/user';

/**
 * 管理员守卫。
 *
 * 必须挂在 `Authentication` **后面**：它不解析 token，只看 `request.user`。
 * 这样只有一个真相来源 —— `Authentication` 已经从数据库回查过用户，
 * 角色变更（提升/降级/停用）下一次请求立刻生效。
 *
 * 不用 `SetMetadata('role')` 那种装饰器方案：当前只有「管理员 / 非管理员」
 * 两种身份，加一层反射元数据只会让「哪个接口到底要什么权限」更难看清。
 */
@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    if (!request.user) {
      throw new AuthenticationException('请登录');
    }
    if (normalizeRole(request.user.role) !== USER_ROLE.ADMIN) {
      throw new NoPermissionException('需要管理员权限');
    }
    return true;
  }
}
