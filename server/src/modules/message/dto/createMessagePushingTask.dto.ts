import { ApiProperty } from '@nestjs/swagger';
import Joi from 'joi';
import {
  MESSAGE_PUSHING_TYPE,
  MESSAGE_PUSHING_HOOK,
} from 'src/enums/messagePushing';

export class CreateMessagePushingTaskDto {
  @ApiProperty({ description: '任务名称', required: true })
  name: string;

  @ApiProperty({ description: '任务类型', required: false, default: 'http' })
  type?: MESSAGE_PUSHING_TYPE;

  @ApiProperty({ description: '推送的http链接', required: true })
  pushAddress: string;

  @ApiProperty({
    description: '触发时机',
    required: false,
    default: 'response_inserted',
  })
  triggerHook?: MESSAGE_PUSHING_HOOK;

  @ApiProperty({
    description: '绑定的问卷id，初始可以为空后续再绑定',
    required: false,
    default: [],
  })
  surveys?: string[];

  @ApiProperty({
    description:
      '签名密钥（可选）。设置后推送会带 X-OpenSurvey-Signature 头，接收端可做 HMAC-SHA256 校验',
    required: false,
  })
  secret?: string;

  @ApiProperty({ description: '失败重试次数（不含首次），默认 2', required: false })
  retryCount?: number;

  static validate(data) {
    return Joi.object({
      name: Joi.string().required(),
      type: Joi.string().allow(null).default(MESSAGE_PUSHING_TYPE.HTTP),
      pushAddress: Joi.string().required(),
      triggerHook: Joi.string()
        .allow(null)
        .default(MESSAGE_PUSHING_HOOK.RESPONSE_INSERTED),
      surveys: Joi.array().items(Joi.string()).allow(null).default([]),
      secret: Joi.string().allow(null, '').max(128).default(''),
      retryCount: Joi.number().min(0).max(5).allow(null).default(2),
    }).validate(data);
  }
}
