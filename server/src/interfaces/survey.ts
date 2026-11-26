// 问卷配置内容定义

export interface TitleConfig {
  mainTitle: string;
  subTitle: string;
}

export interface BannerConfig {
  bgImage: string;
  videoLink: string;
  postImg: string;
}

// 问卷头部内容：标题和头图
export interface BannerConf {
  titleConfig: TitleConfig;
  bannerConfig: BannerConfig;
}

export interface NPS {
  leftText: string;
  rightText: string;
}

export interface CascaderItem {
  hash: string;
  text: string;
  children?: CascaderItem[];
}

export interface CascaderDate {
  placeholder: Array<{
    hash: string;
    text: string;
  }>;
  children: Array<CascaderItem>;
}

export interface TextRange {
  min: {
    placeholder: string;
    value: number;
  };
  max: {
    placeholder: string;
    value: number;
  };
}

/**
 * 选项随机模式
 *   none  —— 不随机（默认）
 *   all   —— 全部随机
 *   tail  —— 随机，但末尾 N 项固定（配合 randomFixedTail）
 *   group —— 分组随机：每 randomGroupSize 个一组，组内随机、组间顺序固定
 */
export enum RandomSortMode {
  None = 'none',
  All = 'all',
  Tail = 'tail',
  Group = 'group',
}

export interface DataItem {
  isRequired: boolean;
  showIndex: boolean;
  showType: boolean;
  showSpliter: boolean;
  type: string;
  valid?: string;
  field: string;
  title: string;
  placeholder: string;
  /**
   * 选项随机（旧字段，等价于 randomSortMode === 'all'）。
   * 保留是为了兼容历史数据 —— 有 randomSort: true 的老问卷依然会随机。
   */
  randomSort?: boolean;
  /** 选项随机模式；优先级高于 randomSort */
  randomSortMode?: RandomSortMode;
  /** 末项固定：最后 N 个选项不参与随机（「其他」「以上都不是」这类） */
  randomFixedTail?: number;
  /** 分组随机：每 N 个选项分成一组，组内随机、组间不动 */
  randomGroupSize?: number;
  /** 题目随机：同一页内的题目顺序随机 */
  randomQuestion?: boolean;
  checked: boolean;
  minNum: string;
  maxNum: string;
  star: number;
  nps?: NPS;
  placeholderDesc: string;
  textRange?: TextRange;
  numberRange?: TextRange;
  options?: Option[];
  // 矩阵题的行（matrix-radio / matrix-scale / matrix-checkbox / matrix-input）
  matrixRows?: Array<{ text: string; hash: string }>;
  // 矩阵量表的格数
  scaleMax?: number;
  scaleMinLabel?: string;
  scaleMaxLabel?: string;
  // 矩阵填空单元格的提示文案
  matrixPlaceholder?: string;
  // 多项填空的填空项
  fillBlanks?: Array<{ text: string; hash: string }>;
  blankPlaceholder?: string;
  // 日期 / 时间
  dateRange?: boolean;
  dateMin?: string;
  dateMax?: string;
  timeRange?: boolean;
  timeStep?: number;
  // 文件上传
  uploadType?: string;
  fileCount?: number;
  fileMaxSize?: number;
  fileAccept?: string;
  // 图片题
  columns?: number;
  showOptionText?: boolean;
  // 比重题
  total?: number;
  // 计算题
  calcFields?: Array<{ field: string; label: string }>;
  calcFormula?: string;
  calcPrecision?: number;
  calcUnit?: string;
  calcVisible?: boolean;
  // 段落说明的正文（富文本）
  desc?: string;
  importKey?: string;
  importData?: string;
  cOption?: string;
  cOptions?: string[];
  exclude?: boolean;
  rangeConfig?: any;
  starStyle?: string;
  innerType?: string;
  cascaderData: CascaderDate;
  quotaDisplay?: boolean;
  /** 考试模式：该题的标准答案（选项 hash 数组，或文本题的字符串） */
  examAnswer?: string | string[];
  /** 考试模式：该题分值，默认 1 */
  examScore?: number;
}

export interface Option {
  text: string;
  others: boolean;
  mustOthers?: boolean;
  othersKey?: string;
  placeholderDesc: string;
  hash: string;
  quota?: number;
}

export interface DataConf {
  dataList: DataItem[];
}

export interface ConfirmAgain {
  is_again: boolean;
  again_text: string;
}

export interface MsgContent {
  msg_200: string;
  msg_9001: string;
  msg_9002: string;
  msg_9003: string;
  msg_9004: string;
}

export interface SubmitConf {
  submitTitle: string;
  confirmAgain: ConfirmAgain;
  msgContent: MsgContent;
  // 提交成功页：自动跳转（作者在「结果页 → 自动跳转」配置）
  linkConf?: {
    enable?: boolean;
    url?: string;
    /** 延迟秒数 */
    delay?: number;
  };
  // 提交成功页：抽奖转盘（作者在「结果页 → 抽奖转盘」配置）
  luckDrawConf?: {
    enable?: boolean;
    title?: string;
    prizes?: {
      /** 奖品名称 */
      name: string;
      /** emoji / 文字 / 图片地址 */
      icon?: string;
      /** 爆率：相对权重，按总和归一化 */
      rate: number;
    }[];
  };
}

// 白名单类型
export enum WhitelistType {
  ALL = 'ALL',
  // 自定义
  CUSTOM = 'CUSTOM',
}

// 白名单用户类型
export enum MemberType {
  // 手机号
  MOBILE = 'MOBILE',
  // 邮箱
  EMAIL = 'EMAIL',
}

export interface BaseConf {
  beginTime: string;
  endTime: string;
  answerBegTime: string;
  answerEndTime: string;
  tLimit: number;
  language: string;
  // 访问密码开关
  passwordSwitch?: boolean;
  // 密码
  password?: string | null;
  // 白名单类型
  whitelistType?: WhitelistType;
  // 白名单用户类型
  memberType?: MemberType;
  // 白名单列表
  whitelist?: string[];
  // 提示语
  whitelistTip?: string;
  // 考试模式：开启后按每题的 examAnswer/examScore 自动判分
  examMode?: boolean;
  // 考试模式：及格分（用于成绩单提示，不影响判分）
  examPassScore?: number;
  // 考试模式：交卷后是否展示成绩单（逐题对错 + 解析）
  examShowResult?: boolean;
  // 考试模式：排行榜开关与展示条数
  examLeaderboard?: {
    enable?: boolean;
    limit?: number;
    /** 只展示及格的人 */
    onlyPassed?: boolean;
  };
  // 是否允许同一人重复作答（默认 false：同一浏览器只能提交一次）
  repeatAnswer?: boolean;
  /**
   * 公开结果页：开启后任何人凭 token 可只读查看统计结果（不需要登录）。
   * token 由服务端在开启时生成，重置即失效旧链接。
   */
  shareResult?: ShareResultConf;
}

export interface ShareResultConf {
  enable?: boolean;
  token?: string;
  /** 访问密码（空 = 不需要） */
  password?: string;
  /** 是否展示答题者明细（默认 false，只出统计） */
  allowDetail?: boolean;
  openAt?: string;
  /** 作者自定义的展示标题 */
  title?: string;
}

export interface SkinConf {
  skinColor: string;
  inputBgColor: string;
  backgroundConf: {
    color: string;
    type: string;
    image: string;
  };
  contentConf: {
    opacity: number;
  };
  themeConf: {
    color: string;
  };
}

export interface BottomConf {
  logoImage: string;
  logoImageWidth: string;
}

export interface SurveySchemaInterface {
  bannerConf: BannerConf;
  dataConf: DataConf;
  submitConf: SubmitConf;
  baseConf: BaseConf;
  skinConf: SkinConf;
  bottomConf: BottomConf;
}
