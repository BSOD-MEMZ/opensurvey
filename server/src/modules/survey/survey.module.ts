import { Module } from '@nestjs/common';

import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerProvider } from 'src/logger/logger.provider';

import { SurveyResponseModule } from '../surveyResponse/surveyResponse.module';
import { AuthModule } from '../auth/auth.module';
import { FileModule } from '../file/file.module';
import { AuditModule } from '../audit/audit.module';
import { AIModule } from '../ai/ai.module';

import { DataStatisticController } from './controllers/dataStatistic.controller';
import { SurveyController } from './controllers/survey.controller';
import { SurveyHistoryController } from './controllers/surveyHistory.controller';
import { SurveyMetaController } from './controllers/surveyMeta.controller';
import { SurveyUIController } from './controllers/surveyUI.controller';
import { DownloadTaskController } from './controllers/downloadTask.controller';
import { SessionController } from './controllers/session.controller';
import { SurveyGroupController } from './controllers/surveyGroup.controller';
import { RecycleBinController } from './controllers/recycleBin.controller';
import { SurveyResponseManageController } from './controllers/surveyResponseManage.controller';
import { AuditLogController } from '../audit/controllers/auditLog.controller';
import { CrossAnalysisController } from './controllers/crossAnalysis.controller';
import { ShareResultController } from './controllers/shareResult.controller';
import { PublicShareController } from './controllers/publicShare.controller';
import { AIAnalysisController } from '../ai/controllers/aiAnalysis.controller';
import { AIConfigController } from '../ai/controllers/aiConfig.controller';
import { ResponseExportController } from './controllers/responseExport.controller';

import { SurveyConf } from 'src/models/surveyConf.entity';
import { SurveyHistory } from 'src/models/surveyHistory.entity';
import { SurveyMeta } from 'src/models/surveyMeta.entity';
import { SurveyResponse } from 'src/models/surveyResponse.entity';
import { SurveyGroup } from 'src/models/surveyGroup.entity';
import { Word } from 'src/models/word.entity';
import { Collaborator } from 'src/models/collaborator.entity';
import { DownloadTask } from 'src/models/downloadTask.entity';

import { PluginManagerProvider } from 'src/securityPlugin/pluginManager.provider';
import { DataStatisticService } from './services/dataStatistic.service';
import { SurveyConfService } from './services/surveyConf.service';
import { SurveyHistoryService } from './services/surveyHistory.service';
import { SurveyMetaService } from './services/surveyMeta.service';
import { ContentSecurityService } from './services/contentSecurity.service';
import { CollaboratorService } from './services/collaborator.service';
import { SurveyResponseManageService } from './services/surveyResponseManage.service';
import { CrossAnalysisService } from './services/crossAnalysis.service';
import { ShareResultService } from './services/shareResult.service';
import { AIAnalysisService } from '../ai/services/aiAnalysis.service';

import { Counter } from 'src/models/counter.entity';
import { CounterService } from '../surveyResponse/services/counter.service';
import { FileService } from '../file/services/file.service';
import { DownloadTaskService } from './services/downloadTask.service';
import { SessionService } from './services/session.service';
import { SurveyGroupService } from './services/surveyGroup.service';
import { Session } from 'src/models/session.entity';
import { ShareResult } from 'src/models/shareResult.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SurveyMeta,
      SurveyConf,
      SurveyHistory,
      SurveyResponse,
      Word,
      Collaborator,
      Counter,
      DownloadTask,
      Session,
      SurveyGroup,
      ShareResult,
    ]),
    ConfigModule,
    SurveyResponseModule,
    AuthModule,
    FileModule,
    AuditModule,
    // AI 能力要用 AIConfigService（Key 加密存储 + 调模型），
    // 所以拿 AIModule 导出的服务；业务侧拼装放在本模块
    AIModule,
  ],
  controllers: [
    DataStatisticController,
    SurveyController,
    SurveyHistoryController,
    SurveyMetaController,
    SurveyUIController,
    DownloadTaskController,
    SessionController,
    SurveyGroupController,
    RecycleBinController,
    SurveyResponseManageController,
    AuditLogController,
    CrossAnalysisController,
    ShareResultController,
    PublicShareController,
    ResponseExportController,
    AIAnalysisController,
    AIConfigController,
  ],
  providers: [
    DataStatisticService,
    SurveyHistoryService,
    SurveyConfService,
    SurveyMetaService,
    PluginManagerProvider,
    ContentSecurityService,
    CollaboratorService,
    LoggerProvider,
    CounterService,
    DownloadTaskService,
    FileService,
    SessionService,
    SurveyGroupService,
    SurveyResponseManageService,
    CrossAnalysisService,
    ShareResultService,
    AIAnalysisService,
  ],
})
export class SurveyModule {}
