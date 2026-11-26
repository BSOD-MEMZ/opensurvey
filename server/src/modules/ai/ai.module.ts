import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AIConfig } from 'src/models/aiConfig.entity';
import { AIClientService } from './services/aiClient.service';
import { AIConfigService } from './services/aiConfig.service';
import { LoggerProvider } from 'src/logger/logger.provider';

/**
 * AI 配置模块。
 *
 * 这里只放「用户自己的 Key 怎么存、怎么读、怎么调模型」。
 * 具体的业务能力（问卷体检 / 数据洞察 / 开放题编码）放在 SurveyModule，
 * 因为它们要用 ResponseSchemaService 和 DataStatisticService ——
 * 那些都在 SurveyModule 里，反向依赖会形成循环。
 *
 * 这样切分的好处：AI 凭据层与业务层互不耦合，将来换服务商只动这一个模块。
 */
@Module({
  imports: [TypeOrmModule.forFeature([AIConfig])],
  providers: [AIClientService, AIConfigService, LoggerProvider],
  exports: [AIClientService, AIConfigService],
})
export class AIModule {}
