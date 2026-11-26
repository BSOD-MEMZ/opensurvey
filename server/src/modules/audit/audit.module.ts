import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuditLog } from 'src/models/auditLog.entity';
import { AuditLogService } from './services/auditLog.service';
import { LoggerProvider } from 'src/logger/logger.provider';

/**
 * 只提供 AuditLogService，不挂控制器。
 *
 * 原因：审计查询接口要复用 SurveyGuard（它依赖 CollaboratorService / SurveyMetaService），
 * 而这两个服务都在 SurveyModule 里 —— 如果把控制器放这里，就得 reverse import SurveyModule，
 * 形成循环依赖。所以控制器放 SurveyModule，本模块只负责实体 + 写日志的服务。
 */
@Module({
  imports: [TypeOrmModule.forFeature([AuditLog])],
  providers: [AuditLogService, LoggerProvider],
  exports: [AuditLogService],
})
export class AuditModule {}
