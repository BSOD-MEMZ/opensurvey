import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MongoRepository } from 'typeorm';
import { keyBy } from 'lodash';

import { SurveyResponse } from 'src/models/surveyResponse.entity';
import { ResponseSchema } from 'src/models/responseSchema.entity';
import { DataItem } from 'src/interfaces/survey';
import { QUESTION_TYPE } from 'src/enums/question';

/** 可以做交叉分析的题型：必须能枚举出选项 */
const CROSS_TYPES: string[] = [
  QUESTION_TYPE.RADIO,
  QUESTION_TYPE.CHECKBOX,
  QUESTION_TYPE.BINARY_CHOICE,
  QUESTION_TYPE.VOTE,
  QUESTION_TYPE.SELECT,
  QUESTION_TYPE.IMAGE_RADIO,
  QUESTION_TYPE.IMAGE_CHECKBOX,
  QUESTION_TYPE.RADIO_STAR,
  QUESTION_TYPE.RADIO_NPS,
];

/** 单元格 */
interface CrossCell {
  rowId: string;
  colId: string;
  count: number;
  /** 行内占比（该行里落在这个列的百分比） */
  rowPercent: number;
  /** 列内占比 */
  colPercent: number;
  /** 卡方期望值，便于判断是否适合做卡方检验 */
  expected: number;
}

export interface CrossAnalysisResult {
  row: AxisInfo;
  col: AxisInfo;
  cells: CrossCell[];
  rowTotals: Array<{ id: string; text: string; count: number }>;
  colTotals: Array<{ id: string; text: string; count: number }>;
  total: number;
  chiSquare: {
    statistic: number;
    degreesOfFreedom: number;
    pValue: number;
    cramersV: number;
    /** 期望频数 < 5 的格子占比，> 20% 时提醒用户结果不可靠 */
    lowExpectedRatio: number;
    /** 期望频数 < 5 的格子数 */
    lowExpectedCount: number;
    reliable: boolean;
    warning: string;
  };
  /** 参与统计的有效答卷量 */
  sampleSize: number;
}

interface AxisInfo {
  field: string;
  title: string;
  options: Array<{ id: string; text: string }>;
}

/**
 * 交叉分析（列联表 + 卡方检验）。
 *
 * 语义说明（很重要，容易做错）：
 *   - 多选题的一个人可以落在多个格子里，所以「合计」会大于样本量；
 *     这里如实按「选项次数」统计，并在 sampleSize 里给出真实答卷人数。
 *   - 卡方检验要求频数数据独立。多选题不满足这一点，所以多选题会给出
 *     warning，但仍算出数值仅供参考 —— 不假装它是严谨的。
 */
@Injectable()
export class CrossAnalysisService {
  constructor(
    @InjectRepository(SurveyResponse)
    private readonly surveyResponseRepository: MongoRepository<SurveyResponse>,
  ) {}

  /** 可取值的题目列表（供前端下拉） */
  getCrossableQuestions(responseSchema: ResponseSchema) {
    const dataList: DataItem[] = responseSchema?.code?.dataConf?.dataList || [];
    return dataList
      .filter(
        (item) =>
          CROSS_TYPES.includes(item.type) &&
          Array.isArray(item.options) &&
          item.options.length > 0,
      )
      .map((item) => ({
        field: item.field,
        title: item.title,
        type: item.type,
        options: item.options.map((opt) => ({ id: opt.hash, text: opt.text })),
      }));
  }

  async crossAnalysis({
    surveyId,
    rowField,
    colField,
    responseSchema,
    onlyValid = true,
  }: {
    surveyId: string;
    rowField: string;
    colField: string;
    responseSchema: ResponseSchema;
    onlyValid?: boolean;
  }): Promise<CrossAnalysisResult> {
    const dataList: DataItem[] = responseSchema?.code?.dataConf?.dataList || [];
    const dataMap = keyBy(dataList, 'field');
    const rowItem = dataMap[rowField];
    const colItem = dataMap[colField];

    if (!rowItem || !colItem) {
      throw new Error('题目不存在');
    }
    if (!CROSS_TYPES.includes(rowItem.type) || !CROSS_TYPES.includes(colItem.type)) {
      throw new Error('该题型不支持交叉分析（只支持选择题类）');
    }

    const row: AxisInfo = {
      field: rowField,
      title: rowItem.title,
      options: (rowItem.options || []).map((opt) => ({
        id: opt.hash,
        text: opt.text,
      })),
    };
    const col: AxisInfo = {
      field: colField,
      title: colItem.title,
      options: (colItem.options || []).map((opt) => ({
        id: opt.hash,
        text: opt.text,
      })),
    };

    const where: Record<string, any> = {
      pageId: surveyId,
      isDeleted: { $ne: true },
    };
    if (onlyValid) {
      where.isInvalid = { $ne: true };
    }

    // 只取这两道题的答案，避免把整份答卷读进内存
    const projection = {
      projection: {
        [`data.${rowField}`]: 1,
        [`data.${colField}`]: 1,
      },
    } as any;
    const records = await this.surveyResponseRepository.find({
      where,
      ...projection,
      take: 50000,
    });

    const rowIndex = new Map(row.options.map((opt, index) => [opt.id, index]));
    const colIndex = new Map(col.options.map((opt, index) => [opt.id, index]));
    const matrix: number[][] = row.options.map(() =>
      new Array(col.options.length).fill(0),
    );

    /** 多选题一个人可能落多格，用于卡方「独立性」提醒 */
    const rowIsMulti = rowItem.type === QUESTION_TYPE.CHECKBOX ||
      rowItem.type === QUESTION_TYPE.IMAGE_CHECKBOX;
    const colIsMulti = colItem.type === QUESTION_TYPE.CHECKBOX ||
      colItem.type === QUESTION_TYPE.IMAGE_CHECKBOX;

    let sampleSize = 0;
    for (const record of records) {
      const rowValue = this.toIdArray((record.data || {})[rowField]);
      const colValue = this.toIdArray((record.data || {})[colField]);
      if (!rowValue.length || !colValue.length) {
        continue; // 两题都得答过才算进列联表
      }
      sampleSize++;
      for (const rowId of rowValue) {
        const ri = rowIndex.get(rowId);
        if (ri === undefined) continue;
        for (const colId of colValue) {
          const ci = colIndex.get(colId);
          if (ci === undefined) continue;
          matrix[ri][ci] += 1;
        }
      }
    }

    const rowTotals = row.options.map((opt, index) => ({
      id: opt.id,
      text: opt.text,
      count: matrix[index].reduce((sum, value) => sum + value, 0),
    }));
    const colTotals = col.options.map((opt, index) => ({
      id: opt.id,
      text: opt.text,
      count: matrix.reduce((sum, line) => sum + line[index], 0),
    }));
    const total = rowTotals.reduce((sum, item) => sum + item.count, 0);

    // 单元格 + 行列占比 + 期望频数
    const cells: CrossCell[] = [];
    let lowExpectedCount = 0;
    for (let ri = 0; ri < row.options.length; ri++) {
      for (let ci = 0; ci < col.options.length; ci++) {
        const count = matrix[ri][ci];
        const rowTotal = rowTotals[ri].count;
        const colTotal = colTotals[ci].count;
        const expected = total > 0 ? (rowTotal * colTotal) / total : 0;
        if (expected > 0 && expected < 5) {
          lowExpectedCount++;
        }
        cells.push({
          rowId: row.options[ri].id,
          colId: col.options[ci].id,
          count,
          rowPercent: rowTotal > 0 ? round((count / rowTotal) * 100) : 0,
          colPercent: colTotal > 0 ? round((count / colTotal) * 100) : 0,
          expected: round(expected),
        });
      }
    }

    const chiSquare = this.computeChiSquare({
      matrix,
      rowTotals: rowTotals.map((item) => item.count),
      colTotals: colTotals.map((item) => item.count),
      total,
      lowExpectedCount,
      cellCount: row.options.length * col.options.length,
      rowIsMulti,
      colIsMulti,
    });

    return {
      row,
      col,
      cells,
      rowTotals,
      colTotals,
      total,
      chiSquare,
      sampleSize,
    };
  }

  /** 答案统一成 id 数组（单选/评分返回单元素数组） */
  private toIdArray(value: any): string[] {
    if (value === undefined || value === null || value === '') {
      return [];
    }
    if (Array.isArray(value)) {
      return value
        .filter((item) => item !== undefined && item !== null && item !== '')
        .map(String);
    }
    if (typeof value === 'object') {
      return [];
    }
    return [String(value)];
  }

  /** 卡方检验：统计量 + 自由度 + p 值 + Cramér's V + 可靠性提示 */
  private computeChiSquare({
    matrix,
    rowTotals,
    colTotals,
    total,
    lowExpectedCount,
    cellCount,
    rowIsMulti,
    colIsMulti,
  }: {
    matrix: number[][];
    rowTotals: number[];
    colTotals: number[];
    total: number;
    lowExpectedCount: number;
    cellCount: number;
    rowIsMulti: boolean;
    colIsMulti: boolean;
  }) {
    const rows = rowTotals.length;
    const cols = colTotals.length;
    const degreesOfFreedom = Math.max(0, (rows - 1) * (cols - 1));

    if (!total || degreesOfFreedom === 0) {
      return {
        statistic: 0,
        degreesOfFreedom,
        pValue: 1,
        cramersV: 0,
        lowExpectedRatio: 0,
        lowExpectedCount,
        reliable: false,
        warning: '样本量不足或行列不足，无法做卡方检验',
      };
    }

    let statistic = 0;
    for (let ri = 0; ri < rows; ri++) {
      for (let ci = 0; ci < cols; ci++) {
        const expected = (rowTotals[ri] * colTotals[ci]) / total;
        if (expected <= 0) {
          continue;
        }
        const diff = matrix[ri][ci] - expected;
        statistic += (diff * diff) / expected;
      }
    }

    const pValue = chiSquarePValue(statistic, degreesOfFreedom);
    const cramersV = Math.sqrt(
      statistic / (total * Math.max(1, Math.min(rows - 1, cols - 1))),
    );

    const lowExpectedRatio = cellCount > 0 ? lowExpectedCount / cellCount : 0;
    const warnings: string[] = [];
    if (lowExpectedRatio > 0.2) {
      warnings.push(
        `${Math.round(lowExpectedRatio * 100)}% 的格子期望频数小于 5（建议合并选项或增加样本）`,
      );
    }
    if (rowIsMulti || colIsMulti) {
      warnings.push('多选题的答案不满足独立性假设，卡方结果仅供参考');
    }

    return {
      statistic: round(statistic, 3),
      degreesOfFreedom,
      pValue: round(pValue, 4),
      cramersV: round(cramersV, 3),
      lowExpectedRatio: round(lowExpectedRatio, 3),
      lowExpectedCount,
      reliable: warnings.length === 0,
      warning: warnings.join('；'),
    };
  }
}

const round = (value: number, digits = 2) => {
  const factor = Math.pow(10, digits);
  return Math.round(value * factor) / factor;
};

/* ------------------------------------------------------------------ */
/* 卡方分布 p 值                                                       */
/* ------------------------------------------------------------------ */

/**
 * 卡方分布的生存函数 P(X >= x)，自由度 df。
 * 用正则化不完全伽马函数 Q(df/2, x/2) 实现。
 *
 * 这是标准做法（Numerical Recipes 的 gammq），精度对小自由度足够，
 * 不引第三方统计库 —— 依赖越少越好。
 */
export function chiSquarePValue(x: number, df: number): number {
  if (x <= 0) {
    return 1;
  }
  if (df <= 0) {
    return 1;
  }
  return gammaQ(df / 2, x / 2);
}

/** 正则化不完全伽马 Q(a,x) = 1 - P(a,x) */
function gammaQ(a: number, x: number): number {
  if (x < 0 || a <= 0) {
    return NaN;
  }
  if (x === 0) {
    return 1;
  }
  if (x < a + 1) {
    // 级数展开算 P，再取 1-P（x 小时收敛快）
    return 1 - gammaSeries(a, x);
  }
  // 连分式算 Q（x 大时收敛快）
  return gammaContinuedFraction(a, x);
}

function gammaSeries(a: number, x: number): number {
  const maxIter = 500;
  const eps = 1e-12;
  let ap = a;
  let sum = 1 / a;
  let del = sum;
  for (let n = 1; n <= maxIter; n++) {
    ap += 1;
    del *= x / ap;
    sum += del;
    if (Math.abs(del) < Math.abs(sum) * eps) {
      break;
    }
  }
  return sum * Math.exp(-x + a * Math.log(x) - lnGamma(a));
}

function gammaContinuedFraction(a: number, x: number): number {
  const maxIter = 500;
  const eps = 1e-12;
  const tiny = 1e-300;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= maxIter; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) {
      d = tiny;
    }
    c = b + an / c;
    if (Math.abs(c) < tiny) {
      c = tiny;
    }
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) {
      break;
    }
  }
  return Math.exp(-x + a * Math.log(x) - lnGamma(a)) * h;
}

/** Lanczos 近似算 ln Γ(x) */
function lnGamma(x: number): number {
  const cof = [
    76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5,
  ];
  let y = x;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) {
    y += 1;
    ser += cof[j] / y;
  }
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}
