/**
 * Lucide 图标注册表（按名字查组件）
 *
 * 为什么需要这张表：有些调用点的图标名是**数据**而不是模板里的标签
 * （比如 `channel.ts` 的 CHANNEL_TYPE_ICON、`analysisConfig.js` 的 tab 图标、
 * `workSpace.ts` 的侧栏菜单图标），没法直接写 `<i-lucide-xxx />`，
 * 只能「名字 → 组件」查表渲染。
 *
 * 模板里能用静态标签的地方仍然建议直接写 `<i-lucide-xxx />`（unplugin-icons 自动导入），
 * 不必绕这张表。新增图标时：在这里 import 一次并登记名字即可。
 */
import IconArrowDown from '~icons/lucide/arrow-down'
import IconArrowRight from '~icons/lucide/arrow-right'
import IconArrowUp from '~icons/lucide/arrow-up'
import IconArrowUpDown from '~icons/lucide/arrow-up-down'
import IconBan from '~icons/lucide/ban'
import IconChartColumn from '~icons/lucide/chart-column'
import IconCircleCheck from '~icons/lucide/circle-check'
import IconCodeXml from '~icons/lucide/code-xml'
import IconCopy from '~icons/lucide/copy'
import IconDownload from '~icons/lucide/download'
import IconEllipsis from '~icons/lucide/ellipsis'
import IconFilePlus from '~icons/lucide/file-plus'
import IconFileSpreadsheet from '~icons/lucide/file-spreadsheet'
import IconFileText from '~icons/lucide/file-text'
import IconFolder from '~icons/lucide/folder'
import IconGlobe from '~icons/lucide/globe'
import IconGripVertical from '~icons/lucide/grip-vertical'
import IconHistory from '~icons/lucide/history'
import IconInfo from '~icons/lucide/info'
import IconLink from '~icons/lucide/link'
import IconMaximize2 from '~icons/lucide/maximize-2'
import IconPackage from '~icons/lucide/package'
import IconPlay from '~icons/lucide/play'
import IconPlus from '~icons/lucide/plus'
import IconQrCode from '~icons/lucide/qr-code'
import IconSave from '~icons/lucide/save'
import IconSmartphone from '~icons/lucide/smartphone'
import IconTable from '~icons/lucide/table'
import IconTrash from '~icons/lucide/trash'
import IconUpload from '~icons/lucide/upload'
import IconAppWindow from '~icons/lucide/app-window'
import IconGrid3x3 from '~icons/lucide/grid-3x3'
import IconChartPie from '~icons/lucide/chart-pie'
import IconScrollText from '~icons/lucide/scroll-text'
import IconTrophy from '~icons/lucide/trophy'
import IconShare2 from '~icons/lucide/share-2'
import IconShieldCheck from '~icons/lucide/shield-check'
import IconSparkles from '~icons/lucide/sparkles'
import IconBrain from '~icons/lucide/brain'
import IconSettings from '~icons/lucide/settings'
import IconKeyRound from '~icons/lucide/key-round'
import IconPlugZap from '~icons/lucide/plug-zap'
import IconZoomIn from '~icons/lucide/zoom-in'
import IconZoomOut from '~icons/lucide/zoom-out'

/**
 * 名字 → 组件。
 * 命名用 Lucide 官方的 kebab-case，方便和 `docs/16-图标统一迁移指南.md` 的映射表对照。
 */
export const LUCIDE_ICONS: Record<string, any> = {
  'app-window': IconAppWindow,
  'grid-3x3': IconGrid3x3,
  'chart-pie': IconChartPie,
  'scroll-text': IconScrollText,
  trophy: IconTrophy,
  'share-2': IconShare2,
  'shield-check': IconShieldCheck,
  sparkles: IconSparkles,
  brain: IconBrain,
  settings: IconSettings,
  'key-round': IconKeyRound,
  'plug-zap': IconPlugZap,
  'arrow-down': IconArrowDown,
  'arrow-right': IconArrowRight,
  'arrow-up': IconArrowUp,
  'arrow-up-down': IconArrowUpDown,
  ban: IconBan,
  'chart-column': IconChartColumn,
  'circle-check': IconCircleCheck,
  'code-xml': IconCodeXml,
  copy: IconCopy,
  download: IconDownload,
  ellipsis: IconEllipsis,
  'file-plus': IconFilePlus,
  'file-spreadsheet': IconFileSpreadsheet,
  'file-text': IconFileText,
  folder: IconFolder,
  globe: IconGlobe,
  'grip-vertical': IconGripVertical,
  history: IconHistory,
  info: IconInfo,
  link: IconLink,
  'maximize-2': IconMaximize2,
  package: IconPackage,
  play: IconPlay,
  plus: IconPlus,
  'qr-code': IconQrCode,
  save: IconSave,
  smartphone: IconSmartphone,
  table: IconTable,
  trash: IconTrash,
  upload: IconUpload,
  'zoom-in': IconZoomIn,
  'zoom-out': IconZoomOut
}

export type LucideName = keyof typeof LUCIDE_ICONS

/** 查不到就返回 null，渲染层据此跳过（不要静默显示成豆腐块） */
export const getLucideIcon = (name?: string | null) => (name && LUCIDE_ICONS[name]) || null
