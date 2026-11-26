import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MongoRepository } from 'typeorm';
import { SurveyResponse } from 'src/models/surveyResponse.entity';

import moment from 'moment';
import { keyBy } from 'lodash';
import { DataItem } from 'src/interfaces/survey';
import { ResponseSchema } from 'src/models/responseSchema.entity';
import { getListHeadByDataList } from '../utils';
import { buildFacet, shapeAggregation } from '../utils/aggregation';
import {
  OBJECT_VALUE_TYPES,
  stringifyObjectAnswer,
} from '../utils/answerText';
import { QUESTION_TYPE } from 'src/enums/question';


@Injectable()
export class DataStatisticService {
  private radioType = [QUESTION_TYPE.RADIO_STAR, QUESTION_TYPE.RADIO_NPS];

  constructor(
    @InjectRepository(SurveyResponse)
    private readonly surveyResponseRepository: MongoRepository<SurveyResponse>,
  ) {}

  async getDataTable({
    surveyId,
    pageNum,
    pageSize,
    responseSchema,
    onlyValid = false,
  }: {
    surveyId: string;
    pageNum: number;
    pageSize: number;
    responseSchema: ResponseSchema;
    /** 只取有效答卷（排除被标记无效的） */
    onlyValid?: boolean;
  }) {
    const dataList = responseSchema?.code?.dataConf?.dataList || [];
    const listHead = getListHeadByDataList(dataList);
    const dataListMap = keyBy(dataList, 'field');
    const where: Record<string, any> = {
      pageId: surveyId,
      isDeleted: {
        $ne: true,
      },
    };
    if (onlyValid) {
      // 历史数据没有 isInvalid 字段，用 $ne 才能把「undefined」也算作有效
      where.isInvalid = { $ne: true };
    }
    const [surveyResponseList, total] =
      await this.surveyResponseRepository.findAndCount({
        where,
        take: pageSize,
        skip: (pageNum - 1) * pageSize,
        order: {
          createdAt: -1,
        },
      });

    const listBody = surveyResponseList.map((submitedData) => {
      const data = submitedData.data;
      const dataKeys = Object.keys(data);

      for (const itemKey of dataKeys) {
        if (typeof itemKey !== 'string') {
          continue;
        }
        if (itemKey.indexOf('data') !== 0) {
          continue;
        }
        // 获取题目id
        const itemConfigKey = itemKey.split('_')[0];
        // 获取题目
        const itemConfig: DataItem = dataListMap[itemConfigKey];
        // 题目删除会出现，数据列表报错
        if (!itemConfig) {
          continue;
        }
        // 处理选项的更多输入框
        if (
          this.radioType.includes(itemConfig.type as QUESTION_TYPE) &&
          !data[`${itemConfigKey}_custom`]
        ) {
          data[`${itemConfigKey}_custom`] =
            data[`${itemConfigKey}_${data[itemConfigKey]}`];
        }
        // 值为对象的题型（矩阵 / 多项填空 / 比重）：还原为可读文案
        if (
          OBJECT_VALUE_TYPES.includes(itemConfig.type) &&
          data[itemKey] &&
          typeof data[itemKey] === 'object' &&
          !Array.isArray(data[itemKey])
        ) {
          data[itemKey] = stringifyObjectAnswer(
            itemConfig,
            data[itemKey] as Record<string, any>,
          );
          continue;
        }
        // 将选项id还原成选项文案
        if (
          Array.isArray(itemConfig.options) &&
          itemConfig.options.length > 0
        ) {
          const optionTextMap = keyBy(itemConfig.options, 'hash');
          data[itemKey] = Array.isArray(data[itemKey])
            ? data[itemKey]
                .map((item) => optionTextMap[item]?.text || item)
                .join(',')
            : optionTextMap[data[itemKey]]?.text || data[itemKey];
        }
        // 将多级联动id还原成选项文案
        if (
          itemConfig.cascaderData &&
          itemConfig.type === QUESTION_TYPE.CASCADER
        ) {
          let optionTextMap = keyBy(itemConfig.cascaderData.children, 'hash');
          data[itemKey] = data[itemKey]
            ?.split(',')
            .map((v) => {
              const text = optionTextMap[v]?.text || v;
              optionTextMap = keyBy(optionTextMap[v].children, 'hash');
              return text;
            })
            .join('-');
        }
      }
      return {
        ...data,
        diffTime: submitedData.diffTime
          ? (submitedData.diffTime / 1000).toFixed(2)
          : '0',
        createdAt: moment(submitedData.createdAt).format('YYYY-MM-DD HH:mm:ss'),
      };
    });
    return {
      total,
      listHead,
      listBody,
    };
  }

  /**
   * 分题统计（全题型）。
   *
   * 每种题型对应一套聚合管道：矩阵按行拆、排序按名次展开、滑块直接分桶、
   * 其余按值分组。结果统一整形成前端契约 { aggregation: [{id,text,count}] }。
   */
  async aggregationStatisAll({
    surveyId,
    dataList,
    onlyValid = false,
  }: {
    surveyId: string;
    dataList: DataItem[];
    /** 只统计有效答卷（排除被标记无效的） */
    onlyValid?: boolean;
  }) {
    if (!dataList.length) {
      return [];
    }
    const facet = buildFacet(dataList);
    const matchStage: Record<string, any> = {
      pageId: surveyId,
      isDeleted: { $ne: true },
    };
    if (onlyValid) {
      matchStage.isInvalid = { $ne: true };
    }
    const aggregation = this.surveyResponseRepository.aggregate(
      [
        { $match: matchStage },
        { $facet: facet },
      ],
      { maxTimeMS: 30000, allowDiskUse: true },
    );
    const facetResult = await aggregation.next();
    return shapeAggregation({ facetResult, dataList });
  }
}
