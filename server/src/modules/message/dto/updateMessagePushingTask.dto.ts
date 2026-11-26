import { ApiProperty } from '@nestjs/swagger';
import Joi from 'joi';
import {
  MESSAGE_PUSHING_TYPE,
  MESSAGE_PUSHING_HOOK,
} from 'src/enums/messagePushing';

export class UpdateMessagePushingTaskDto {
  @ApiProperty({ description: '任务名称', required: false })
  name?: string;

  @ApiProperty({ description: '任务类型' })
  type?: MESSAGE_PUSHING_TYPE;

  @ApiProperty({ description: '推送的http链接' })
  pushAddress?: string;

  @ApiProperty({ description: '触发时机' })
  triggerHook?: MESSAGE_PUSHING_HOOK;

  @ApiProperty({ description: '绑定的问卷id', required: false })
  surveys?: string[];

  @ApiProperty({ description: '签名密钥（空字符串表示取消签名）', required: false })
  secret?: string;

  @ApiProperty({ description: '失败重试次数', required: false })
  retryCount?: number;

  /** 更新接口的校验：全部可选，但不能出现未知字段带来的越权写入 */
  static validate(data) {
    return Joi.object({
      name: Joi.string().allow(null),
      type: Joi.string().allow(null),
      pushAddress: Joi.string().allow(null),
      triggerHook: Joi.string().allow(null),
      surveys: Joi.array().items(Joi.string()).allow(null),
      secret: Joi.string().allow(null, '').max(128),
      retryCount: Joi.number().min(0).max(5).allow(null),
    }).validate(data);
  }
}
