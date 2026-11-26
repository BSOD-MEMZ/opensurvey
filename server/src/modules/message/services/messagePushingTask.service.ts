import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MongoRepository } from 'typeorm';
import { MessagePushingTask } from 'src/models/messagePushingTask.entity';
import { MESSAGE_PUSHING_HOOK } from 'src/enums/messagePushing';
import { CreateMessagePushingTaskDto } from '../dto/createMessagePushingTask.dto';
import { UpdateMessagePushingTaskDto } from '../dto/updateMessagePushingTask.dto';
import { ObjectId } from 'mongodb';
import { MESSAGE_PUSHING_TYPE } from 'src/enums/messagePushing';
import { MessagePushingLogService } from './messagePushingLog.service';
import { httpPost } from 'src/utils/request';
import { createHmac } from 'crypto';

@Injectable()
export class MessagePushingTaskService {
  constructor(
    @InjectRepository(MessagePushingTask)
    private readonly messagePushingTaskRepository: MongoRepository<MessagePushingTask>,
    private readonly messagePushingLogService: MessagePushingLogService,
  ) {}

  async create(
    createMessagePushingTaskDto: CreateMessagePushingTaskDto & {
      ownerId: string;
    },
  ): Promise<MessagePushingTask> {
    const createdTask = this.messagePushingTaskRepository.create(
      createMessagePushingTaskDto,
    );
    createdTask.creatorId = createdTask.ownerId;
    if (!createdTask.surveys) {
      createdTask.surveys = [];
    }
    return await this.messagePushingTaskRepository.save(createdTask);
  }

  async findAll({
    surveyId,
    hook,
    ownerId,
  }: {
    surveyId?: string;
    hook?: MESSAGE_PUSHING_HOOK;
    ownerId?: string;
  }): Promise<MessagePushingTask[]> {
    const where: Record<string, any> = {
      isDeleted: {
        $ne: true,
      },
    };
    if (surveyId) {
      where.surveys = {
        $all: [surveyId],
      };
    }
    if (hook) {
      where.triggerHook = hook;
    }
    if (ownerId) {
      where.ownerId = ownerId;
    }
    return await this.messagePushingTaskRepository.find({
      where,
    });
  }

  findOne({
    id,
    ownerId,
  }: {
    id: string;
    ownerId: string;
  }): Promise<MessagePushingTask> {
    return this.messagePushingTaskRepository.findOne({
      where: {
        ownerId,
        _id: new ObjectId(id),
        isDeleted: {
          $ne: true,
        },
      },
    });
  }

  async update({
    ownerId,
    id,
    updateData,
  }: {
    ownerId: string;
    id: string;
    updateData: UpdateMessagePushingTaskDto;
  }): Promise<MessagePushingTask> {
    const existingTask = await this.messagePushingTaskRepository.findOne({
      where: {
        ownerId,
        _id: new ObjectId(id),
      },
    });
    if (!existingTask) {
      throw new Error(`Message pushing task with id ${id} not found.`);
    }
    const updatedTask = Object.assign(existingTask, updateData);
    return await this.messagePushingTaskRepository.save(updatedTask);
  }

  async remove({
    id,
    operator,
    operatorId,
  }: {
    id: string;
    operator: string;
    operatorId: string;
  }) {
    return this.messagePushingTaskRepository.updateOne(
      {
        _id: new ObjectId(id),
      },
      {
        $set: {
          isDeleted: true,
          operator,
          operatorId,
          deletedAt: new Date(),
        },
      },
    );
  }

  async surveyAuthorizeTask({
    taskId,
    surveyId,
    ownerId,
  }: {
    taskId: string;
    surveyId: string;
    ownerId: string;
  }) {
    return this.messagePushingTaskRepository.updateOne(
      {
        _id: new ObjectId(taskId),
        surveys: { $nin: [surveyId] },
        ownerId,
      },
      {
        $push: {
          surveys: surveyId as never,
        },
        $set: {
          updatedAt: new Date(),
        },
      },
    );
  }

  /**
   * 计算 HMAC-SHA256 签名。
   *
   * 签名对象是**序列化后的 JSON 字符串**（和实际发出去的 body 完全一致），
   * 接收端拿到 raw body 后按同样方式算一遍比对即可。
   */
  private signPayload(payload: string, secret: string) {
    return createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
  }

  /** 单次推送（带签名） */
  private async pushOnce({
    task,
    sendData,
  }: {
    task: MessagePushingTask;
    sendData: any;
  }) {
    const payload = JSON.stringify(sendData);
    const headers: Record<string, string> = {};
    if (task.secret) {
      headers['X-OpenSurvey-Signature'] = `sha256=${this.signPayload(payload, task.secret)}`;
      headers['X-OpenSurvey-Timestamp'] = String(Date.now());
      headers['X-OpenSurvey-Event'] =
        task.triggerHook || MESSAGE_PUSHING_HOOK.RESPONSE_INSERTED;
    }
    // 传 payload 字符串而不是对象：避免 httpPost 里再 stringify 一次导致
    // 「签名的字符串」和「发出去的字符串」不一致
    return httpPost({
      url: task.pushAddress,
      body: JSON.parse(payload),
      headers,
    });
  }

  /**
   * 推送一条答卷数据（带重试）。
   *
   * 重试策略：只在「网络异常」和「5xx」时重试，指数退避（0 / 1s / 3s）。
   * 4xx 不重试 —— 那是接收端明确拒绝（地址错、鉴权失败），重试只会加重对方负担。
   */
  async runResponseDataPush({ surveyId, sendData }) {
    try {
      // 数据推送
      const messagePushingTasks = await this.findAll({
        surveyId,
        hook: MESSAGE_PUSHING_HOOK.RESPONSE_INSERTED,
      });

      if (
        !Array.isArray(messagePushingTasks) ||
        messagePushingTasks.length === 0
      ) {
        return;
      }

      for (const task of messagePushingTasks) {
        if (task.type !== MESSAGE_PUSHING_TYPE.HTTP) {
          continue;
        }
        const maxRetry = Number.isFinite(task.retryCount)
          ? Number(task.retryCount)
          : 2;
        const backoff = [0, 1000, 3000, 6000, 10000];

        for (let attempt = 0; attempt <= maxRetry; attempt++) {
          if (attempt > 0) {
            await new Promise((resolve) =>
              setTimeout(resolve, backoff[Math.min(attempt, backoff.length - 1)]),
            );
          }
          try {
            const res = await this.pushOnce({ task, sendData });
            const ok = res.ok !== false && res.status < 400;
            await this.messagePushingLogService.createPushingLog({
              taskId: task._id.toString(),
              request: sendData,
              response: res.body ?? res,
              status: res.status,
            });
            if (ok) {
              break; // 成功，不再重试
            }
            if (res.status && res.status < 500) {
              break; // 4xx 不重试
            }
          } catch (error) {
            await this.messagePushingLogService.createPushingLog({
              taskId: task._id.toString(),
              request: sendData,
              response: { error: error.message, attempt: attempt + 1 },
              status: error.status || 0,
            });
          }
        }
      }
    } catch (error) {
      // 推送是旁路能力，失败不能影响答卷入库
    }
  }
}
