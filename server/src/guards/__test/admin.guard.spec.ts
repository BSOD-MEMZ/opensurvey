import { AdminGuard } from '../admin.guard';
import { USER_ROLE } from 'src/enums/user';
import { AuthenticationException } from '../../exceptions/authException';
import { NoPermissionException } from '../../exceptions/noPermissionException';

function contextWithUser(user: any) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as any;
}

describe('AdminGuard', () => {
  const guard = new AdminGuard();

  it('没有登录态时按未授权处理', () => {
    expect(() => guard.canActivate(contextWithUser(null))).toThrow(
      AuthenticationException,
    );
  });

  it('普通用户被拒绝', () => {
    expect(() =>
      guard.canActivate(contextWithUser({ role: USER_ROLE.USER })),
    ).toThrow(NoPermissionException);
  });

  it('老数据没有 role 字段时按普通用户拒绝', () => {
    expect(() => guard.canActivate(contextWithUser({ username: 'old' }))).toThrow(
      NoPermissionException,
    );
  });

  it('管理员放行', () => {
    expect(
      guard.canActivate(contextWithUser({ role: USER_ROLE.ADMIN })),
    ).toBe(true);
  });
});
