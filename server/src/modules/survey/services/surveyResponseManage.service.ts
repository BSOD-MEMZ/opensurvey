import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MongoRepository } from 'typeorm';
import { ObjectId } from 'mongodb';
import { keyBy } from 'lodash';
import moment from 'moment';

import { SurveyResponse } from 'src/models/surveyResponse.entity';
import { ResponseSchema } from 'src/models/responseSchema.entity';
import { DataItem } from 'src/interfaces/survey';
import { QUESTION_TYPE } from 'src/enums/question';
import { answerToText, isEmptyAnswer } from '../utils/answerText';

/** 答卷筛选条件：某题选中了某些选项（值 = 选项 hash） */
export interface ResponseFilter {
  field: string;
  values: string[];
}

export interface ResponseListParams {
  surveyId: string;
  pageNum: number;
  pageSize: number;
  filters?: ResponseFilter[];
  /** 只看可疑答卷（用时过短 / 直线作答 / 规律作答 / 逻辑矛盾） */
  onlySuspicious?: boolean;
  /** 只看有效答卷（排除已标记无效的） */
  onlyValid?: boolean;
  /** 只看已标记无效的 */
  onlyInvalid?: boolean;
  keyword?: string;
  beginTime?: string;
  endTime?: string;
}

/** 用时过短的判据：平均每题低于这个秒数就标记 */
const SECONDS_PER_QUESTION_MIN = 2;

/** 直线作答判据：连续这么多道选项/量表题选同一个位置就标记 */
const STRAIGHT_LINE_THRESHOLD = 6;

@Injectable()
export class SurveyResponseManageService {
  constructor(
    @InjectRepository(SurveyResponse)
    private readonly surveyResponseRepository: MongoRepository<SurveyResponse>,
  ) {}

  /** 构造「软删除之外 + 筛选条件」的查询 */
  private buildWhere({
    surveyId,
    filters,
    beginTime,
    endTime,
    onlyValid,
    onlyInvalid,
  }: Partial<ResponseListParams>) {
    const where: Record<string, any> = {
      pageId: surveyId,
      isDeleted: { $ne: true },
    };

    // 有效性筛选。历史数据没有 isInvalid 字段，用 $ne: true 才能把「不存在」算作有效。
    if (onlyInvalid) {
      where.isInvalid = true;
    } else if (onlyValid) {
      where.isInvalid = { $ne: true };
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

    // 每道题一个条件，多个条件之间是「且」。
    // data.<field> 是 hash 或 hash 数组，$in 对两者都能命中。
    const andList: Record<string, any>[] = [];
    for (const filter of filters || []) {
      if (!filter?.field || !Array.isArray(filter.values) || !filter.values.length) {
        continue;
      }
      andList.push({ [`data.${filter.field}`]: { $in: filter.values } });
    }
    if (andList.length) {
      where.$and = andList;
    }

    return where;
  }

  /**
   * 答卷列表。
   * 支持分页、按题目选项筛选、时间范围筛选。
   */
  async getList({
    surveyId,
    pageNum,
    pageSize,
    filters,
    onlySuspicious,
    onlyValid,
    onlyInvalid,
    keyword,
    beginTime,
    endTime,
    responseSchema,
  }: ResponseListParams & { responseSchema: ResponseSchema }) {
    const dataList: DataItem[] = responseSchema?.code?.dataConf?.dataList || [];
    // 只保留会产出答案的题（说明题 / 隐藏题不占位）
    const answerableList = dataList.filter(
      (item) => !/section|hidden/i.test(item.type || ''),
    );
    const dataMap = keyBy(dataList, 'field');
    const where = this.buildWhere({
      surveyId,
      filters,
      beginTime,
      endTime,
      onlyValid,
      onlyInvalid,
    });

    // 有关键词或只看可疑时，无法在数据库层判定，需要取全量再在内存里过
    const needMemoryFilter = Boolean(onlySuspicious || keyword);

    if (!needMemoryFilter) {
      const [list, total] = await this.surveyResponseRepository.findAndCount({
        where,
        take: pageSize,
        skip: (pageNum - 1) * pageSize,
        order: { createdAt: -1 },
      });
      return {
        total,
        list: list.map((item) =>
          this.toListItem(item, answerableList, dataMap, responseSchema),
        ),
      };
    }

    // 内存筛选模式：先取全部匹配（上限保护），过滤后再分页
    const all = await this.surveyResponseRepository.find({
      where,
      order: { createdAt: -1 },
      take: 5000,
    });
    let filtered = all.map((item) =>
      this.toListItem(item, answerableList, dataMap, responseSchema),
    );

    if (keyword) {
      const kw = keyword.trim();
      filtered = filtered.filter((item) =>
        item.preview.some((p) => p.text.includes(kw)),
      );
    }
    if (onlySuspicious) {
      filtered = filtered.filter((item) => item.flags.length > 0);
    }

    const total = filtered.length;
    const start = (pageNum - 1) * pageSize;
    return { total, list: filtered.slice(start, start + pageSize) };
  }

  /** 把一条答卷转成列表行（含答案摘要与质量标记） */
  private toListItem(
    record: SurveyResponse,
    answerableList: DataItem[],
    dataMap: Record<string, DataItem>,
    responseSchema?: ResponseSchema,
  ) {
    const data = record.data || {};
    const preview: Array<{ field: string; title: string; text: string }> = [];

    for (const item of answerableList) {
      const raw = data[item.field];
      if (isEmptyAnswer(raw)) {
        continue;
      }
      preview.push({
        field: item.field,
        title: item.title,
        text: answerToText(item, raw, record as any).slice(0, 80),
      });
      if (preview.length >= 3) {
        break;
      }
    }

    const flags = this.detectQualityFlags(record, dataMap, responseSchema);

    return {
      id: String(record._id),
      createdAt: record.createdAt,
      diffTime: record.diffTime ? Number((record.diffTime / 1000).toFixed(1)) : 0,
      channelId: record.channelId || '',
      // 考试模式下的得分，未开启时为 null
      score: typeof (record as any).score === 'number' ? (record as any).score : null,
      answerCount: this.listAnsweredFields(data, dataMap).length,
      preview,
      flags,
      // 有效性标记：人工/自动判为无效的样本，统计与导出默认排除
      isInvalid: Boolean((record as any).isInvalid),
      invalidReason: (record as any).invalidReason || '',
      invalidatedAt: (record as any).invalidatedAt || null,
      invalidatedBy: (record as any).invalidatedBy || '',
    };
  }

  /**
   * 找出「真正答了题」的字段。
   *
   * 原来这里硬编码 `key.indexOf('data') === 0` —— 那是默认题号的命名习惯
   * （data1/data2…），但导入或自定义 field 的问卷会完全不匹配，
   * 导致质量检测悄悄失效。改成按 schema 里的题目字段判定，不依赖命名约定。
   *
   * 同时排除「选项补充输入框」的派生键（形如 data1_hash2）。
   */
  private listAnsweredFields(
    data: Record<string, any>,
    dataMap: Record<string, DataItem>,
  ): string[] {
    const fields: string[] = [];
    for (const key of Object.keys(data)) {
      if (isEmptyAnswer(data[key])) {
        continue;
      }
      // 直接是题目字段
      if (dataMap[key]) {
        fields.push(key);
        continue;
      }
      // 派生键：以「已知题目字段 + 下划线」开头的不算一道题
      const base = key.split('_')[0];
      if (dataMap[base] && /section|hidden/i.test(dataMap[base].type || '')) {
        continue;
      }
    }
    return fields;
  }

  /**
   * 数据质量检测。
   *
   * 四类判据（研究场景里剔除无效样本的依据）：
   *   1. 用时过短     —— 平均每题不到 2 秒
   *   2. 直线作答     —— 连续 6 题选同一位置
   *   3. 规律作答     —— 选项位置呈周期性重复（如 1-2-3-1-2-3）
   *   4. 逻辑矛盾     —— 回答了「按逻辑规则本不该出现」的题，或必答题为空
   */
  private detectQualityFlags(
    record: SurveyResponse,
    dataMap: Record<string, DataItem>,
    responseSchema?: ResponseSchema,
  ): Array<{ code: string; label: string; detail: string }> {
    const flags: Array<{ code: string; label: string; detail: string }> = [];
    const data = record.data || {};
    const answeredFields = this.listAnsweredFields(data, dataMap);

    // 1. 用时过短
    const answeredCount = answeredFields.length || 1;
    const seconds = (record.diffTime || 0) / 1000;
    const perQuestion = seconds / answeredCount;
    if (record.diffTime && perQuestion < SECONDS_PER_QUESTION_MIN) {
      flags.push({
        code: 'too_fast',
        label: '用时过短',
        detail: `共 ${seconds.toFixed(0)} 秒 / ${answeredCount} 题，平均每题 ${perQuestion.toFixed(1)} 秒`,
      });
    }

    // 收集「选项位置」序列（用于直线/规律作答判定）
    const positions: number[] = [];
    for (const field of answeredFields) {
      const item = dataMap[field.split('_')[0]] || dataMap[field];
      if (!item || !Array.isArray(item.options) || !item.options.length) {
        continue;
      }
      const value = data[field];
      const hash = Array.isArray(value) ? value[0] : value;
      if (typeof hash !== 'string') {
        continue;
      }
      const idx = item.options.findIndex((opt) => opt.hash === hash);
      if (idx >= 0) {
        positions.push(idx);
      }
    }

    // 2. 直线作答：最长连续相同段
    let best = 0;
    let run = 0;
    for (let i = 0; i < positions.length; i++) {
      run = i > 0 && positions[i] === positions[i - 1] ? run + 1 : 1;
      if (run > best) {
        best = run;
      }
    }
    if (best >= STRAIGHT_LINE_THRESHOLD) {
      flags.push({
        code: 'straight_line',
        label: '直线作答',
        detail: `连续 ${best} 道题选了同一位置的选项`,
      });
    }

    // 3. 规律作答：短周期（2~4）重复出现 ≥3 次
    const cycle = this.detectPeriodicPattern(positions);
    if (cycle) {
      flags.push({
        code: 'periodic',
        label: '规律作答',
        detail: `选项位置以 ${cycle.pattern.join('-')} 为周期重复了 ${cycle.repeats} 次`,
      });
    }

    // 4. 逻辑矛盾
    const contradiction = this.detectLogicContradiction(
      record,
      dataMap,
      responseSchema,
    );
    if (contradiction) {
      flags.push({
        code: 'logic_contradiction',
        label: '逻辑矛盾',
        detail: contradiction,
      });
    }

    return flags;
  }

  /**
   * 找最短的重复周期。
   * 例：1,2,3,1,2,3,1,2,3 → pattern [1,2,3], repeats 3
   * 只报到 4 个元素以内的周期 —— 周期太长就不像「规律作答」而像正常回答了。
   */
  private detectPeriodicPattern(
    positions: number[],
  ): { pattern: number[]; repeats: number } | null {
    if (positions.length < 6) {
      return null;
    }
    for (let period = 2; period <= 4; period++) {
      if (positions.length < period * 3) {
        continue;
      }
      const pattern = positions.slice(0, period);
      let repeats = 0;
      for (let start = 0; start + period <= positions.length; start += period) {
        const chunk = positions.slice(start, start + period);
        if (chunk.every((value, index) => value === pattern[index])) {
          repeats++;
        } else {
          break;
        }
      }
      if (repeats >= 3) {
        return { pattern, repeats };
      }
    }
    return null;
  }

  /**
   * 逻辑矛盾检测。
   *
   * 判据只用「可以确定」的两条，避免误报：
   *   a. 必答题（isRequired 且非说明/隐藏题）在答卷里没有答案；
   *   b. 显示逻辑要求「前置题命中某选项才出现」的题，在答卷里有答案，
   *      但前置题的答案并不满足条件 —— 正常作答流程不可能产生这种数据
   *      （除非用户绕过前端直接提交，那本身就是异常样本）。
   */
  private detectLogicContradiction(
    record: SurveyResponse,
    dataMap: Record<string, DataItem>,
    responseSchema?: ResponseSchema,
  ): string | null {
    const data = record.data || {};
    const dataList = responseSchema?.code?.dataConf?.dataList || [];
    if (!dataList.length) {
      return null;
    }

    // a. 必答题缺失
    const missingRequired: string[] = [];
    for (const item of dataList) {
      if (!item.isRequired) {
        continue;
      }
      if (/section|hidden/i.test(item.type || '')) {
        continue;
      }
      if (isEmptyAnswer(data[item.field])) {
        missingRequired.push(item.title || item.field);
      }
    }
    if (missingRequired.length) {
      return `必答题未作答：${missingRequired.slice(0, 3).join('、')}${missingRequired.length > 3 ? ' 等' : ''}`;
    }

    // b. 显示逻辑矛盾
    const showRules: any[] =
      (responseSchema?.code as any)?.logicConf?.showLogicConf || [];
    if (!Array.isArray(showRules) || !showRules.length) {
      return null;
    }

    for (const rule of showRules) {
      const target = rule?.target;
      if (!target || isEmptyAnswer(data[target])) {
        continue; // 目标题没答，无从判断
      }
      const conditions: any[] = Array.isArray(rule.conditions)
        ? rule.conditions
        : [];
      if (!conditions.length) {
        continue;
      }
      // 条件之间是「或」：任一命中就该显示；全不命中却答了 → 矛盾
      const satisfied = conditions.some((condition) =>
        this.matchCondition(condition, data, dataMap),
      );
      if (!satisfied) {
        const title = dataMap[target]?.title || target;
        return `题目「${title}」按显示逻辑本不应出现，但答卷中有答案`;
      }
    }

    return null;
  }

  /** 判断单个逻辑条件是否命中（in/eq/neq/nin + 新版数值算子） */
  private matchCondition(
    condition: any,
    data: Record<string, any>,
    dataMap: Record<string, DataItem>,
  ): boolean {
    const field = condition?.field;
    const operator = condition?.operator;
    const expect = condition?.value;
    if (!field) {
      return false;
    }
    const raw = data[field];
    if (raw === undefined || raw === null || raw === '') {
      return false;
    }
    const actual = Array.isArray(raw) ? raw.map(String) : [String(raw)];
    const expected = Array.isArray(expect)
      ? expect.map(String)
      : expect === undefined || expect === null
        ? []
        : [String(expect)];

    switch (operator) {
      case 'in':
        return expected.some((value) => actual.includes(value));
      case 'eq':
        return expected.every((value) => actual.includes(value));
      case 'nin':
        return expected.every((value) => !actual.includes(value));
      case 'neq':
        return expected.some((value) => !actual.includes(value));
      // 数值算子：题干选项值是 hash，无法直接比较大小，这里用选项在题目里的
      // 位置（0 起）作数值。这样「评分 ≥ 4」在数据上仍然可判定。
      case 'gt':
      case 'gte':
      case 'lt':
      case 'lte':
      case 'between': {
        const item = dataMap[field];
        const toNumber = (value: string) => {
          const index = item?.options?.findIndex((opt) => opt.hash === value);
          if (typeof index === 'number' && index >= 0) {
            return index + 1; // 选项位置按 1 起，贴近「第几个选项」
          }
          const num = Number(value);
          return Number.isFinite(num) ? num : NaN;
        };
        const got = toNumber(actual[0]);
        if (!Number.isFinite(got)) {
          return false;
        }
        if (operator === 'between') {
          const low = Number(expected[0]);
          const high = Number(expected[1]);
          if (!Number.isFinite(low) || !Number.isFinite(high)) {
            return false;
          }
          return got >= Math.min(low, high) && got <= Math.max(low, high);
        }
        const target = Number(expected[0]);
        if (!Number.isFinite(target)) {
          return false;
        }
        if (operator === 'gt') return got > target;
        if (operator === 'gte') return got >= target;
        if (operator === 'lt') return got < target;
        return got <= target;
      }
      default:
        return false;
    }
  }

  /** 单份答卷详情：逐题给出题干与可读答案 */
  async getDetail({
    surveyId,
    id,
    responseSchema,
  }: {
    surveyId: string;
    id: string;
    responseSchema: ResponseSchema;
  }) {
    let oid: ObjectId;
    try {
      oid = new ObjectId(id);
    } catch {
      return null;
    }
    const record = await this.surveyResponseRepository.findOne({
      where: {
        _id: oid,
        pageId: surveyId,
        isDeleted: { $ne: true },
      },
    });
    if (!record) {
      return null;
    }

    const dataList: DataItem[] = responseSchema?.code?.dataConf?.dataList || [];
    const data = record.data || {};

    const items = dataList
      .filter((item) => !/section|hidden/i.test(item.type || ''))
      .map((item) => {
        const raw = data[item.field];
        return {
          field: item.field,
          title: item.title,
          type: item.type,
          isRequired: item.isRequired,
          answered: !isEmptyAnswer(raw),
          // 选项题的原始选择，前端可以据此高亮
          raw: raw === undefined ? null : raw,
          text: isEmptyAnswer(raw) ? '' : answerToText(item, raw, record as any),
        };
      });

    const dataMap = keyBy(dataList, 'field');
    return {
      id: String(record._id),
      createdAt: record.createdAt,
      clientTime: record.clientTime,
      score: typeof (record as any).score === 'number' ? (record as any).score : null,
      examDetail: (record as any).examDetail || null,
      diffTime: record.diffTime
        ? Number((record.diffTime / 1000).toFixed(1))
        : 0,
      channelId: record.channelId || '',
      flags: this.detectQualityFlags(record, dataMap, responseSchema),
      items,
      // 有效性 + 作答者标识：详情页要显示，Word 导出也要用
      isInvalid: Boolean((record as any).isInvalid),
      invalidReason: (record as any).invalidReason || '',
      respondentId: (record as any).respondentId || '',
    };
  }

  /** 概览：总量、今日新增、平均用时、最近提交时间 */
  async getOverview({ surveyId }: { surveyId: string }) {
    const where = { pageId: surveyId, isDeleted: { $ne: true } };
    const total = await this.surveyResponseRepository.count(where);

    const todayStart = moment().startOf('day').toDate();
    const todayTotal = await this.surveyResponseRepository.count({
      ...where,
      createdAt: { $gte: todayStart },
    });

    const last = await this.surveyResponseRepository.find({
      where,
      order: { createdAt: -1 },
      take: 1,
    });

    // 平均用时：取最近 500 份算，避免全量扫描
    const recent = await this.surveyResponseRepository.find({
      where,
      order: { createdAt: -1 },
      take: 500,
      // 必须带上 score，否则考试模式的得分统计拿不到值
      select: ['_id', 'diffTime', 'score'],
    });
    const durations = recent
      .map((item) => item.diffTime)
      .filter((v) => typeof v === 'number' && v > 0);
    const avgDuration = durations.length
      ? Number(
          (
            durations.reduce((a, b) => a + b, 0) /
            durations.length /
            1000
          ).toFixed(1),
        )
      : 0;

    // 考试模式下补充平均分 / 最高分
    const scored = recent
      .map((item) => (item as any).score)
      .filter((v) => typeof v === 'number');
    const avgScore = scored.length
      ? Number((scored.reduce((x, y) => x + y, 0) / scored.length).toFixed(1))
      : null;
    const maxScore = scored.length ? Math.max(...scored) : null;

    return {
      total,
      todayTotal,
      avgDuration,
      lastSubmitAt: last[0]?.createdAt || null,
      avgScore,
      maxScore,
      scoredCount: scored.length,
    };
  }

  /**
   * 数据大屏一次性取数。
   * 大屏每几秒刷新一次，所以合并成一个接口，避免多请求互相错峰。
   */
  async getScreenData({
    surveyId,
    responseSchema,
    topQuestions = 6,
    latestCount = 12,
  }: {
    surveyId: string;
    responseSchema: ResponseSchema;
    topQuestions?: number;
    latestCount?: number;
  }) {
    const where = { pageId: surveyId, isDeleted: { $ne: true } };
    const overview = await this.getOverview({ surveyId });

    // 近 24 小时按小时分布
    const since = moment().subtract(23, 'hour').startOf('hour').toDate();
    const recentDocs = await this.surveyResponseRepository.find({
      where: { ...where, createdAt: { $gte: since } },
      order: { createdAt: 1 },
      take: 20000,
      select: ['_id', 'createdAt', 'channelId'],
    });

    const hourlyMap: Record<string, number> = {};
    for (let i = 0; i < 24; i++) {
      hourlyMap[moment(since).add(i, 'hour').format('HH:00')] = 0;
    }
    const channelMap: Record<string, number> = {};
    for (const doc of recentDocs) {
      const key = moment(doc.createdAt).format('HH:00');
      if (key in hourlyMap) {
        hourlyMap[key] += 1;
      }
    }

    // 全量渠道分布（不限于 24 小时）
    const allDocs = await this.surveyResponseRepository.find({
      where,
      take: 20000,
      select: ['_id', 'channelId'],
    });
    for (const doc of allDocs) {
      const key = doc.channelId || '__none__';
      channelMap[key] = (channelMap[key] || 0) + 1;
    }

    // 各题分布：取前 N 道「有选项分布意义」的题
    const dataList: DataItem[] = responseSchema?.code?.dataConf?.dataList || [];
    const distTypes: string[] = [
      QUESTION_TYPE.RADIO,
      QUESTION_TYPE.CHECKBOX,
      QUESTION_TYPE.BINARY_CHOICE,
      QUESTION_TYPE.SELECT,
      QUESTION_TYPE.IMAGE_RADIO,
      QUESTION_TYPE.IMAGE_CHECKBOX,
      QUESTION_TYPE.VOTE,
      QUESTION_TYPE.RADIO_STAR,
      QUESTION_TYPE.RADIO_NPS,
    ];
    const picked = dataList
      .filter((item) => distTypes.includes(item.type))
      .slice(0, topQuestions);

    let questions: any[] = [];
    if (picked.length) {
      const aggregate = this.surveyResponseRepository.aggregate(
        [
          { $match: { pageId: surveyId, isDeleted: { $ne: true } } },
          {
            $facet: picked.reduce((pre, item) => {
              pre[item.field] = [
                { $match: { [`data.${item.field}`]: { $nin: [[], '', null] } } },
                { $group: { _id: `$data.${item.field}`, count: { $sum: 1 } } },
              ];
              return pre;
            }, {}),
          },
        ],
        { maxTimeMS: 30000, allowDiskUse: true },
      );
      const facet = await aggregate.next();
      questions = picked.map((item) => {
        const rows: any[] = facet?.[item.field] || [];
        const countMap: Record<string, number> = {};
        for (const r of rows) {
          const key = Array.isArray(r._id) ? r._id.join('|') : r._id;
          countMap[key] = (countMap[key] || 0) + r.count;
        }
        const options = Array.isArray(item.options) ? item.options : [];
        let aggregation = options.length
          ? options.map((opt) => ({
              id: opt.hash,
              text: opt.text,
              count: countMap[opt.hash] || 0,
            }))
          : rows
              .map((r) => ({
                id: String(r._id),
                text: String(r._id),
                count: r.count,
              }))
              .sort((a, b) => b.count - a.count);
        aggregation = aggregation
          .sort((a, b) => b.count - a.count)
          .slice(0, 8);
        return {
          field: item.field,
          title: item.title,
          type: item.type,
          total: aggregation.reduce((sum, a) => sum + a.count, 0),
          aggregation,
        };
      });
    }

    // 最新答卷
    const latestDocs = await this.surveyResponseRepository.find({
      where,
      order: { createdAt: -1 },
      take: latestCount,
    });
    const latest = latestDocs.map((doc) =>
      this.toListItem(doc, dataList.filter((i) => !/section|hidden/i.test(i.type)), keyBy(dataList, 'field')),
    );

    return {
      overview,
      hourly: Object.keys(hourlyMap).map((hour) => ({
        hour,
        count: hourlyMap[hour],
      })),
      channels: Object.keys(channelMap)
        .map((channelId) => ({
          channelId,
          count: channelMap[channelId],
        }))
        .sort((a, b) => b.count - a.count),
      questions,
      latest,
      generatedAt: new Date(),
    };
  }

  /** 软删除（可批量）。返回实际删除条数 */
  async removeResponses({
    surveyId,
    ids,
  }: {
    surveyId: string;
    ids: string[];
  }) {
    const objectIds = this.toObjectIds(ids);
    if (!objectIds.length) {
      return { deleted: 0 };
    }
    const res = await this.surveyResponseRepository.updateMany(
      { _id: { $in: objectIds }, pageId: surveyId },
      { $set: { isDeleted: true, deletedAt: new Date() } },
    );
    return { deleted: res?.modifiedCount ?? 0 };
  }

  /**
   * 标记答卷为无效（可批量）。
   *
   * 为什么不删除：研究场景里「判为无效」和「删掉」是两件事 ——
   * 无效样本要留档、要能恢复、要在方法说明里交代剔除了多少份。
   * 所以这里是打标记，统计/导出默认排除，但数据还在。
   */
  async markInvalid({
    surveyId,
    ids,
    reason,
    operator,
  }: {
    surveyId: string;
    ids: string[];
    reason?: string;
    operator?: string;
  }) {
    const objectIds = this.toObjectIds(ids);
    if (!objectIds.length) {
      return { updated: 0 };
    }
    const res = await this.surveyResponseRepository.updateMany(
      { _id: { $in: objectIds }, pageId: surveyId },
      {
        $set: {
          isInvalid: true,
          invalidReason: reason ? String(reason).slice(0, 300) : '',
          invalidatedAt: new Date(),
          invalidatedBy: operator || '',
        },
      },
    );
    return { updated: res?.modifiedCount ?? 0 };
  }

  /** 恢复为有效（可批量） */
  async markValid({
    surveyId,
    ids,
  }: {
    surveyId: string;
    ids: string[];
  }) {
    const objectIds = this.toObjectIds(ids);
    if (!objectIds.length) {
      return { updated: 0 };
    }
    const res = await this.surveyResponseRepository.updateMany(
      { _id: { $in: objectIds }, pageId: surveyId },
      {
        $set: { isInvalid: false, invalidReason: '', invalidatedBy: '' },
        $unset: { invalidatedAt: '' },
      },
    );
    return { updated: res?.modifiedCount ?? 0 };
  }

  /** 一键把「检测命中的可疑答卷」批量标记为无效（只标没有标记过的） */
  async markAllSuspicious({
    surveyId,
    responseSchema,
    operator,
  }: {
    surveyId: string;
    responseSchema: ResponseSchema;
    operator?: string;
  }) {
    const dataList: DataItem[] =
      responseSchema?.code?.dataConf?.dataList || [];
    const answerableList = dataList.filter(
      (item) => !/section|hidden/i.test(item.type || ''),
    );
    const dataMap = keyBy(dataList, 'field');
    const all = await this.surveyResponseRepository.find({
      where: { pageId: surveyId, isDeleted: { $ne: true } },
      order: { createdAt: -1 },
      take: 20000,
    });
    const targets: ObjectId[] = [];
    for (const record of all) {
      if ((record as any).isInvalid) {
        continue;
      }
      const flags = this.detectQualityFlags(record, dataMap, responseSchema);
      if (flags.length) {
        targets.push((record as any)._id);
      }
    }
    if (!targets.length) {
      return { updated: 0 };
    }
    const res = await this.surveyResponseRepository.updateMany(
      { _id: { $in: targets }, pageId: surveyId },
      {
        $set: {
          isInvalid: true,
          invalidReason: '数据质量检测自动标记',
          invalidatedAt: new Date(),
          invalidatedBy: operator || 'system',
        },
      },
    );
    return { updated: res?.modifiedCount ?? 0 };
  }

  /**
   * 考试成绩单。
   *
   * 和「答卷详情」的区别：详情是给作者看原始作答的，成绩单是**可以发给考生**的
   * ——每题给出「你的答案 / 正确答案 / 得分 / 对错」，顶部给总分、及格线与是否通过。
   */
  async getExamReport({
    surveyId,
    id,
    responseSchema,
  }: {
    surveyId: string;
    id: string;
    responseSchema: ResponseSchema;
  }) {
    const detail = await this.getDetail({ surveyId, id, responseSchema });
    if (!detail) {
      return null;
    }

    const dataList: DataItem[] = responseSchema?.code?.dataConf?.dataList || [];
    const dataMap = keyBy(dataList, 'field');
    const baseConf: any = (responseSchema?.code as any)?.baseConf || {};

    const exam: any = (detail as any).examDetail;
    const examItems: any[] = Array.isArray(exam?.detail)
      ? exam.detail
      : Array.isArray(exam)
        ? exam
        : [];

    /** 把 hash / hash[] 还原成可读文案 */
    const toText = (field: string, value: any) => {
      if (value === undefined || value === null || value === '') {
        return '';
      }
      const item = dataMap[field];
      if (!item) {
        return Array.isArray(value) ? value.join('、') : String(value);
      }
      return answerToText(item, value, detail as any);
    };

    const questions = examItems.map((row) => ({
      field: row.field,
      title: dataMap[row.field]?.title || row.title || row.field,
      type: row.type || dataMap[row.field]?.type || '',
      score: Number(row.score) || 0,
      fullScore: Number(row.fullScore) || 0,
      correct: Boolean(row.correct),
      gotText: toText(row.field, row.got),
      answerText: toText(row.field, row.answer),
    }));

    const fullScore =
      Number(exam?.fullScore) ||
      questions.reduce((sum, item) => sum + item.fullScore, 0);
    const score =
      Number((detail as any).score) ||
      questions.reduce((sum, item) => sum + item.score, 0);
    const passScore = Number(baseConf.examPassScore) || 0;

    return {
      surveyTitle: responseSchema?.title || '',
      responseId: detail.id,
      submittedAt: detail.createdAt,
      durationSeconds: detail.diffTime || 0,
      examMode: Boolean(baseConf.examMode),
      score: Number(score.toFixed(2)),
      fullScore: Number(fullScore.toFixed(2)),
      passScore,
      // 没设及格线时不判定「通过/不通过」，避免给出误导性的结论
      passed: passScore > 0 ? Number(score) >= passScore : null,
      correctCount: Number(exam?.correctCount ?? questions.filter((q) => q.correct).length),
      gradedCount: Number(exam?.gradedCount ?? questions.length),
      accuracy: Number(
        exam?.accuracy ??
          (questions.length
            ? ((questions.filter((q) => q.correct).length / questions.length) * 100).toFixed(1)
            : 0),
      ),
      questions,
    };
  }

  private toObjectIds(ids: string[]): ObjectId[] {
    const objectIds: ObjectId[] = [];
    for (const id of ids || []) {
      try {
        objectIds.push(new ObjectId(id));
      } catch {
        // 非法 id 直接跳过
      }
    }
    return objectIds;
  }

  /**
   * 考试排行榜。
   *
   * 排序规则：分数降序 → 用时升序（同分快的排前面）→ 提交时间升序（先交的靠前）。
   * 只用「有 score 字段」的答卷，未开启考试模式的问卷不会有结果。
   */
  async getLeaderboard({
    surveyId,
    limit = 50,
    onlyValid = true,
    onlyPassed = false,
    passScore = 0,
  }: {
    surveyId: string;
    limit?: number;
    onlyValid?: boolean;
    onlyPassed?: boolean;
    passScore?: number;
  }) {
    const where: Record<string, any> = {
      pageId: surveyId,
      isDeleted: { $ne: true },
    };
    if (onlyValid) {
      where.isInvalid = { $ne: true };
    }

    // 不用 `score: { $exists: true }` 做库层过滤：
    // TypeORM 的 Mongo count() 对 $exists 支持不稳定（实测返回 0），
    // 这里取回带 score 的轻量投影再在内存里筛，逻辑简单也不会算错。
    const records = await this.surveyResponseRepository.find({
      where,
      order: { score: -1, diffTime: 1, createdAt: 1 },
      take: 20000,
    });

    const scored = records.filter(
      (record) =>
        typeof (record as any).score === 'number' &&
        Number.isFinite((record as any).score),
    );
    const ranked = scored
      .filter((record) => (onlyPassed && passScore > 0 ? (record as any).score >= passScore : true))
      .slice(0, Math.min(Math.max(limit, 1), 200));

    const total = scored.length;
    const scores = scored.map((record) => Number((record as any).score));
    const average =
      scores.length > 0
        ? Number(
            (scores.reduce((sum, value) => sum + value, 0) / scores.length).toFixed(2),
          )
        : 0;

    return {
      total,
      average,
      max: scores.length ? Math.max(...scores) : 0,
      min: scores.length ? Math.min(...scores) : 0,
      list: ranked.map((record, index) => ({
        // 并列名次：分数相同算同一名
        rank:
          index > 0 &&
          Number((record as any).score) === Number((ranked[index - 1] as any).score)
            ? undefined
            : index + 1,
        id: String(record._id),
        score: Number((record as any).score),
        diffTime: record.diffTime ? Number((record.diffTime / 1000).toFixed(1)) : 0,
        createdAt: record.createdAt,
        respondentId: (record as any).respondentId || '',
      })),
    };
  }
}
