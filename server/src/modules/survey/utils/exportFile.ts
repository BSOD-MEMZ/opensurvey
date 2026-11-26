/**
 * 导出文件的各种编码器：CSV / XLSX / SPSS .sav
 *
 * 三个格式共用同一份「表头 + 行」数据（来自 DataStatisticService.getDataTable），
 * 只是序列化方式不同 —— 避免出现「Excel 和 CSV 列不一致」这种典型毛病。
 */
import xlsx from 'node-xlsx';

/** 一行里的单元格允许的值 */
export type CellValue = string | number | null | undefined;

export interface ExportTable {
  /** 表头文案（已去 HTML） */
  head: string[];
  /** 行数据 */
  rows: CellValue[][];
}

/** Excel 对单格字符数有 32767 的限制，超了会直接报错 */
const EXCEL_CELL_MAX = 32767;
/** CSV 单格也做截断，避免超长文本把文件撑爆 */
const CSV_CELL_MAX = 32767;

const clamp = (value: string, max: number) =>
  value.length > max ? value.slice(0, max) : value;

/** 数字列：整列都是数字（或空）才当数字，否则按文本导出 */
export function detectNumericColumns(rows: CellValue[][]): boolean[] {
  if (!rows.length) {
    return [];
  }
  const width = rows[0]?.length || 0;
  const flags = new Array(width).fill(true);
  for (const row of rows) {
    for (let i = 0; i < width; i++) {
      if (!flags[i]) {
        continue;
      }
      const value = row[i];
      if (value === null || value === undefined || value === '') {
        continue;
      }
      if (typeof value === 'number') {
        continue;
      }
      // 纯数字字符串也当数字（例如 "3.5"）
      if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())) {
        continue;
      }
      flags[i] = false;
    }
  }
  return flags;
}

/* ------------------------------------------------------------------ */
/* XLSX                                                                */
/* ------------------------------------------------------------------ */

export function toXlsx(table: ExportTable): Buffer {
  const data = [
    table.head.map((item) => clamp(String(item ?? ''), EXCEL_CELL_MAX)),
    ...table.rows.map((row) =>
      row.map((cell) => {
        if (cell === null || cell === undefined) {
          return '';
        }
        if (typeof cell === 'number') {
          return cell;
        }
        return clamp(String(cell), EXCEL_CELL_MAX);
      }),
    ),
  ];
  return xlsx.build([{ name: 'sheet1', data, options: {} }]);
}

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */

/**
 * CSV 转义：
 *  - 含 , " \r \n 的必须加双引号，内部双引号翻倍
 *  - 以 = + - @ 开头的要防 CSV 注入（Excel 会把它们当公式执行）
 */
function escapeCsvCell(cell: CellValue): string {
  if (cell === null || cell === undefined) {
    return '';
  }
  let text = typeof cell === 'number' ? String(cell) : String(cell);
  text = clamp(text, CSV_CELL_MAX);
  // 防公式注入：加一个前置单引号
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * CSV。带 UTF-8 BOM —— 不带的话 Excel 打开中文会乱码，这是国内最常见的坑。
 */
export function toCsv(table: ExportTable): Buffer {
  const lines: string[] = [];
  lines.push(table.head.map((item) => escapeCsvCell(item)).join(','));
  for (const row of table.rows) {
    lines.push(row.map((cell) => escapeCsvCell(cell)).join(','));
  }
  const body = lines.join('\r\n');
  return Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from(body, 'utf8'),
  ]);
}

/* ------------------------------------------------------------------ */
/* SPSS .sav                                                           */
/* ------------------------------------------------------------------ */

/**
 * 最小可用的 SPSS .sav 写入器。
 *
 * 实现的子集：
 *   - 系统文件头（176 字节，$FL2）
 *   - 变量记录（type 2）+ 变量标签（type 2 带 1 字节长度 + 标签）
 *   - 长字符串的续接记录（type 2 / type = -1）
 *   - 数据记录（type 7）无压缩
 *   - 字典结束（type 999）
 *
 * 不实现：值标签、缺失值定义、权重、多字节字符集声明。
 * 因为我们导出的单元格已经是「可读文案」（选项 hash 早就还原成文本了），
 * 不需要值标签；SPSS 默认按 UTF-8 读，中文正常。
 */
const SAV_HEADER_SIZE = 176;
const SAV_VAR_RECORD_SIZE = 32;
const SAV_MAX_STRING_WIDTH = 255;

/** SPSS 打印/写入格式码 */
const FORMAT_F = 5; // F 数值
const FORMAT_A = 1; // A 字符

interface SavVariable {
  /** SPSS 变量名，最长 64 字符，只能字母数字下划线 @ # $ .，且不能以 . 结尾 */
  name: string;
  label: string;
  /** 0 = 数值；>0 = 字符串宽度 */
  width: number;
  /** 小数位（仅数值） */
  decimals: number;
  numeric: boolean;
}

/** SPSS 变量名清洗：非法字符换下划线，重复的加后缀，保留可读性 */
function normalizeVariableNames(head: string[]): string[] {
  const used = new Set<string>();
  return head.map((raw, index) => {
    let name = String(raw ?? '')
      // 去 HTML 标签残留
      .replace(/<[^>]*>/g, '')
      .replace(/[^A-Za-z0-9_\u4e00-\u9fa5@#$]/g, '_')
      .replace(/^_+/, '')
      .slice(0, 60);
    if (!name) {
      name = `V${index + 1}`;
    }
    // SPSS 变量名不能以 . 结尾
    name = name.replace(/\.+$/, '');
    if (!/^[A-Za-z0-9_\u4e00-\u9fa5@#$]/.test(name)) {
      name = `V${index + 1}_${name}`;
    }
    let candidate = name;
    let suffix = 1;
    while (used.has(candidate.toUpperCase())) {
      candidate = `${name}_${suffix}`.slice(0, 64);
      suffix++;
    }
    used.add(candidate.toUpperCase());
    return candidate;
  });
}

function writeInt32LE(buffer: Buffer, offset: number, value: number) {
  buffer.writeInt32LE(value | 0, offset);
}

function writeDoubleLE(buffer: Buffer, offset: number, value: number) {
  buffer.writeDoubleLE(value, offset);
}

/** 生成 176 字节的系统文件头 */
function buildSavHeader({
  caseCount,
  varCount,
  createdAt,
}: {
  caseCount: number;
  varCount: number;
  createdAt: Date;
}): Buffer {
  const header = Buffer.alloc(SAV_HEADER_SIZE);
  // rec_type
  header.write('$FL2', 0, 4, 'ascii');
  // prod_name：60 字节
  header.write('@(#) SPSS DATA FILE OpenSurvey', 4, 60, 'ascii');
  // layout_code = 2
  writeInt32LE(header, 64, 2);
  // nominal_case_size
  writeInt32LE(header, 68, varCount);
  // compression = 0（不压缩，读写最简单、也最不容易出错）
  writeInt32LE(header, 72, 0);
  // weight_index = 0
  writeInt32LE(header, 76, 0);
  // ncases
  writeInt32LE(header, 80, caseCount);
  // bias = 100.0（未压缩时无意义，但规范要求写）
  writeDoubleLE(header, 84, 100.0);

  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  const dateText = `${String(createdAt.getDate()).padStart(2, '0')} ${months[createdAt.getMonth()]} ${String(createdAt.getFullYear()).slice(2)}`;
  header.write(dateText, 92, 9, 'ascii');
  const pad = (n: number) => String(n).padStart(2, '0');
  header.write(
    `${pad(createdAt.getHours())}:${pad(createdAt.getMinutes())}:${pad(createdAt.getSeconds())}`,
    101,
    8,
    'ascii',
  );
  // file_label：64 字节
  header.write('OpenSurvey export', 109, 64, 'ascii');
  // 末尾 3 字节填充保持 0
  return header;
}

/** 变量记录（+ 变量标签 + 长字符串续接） */
function buildVariableRecords(variables: SavVariable[]): Buffer {
  const chunks: Buffer[] = [];

  for (const variable of variables) {
    const record = Buffer.alloc(SAV_VAR_RECORD_SIZE);
    writeInt32LE(record, 0, 2); // rec_type = 2
    // type：0 = 数值；1..255 = 字符串宽度
    writeInt32LE(record, 4, variable.numeric ? 0 : variable.width);
    writeInt32LE(record, 8, variable.label ? 1 : 0);
    writeInt32LE(record, 12, 0); // n_missing_values
    // print_format: [format_code(1)][width(1)][decimals(1)][0]
    const width = variable.numeric
      ? Math.min(40, Math.max(8, 8))
      : Math.min(255, Math.max(1, variable.width));
    record.writeUInt8(variable.numeric ? FORMAT_F : FORMAT_A, 16);
    record.writeUInt8(width, 17);
    record.writeUInt8(variable.numeric ? variable.decimals : 0, 18);
    record.writeUInt8(0, 19);
    // write_format：与 print 相同
    record.writeUInt8(variable.numeric ? FORMAT_F : FORMAT_A, 20);
    record.writeUInt8(width, 21);
    record.writeUInt8(variable.numeric ? variable.decimals : 0, 22);
    record.writeUInt8(0, 23);
    // name：8 字节
    record.write(variable.name.slice(0, 8).toUpperCase(), 24, 8, 'ascii');
    chunks.push(record);

    // 变量标签
    if (variable.label) {
      const labelBytes = Buffer.from(variable.label, 'utf8');
      // 记录头是 8 字节：rec_type(4) + 标签长度(4)，然后是标签正文（补齐到 4 的倍数）
      const lengthField = Buffer.alloc(8);
      writeInt32LE(lengthField, 0, 2); // rec_type
      writeInt32LE(lengthField, 4, labelBytes.length);
      const paddedLength =
        labelBytes.length + ((4 - (labelBytes.length % 4)) % 4);
      const labelBuffer = Buffer.alloc(paddedLength);
      labelBytes.copy(labelBuffer);
      chunks.push(lengthField, labelBuffer);
    }

    // 长字符串续接：spss 把 >8 字节的字符串拆成多条变量记录
    if (!variable.numeric && variable.width > 8) {
      const extra = Math.ceil((variable.width - 8) / 8);
      for (let i = 0; i < extra; i++) {
        const cont = Buffer.alloc(SAV_VAR_RECORD_SIZE);
        writeInt32LE(cont, 0, 2);
        writeInt32LE(cont, 4, -1); // 续接标记
        writeInt32LE(cont, 8, 0);
        writeInt32LE(cont, 12, 0);
        // 格式与主记录一致（A）
        cont.writeUInt8(FORMAT_A, 16);
        cont.writeUInt8(Math.min(255, Math.max(1, variable.width)), 17);
        cont.writeUInt8(0, 18);
        cont.writeUInt8(0, 19);
        cont.writeUInt8(FORMAT_A, 20);
        cont.writeUInt8(Math.min(255, Math.max(1, variable.width)), 21);
        cont.writeUInt8(0, 22);
        cont.writeUInt8(0, 23);
        chunks.push(cont);
      }
    }
  }

  return Buffer.concat(chunks);
}

/** 数据记录：type 7 头 + 每行数据 */
function buildDataRecords(
  variables: SavVariable[],
  rows: CellValue[][],
): Buffer {
  const chunks: Buffer[] = [];

  for (const row of rows) {
    // 每个 case 以 4 字节 rec_type = 7 开头
    const head = Buffer.alloc(4);
    writeInt32LE(head, 0, 7);
    chunks.push(head);

    const cells: Buffer[] = [];
    let byteLength = 0;
    for (let i = 0; i < variables.length; i++) {
      const variable = variables[i];
      const raw = row[i];
      if (variable.numeric) {
        const num =
          raw === null || raw === undefined || raw === ''
            ? 0
            : Number(raw);
        const cell = Buffer.alloc(8);
        writeDoubleLE(cell, 0, Number.isFinite(num) ? num : 0);
        cells.push(cell);
        byteLength += 8;
      } else {
        const text = raw === null || raw === undefined ? '' : String(raw);
        const cell = Buffer.alloc(variable.width);
        Buffer.from(text, 'utf8').copy(cell, 0, 0, variable.width);
        cells.push(cell);
        byteLength += variable.width;
      }
    }
    // 整个 case 补齐到 8 字节的倍数
    const padding = (8 - (byteLength % 8)) % 8;
    if (padding) {
      cells.push(Buffer.alloc(padding));
    }
    chunks.push(Buffer.concat(cells));
  }

  return Buffer.concat(chunks);
}

/**
 * 把「表头 + 行」写成 SPSS .sav。
 *
 * 列类型判定：整列都是数字 → 数值变量（F 格式）；否则字符串变量（A 格式）。
 * 字符串超过 255 字节会被截断 —— SPSS 传统格式的上限。
 */
export function toSav(table: ExportTable): Buffer {
  const numericFlags = detectNumericColumns(table.rows);
  const names = normalizeVariableNames(table.head);

  const variables: SavVariable[] = table.head.map((label, index) => {
    const numeric = numericFlags[index] !== false;
    if (numeric) {
      return {
        name: names[index],
        label: String(label ?? '').slice(0, 255),
        width: 0,
        decimals: 2,
        numeric: true,
      };
    }
    // 字符串宽度取该列最大值，至少 1
    let maxLength = 1;
    for (const row of table.rows) {
      const value = row[index];
      if (value === null || value === undefined) {
        continue;
      }
      const bytes = Buffer.byteLength(String(value), 'utf8');
      if (bytes > maxLength) {
        maxLength = bytes;
      }
    }
    return {
      name: names[index],
      label: String(label ?? '').slice(0, 255),
      width: Math.min(SAV_MAX_STRING_WIDTH, Math.max(1, maxLength)),
      decimals: 0,
      numeric: false,
    };
  });

  const createdAt = new Date();
  const header = buildSavHeader({
    caseCount: table.rows.length,
    varCount: variables.length,
    createdAt,
  });
  const variableRecords = buildVariableRecords(variables);
  const dictionaryEnd = Buffer.alloc(8);
  writeInt32LE(dictionaryEnd, 0, 999); // rec_type = 999
  writeInt32LE(dictionaryEnd, 4, 0);
  const dataRecords = buildDataRecords(variables, table.rows);

  return Buffer.concat([
    header,
    variableRecords,
    dictionaryEnd,
    dataRecords,
  ]);
}
