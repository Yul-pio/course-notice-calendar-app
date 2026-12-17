import { decodeTextBytes } from './zhika/encoding.mjs';
import { parseDelimitedRows, parseXlsxArrayBuffer } from './zhika/wordlist.mjs';

const COLUMN_ALIASES = {
  name: ['课程', '课程名称', '课程名', '科目', 'course', 'name', 'subject'],
  day: ['星期', '周几', '星期几', '上课星期', 'day', 'weekday'],
  weeks: ['周次', '上课周次', '周', 'weeks', 'week'],
  section: ['节次', '上课节次', '节次范围', 'sections', 'periods', 'section'],
  sectionStart: ['起始节', '开始节', '起始节次', 'start', 'startsection', 'sectionstart'],
  sectionEnd: ['结束节', '结束节次', 'endsection', 'sectionend', 'end'],
  room: ['教室', '地点', '上课地点', '上课教室', 'classroom', 'room', 'location']
};

function normalize(value) {
  return String(value == null ? '' : value).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function compactHeader(value) {
  return normalize(value).toLowerCase().replace(/[\s_\-—–/\\()[\]（）【】:：,，.。]+/g, '');
}

function columnRole(cell) {
  const key = compactHeader(cell);
  if (!key) return null;
  for (const role of Object.keys(COLUMN_ALIASES)) {
    for (const alias of COLUMN_ALIASES[role]) {
      if (key === compactHeader(alias)) return role;
    }
  }
  for (const role of ['name', 'day', 'weeks', 'section', 'sectionStart', 'sectionEnd', 'room']) {
    for (const alias of COLUMN_ALIASES[role]) {
      const target = compactHeader(alias);
      if (target.length >= 2 && key.includes(target)) return role;
    }
  }
  return null;
}

export function detectTimetableColumns(rows) {
  const first = (rows?.[0] || []).map(normalize);
  const columns = {};
  first.forEach((cell, index) => {
    const role = columnRole(cell);
    if (role && columns[role] == null) columns[role] = index;
  });
  const hasHeader = columns.name != null && (columns.day != null || columns.weeks != null || columns.section != null || columns.sectionStart != null);
  return hasHeader ? { columns, headerFound: true, dataStart: 1 } : { columns: {}, headerFound: false, dataStart: 0 };
}

export function parseDay(value) {
  const text = normalize(value).toLowerCase();
  if (!text) return null;
  const map = {
    '一': 0, '二': 1, '三': 2, '四': 3, '五': 4, '六': 5, '日': 6, '天': 6,
    '周一': 0, '周二': 1, '周三': 2, '周四': 3, '周五': 4, '周六': 5, '周日': 6, '周天': 6,
    '星期一': 0, '星期二': 1, '星期三': 2, '星期四': 3, '星期五': 4, '星期六': 5, '星期日': 6, '星期天': 6,
    '礼拜一': 0, '礼拜二': 1, '礼拜三': 2, '礼拜四': 3, '礼拜五': 4, '礼拜六': 5, '礼拜日': 6, '礼拜天': 6,
    monday: 0, mon: 0, tuesday: 1, tue: 1, tues: 1, wednesday: 2, wed: 2, thursday: 3, thu: 3, thur: 3, thurs: 3,
    friday: 4, fri: 4, saturday: 5, sat: 5, sunday: 6, sun: 6
  };
  if (Object.prototype.hasOwnProperty.call(map, text)) return map[text];
  const number = Number(text);
  if (Number.isInteger(number) && number >= 1 && number <= 7) return number - 1;
  if (Number.isInteger(number) && number === 0) return 6;
  return null;
}

export function normalizeWeekSpec(value) {
  let spec = normalize(value).replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 65248));
  if (!spec) return '';
  const single = /单周|\(单\)|（单）|\[单\]/.test(spec);
  const double = /双周|\(双\)|（双）|\[双\]/.test(spec);
  spec = spec
    .replace(/第/g, '')
    .replace(/[（）()\[\]【】\s]/g, '')
    .replace(/至|到|—|–|~/g, '-')
    .replace(/周/g, '')
    .replace(/单周|双周|单|双/g, '')
    .replace(/[，,]/g, ',');
  if (!/^\d{1,2}(?:-\d{1,2})?(?:,\d{1,2}(?:-\d{1,2})?)*$/.test(spec)) return '';
  return `${spec}${single ? '单周' : double ? '双周' : ''}`;
}

export function parseSectionRange(value) {
  const text = normalize(value).replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 65248));
  if (!text) return { sectionStart: null, sectionEnd: null };
  const range = text.match(/(\d{1,2})\s*(?:-|—|–|~|～|至|到)\s*(\d{1,2})/);
  if (range) return { sectionStart: Number(range[1]), sectionEnd: Number(range[2]) };
  const single = text.match(/(\d{1,2})/);
  if (single) return { sectionStart: Number(single[1]), sectionEnd: Number(single[1]) };
  return { sectionStart: null, sectionEnd: null };
}

function decodeHtml(value) {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
}

export function parseTimetableHtml(html) {
  const rows = [];
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch;
  while ((rowMatch = rowRe.exec(String(html || '')))) {
    const cells = [];
    const cellRe = /<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
    let cellMatch;
    while ((cellMatch = cellRe.exec(rowMatch[1]))) {
      const text = decodeHtml(cellMatch[1].replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' '));
      cells.push(normalize(text));
    }
    if (cells.some(Boolean)) rows.push(cells);
  }
  return rows;
}

export function parseTimetableRows(inputRows) {
  const rows = (Array.isArray(inputRows) ? inputRows : []).map((row) => row.map(normalize)).filter((row) => row.some(Boolean));
  if (!rows.length) throw new Error('表格里没有可读取的内容。');
  const detected = detectTimetableColumns(rows);
  if (!detected.headerFound) {
    throw new Error('没有识别到课表表头。请让第一行包含：课程名称、星期、周次、节次、教室（例如：课程,星期,周次,节次,教室）。');
  }
  const { columns, dataStart } = detected;
  const courses = [];
  const warnings = [];
  for (let index = dataStart; index < rows.length; index += 1) {
    const row = rows[index];
    if (!row.some(Boolean)) continue;
    const name = normalize(row[columns.name]);
    const day = parseDay(row[columns.day]);
    const weeks = normalizeWeekSpec(columns.weeks != null ? row[columns.weeks] : '');
    let sectionStart = columns.sectionStart != null ? Number(normalize(row[columns.sectionStart])) : null;
    let sectionEnd = columns.sectionEnd != null ? Number(normalize(row[columns.sectionEnd])) : null;
    if ((!Number.isInteger(sectionStart) || !Number.isInteger(sectionEnd)) && columns.section != null) {
      const parsed = parseSectionRange(row[columns.section]);
      sectionStart = parsed.sectionStart;
      sectionEnd = parsed.sectionEnd;
    }
    const room = columns.room != null ? normalize(row[columns.room]) : '';
    if (!name && day == null && !weeks && sectionStart == null) continue;
    const provisional = !name || day == null || !weeks || !Number.isInteger(sectionStart) || !Number.isInteger(sectionEnd);
    if (provisional) warnings.push(`第 ${index + 1} 行有字段无法识别（课程、星期、周次或节次）`);
    courses.push({
      id: crypto.randomUUID(),
      name: name || '待确认课程',
      day: day == null ? 0 : day,
      weeks,
      sectionStart: Number.isInteger(sectionStart) ? sectionStart : 1,
      sectionEnd: Number.isInteger(sectionEnd) && Number.isInteger(sectionStart) && sectionEnd >= sectionStart ? sectionEnd : (Number.isInteger(sectionStart) ? sectionStart : 1),
      room,
      provisional: provisional || undefined
    });
  }
  if (!courses.length) throw new Error('表头识别成功，但没有读到课程行。');
  return { courses, warnings, columns: detected.columns, headerRow: rows[0], totalRows: rows.length - 1 };
}

export async function parseTimetableArrayBuffer(buffer, extension = 'xlsx') {
  if (extension === 'html' || extension === 'htm') {
    const decoded = decodeTextBytes(new Uint8Array(buffer));
    return parseTimetableRows(parseTimetableHtml(decoded.text));
  }
  if (extension === 'csv' || extension === 'tsv') {
    const decoded = decodeTextBytes(new Uint8Array(buffer));
    return parseTimetableRows(parseDelimitedRows(decoded.text));
  }
  if (extension === 'xlsx') {
    const parsed = await parseXlsxArrayBuffer(buffer);
    return parseTimetableRows(parsed.rows);
  }
  throw new Error('课表表格仅支持 CSV、XLSX 或 HTML。');
}

export async function parseTimetableFile(file) {
  const name = String(file?.name || '');
  const extension = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  if (!['csv', 'tsv', 'xlsx', 'html', 'htm'].includes(extension)) {
    throw new Error('请选择课表图片，或 CSV / XLSX / HTML 课表文件。');
  }
  if (file.size > 15 * 1024 * 1024) throw new Error('课表表格文件不能超过 15 MB。');
  const result = await parseTimetableArrayBuffer(await file.arrayBuffer(), extension);
  return { ...result, fileName: name, kind: extension === 'xlsx' ? 'XLSX 课表' : extension === 'html' || extension === 'htm' ? 'HTML 课表' : 'CSV 课表' };
}
