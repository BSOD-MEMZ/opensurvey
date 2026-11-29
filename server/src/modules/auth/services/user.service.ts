import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MongoRepository } from 'typeorm';
import { User } from 'src/models/user.entity';
import { HttpException } from 'src/exceptions/httpException';
import { EXCEPTION_CODE } from 'src/enums/exceptionCode';
import { hash256 } from 'src/utils/hash256';
import { USER_ROLE, normalizeRole } from 'src/enums/user';
import { ObjectId } from 'mongodb';

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: MongoRepository<User>,
  ) {}

  async createUser(userInfo: {
    username: string;
    password: string;
    role?: USER_ROLE;
  }): Promise<User> {
    const existingUser = await this.userRepository.findOne({
      where: { username: userInfo.username },
    });

    if (existingUser) {
      throw new HttpException('该用户已存在', EXCEPTION_CODE.USER_EXISTS);
    }

    const newUser = this.userRepository.create({
      username: userInfo.username,
      password: hash256(userInfo.password),
      role: normalizeRole(userInfo.role),
      disabled: false,
    });

    return this.userRepository.save(newUser);
  }

  async getUser(userInfo: {
    username: string;
    password: string;
  }): Promise<User | undefined> {
    const user = await this.userRepository.findOne({
      where: {
        username: userInfo.username,
        password: hash256(userInfo.password), // Please handle password hashing here
      },
    });

    return user;
  }

  async getUserByUsername(username) {
    const user = await this.userRepository.findOne({
      where: {
        username: username,
      },
    });

    return user;
  }

  async getUserById(id: string) {
    const user = await this.userRepository.findOne({
      where: {
        _id: new ObjectId(id),
      },
    });

    return user;
  }

  async getUserListByUsername({ username, skip, take }) {
    const list = await this.userRepository.find({
      where: {
        username: new RegExp(username),
      },
      skip,
      take,
      select: ['_id', 'username', 'createdAt'],
    });
    return list;
  }

  async getUserListByIds({ idList }) {
    const list = await this.userRepository.find({
      where: {
        _id: {
          $in: idList.map((item) => new ObjectId(item)),
        },
      },
      select: ['_id', 'username', 'createdAt'],
    });
    return list;
  }

  /**
   * 更新个人资料（昵称 / 头像）。
   *
   * 只允许改这两项：`username` 是登录凭据、`password` 走独立接口，
   * 混在一个「保存资料」里容易被顺带改掉。
   */
  async updateProfile({
    userId,
    nickname,
    avatar,
  }: {
    userId: string;
    nickname?: string;
    avatar?: string;
  }): Promise<User> {
    const user = await this.getUserById(userId);
    if (!user) {
      throw new HttpException('用户不存在', EXCEPTION_CODE.USER_NOT_EXISTS);
    }
    if (typeof nickname === 'string') {
      // 昵称可空（回落成 username），但给了就限长，避免撑破列表/顶栏
      user.nickname = nickname.trim().slice(0, 32);
    }
    if (typeof avatar === 'string') {
      user.avatar = avatar.trim().slice(0, 500);
    }
    await this.userRepository.save(user);
    return user;
  }

  /**
   * 修改密码。
   *
   * 必须校验旧密码 —— 只靠 token 就能改密码的话，
   * 一次 XSS 或 token 泄露就能把账号彻底接管。
   */
  async changePassword({
    userId,
    oldPassword,
    newPassword,
  }: {
    userId: string;
    oldPassword: string;
    newPassword: string;
  }): Promise<void> {
    const user = await this.getUserById(userId);
    if (!user) {
      throw new HttpException('用户不存在', EXCEPTION_CODE.USER_NOT_EXISTS);
    }
    if (user.password !== hash256(oldPassword ?? '')) {
      throw new HttpException('原密码不正确', EXCEPTION_CODE.USER_PASSWORD_WRONG);
    }
    user.password = hash256(newPassword ?? '');
    await this.userRepository.save(user);
  }

  /** 对外暴露的用户资料形状：**永远不带 password** */
  toProfile(user: User) {
    const role = normalizeRole(user.role);
    return {
      userId: user._id.toString(),
      username: user.username,
      nickname: user.nickname || user.username,
      avatar: user.avatar || '',
      role,
      isAdmin: role === USER_ROLE.ADMIN,
      disabled: user.disabled === true,
    };
  }
}
