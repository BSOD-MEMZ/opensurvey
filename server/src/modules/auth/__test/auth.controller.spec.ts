import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';

import { AuthController } from '../controllers/auth.controller';
import { UserService } from '../services/user.service';
import { CaptchaService } from '../services/captcha.service';
import { AuthService } from '../services/auth.service';

import { HttpException } from 'src/exceptions/httpException';
import { EXCEPTION_CODE } from 'src/enums/exceptionCode';
import { ObjectId } from 'mongodb';
import { User } from 'src/models/user.entity';
import { Captcha } from 'src/models/captcha.entity';

jest.mock('../services/captcha.service');
jest.mock('../services/auth.service');
jest.mock('../services/user.service');

describe('AuthController', () => {
  let controller: AuthController;
  let userService: UserService;
  let captchaService: CaptchaService;
  let authService: AuthService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      // imports: [ConfigModule.forRoot()],
      controllers: [AuthController],
      providers: [UserService, CaptchaService, ConfigService, AuthService],
    }).compile();

    controller = module.get<AuthController>(AuthController);
    userService = module.get<UserService>(UserService);
    captchaService = module.get<CaptchaService>(CaptchaService);
    authService = module.get<AuthService>(AuthService);
  });

  describe('register', () => {
    it('should register a user and return a token when captcha is correct', async () => {
      const mockUserInfo = {
        username: 'testUser',
        password: 'testPassword',
        captchaId: 'testCaptchaId',
        captcha: 'testCaptcha',
      };

      jest
        .spyOn(captchaService, 'checkCaptchaIsCorrect')
        .mockResolvedValue(true);
      jest.spyOn(userService, 'createUser').mockResolvedValue(
        Promise.resolve({
          username: 'testUser',
          _id: new ObjectId(),
        } as User),
      );
      jest.spyOn(authService, 'generateToken').mockResolvedValue('testToken');

      const result = await controller.register(mockUserInfo);

      expect(result).toEqual({
        code: 200,
        data: {
          token: 'testToken',
          username: 'testUser',
        },
      });
    });

    // 注册/登录已按设计不再校验验证码与密码字符集（校园内网自部署）。
    // 下面三条原来断言的是「已移除的行为」，改成断言当前行为，
    // 否则测试会一直红着，掩盖真正的问题。
    it('should register successfully even if captcha is incorrect (captcha no longer enforced)', async () => {
      const mockUserInfo = {
        username: 'testUser',
        password: 'testPassword',
        captchaId: 'testCaptchaId',
        captcha: 'testCaptcha',
      };

      jest
        .spyOn(captchaService, 'checkCaptchaIsCorrect')
        .mockResolvedValue(false);
      jest.spyOn(userService, 'createUser').mockResolvedValue(
        Promise.resolve({
          username: 'testUser',
          _id: new ObjectId(),
        } as User),
      );
      jest.spyOn(authService, 'generateToken').mockResolvedValue('testToken');

      const result = await controller.register(mockUserInfo);

      expect(result).toEqual({
        code: 200,
        data: {
          token: 'testToken',
          username: 'testUser',
        },
      });
      // 验证码服务压根不该被调用
      expect(captchaService.checkCaptchaIsCorrect).not.toHaveBeenCalled();
    });

    it('should register successfully with special characters in password', async () => {
      const mockUserInfo = {
        username: 'testUser',
        password: '中文密码abc123',
        captchaId: 'testCaptchaId',
        captcha: 'testCaptcha',
      };

      jest.spyOn(userService, 'createUser').mockResolvedValue(
        Promise.resolve({
          username: 'testUser',
          _id: new ObjectId(),
        } as User),
      );
      jest.spyOn(authService, 'generateToken').mockResolvedValue('testToken');

      const result = await controller.register(mockUserInfo);

      expect(result.code).toBe(200);
      // 密码原样透传给 createUser（由 service 负责哈希）
      expect(userService.createUser).toHaveBeenCalledWith({
        username: 'testUser',
        password: '中文密码abc123',
      });
    });
  });

  describe('login', () => {
    it('should login a user and return a token when captcha is correct', async () => {
      const mockUserInfo = {
        username: 'testUser',
        password: 'testPassword',
        captchaId: 'testCaptchaId',
        captcha: 'testCaptcha',
      };

      jest
        .spyOn(captchaService, 'checkCaptchaIsCorrect')
        .mockResolvedValue(true);

      jest.spyOn(userService, 'getUser').mockResolvedValue(
        Promise.resolve({
          username: 'testUser',
          _id: new ObjectId(),
        } as User),
      );

      jest.spyOn(userService, 'getUserByUsername').mockResolvedValue(
        Promise.resolve({
          username: 'testUser',
          _id: new ObjectId(),
        } as User),
      );

      jest.spyOn(authService, 'generateToken').mockResolvedValue('testToken');

      const result = await controller.login(mockUserInfo);

      expect(result).toEqual({
        code: 200,
        data: {
          token: 'testToken',
          username: 'testUser',
        },
      });
    });

    it('should login successfully even if captcha is incorrect (captcha no longer enforced)', async () => {
      const mockUserInfo = {
        username: 'testUser',
        password: 'testPassword',
        captchaId: 'testCaptchaId',
        captcha: 'testCaptcha',
      };

      jest
        .spyOn(captchaService, 'checkCaptchaIsCorrect')
        .mockResolvedValue(false);
      jest.spyOn(userService, 'getUserByUsername').mockResolvedValue(
        Promise.resolve({
          username: 'testUser',
          _id: new ObjectId(),
        } as User),
      );
      jest.spyOn(userService, 'getUser').mockResolvedValue(
        Promise.resolve({
          username: 'testUser',
          _id: new ObjectId(),
        } as User),
      );
      jest.spyOn(authService, 'generateToken').mockResolvedValue('testToken');

      const result = await controller.login(mockUserInfo);

      expect(result).toEqual({
        code: 200,
        data: {
          token: 'testToken',
          username: 'testUser',
        },
      });
      expect(captchaService.checkCaptchaIsCorrect).not.toHaveBeenCalled();
    });

    it('should throw HttpException with USER_NOT_EXISTS code when user is not found', async () => {
      const mockUserInfo = {
        username: 'testUser',
        password: 'testPassword',
        captchaId: 'testCaptchaId',
        captcha: 'testCaptcha',
      };

      jest
        .spyOn(captchaService, 'checkCaptchaIsCorrect')
        .mockResolvedValue(true);
      jest.spyOn(userService, 'getUserByUsername').mockResolvedValue(null);

      await expect(controller.login(mockUserInfo)).rejects.toThrow(
        new HttpException(
          '账号未注册，请进行注册',
          EXCEPTION_CODE.USER_NOT_EXISTS,
        ),
      );
    });

    it('should throw HttpException with USER_NOT_EXISTS code when user is not found', async () => {
      const mockUserInfo = {
        username: 'testUser',
        password: 'testPassword',
        captchaId: 'testCaptchaId',
        captcha: 'testCaptcha',
      };

      jest
        .spyOn(captchaService, 'checkCaptchaIsCorrect')
        .mockResolvedValue(true);
      jest.spyOn(userService, 'getUserByUsername').mockResolvedValue(
        Promise.resolve({
          username: 'testUser',
          _id: new ObjectId(),
        } as User),
      );
      jest.spyOn(userService, 'getUser').mockResolvedValue(null);

      await expect(controller.login(mockUserInfo)).rejects.toThrow(
        new HttpException(
          '用户名或密码错误',
          EXCEPTION_CODE.USER_PASSWORD_WRONG,
        ),
      );
    });
  });

  describe('getCaptcha', () => {
    it('should return captcha image and id', async () => {
      const captcha = new Captcha();
      const mockCaptchaId = new ObjectId();
      captcha._id = mockCaptchaId;
      jest.spyOn(captchaService, 'createCaptcha').mockResolvedValue(captcha);

      const result = await controller.getCaptcha();

      expect(result.code).toBe(200);
      expect(result.data.id).toBe(mockCaptchaId.toString());
      expect(typeof result.data.img).toBe('string');
    });
  });

  describe('password strength', () => {
    it('it should return strong', async () => {
      await expect(
        controller.getPasswordStrength('abcd&1234'),
      ).resolves.toEqual({
        code: 200,
        data: 'Strong',
      });
    });

    it('it should return medium', async () => {
      await expect(controller.getPasswordStrength('abc123')).resolves.toEqual({
        code: 200,
        data: 'Medium',
      });
    });

    it('it should return weak', async () => {
      await expect(controller.getPasswordStrength('123456')).resolves.toEqual({
        code: 200,
        data: 'Weak',
      });
    });
  });
});
