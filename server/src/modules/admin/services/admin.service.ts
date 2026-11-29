import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { MongoRepository } from 'typeorm';
import { ObjectId } from 'mongodb';

import { User } from 'src/models/user.entity';
import { SurveyMeta } from 'src/models/surveyMeta.entity';
import { SurveyResponse } from 'src/models/surveyResponse.entity';

import { USER_ROLE, normalizeRole } from 'src/enums/user';
import { RECORD_STATUS } from 'src/enums';
import { HttpException } from 'src/exceptions/httpException';
import { EXCEPTION_CODE } from 'src/enums/exceptionCode';
import { hash256 } from 'src/utils/hash256';
import { Logger } from 'src/logger';
import { AUDIT_ACTION, AUDIT_TARGET } from 'src/enums/audit';

import { UserService } from 'src/modules/auth/services/user.service';
import { ResponseSchemaService } from 'src/modules/surveyResponse/services/responseScheme.service';
import { AuditLogService } from 'src/modules/audit/services/auditLog.service';

/**
 * 管理员面板的业务逻辑。
 *
 * 原则：
 * 1. **所有权限判定在服务端**。前端隐藏入口只是体验，不是安全边界。
 * 2. **不返回密码**。列表和详情统一走 `toUserItem`，只挑白名单字段。
 * 3. **危险操作留痕**。建/改/删用户、归档/删除问卷都写审计日志，出问题能倒查。
 * 4. **不把自己锁死**：不能停用/降级/删除自己，也不能移除最后一名管理员。
 */

export interface AdminUserItem {
  id: string;
  username: string;
  nickname: string;
  avatar: string;
  role: USER_ROLE;
  disabled: boolean;
  createdAt: Date;
  surveyCount: number;
  isSelf: boolean;
}

export interface AdminSurveyItem {
  id: string;
  title: string;
  remark: string;
  surveyPath: string;
  owner: string;
  ownerId: string;
  ownerName: string;
  status: string;
  subStatus: string;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
  responseCount: number;
}

const SURVEY_ACTIONS = ['archive', 'restore', 'completeDelete'] as const;
export type AdminSurveyAction = (typeof SURVEY_ACTIONS)[number];

@Injectable()
export class AdminService implements OnModuleInit {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: MongoRepository<User>,
    @InjectRepository(SurveyMeta)
    private readonly surveyRepository: MongoRepository<SurveyMeta>,
    @InjectRepository(SurveyResponse)
    private readonly responseRepository: MongoRepository<SurveyResponse>,
    private readonly userService: UserService,
    private readonly responseSchemaService: ResponseSchemaService,
    private readonly auditLogService: AuditLogService,
    private readonly configService: ConfigService,
    private readonly logger: Logger,
  ) {}

  /**
   * 启动时按 `OPENSURVEY_ADMIN_USERNAMES` 提升管理员。
   *
   * 只提升**已存在**的账号：注册是开放的，如果按名字「预留」管理员，
   * 别人抢注这个名字就能拿到后台。找不到就只打日志，让人先注册再重启，
   * 或者用 `npm run grant-admin -- <username>`。
   */
  async onModuleInit() {
    await this.bootstrapAdmins();
  }

  private async bootstrapAdmins() {
    const raw = this.configService.get<string>('OPENSURVEY_ADMIN_USERNAMES');
    if (!raw) {
      return;
    }
    const usernames = raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    for (const username of usernames) {
      try {
        const user = await this.userService.getUserByUsername(username);
        if (!user) {
          this.logger.info(
            `[admin] OPENSURVEY_ADMIN_USERNAMES 里的账号 ${username} 还不存在，跳过（先注册再重启）`,
          );
          continue;
        }
        if (normalizeRole(user.role) === USER_ROLE.ADMIN) {
          continue;
        }
        user.role = USER_ROLE.ADMIN;
        // 顺带解停用：手动写进环境变量的管理员不该因为历史停用状态进不来
        user.disabled = false;
        await this.userRepository.save(user);
        this.logger.info(`[admin] 已按环境变量把 ${username} 提升为管理员`);
      } catch (error) {
        // 启动期数据库抖动不应该拖垮整个服务
        this.logger.error(
          `[admin] 提升管理员 ${username} 失败：${error?.message || error}`,
        );
      }
    }
  }

  /* ------------------------------- 概览 ------------------------------- */

  async getOverview() {
    const now = Date.now();
    const sevenDaysAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);

    const [
      userCount,
      adminCount,
      disabledUserCount,
      newUsersLast7d,
      surveyCount,
      publishedSurveyCount,
      responseCount,
      responsesLast7d,
      aiInvokeCount,
    ] = await Promise.all([
      this.userRepository.count(),
      this.userRepository.count({ role: USER_ROLE.ADMIN }),
      this.userRepository.count({ disabled: true }),
      this.userRepository.count({ createdAt: { $gte: sevenDaysAgo } }),
      this.surveyRepository.count({
        isDeleted: { $ne: true },
        isCompleteDeleted: { $ne: true },
      }),
      this.surveyRepository.count({
        isDeleted: { $ne: true },
        isCompleteDeleted: { $ne: true },
        'curStatus.status': RECORD_STATUS.PUBLISHED,
      }),
      this.responseRepository.count(),
      this.responseRepository.count({ createdAt: { $gte: sevenDaysAgo } }),
      this.auditLogService.countByAction(AUDIT_ACTION.AI_INVOKE),
    ]);

    return {
      userCount,
      adminCount,
      disabledUserCount,
      newUsersLast7d,
      surveyCount,
      publishedSurveyCount,
      responseCount,
      responsesLast7d,
      aiInvokeCount,
    };
  }

  /* ------------------------------- 用户 ------------------------------- */

  async listUsers({
    keyword,
    role,
    pageNum,
    pageSize,
    currentUserId,
  }: {
    keyword?: string;
    role?: string;
    pageNum: number;
    pageSize: number;
    currentUserId?: string;
  }): Promise<{ list: AdminUserItem[]; total: number }> {
    const conditions: Record<string, any>[] = [];
    if (keyword) {
      const reg = new RegExp(escapeRegExp(keyword), 'i');
      conditions.push({ $or: [{ username: reg }, { nickname: reg }] });
    }
    if (role === USER_ROLE.ADMIN) {
      conditions.push({ role: USER_ROLE.ADMIN });
    } else if (role === USER_ROLE.USER) {
      // 老数据没有 role 字段，也要算普通用户
      conditions.push({
        $or: [
          { role: USER_ROLE.USER },
          { role: { $exists: false } },
          { role: null },
        ],
      });
    }
    const where = conditions.length ? { $and: conditions } : {};

    const [users, total] = await this.userRepository.findAndCount({
      where,
      skip: (pageNum - 1) * pageSize,
      take: pageSize,
      order: { createdAt: -1 },
    });

    const counts = await this.countSurveysByOwners(users);
    return {
      total,
      list: users.map((user) => this.toUserItem(user, counts, currentUserId)),
    };
  }

  async createUser({
    username,
    password,
    role,
    req,
  }: {
    username: string;
    password: string;
    role?: string;
    req?: any;
  }): Promise<AdminUserItem> {
    const user = await this.userService.createUser({
      username: username.trim(),
      password: password ?? '',
      role: normalizeRole(role),
    });

    await this.auditLogService.record({
      action: AUDIT_ACTION.ADMIN_USER_CREATE,
      targetType: AUDIT_TARGET.USER,
      targetId: user._id.toString(),
      targetName: user.username,
      detail: { role: normalizeRole(user.role) },
      req,
    });

    return this.toUserItem(user, new Map());
  }

  async updateUser({
    userId,
    nickname,
    role,
    password,
    disabled,
    req,
  }: {
    userId: string;
    nickname?: string;
    role?: string;
    password?: string;
    disabled?: boolean;
    req?: any;
  }): Promise<AdminUserItem> {
    const user = await this.getUserOrThrow(userId);
    const isSelf = req?.user?._id?.toString() === userId;

    if (typeof role === 'string') {
      const nextRole = normalizeRole(role);
      if (nextRole !== normalizeRole(user.role)) {
        if (isSelf) {
          throw new HttpException(
            '不能修改自己的角色，请让另一位管理员操作',
            EXCEPTION_CODE.NO_PERMISSION,
          );
        }
        if (nextRole === USER_ROLE.USER) {
          await this.assertNotLastAdmin(user);
        }
        user.role = nextRole;
      }
    }

    if (typeof disabled === 'boolean') {
      if (isSelf && disabled) {
        throw new HttpException(
          '不能停用自己的账号',
          EXCEPTION_CODE.NO_PERMISSION,
        );
      }
      if (disabled) {
        await this.assertNotLastAdmin(user);
      }
      user.disabled = disabled;
    }

    if (typeof password === 'string') {
      user.password = hash256(password);
    }

    if (typeof nickname === 'string') {
      user.nickname = nickname.trim().slice(0, 32);
    }

    await this.userRepository.save(user);

    await this.auditLogService.record({
      action: AUDIT_ACTION.ADMIN_USER_UPDATE,
      targetType: AUDIT_TARGET.USER,
      targetId: userId,
      targetName: user.username,
      detail: {
        role: normalizeRole(user.role),
        disabled: user.disabled === true,
        passwordReset: typeof password === 'string',
      },
      req,
    });

    const counts = await this.countSurveysByOwners([user]);
    return this.toUserItem(user, counts, req?.user?._id?.toString());
  }

  async deleteUser({
    userId,
    deleteSurveys = false,
    req,
  }: {
    userId: string;
    deleteSurveys?: boolean;
    req?: any;
  }): Promise<{ deletedSurveys: number }> {
    const user = await this.getUserOrThrow(userId);
    if (req?.user?._id?.toString() === userId) {
      throw new HttpException(
        '不能删除自己的账号',
        EXCEPTION_CODE.NO_PERMISSION,
      );
    }
    await this.assertNotLastAdmin(user);

    const surveyCount = await this.surveyRepository.count(
      this.ownerSurveyQuery(user),
    );
    if (surveyCount > 0 && !deleteSurveys) {
      throw new HttpException(
        `该用户名下还有 ${surveyCount} 份问卷，请确认勾选「同时删除问卷」后再试`,
        EXCEPTION_CODE.NO_PERMISSION,
      );
    }

    // 一次性打标，避免「只删了前 1000 份」这种半截状态
    const surveys = deleteSurveys
      ? await this.surveyRepository.find({
          where: this.ownerSurveyQuery(user),
          select: ['surveyPath'],
        })
      : [];
    if (surveys.length > 0) {
      await this.surveyRepository.updateMany(this.ownerSurveyQuery(user), {
        $set: {
          isDeleted: true,
          isCompleteDeleted: true,
          deletedAt: new Date(),
          operator: req?.user?.username || 'admin',
          operatorId: req?.user?._id?.toString() || '',
        },
      });
      for (const survey of surveys) {
        if (survey.surveyPath) {
          await this.responseSchemaService.completeDeleteResponseSchema({
            surveyPath: survey.surveyPath,
          });
        }
      }
    }

    await this.userRepository.deleteOne({ _id: new ObjectId(userId) });

    await this.auditLogService.record({
      action: AUDIT_ACTION.ADMIN_USER_DELETE,
      targetType: AUDIT_TARGET.USER,
      targetId: userId,
      targetName: user.username,
      detail: { deletedSurveys: surveys.length },
      req,
    });

    return { deletedSurveys: surveys.length };
  }

  /* ------------------------------- 问卷 ------------------------------- */

  async listSurveys({
    keyword,
    ownerId,
    status,
    includeDeleted = false,
    pageNum,
    pageSize,
  }: {
    keyword?: string;
    ownerId?: string;
    status?: string;
    includeDeleted?: boolean;
    pageNum: number;
    pageSize: number;
  }): Promise<{ list: AdminSurveyItem[]; total: number }> {
    const conditions: Record<string, any>[] = [
      { isCompleteDeleted: { $ne: true } },
    ];
    if (!includeDeleted) {
      conditions.push({ isDeleted: { $ne: true } });
    }
    if (keyword) {
      const reg = new RegExp(escapeRegExp(keyword), 'i');
      conditions.push({
        $or: [
          { title: reg },
          { remark: reg },
          { owner: reg },
          { creator: reg },
          { surveyPath: reg },
        ],
      });
    }
    if (ownerId) {
      // 老问卷可能只有 owner（用户名）、没有 ownerId，按两种键一起查
      let ownerUsername = '';
      try {
        const owner = await this.userService.getUserById(ownerId);
        ownerUsername = owner?.username || '';
      } catch (error) {
        ownerUsername = '';
      }
      conditions.push({
        $or: [
          { ownerId },
          ...(ownerUsername ? [{ owner: ownerUsername }] : []),
        ],
      });
    }
    if (status) {
      conditions.push({ 'curStatus.status': status });
    }

    const [surveys, total] = await this.surveyRepository.findAndCount({
      where: { $and: conditions },
      skip: (pageNum - 1) * pageSize,
      take: pageSize,
      order: { createdAt: -1 },
    });

    const [responseCounts, ownerNames] = await Promise.all([
      this.countResponsesByPaths(
        surveys.map((item) => item.surveyPath).filter(Boolean),
      ),
      this.resolveOwnerNames(surveys),
    ]);

    return {
      total,
      list: surveys.map((survey) => {
        const ownerIdValue = survey.ownerId || '';
        return {
          id: survey._id.toString(),
          title: survey.title || '',
          remark: survey.remark || '',
          surveyPath: survey.surveyPath || '',
          owner: survey.owner || '',
          ownerId: ownerIdValue,
          ownerName:
            ownerNames.get(ownerIdValue) || survey.owner || '（未知用户）',
          status: survey.curStatus?.status || '',
          subStatus: survey.subStatus?.status || '',
          isDeleted: survey.isDeleted === true,
          createdAt: survey.createdAt,
          updatedAt: survey.updatedAt,
          responseCount: responseCounts.get(survey.surveyPath) || 0,
        };
      }),
    };
  }

  async changeSurveyStatus({
    surveyId,
    action,
    req,
  }: {
    surveyId: string;
    action: AdminSurveyAction;
    req?: any;
  }): Promise<void> {
    if (!SURVEY_ACTIONS.includes(action)) {
      throw new HttpException('不支持的操作', EXCEPTION_CODE.PARAMETER_ERROR);
    }
    const survey = await this.getSurveyOrThrow(surveyId);
    await this.markSurvey(survey, action, req);

    await this.auditLogService.record({
      action:
        action === 'completeDelete'
          ? AUDIT_ACTION.ADMIN_SURVEY_DELETE
          : AUDIT_ACTION.ADMIN_SURVEY_UPDATE,
      targetType: AUDIT_TARGET.SURVEY,
      targetId: surveyId,
      targetName: survey.title,
      detail: { action, surveyPath: survey.surveyPath },
      req,
    });
  }

  /* ------------------------------- 审计 ------------------------------- */

  async listAuditLogs({
    action,
    actorId,
    targetType,
    pageNum,
    pageSize,
  }: {
    action?: string;
    actorId?: string;
    targetType?: string;
    pageNum: number;
    pageSize: number;
  }) {
    const { list, total } = await this.auditLogService.listAll({
      action,
      actorId,
      targetType,
      pageNum,
      pageSize,
    });
    return {
      total,
      list: list.map((item) => ({
        id: item._id.toString(),
        action: item.action,
        targetType: item.targetType,
        targetId: item.targetId || '',
        targetName: item.targetName || '',
        actor: item.actor || '',
        actorId: item.actorId || '',
        result: item.result,
        message: item.message || '',
        ip: item.ip || '',
        detail: item.detail || null,
        createdAt: item.createdAt,
      })),
    };
  }

  /* ----------------------------- 内部工具 ----------------------------- */

  private async getUserOrThrow(userId: string): Promise<User> {
    let user: User;
    try {
      user = await this.userService.getUserById(userId);
    } catch (error) {
      // 非法 ObjectId 也应该给「用户不存在」，而不是 500
      user = null;
    }
    if (!user) {
      throw new HttpException('用户不存在', EXCEPTION_CODE.USER_NOT_EXISTS);
    }
    return user;
  }

  private async getSurveyOrThrow(surveyId: string): Promise<SurveyMeta> {
    let survey: SurveyMeta;
    try {
      survey = await this.surveyRepository.findOne({
        where: { _id: new ObjectId(surveyId) },
      });
    } catch (error) {
      survey = null;
    }
    if (!survey) {
      throw new HttpException('问卷不存在', EXCEPTION_CODE.SURVEY_NOT_FOUND);
    }
    return survey;
  }

  /**
   * 不许把最后一名还能用的管理员降级/停用。
   * 否则这台部署就再也没有人能进后台，只能改数据库。
   */
  private async assertNotLastAdmin(user: User) {
    if (normalizeRole(user.role) !== USER_ROLE.ADMIN) {
      return;
    }
    const adminCount = await this.userRepository.count({
      role: USER_ROLE.ADMIN,
      disabled: { $ne: true },
    });
    if (adminCount <= 1) {
      throw new HttpException(
        '系统里至少要保留一名可用管理员',
        EXCEPTION_CODE.NO_PERMISSION,
      );
    }
  }

  /** 用户名下未彻底删除的问卷：新数据看 ownerId，老数据只有 owner（用户名） */
  private ownerSurveyQuery(user: User) {
    return {
      isCompleteDeleted: { $ne: true },
      $or: [
        { ownerId: user._id.toString() },
        ...(user.username ? [{ owner: user.username }] : []),
      ],
    };
  }

  private async markSurvey(
    survey: SurveyMeta,
    action: AdminSurveyAction,
    req?: any,
  ) {
    const operator = req?.user?.username || 'admin';
    const operatorId = req?.user?._id?.toString() || '';

    if (action === 'archive') {
      await this.surveyRepository.updateOne(
        { _id: survey._id },
        {
          $set: {
            isDeleted: true,
            deletedAt: new Date(),
            operator,
            operatorId,
          },
        },
      );
      await this.responseSchemaService.deleteResponseSchema({
        surveyPath: survey.surveyPath,
      });
      return;
    }

    if (action === 'restore') {
      await this.surveyRepository.updateOne(
        { _id: survey._id },
        {
          $set: {
            isDeleted: null,
            deletedAt: null,
            operator,
            operatorId,
          },
        },
      );
      await this.responseSchemaService.recoverResponseSchema({
        surveyPath: survey.surveyPath,
      });
      return;
    }

    // completeDelete：与用户端「彻底删除」保持同一套语义（打标，不物理清答卷）
    await this.surveyRepository.updateOne(
      { _id: survey._id },
      {
        $set: {
          isDeleted: true,
          isCompleteDeleted: true,
          deletedAt: new Date(),
          operator,
          operatorId,
        },
      },
    );
    await this.responseSchemaService.completeDeleteResponseSchema({
      surveyPath: survey.surveyPath,
    });
  }

  /**
   * 批量统计用户名下问卷数。
   *
   * 老数据的问卷只有 `owner`（用户名），新数据才有 `ownerId`，
   * 所以两边都要匹配；聚合一次拿全，避免每行一次 count。
   */
  private async countSurveysByOwners(users: User[]) {
    const counts = new Map<string, number>();
    if (!users.length) {
      return counts;
    }
    const ids = users.map((user) => user._id.toString());
    const usernames = users.map((user) => user.username).filter(Boolean);
    const rows = await this.surveyRepository
      .aggregate([
        {
          $match: {
            isCompleteDeleted: { $ne: true },
            $or: [
              { ownerId: { $in: ids } },
              { owner: { $in: usernames } },
            ],
          },
        },
        {
          $group: {
            _id: { ownerId: '$ownerId', owner: '$owner' },
            count: { $sum: 1 },
          },
        },
      ])
      .toArray();

    const idToName = new Map<string, string>();
    users.forEach((user) => idToName.set(user._id.toString(), user.username));
    rows.forEach((row: any) => {
      const ownerIdValue = row?._id?.ownerId;
      const ownerName = row?._id?.owner;
      const key =
        (ownerIdValue && idToName.has(String(ownerIdValue))
          ? String(ownerIdValue)
          : null) ||
        (ownerName && usernames.includes(String(ownerName))
          ? String(ownerName)
          : null);
      if (!key) {
        return;
      }
      counts.set(key, (counts.get(key) || 0) + (row.count || 0));
    });
    return counts;
  }

  private async countResponsesByPaths(paths: string[]) {
    const counts = new Map<string, number>();
    if (!paths.length) {
      return counts;
    }
    const rows = await this.responseRepository
      .aggregate([
        { $match: { surveyPath: { $in: paths } } },
        { $group: { _id: '$surveyPath', count: { $sum: 1 } } },
      ])
      .toArray();
    rows.forEach((row: any) => {
      if (row?._id) {
        counts.set(String(row._id), row.count || 0);
      }
    });
    return counts;
  }

  private async resolveOwnerNames(surveys: SurveyMeta[]) {
    const names = new Map<string, string>();
    const ids = Array.from(
      new Set(
        surveys
          .map((survey) => survey.ownerId)
          .filter((id) => typeof id === 'string' && /^[0-9a-fA-F]{24}$/.test(id)),
      ),
    );
    if (!ids.length) {
      return names;
    }
    const users = await this.userRepository.find({
      where: { _id: { $in: ids.map((id) => new ObjectId(id)) } },
    });
    users.forEach((user) => {
      names.set(
        user._id.toString(),
        user.nickname || user.username || '（已删除用户）',
      );
    });
    return names;
  }

  private toUserItem(
    user: User,
    counts: Map<string, number>,
    currentUserId?: string,
  ): AdminUserItem {
    const id = user._id.toString();
    return {
      id,
      username: user.username,
      nickname: user.nickname || user.username,
      avatar: user.avatar || '',
      role: normalizeRole(user.role),
      disabled: user.disabled === true,
      createdAt: user.createdAt,
      surveyCount: counts.get(id) || counts.get(user.username) || 0,
      isSelf: !!currentUserId && currentUserId === id,
    };
  }
}

/** 正则里的元字符要转义，否则用户搜 `(` 会直接把查询打挂 */
function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
