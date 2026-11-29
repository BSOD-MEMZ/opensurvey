import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { MongoRepository } from 'typeorm';
import { ObjectId } from 'mongodb';

import { AdminService } from '../services/admin.service';
import { User } from 'src/models/user.entity';
import { SurveyMeta } from 'src/models/surveyMeta.entity';
import { SurveyResponse } from 'src/models/surveyResponse.entity';
import { UserService } from 'src/modules/auth/services/user.service';
import { ResponseSchemaService } from 'src/modules/surveyResponse/services/responseScheme.service';
import { AuditLogService } from 'src/modules/audit/services/auditLog.service';
import { Logger } from 'src/logger';
import { USER_ROLE } from 'src/enums/user';
import { HttpException } from 'src/exceptions/httpException';

/**
 * TypeORM 的 MongoRepository.aggregate 用的是它自带的 AggregationCursor 类型，
 * 和 mongodb 包里的同名类型不兼容 —— 这里直接用 ReturnType 取它期望的类型。
 */
type AggregateCursor = ReturnType<MongoRepository<unknown>['aggregate']>;

function cursor(rows: unknown[]): AggregateCursor {
  return {
    toArray: jest.fn().mockResolvedValue(rows),
  } as unknown as AggregateCursor;
}

function buildUser(overrides: Partial<User> = {}): User {
  return {
    _id: new ObjectId(),
    username: 'alice',
    password: 'hashed',
    role: USER_ROLE.USER,
    disabled: false,
    createdAt: new Date(),
    ...overrides,
  } as User;
}

describe('AdminService', () => {
  let service: AdminService;
  let userRepository: MongoRepository<User>;
  let surveyRepository: MongoRepository<SurveyMeta>;
  let responseRepository: MongoRepository<SurveyResponse>;
  let userService: UserService;
  let responseSchemaService: ResponseSchemaService;
  let auditLogService: AuditLogService;
  let configService: ConfigService;
  let logger: Logger;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminService,
        {
          provide: getRepositoryToken(User),
          useValue: {
            count: jest.fn(),
            find: jest.fn(),
            findAndCount: jest.fn(),
            save: jest.fn(),
            deleteOne: jest.fn(),
            aggregate: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(SurveyMeta),
          useValue: {
            count: jest.fn(),
            find: jest.fn(),
            findOne: jest.fn(),
            findAndCount: jest.fn(),
            updateOne: jest.fn(),
            updateMany: jest.fn(),
            aggregate: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(SurveyResponse),
          useValue: {
            count: jest.fn(),
            aggregate: jest.fn(),
          },
        },
        {
          provide: UserService,
          useValue: {
            getUserById: jest.fn(),
            getUserByUsername: jest.fn(),
            createUser: jest.fn(),
          },
        },
        {
          provide: ResponseSchemaService,
          useValue: {
            deleteResponseSchema: jest.fn(),
            recoverResponseSchema: jest.fn(),
            completeDeleteResponseSchema: jest.fn(),
          },
        },
        {
          provide: AuditLogService,
          useValue: {
            record: jest.fn(),
            listAll: jest.fn(),
            countByAction: jest.fn().mockResolvedValue(0),
          },
        },
        {
          provide: ConfigService,
          useValue: { get: jest.fn() },
        },
        {
          provide: Logger,
          useValue: { info: jest.fn(), error: jest.fn() },
        },
      ],
    }).compile();

    service = module.get<AdminService>(AdminService);
    userRepository = module.get(getRepositoryToken(User));
    surveyRepository = module.get(getRepositoryToken(SurveyMeta));
    responseRepository = module.get(getRepositoryToken(SurveyResponse));
    userService = module.get(UserService);
    responseSchemaService = module.get(ResponseSchemaService);
    auditLogService = module.get(AuditLogService);
    configService = module.get(ConfigService);
    logger = module.get(Logger);
  });

  describe('onModuleInit / bootstrapAdmins', () => {
    it('把环境变量里已存在的账号提升为管理员，找不到的只记日志', async () => {
      const alice = buildUser({ username: 'alice' });
      jest.spyOn(configService, 'get').mockReturnValue('alice,ghost');
      jest
        .spyOn(userService, 'getUserByUsername')
        .mockImplementation(async (username: string) =>
          username === 'alice' ? alice : null,
        );
      jest.spyOn(userRepository, 'save').mockImplementation(async (u) => u as User);

      await service.onModuleInit();

      expect(alice.role).toBe(USER_ROLE.ADMIN);
      expect(userRepository.save).toHaveBeenCalledTimes(1);
      expect(logger.info).toHaveBeenCalledWith(
        expect.stringContaining('ghost'),
      );
    });

    it('没配置环境变量时不查库', async () => {
      jest.spyOn(configService, 'get').mockReturnValue('');
      await service.onModuleInit();
      expect(userService.getUserByUsername).not.toHaveBeenCalled();
    });
  });

  describe('listUsers', () => {
    it('老数据没有 role 时按普通用户返回，并标记 isSelf', async () => {
      const legacyUser = buildUser({ role: undefined });
      jest
        .spyOn(userRepository, 'findAndCount')
        .mockResolvedValue([[legacyUser], 1]);
      jest.spyOn(surveyRepository, 'aggregate').mockReturnValue(cursor([]));

      const result = await service.listUsers({
        pageNum: 1,
        pageSize: 20,
        currentUserId: legacyUser._id.toString(),
      });

      expect(result.total).toBe(1);
      expect(result.list[0].role).toBe(USER_ROLE.USER);
      expect(result.list[0].isSelf).toBe(true);
      expect(result.list[0]).not.toHaveProperty('password');
    });
  });

  describe('updateUser', () => {
    it('不能把自己降级', async () => {
      const admin = buildUser({ role: USER_ROLE.ADMIN });
      jest.spyOn(userService, 'getUserById').mockResolvedValue(admin);

      await expect(
        service.updateUser({
          userId: admin._id.toString(),
          role: USER_ROLE.USER,
          req: { user: { _id: admin._id, username: 'alice' } },
        }),
      ).rejects.toThrow(HttpException);
    });

    it('不能把最后一名管理员降级', async () => {
      const admin = buildUser({ role: USER_ROLE.ADMIN });
      jest.spyOn(userService, 'getUserById').mockResolvedValue(admin);
      jest.spyOn(userRepository, 'count').mockResolvedValue(1);

      await expect(
        service.updateUser({
          userId: admin._id.toString(),
          role: USER_ROLE.USER,
          req: { user: { _id: new ObjectId(), username: 'other-admin' } },
        }),
      ).rejects.toThrow('系统里至少要保留一名可用管理员');
    });

    it('重置密码时写哈希、不写明文，并留审计', async () => {
      const user = buildUser();
      jest.spyOn(userService, 'getUserById').mockResolvedValue(user);
      jest.spyOn(userRepository, 'save').mockImplementation(async (u) => u as User);
      jest.spyOn(surveyRepository, 'aggregate').mockReturnValue(cursor([]));

      await service.updateUser({
        userId: user._id.toString(),
        password: 'new-secret',
        req: { user: { _id: new ObjectId(), username: 'admin' } },
      });

      expect(user.password).not.toBe('new-secret');
      expect(user.password).toHaveLength(64);
      expect(auditLogService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          detail: expect.objectContaining({ passwordReset: true }),
        }),
      );
    });
  });

  describe('deleteUser', () => {
    it('名下有问卷且没勾选一起删除时拒绝', async () => {
      const user = buildUser();
      jest.spyOn(userService, 'getUserById').mockResolvedValue(user);
      jest.spyOn(surveyRepository, 'count').mockResolvedValue(3);

      await expect(
        service.deleteUser({
          userId: user._id.toString(),
          req: { user: { _id: new ObjectId(), username: 'admin' } },
        }),
      ).rejects.toThrow('份问卷');
    });

    it('勾选一起删除时批量归档问卷并删除账号', async () => {
      const user = buildUser();
      jest.spyOn(userService, 'getUserById').mockResolvedValue(user);
      jest.spyOn(surveyRepository, 'count').mockResolvedValue(1);
      jest
        .spyOn(surveyRepository, 'find')
        .mockResolvedValue([{ surveyPath: 'p1' } as any]);
      jest.spyOn(surveyRepository, 'updateMany').mockResolvedValue({} as any);
      jest.spyOn(userRepository, 'deleteOne').mockResolvedValue({} as any);

      const result = await service.deleteUser({
        userId: user._id.toString(),
        deleteSurveys: true,
        req: { user: { _id: new ObjectId(), username: 'admin' } },
      });

      expect(result.deletedSurveys).toBe(1);
      expect(surveyRepository.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ $or: expect.any(Array) }),
        { $set: expect.objectContaining({ isCompleteDeleted: true }) },
      );
      expect(
        responseSchemaService.completeDeleteResponseSchema,
      ).toHaveBeenCalledWith({ surveyPath: 'p1' });
      expect(userRepository.deleteOne).toHaveBeenCalled();
    });
  });

  describe('listSurveys', () => {
    it('带上答卷数与所有者昵称', async () => {
      const owner = buildUser({ nickname: '小明' });
      const survey = {
        _id: new ObjectId(),
        title: '问卷',
        surveyPath: 'path-1',
        owner: 'alice',
        ownerId: owner._id.toString(),
        curStatus: { status: 'published' },
        subStatus: { status: '' },
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any;
      jest
        .spyOn(surveyRepository, 'findAndCount')
        .mockResolvedValue([[survey], 1]);
      jest
        .spyOn(responseRepository, 'aggregate')
        .mockReturnValue(cursor([{ _id: 'path-1', count: 7 }]));
      jest.spyOn(userRepository, 'find').mockResolvedValue([owner]);

      const result = await service.listSurveys({ pageNum: 1, pageSize: 20 });

      expect(result.list[0].responseCount).toBe(7);
      expect(result.list[0].ownerName).toBe('小明');
      expect(result.list[0].status).toBe('published');
    });
  });

  describe('changeSurveyStatus', () => {
    it('归档时同时删掉公开页 schema', async () => {
      const survey = {
        _id: new ObjectId(),
        title: '问卷',
        surveyPath: 'path-1',
      } as any;
      jest.spyOn(surveyRepository, 'findOne').mockResolvedValue(survey);
      jest.spyOn(surveyRepository, 'updateOne').mockResolvedValue({} as any);

      await service.changeSurveyStatus({
        surveyId: survey._id.toString(),
        action: 'archive',
      });

      expect(surveyRepository.updateOne).toHaveBeenCalledWith(
        { _id: survey._id },
        { $set: expect.objectContaining({ isDeleted: true }) },
      );
      expect(responseSchemaService.deleteResponseSchema).toHaveBeenCalledWith({
        surveyPath: 'path-1',
      });
      expect(auditLogService.record).toHaveBeenCalled();
    });
  });
});
