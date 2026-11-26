import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MongoRepository } from 'typeorm';
import { ResponseSchema } from 'src/models/responseSchema.entity';
import { DownloadTask } from 'src/models/downloadTask.entity';
import { ObjectId } from 'mongodb';
import { ResponseSchemaService } from 'src/modules/surveyResponse/services/responseScheme.service';
import { SurveyResponse } from 'src/models/surveyResponse.entity';
import { DataStatisticService } from './dataStatistic.service';
import { load } from 'cheerio';
import { get } from 'lodash';
import { FileService } from 'src/modules/file/services/file.service';
import { Logger } from 'src/logger';
import moment from 'moment';
import { DOWNLOAD_TASK_STATUS } from 'src/enums/downloadTaskStatus';
import { toCsv, toSav, toXlsx, type ExportTable } from '../utils/exportFile';

/** 一次导出最多取多少份答卷（防止把服务端内存打爆） */
const EXPORT_MAX_ROWS = 200000;
/** 分批读库的批大小 */
const EXPORT_BATCH_SIZE = 200;

@Injectable()
export class DownloadTaskService {
  static taskList: Array<any> = [];
  static isExecuting: boolean = false;

  constructor(
    @InjectRepository(DownloadTask)
    private readonly downloadTaskRepository: MongoRepository<DownloadTask>,
    private readonly responseSchemaService: ResponseSchemaService,
    @InjectRepository(SurveyResponse)
    private readonly surveyResponseRepository: MongoRepository<SurveyResponse>,
    private readonly dataStatisticService: DataStatisticService,
    private readonly fileService: FileService,
    private readonly logger: Logger,
  ) {}

  /** 各格式的扩展名与 Content-Type */
  private static readonly FORMAT_META: Record<
    string,
    { ext: string; mimetype: string }
  > = {
    xlsx: {
      ext: 'xlsx',
      mimetype:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
    csv: { ext: 'csv', mimetype: 'text/csv; charset=utf-8' },
    sav: { ext: 'sav', mimetype: 'application/x-spss-sav' },
  };

  async createDownloadTask({
    surveyId,
    responseSchema,
    creatorId,
    creator,
    params,
  }: {
    surveyId: string;
    responseSchema: ResponseSchema;
    creatorId: string;
    creator: string;
    params: any;
  }) {
    const format = params.format || 'xlsx';
    const meta = DownloadTaskService.FORMAT_META[format] || DownloadTaskService.FORMAT_META.xlsx;
    const filename = `${responseSchema.title}-${params.isMasked ? '脱敏' : '原'}回收数据-${moment().format('YYYYMMDDHHmmss')}.${meta.ext}`;
    const downloadTask = this.downloadTaskRepository.create({
      surveyId,
      surveyPath: responseSchema.surveyPath,
      fileSize: '计算中',
      creatorId,
      creator,
      params: {
        ...params,
        format,
        title: responseSchema.title,
      },
      filename,
      status: DOWNLOAD_TASK_STATUS.WAITING,
    });
    await this.downloadTaskRepository.save(downloadTask);
    return downloadTask._id.toString();
  }

  async getDownloadTaskList({
    creatorId,
    pageIndex,
    pageSize,
  }: {
    creatorId: string;
    pageIndex: number;
    pageSize: number;
  }) {
    const where = {
      creatorId,
      isDeleted: {
        $ne: true,
      },
    };
    const [surveyDownloadList, total] =
      await this.downloadTaskRepository.findAndCount({
        where,
        take: pageSize,
        skip: (pageIndex - 1) * pageSize,
        order: {
          createdAt: -1,
        },
      });
    return {
      total,
      list: surveyDownloadList,
    };
  }

  async getDownloadTaskById({ taskId }) {
    const res = await this.downloadTaskRepository.find({
      where: {
        _id: new ObjectId(taskId),
      },
    });
    if (Array.isArray(res) && res.length > 0) {
      return res[0];
    }
    return null;
  }

  async deleteDownloadTask({
    taskId,
    operator,
    operatorId,
  }: {
    taskId: string;
    operator: string;
    operatorId: string;
  }) {
    return this.downloadTaskRepository.updateOne(
      {
        _id: new ObjectId(taskId),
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

  processDownloadTask({ taskId }) {
    DownloadTaskService.taskList.push(taskId);
    if (!DownloadTaskService.isExecuting) {
      this.executeTask();
      DownloadTaskService.isExecuting = true;
    }
  }

  async executeTask() {
    try {
      while (DownloadTaskService.taskList.length > 0) {
        const taskId = DownloadTaskService.taskList.shift();
        this.logger.info(`handle taskId: ${taskId}`);
        const taskInfo = await this.getDownloadTaskById({ taskId });
        if (!taskInfo || taskInfo.isDeleted) {
          // 不存在或者已删除的，不处理
          continue;
        }
        await this.handleDownloadTask({ taskInfo });
      }
    } finally {
      DownloadTaskService.isExecuting = false;
    }
  }

  /**
   * 把答卷摊平成「表头 + 行」。
   * 所有格式共用这一份数据 —— 不会出现 Excel 与 CSV 列不一致。
   */
  private async buildExportTable({
    surveyId,
    responseSchema,
    onlyValid,
  }: {
    surveyId: string;
    responseSchema: ResponseSchema;
    onlyValid: boolean;
  }): Promise<ExportTable> {
    const head: string[] = [];
    const rows: (string | number)[][] = [];
    let pageIndex = 0;

    while (rows.length < EXPORT_MAX_ROWS) {
      pageIndex++;
      const { listHead, listBody } =
        await this.dataStatisticService.getDataTable({
          surveyId,
          pageNum: pageIndex,
          pageSize: EXPORT_BATCH_SIZE,
          responseSchema,
          onlyValid,
        });

      if (head.length === 0) {
        for (const item of listHead) {
          // 表头可能是富文本，去掉标签
          const $ = load(item.title);
          head.push($.text() || String(item.title));
        }
        // 补上固定列
        head.push('提交时间', '作答用时(秒)');
      }

      if (!listBody.length) {
        break;
      }

      for (const bodyItem of listBody) {
        const row: (string | number)[] = [];
        for (const headItem of listHead) {
          const field = headItem.field;
          const val = get(bodyItem, field, '');
          if (typeof val === 'string') {
            const $ = load(val);
            row.push($.text() || val);
          } else {
            row.push(val);
          }
        }
        row.push(
          String(bodyItem.createdAt ?? ''),
          String(bodyItem.diffTime ?? ''),
        );
        rows.push(row);
      }

      if (listBody.length < EXPORT_BATCH_SIZE) {
        break;
      }
    }

    if (head.length === 0) {
      // 没有题目的时候也要给出至少能打开的表格
      head.push('提交时间', '作答用时(秒)');
    }

    return { head, rows };
  }

  async handleDownloadTask({ taskInfo }) {
    try {
      // 更新任务状态为计算中
      await this.downloadTaskRepository.updateOne(
        {
          _id: taskInfo._id,
        },
        {
          $set: {
            status: DOWNLOAD_TASK_STATUS.COMPUTING,
            updatedAt: new Date(),
          },
        },
      );

      const surveyId = taskInfo.surveyId;
      const params = (taskInfo.params as any) || {};
      const format: string = params.format || 'xlsx';
      const onlyValid: boolean =
        typeof params.onlyValid === 'boolean' ? params.onlyValid : true;
      const meta =
        DownloadTaskService.FORMAT_META[format] ||
        DownloadTaskService.FORMAT_META.xlsx;

      const responseSchema =
        await this.responseSchemaService.getResponseSchemaByPageId(surveyId);
      const table = await this.buildExportTable({
        surveyId,
        responseSchema,
        onlyValid,
      });

      let buffer: Buffer;
      if (format === 'csv') {
        buffer = toCsv(table);
      } else if (format === 'sav') {
        buffer = toSav(table);
      } else {
        buffer = toXlsx(table);
      }

      const file: Express.Multer.File = {
        fieldname: 'file',
        originalname: taskInfo.filename,
        encoding: '7bit',
        mimetype: meta.mimetype,
        filename: taskInfo.filename,
        size: buffer.length,
        buffer,
        stream: null,
        destination: null,
        path: '',
      };
      const { url, key } = await this.fileService.upload({
        configKey: 'SERVER_LOCAL_CONFIG',
        file,
        pathPrefix: 'exportfile',
        filename: taskInfo.filename,
      });

      await this.downloadTaskRepository.updateOne(
        {
          _id: taskInfo._id,
        },
        {
          $set: {
            status: DOWNLOAD_TASK_STATUS.SUCCEED,
            url,
            fileKey: key,
            fileSize: buffer.length,
            updatedAt: new Date(),
          },
        },
      );
      this.logger.info(
        `导出完成 taskId=${taskInfo._id.toString()} format=${format} rows=${table.rows.length}`,
      );
    } catch (error) {
      await this.downloadTaskRepository.updateOne(
        {
          _id: taskInfo._id,
        },
        {
          $set: {
            status: DOWNLOAD_TASK_STATUS.FAILED,
            updatedAt: new Date(),
          },
        },
      );
      this.logger.error(
        `导出文件失败 taskId: ${taskInfo._id.toString()}, surveyId: ${taskInfo.surveyId}, message: ${error.message}`,
      );
    }
  }
}
