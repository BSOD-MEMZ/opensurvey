/**
 * 单份答卷导出成 Word（.docx）。
 *
 * 场景：访谈 / 个案研究要交「原始记录」，老师要的往往是一份能直接打开、
 * 能批注、能打印的文档，而不是再来一张 Excel。
 *
 * 用 docx 库生成真正的 .docx（不是把 HTML 改名成 .doc 那种假 Word）。
 */
import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
  BorderStyle,
} from 'docx';

export interface WordAnswerItem {
  title: string;
  type: string;
  /** 已还原成可读文案的答案 */
  answerText: string;
  /** 考试模式：该题得分 */
  score?: number | null;
  fullScore?: number | null;
  correct?: boolean | null;
}

export interface WordResponseDetail {
  surveyTitle: string;
  responseId: string;
  submittedAt: string;
  durationSeconds: number;
  channelId?: string;
  respondentId?: string;
  isInvalid?: boolean;
  invalidReason?: string;
  examScore?: number | null;
  examFullScore?: number | null;
  items: WordAnswerItem[];
}

const makeRow = (label: string, value: string) =>
  new Paragraph({
    spacing: { after: 80 },
    children: [
      new TextRun({ text: `${label}：`, bold: true }),
      new TextRun({ text: value || '—' }),
    ],
  });

/**
 * 生成 .docx 的 Buffer。
 */
export async function buildResponseDocx(
  detail: WordResponseDetail,
): Promise<Buffer> {
  const children: Paragraph[] = [];

  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      alignment: AlignmentType.CENTER,
      spacing: { after: 240 },
      children: [new TextRun({ text: detail.surveyTitle || '问卷答卷', bold: true })],
    }),
  );

  // 元信息表（用段落模拟，避免表格在窄页里挤成一团）
  children.push(
    makeRow('答卷编号', detail.responseId),
    makeRow('提交时间', detail.submittedAt),
    makeRow('作答用时', `${detail.durationSeconds} 秒`),
    makeRow('投放渠道', detail.channelId || '直接访问'),
  );
  if (detail.respondentId) {
    children.push(makeRow('作答者标识', detail.respondentId));
  }
  if (detail.isInvalid) {
    children.push(
      new Paragraph({
        spacing: { after: 80 },
        children: [
          new TextRun({ text: '有效性：', bold: true }),
          new TextRun({
            text: `已标记为无效${detail.invalidReason ? `（${detail.invalidReason}）` : ''}`,
            color: 'C00000',
          }),
        ],
      }),
    );
  }
  if (
    detail.examScore !== null &&
    detail.examScore !== undefined &&
    detail.examFullScore
  ) {
    children.push(
      makeRow('考试得分', `${detail.examScore} / ${detail.examFullScore}`),
    );
  }

  children.push(
    new Paragraph({
      spacing: { before: 240, after: 120 },
      border: {
        bottom: {
          style: BorderStyle.SINGLE,
          size: 6,
          color: '999999',
        },
      },
      children: [new TextRun({ text: '作答明细', bold: true, size: 28 })],
    }),
  );

  detail.items.forEach((item, index) => {
    const suffix =
      item.score !== null && item.score !== undefined && item.fullScore
        ? `（得分 ${item.score} / ${item.fullScore}${item.correct === false ? '，错误' : ''}）`
        : '';
    children.push(
      new Paragraph({
        spacing: { before: 120, after: 40 },
        children: [
          new TextRun({
            text: `${index + 1}. ${item.title}${suffix}`,
            bold: true,
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 100 },
        indent: { left: 360 },
        children: [new TextRun({ text: item.answerText || '（未作答）' })],
      }),
    );
  });

  children.push(
    new Paragraph({
      spacing: { before: 320 },
      children: [
        new TextRun({
          text: `导出时间：${new Date().toLocaleString('zh-CN')}`,
          size: 18,
          color: '888888',
        }),
      ],
    }),
  );

  const doc = new Document({
    creator: 'OpenSurvey',
    title: detail.surveyTitle || '答卷导出',
    description: `答卷 ${detail.responseId}`,
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
}
