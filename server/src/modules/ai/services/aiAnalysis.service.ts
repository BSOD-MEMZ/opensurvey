import { Injectable } from '@nestjs/common';
import { keyBy } from 'lodash';
import { load } from 'cheerio';

import { AI_TASK, AI_SYSTEM_PROMPTS } from 'src/enums/ai';
import { Logger } from 'src/logger';
import { ResponseSchema } from 'src/models/responseSchema.entity';
import { DataItem } from 'src/interfaces/survey';
import { QUESTION_TYPE } from 'src/enums/question';
import { AIConfigService } from './aiConfig.service';
import { parseJsonFromModel } from './aiClient.service';
import { DataStatisticService } from 'src/modules/survey/services/dataStatistic.service';
import { sanitizeGeneratedCss } from 'src/utils/safeCss';

/** 能枚举选项的题型 —— 这些题可以整份结构化地喂给模型 */
const OPTION_TYPES: string[] = [
  QUESTION_TYPE.RADIO,
  QUESTION_TYPE.CHECKBOX,
  QUESTION_TYPE.BINARY_CHOICE,
  QUESTION_TYPE.VOTE,
  QUESTION_TYPE.SELECT,
  QUESTION_TYPE.IMAGE_RADIO,
  QUESTION_TYPE.IMAGE_CHECKBOX,
  QUESTION_TYPE.RADIO_STAR,
  QUESTION_TYPE.RADIO_NPS,
  QUESTION_TYPE.MATRIX_RADIO,
  QUESTION_TYPE.MATRIX_SCALE,
  QUESTION_TYPE.MATRIX_CHECKBOX,
  QUESTION_TYPE.SORT,
  QUESTION_TYPE.PROPORTION,
  QUESTION_TYPE.SLIDER,
];

/** 自由文本题型 —— 默认不外发 */
const TEXT_TYPES: string[] = [
  QUESTION_TYPE.TEXT,
  QUESTION_TYPE.TEXTAREA,
  QUESTION_TYPE.MULTI_FILL,
];

/** 单次喂给模型的题目上限，防止超长问卷把 context 打爆 */
const MAX_QUESTIONS_PER_CALL = 60;
/** 单次喂给模型的开放题答案上限 */
const MAX_TEXT_ANSWERS = 200;
/** 单条答案截断长度 */
const MAX_ANSWER_CHARS = 300;

@Injectable()
export class AIAnalysisService {
  constructor(
    private readonly aiConfigService: AIConfigService,
    private readonly dataStatisticService: DataStatisticService,
    private readonly logger: Logger,
  ) {}

  /** 把题干里的富文本标签去掉，模型不需要 HTML */
  private plainText(html: string): string {
    try {
      return load(String(html || '')).text().trim();
    } catch {
      return String(html || '').trim();
    }
  }

  /**
   * 外发前的脱敏。
   *
   * 这一步不能省：开放题里写「我叫张三，电话 13800138000」是常态，
   * 直接发给第三方模型就是把学生的个人信息交出去了。
   * 这里只处理最容易识别、后果最严重的三类：手机号 / 身份证 / 邮箱。
   * 姓名没法可靠识别，所以靠「用户显式授权 allowFreeText」这道闸兜底。
   */
  private maskPII(text: string): string {
    return String(text || '')
      // 手机号：保留前三后四，中间打码（保留结构，模型还能理解这是联系方式）
      .replace(/(1[3-9]\d)\d{4}(\d{4})/g, '$1****$2')
      // 身份证：18 位或 15 位
      .replace(/\b(\d{6})\d{8}(\d{3}[\dXx])\b/g, '$1********$2')
      .replace(/\b(\d{6})\d{6}(\d{3})\b/g, '$1******$2')
      // 邮箱：只留首字符和域名
      .replace(
        /\b([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*(@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g,
        '$1***$2',
      );
  }

  /** 把问卷题目整理成给模型看的紧凑结构 */
  private buildQuestionDigest(dataList: DataItem[]) {
    return dataList
      .filter((item) => !/section|hidden/i.test(item.type || ''))
      .slice(0, MAX_QUESTIONS_PER_CALL)
      .map((item, index) => {
        const base: Record<string, any> = {
          index: index + 1,
          field: item.field,
          type: item.type,
          title: this.plainText(item.title),
          isRequired: Boolean(item.isRequired),
        };
        if (Array.isArray(item.options) && item.options.length) {
          // 富文本标签要去掉，但保留 others 标记 —— 模型要据此判断「选项是否穷尽」
          base.options = item.options.map((opt) => ({
            text: this.plainText(opt.text),
            ...(opt.others ? { isOther: true } : {}),
          }));
        }
        if (Array.isArray((item as any).matrixRows)) {
          base.matrixRows = (item as any).matrixRows.map((row: any) =>
            this.plainText(row.text),
          );
        }
        // 显示逻辑：让模型知道哪些题是条件出现的，避免误判「缺题」
        const showRules = (item as any).showLogic;
        if (Array.isArray(showRules) && showRules.length) {
          base.conditional = true;
        }
        return base;
      });
  }

  /**
   * 问卷体检 / 清洗。
   *
   * 只发题目结构，**不发答卷数据** —— 这一步根本不需要答卷，
   * 少发数据就少一分泄露风险。
   */
  async cleanSurvey({
    userId,
    responseSchema,
    surveyId,
    dataList: overrideList,
    title: overrideTitle,
  }: {
    userId: string;
    responseSchema: ResponseSchema;
    surveyId: string;
    /** 编辑器里传当前未保存的题目，避免「必须先存盘才能体检」 */
    dataList?: DataItem[];
    title?: string;
  }) {
    const dataList: DataItem[] =
      overrideList && overrideList.length
        ? overrideList
        : responseSchema?.code?.dataConf?.dataList || [];
    if (!dataList.length) {
      throw new Error('问卷还没有题目，无法体检');
    }

    const digest = this.buildQuestionDigest(dataList);
    const total = dataList.length;
    const user = [
      `问卷标题：${this.plainText(overrideTitle || responseSchema?.title || '')}`,
      `共 ${total} 道题${total > digest.length ? `（本次送检前 ${digest.length} 道）` : ''}：`,
      JSON.stringify(digest, null, 1),
    ]
      .filter(Boolean)
      .join('\n');

    const result = await this.aiConfigService.call({
      userId,
      system: AI_SYSTEM_PROMPTS[AI_TASK.SURVEY_CLEAN],
      user,
      temperature: 0.2,
      maxTokens: 4000,
    });

    const parsed = parseJsonFromModel<{
      issues?: any[];
      summary?: string;
    }>(result.text);

    // 校验模型给的 field 是否真实存在 —— 模型偶尔会编一个 field
    const fieldSet = new Set(dataList.map((item) => item.field));
    const titleMap = keyBy(
      dataList.map((item) => ({ field: item.field, title: this.plainText(item.title) })),
      'field',
    );
    const issues = (parsed.issues || [])
      .filter((issue) => {
        if (issue?.field && !fieldSet.has(issue.field)) {
          this.logger.info(
            `AI 体检返回了不存在的 field=${issue.field}，已丢弃（surveyId=${surveyId}）`,
          );
          return false;
        }
        return true;
      })
      .map((issue) => ({
        field: issue.field || '',
        questionTitle: issue.field ? titleMap[issue.field]?.title || '' : '',
        level: ['high', 'medium', 'low'].includes(issue.level)
          ? issue.level
          : 'medium',
        type: issue.type || 'other',
        title: String(issue.title || '').slice(0, 60),
        detail: String(issue.detail || '').slice(0, 500),
        suggestion: String(issue.suggestion || '').slice(0, 500),
      }));

    return {
      summary: String(parsed.summary || '').slice(0, 300),
      issues,
      issueCount: issues.length,
      checkedQuestionCount: digest.length,
      model: result.model,
      usage: result.usage,
    };
  }

  /**
   * 数据洞察。
   *
   * 输入的统计数据**已经过聚合**（只有选项计数，没有具体谁选了哪个），
   * 所以这一步不需要外发任何个人数据。
   */
  async analyzeData({
    userId,
    responseSchema,
    surveyId,
    crossResult,
  }: {
    userId: string;
    responseSchema: ResponseSchema;
    surveyId: string;
    crossResult?: any;
  }) {
    const dataList: DataItem[] = responseSchema?.code?.dataConf?.dataList || [];
    const statList = dataList.filter((item) =>
      OPTION_TYPES.includes(item.type),
    );
    if (!statList.length) {
      throw new Error('没有可统计的选择题，无法做数据洞察');
    }

    const aggregation = await this.dataStatisticService.aggregationStatisAll({
      surveyId,
      dataList: statList,
      onlyValid: true,
    });

    const responseCount =
      Number((aggregation[0] as any)?.data?.submitionCount) || 0;
    if (!responseCount) {
      throw new Error('还没有有效答卷，无法做数据洞察');
    }

    // 只发「题目 + 选项 + 计数 + 百分比」，不发任何个体记录
    const statDigest = aggregation.map((item: any) => {
      const cells: any[] = item.data?.aggregation || [];
      const sum = cells.reduce((acc, cell) => acc + (Number(cell.count) || 0), 0);
      return {
        title: this.plainText(item.title),
        type: item.type,
        options: cells
          .slice(0, 30)
          .map((cell) => ({
            text: this.plainText(cell.text),
            count: Number(cell.count) || 0,
            percent: sum ? Number(((Number(cell.count) / sum) * 100).toFixed(1)) : 0,
          })),
        ...(item.data?.summary ? { summary: item.data.summary } : {}),
      };
    });

    const user = [
      `问卷标题：${this.plainText(responseSchema.title || '')}`,
      `有效样本量：${responseCount} 份`,
      `统计题数：${statDigest.length}`,
      '',
      '各题统计：',
      JSON.stringify(statDigest, null, 1),
      crossResult
        ? `\n额外的交叉分析（行 × 列）：\n${JSON.stringify(
            {
              row: this.plainText(crossResult.row?.title || ''),
              col: this.plainText(crossResult.col?.title || ''),
              sampleSize: crossResult.sampleSize,
              chiSquare: crossResult.chiSquare,
              rows: (crossResult.rowTotals || []).map((r: any) => ({
                text: this.plainText(r.text),
                count: r.count,
              })),
            },
            null,
            1,
          )}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const result = await this.aiConfigService.call({
      userId,
      system: AI_SYSTEM_PROMPTS[AI_TASK.DATA_INSIGHT],
      user,
      temperature: 0.4,
      maxTokens: 3000,
    });

    const parsed = parseJsonFromModel<{
      headline?: string;
      findings?: any[];
      caveats?: any[];
      suggestions?: any[];
    }>(result.text);

    return {
      headline: String(parsed.headline || '').slice(0, 200),
      findings: (parsed.findings || []).slice(0, 10).map((item) => ({
        title: String(item?.title || '').slice(0, 100),
        detail: String(item?.detail || '').slice(0, 800),
        evidence: String(item?.evidence || '').slice(0, 300),
      })),
      caveats: (parsed.caveats || [])
        .map((item) => String(item || '').slice(0, 300))
        .filter(Boolean)
        .slice(0, 8),
      suggestions: (parsed.suggestions || [])
        .map((item) => String(item || '').slice(0, 300))
        .filter(Boolean)
        .slice(0, 8),
      sampleSize: responseCount,
      model: result.model,
      usage: result.usage,
    };
  }

  /**
   * 开放题主题编码。
   *
   * 这一步**必然要外发自由文本**，所以做了两道闸：
   *   1. 用户在设置里显式打开 `allowFreeText`
   *   2. 发送前跑一遍脱敏（手机号/身份证/邮箱）
   * 没开就明确报错，而不是悄悄发出去。
   */
  async codeTextAnswers({
    userId,
    responseSchema,
    surveyId,
    field,
  }: {
    userId: string;
    responseSchema: ResponseSchema;
    surveyId: string;
    field: string;
  }) {
    const credential = await this.aiConfigService.resolveCredential(userId);
    if (!credential.allowFreeText) {
      throw new Error(
        '开放题包含答题者的自由输入，属于个人信息。请先在「AI 设置」里显式允许外发自由文本后再试。',
      );
    }

    const dataList: DataItem[] = responseSchema?.code?.dataConf?.dataList || [];
    const question = dataList.find((item) => item.field === field);
    if (!question) {
      throw new Error('题目不存在');
    }
    if (!TEXT_TYPES.includes(question.type)) {
      throw new Error('只有填空题类（单行/多行/多项填空）支持主题编码');
    }

    const { listBody } = await this.dataStatisticService.getDataTable({
      surveyId,
      pageNum: 1,
      pageSize: MAX_TEXT_ANSWERS,
      responseSchema,
      onlyValid: true,
    });

    const answers: string[] = [];
    for (const row of listBody) {
      const raw = (row as any)[field];
      if (raw === undefined || raw === null || raw === '') {
        continue;
      }
      const text = this.maskPII(
        this.plainText(String(raw)).slice(0, MAX_ANSWER_CHARS),
      );
      if (text) {
        answers.push(text);
      }
    }
    if (!answers.length) {
      throw new Error('这道题还没有有效答案');
    }

    const maskedCount = answers.length;
    const user = [
      `题目：${this.plainText(question.title)}`,
      `共有 ${maskedCount} 条有效回答（已做手机号/身份证/邮箱脱敏）：`,
      JSON.stringify(
        answers.map((text, index) => ({ index, text })),
        null,
        1,
      ),
    ].join('\n');

    const result = await this.aiConfigService.call({
      userId,
      system: AI_SYSTEM_PROMPTS[AI_TASK.TEXT_CODING],
      user,
      temperature: 0.3,
      maxTokens: 4000,
    });

    const parsed = parseJsonFromModel<{
      themes?: any[];
      assignments?: any[];
    }>(result.text);

    const themes = (parsed.themes || []).slice(0, 12).map((theme, index) => ({
      id: String(theme?.id || `t${index + 1}`),
      name: String(theme?.name || '').slice(0, 60),
      definition: String(theme?.definition || '').slice(0, 300),
      count: 0,
    }));
    const themeMap = new Map(themes.map((theme) => [theme.id, theme]));

    // 把原文与归类结果并起来，便于前端逐条核对（模型归类不一定对）
    const assignments = (parsed.assignments || [])
      .filter(
        (item) =>
          Number.isInteger(item?.index) &&
          item.index >= 0 &&
          item.index < answers.length,
      )
      .map((item) => {
        const theme = themeMap.get(String(item.themeId));
        if (theme) {
          theme.count += 1;
        }
        return {
          index: item.index,
          text: answers[item.index],
          themeId: String(item.themeId || ''),
          themeName: theme?.name || '其他',
        };
      });

    // 模型漏掉的条目补成「其他」，保证条数守恒
    const assigned = new Set(assignments.map((item) => item.index));
    answers.forEach((text, index) => {
      if (!assigned.has(index)) {
        assignments.push({
          index,
          text,
          themeId: '',
          themeName: '其他',
        });
      }
    });
    assignments.sort((a, b) => a.index - b.index);

    return {
      field,
      questionTitle: this.plainText(question.title),
      themes,
      assignments,
      total: answers.length,
      model: result.model,
      usage: result.usage,
    };
  }

  /**
   * 生成问卷皮肤 CSS。
   *
   * 只把「问卷标题 + 主题色 + 用户的一句话风格诉求」发给模型，
   * **不发任何题目内容与答卷数据** —— 改样式用不上它们。
   * 模型返回的是 CSS 源码，服务端先做一遍与前端 render 一致的过滤
   * （@import / 外链 url / expression），再交给前端预览与保存。
   */
  async generateStyleCss({
    userId,
    surveyId,
    title,
    themeColor,
    instruction,
    currentCss,
  }: {
    userId: string;
    surveyId: string;
    title?: string;
    themeColor?: string;
    instruction: string;
    /** 已有的自定义 CSS，传了就要求模型在它基础上改，而不是从零写 */
    currentCss?: string;
  }) {
    const user = [
      `问卷标题：${this.plainText(title || '（未命名问卷）')}`,
      themeColor ? `当前主题色：${themeColor}` : '',
      `想要的风格：${instruction}`,
      currentCss
        ? `\n现有的自定义 CSS（请在它的基础上调整，不要推翻重写）：\n${String(
            currentCss,
          ).slice(0, 3000)}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const result = await this.aiConfigService.call({
      userId,
      system: AI_SYSTEM_PROMPTS[AI_TASK.STYLE_CSS],
      user,
      // 样式生成希望有点变化，但又不能太飘
      temperature: 0.6,
      maxTokens: 2000,
    });

    const css = sanitizeGeneratedCss(result.text);
    if (!css.trim()) {
      throw new Error('模型没有返回可用的 CSS，请换个说法再试一次');
    }

    return {
      css,
      model: result.model,
      usage: result.usage,
      surveyId,
    };
  }

  /** 连通性测试：只发一句话，验证 Key / 地址 / 模型名是否都对 */
  async ping({ userId }: { userId: string }) {
    const startedAt = Date.now();
    const result = await this.aiConfigService.call({
      userId,
      system: '你是一个测试助手。',
      user: '请只回复两个字：可用',
      temperature: 0,
      maxTokens: 64,
    });
    return {
      ok: true,
      reply: String(result.text || '').slice(0, 100),
      model: result.model,
      elapsedMs: Date.now() - startedAt,
    };
  }

  /**
   * 按主题生成问卷。
   *
   * 只生成**题目草稿**，不直接建问卷 —— 让用户先看再决定。
   * 直接落库的话，模型编出来的怪题会变成用户要手动删的垃圾。
   */
  async generateSurvey({
    userId,
    topic,
    count,
    audience,
  }: {
    userId: string;
    topic: string;
    count?: number;
    audience?: string;
  }) {
    const targetCount = Math.min(Math.max(Number(count) || 10, 3), 25);
    const user = [
      `主题：${topic}`,
      audience ? `调查对象：${audience}` : '',
      `期望题数：${targetCount} 道左右`,
    ]
      .filter(Boolean)
      .join('\n');

    const result = await this.aiConfigService.call({
      userId,
      system: AI_SYSTEM_PROMPTS[AI_TASK.SURVEY_GENERATE],
      user,
      temperature: 0.7,
      maxTokens: 4000,
    });

    const parsed = parseJsonFromModel<{
      title?: string;
      remark?: string;
      questions?: any[];
    }>(result.text);

    /** 只放行我们真正支持的题型，其余一律降级成 text，避免前端渲染崩 */
    const ALLOWED = [
      'radio',
      'checkbox',
      'text',
      'textarea',
      'radio-star',
    ];
    const questions = (parsed.questions || [])
      .slice(0, 30)
      .map((item, index) => {
        const type = ALLOWED.includes(item?.type) ? item.type : 'text';
        const options = Array.isArray(item?.options)
          ? item.options
              .map((opt: any) => ({
                text: String(opt?.text || '').slice(0, 200),
                others: Boolean(opt?.others),
              }))
              // 空选项文案没意义，直接丢掉
              .filter((opt: any) => opt.text)
              .slice(0, 10)
          : [];
        return {
          type,
          title: String(item?.title || `题目${index + 1}`).slice(0, 300),
          isRequired: Boolean(item?.isRequired),
          options,
          ...(type === 'radio-star'
            ? { scaleMax: Math.min(Math.max(Number(item?.scaleMax) || 5, 3), 10) }
            : {}),
        };
      })
      .filter((item) => {
        if (!item.title) {
          return false;
        }
        // 填空类与评分题本来就没有选项，不能一律要求 options
        if (item.type === 'text' || item.type === 'textarea') {
          return true;
        }
        if (item.type === 'radio-star') {
          return true;
        }
        // 选择题至少两个选项才有意义
        return item.options.length >= 2;
      });

    return {
      title: String(parsed.title || topic).slice(0, 120),
      remark: String(parsed.remark || '').slice(0, 300),
      questions,
      questionCount: questions.length,
      model: result.model,
      usage: result.usage,
    };
  }
}
