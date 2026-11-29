import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { sign, verify, SignOptions } from 'jsonwebtoken';
import { StringValue } from 'ms';
import { UserService } from './user.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly configService: ConfigService,
    private readonly userService: UserService,
  ) {}
  async generateToken({ _id, username }: { _id: string; username: string }) {
    const secret = this.configService.get<string>('OPENSURVEY_JWT_SECRET');
    const expiresIn: StringValue = this.configService.get<StringValue>(
      'OPENSURVEY_JWT_EXPIRES_IN',
    );
    const signOptions: SignOptions = {
      expiresIn,
    };
    return sign({ _id, username }, secret, signOptions);
  }

  async verifyToken(token: string) {
    let decoded;
    try {
      decoded = verify(
        token,
        this.configService.get<string>('OPENSURVEY_JWT_SECRET'),
      );
    } catch (err) {
      throw new Error('用户凭证错误');
    }
    const user = await this.userService.getUserByUsername(decoded.username);
    if (!user) {
      throw new Error('用户不存在');
    }
    // 每次鉴权都回查用户，所以「停用」能立刻生效，不用等 token 过期
    if (user.disabled === true) {
      throw new Error('账号已被停用');
    }
    return user;
  }
}
