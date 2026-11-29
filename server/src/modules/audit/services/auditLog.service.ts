import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MongoRepository } from 'typeorm';

import { AuditLog } from 'src/models/auditLog.entity';
import { Logger } from 'src/logger';
import {
  AUDIT_ACTION,
  AUDIT_RESULT,
  AUDIT_TARGET,
} from 'src/enums/audit';

export interface RecordAuditParams {
  action: AUDIT_ACTION;
  targetType: AUDIT_TARGET;
  targetId?: string;
  targetName?: string;
  actorId?: string;
  actor?: string;
  result?: AUDIT_RESULT;
  message?: string;
  detail?: Record<string, any>;
  /** 请求对象：用来取 IP / UA；不传则不记 */
  req?: any;
}

@Injectable()
export class AuditLogService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogRepository: MongoRepository<AuditLog>,
    private readonly logger: Logger,
  ) {}

  /** 从 express request 里取 ip（兼容反代） */
  private pickIp(req: any): string | undefined {
    if (!req) {
      return undefined;
    }
    const forwarded = req.headers?.['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length) {
      return forwarded.split(',')[0].trim().slice(0, 64);
    }
    return (req.ip || req.socket?.remoteAddress || '').slice(0, 64) || undefined;
  }

  /**
   * 记一条审计。
   *
   * 刻意吞掉所有异常：审计写失败不应该让业务操作失败，
   * 但要在服务端日志里留痕，便于发现「审计表写不进去」这种系统性问题。
   */
  async record(params: RecordAuditParams): Promise<void> {
    try {
      const userAgent = params.req?.headers?.['user-agent'];
      const entity = this.auditLogRepository.create({
        action: params.action,
        targetType: params.targetType,
        targetId: params.targetId,
        targetName: params.targetName,
        actorId: params.actorId || params.req?.user?._id?.toString(),
        actor: params.actor || params.req?.user?.username,
        result: params.result || AUDIT_RESULT.SUCCESS,
        message: params.message ? String(params.message).slice(0, 500) : undefined,
        ip: this.pickIp(params.req),
        userAgent:
          typeof userAgent === 'string' ? userAgent.slice(0, 500) : undefined,
        detail: params.detail,
      });
      await this.auditLogRepository.save(entity);
    } catch (error) {
      this.logger.error(
        `写审计日志失败 action=${params.action} target=${params.targetType}/${params.targetId}: ${error?.message}`,
      );
    }
  }

  /** 按问卷筛审计（问卷详情页/统计页用） */
  async listBySurvey({
    surveyId,
    pageNum,
    pageSize,
    action,
  }: {
    surveyId: string;
    pageNum: number;
    pageSize: number;
    action?: string;
  }) {
    const where: Record<string, any> = {
      targetType: AUDIT_TARGET.SURVEY,
      targetId: surveyId,
    };
    if (action) {
      where.action = action;
    }
    const [list, total] = await this.auditLogRepository.findAndCount({
      where,
      take: pageSize,
      skip: (pageNum - 1) * pageSize,
      order: { createdAt: -1 },
    });
    return { list, total };
  }

  /** 按操作人筛审计（「我的操作记录」） */
  async listByActor({
    actorId,
    pageNum,
    pageSize,
    action,
    beginTime,
    endTime,
  }: {
    actorId: string;
    pageNum: number;
    pageSize: number;
    action?: string;
    beginTime?: string;
    endTime?: string;
  }) {
    const where: Record<string, any> = { actorId };
    if (action) {
      where.action = action;
    }
    if (beginTime || endTime) {
      const range: Record<string, any> = {};
      if (beginTime) {
        range.$gte = new Date(beginTime);
      }
      if (endTime) {
        range.$lte = new Date(endTime);
      }
      where.createdAt = range;
    }
    const [list, total] = await this.auditLogRepository.findAndCount({
      where,
      take: pageSize,
      skip: (pageNum - 1) * pageSize,
      order: { createdAt: -1 },
    });
    return { list, total };
  }

  /** 时间范围内某问卷的审计（导出/对账用） */
  async listAllBySurvey(surveyId: string, limit = 2000) {
    return this.auditLogRepository.find({
      where: { targetType: AUDIT_TARGET.SURVEY, targetId: surveyId },
      order: { createdAt: -1 },
      take: limit,
    });
  }

  /**
   * 全站审计（管理员面板用）。
   * 只能按「谁 / 什么动作 / 什么对象类型」筛，不提供全文搜索：
   * 审计表只增不减，全文正则扫描在数据量大时会拖垮数据库。
   */
  async listAll({
    pageNum,
    pageSize,
    action,
    actorId,
    targetType,
  }: {
    pageNum: number;
    pageSize: number;
    action?: string;
    actorId?: string;
    targetType?: string;
  }) {
    const where: Record<string, any> = {};
    if (action) {
      where.action = action;
    }
    if (actorId) {
      where.actorId = actorId;
    }
    if (targetType) {
      where.targetType = targetType;
    }
    const [list, total] = await this.auditLogRepository.findAndCount({
      where,
      take: pageSize,
      skip: (pageNum - 1) * pageSize,
      order: { createdAt: -1 },
    });
    return { list, total };
  }

  /** 某类动作的总次数（概览页统计 AI 调用量之类） */
  async countByAction(action: string) {
    return this.auditLogRepository.count({ action });
  }
}
