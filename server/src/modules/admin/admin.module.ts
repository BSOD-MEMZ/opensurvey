import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { User } from 'src/models/user.entity';
import { SurveyMeta } from 'src/models/surveyMeta.entity';
import { SurveyResponse } from 'src/models/surveyResponse.entity';

import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { SurveyResponseModule } from '../surveyResponse/surveyResponse.module';

import { AdminController } from './controllers/admin.controller';
import { AdminService } from './services/admin.service';

import { LoggerProvider } from 'src/logger/logger.provider';

/**
 * 管理员面板。
 *
 * 复用现有的 UserService / ResponseSchemaService / AuditLogService，
 * 不复制一份「用户增删改」——密码哈希、问卷回收站语义都必须与用户端一致，
 * 否则后台删掉的问卷在用户端可能还看得见。
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([User, SurveyMeta, SurveyResponse]),
    ConfigModule,
    AuthModule,
    AuditModule,
    SurveyResponseModule,
  ],
  controllers: [AdminController],
  providers: [AdminService, LoggerProvider],
})
export class AdminModule {}
