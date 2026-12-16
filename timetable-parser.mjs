const DAY_CHAR_TO_INDEX = { '一': 0, '二': 1, '三': 2, '四': 3, '五': 4, '六': 5, '日': 6, '天': 6 };

export function normalizeText(text) {
  return String(text || '')
    .replace(/\s+/g, '')
    .replace(/[【（(]/g, '[')
    .replace(/[】）)]/g, ']')
    .replace(/[－–—~～]/g, '-')
    .replace(/[，、]/g, ',');
}

function centerX(word) { return (word.x0 + word.x1) / 2; }
function centerY(word) { return (word.y0 + word.y1) / 2; }

function median(values) {
  const list = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!list.length) return 0;
  const middle = Math.floor(list.length / 2);
  return list.length % 2 ? list[middle] : (list[middle - 1] + list[middle]) / 2;
}

export function parseWeekList(spec) {
  const weeks = new Set();
  const normalized = String(spec || '').replace(/[oO]/g, '0');
  const parts = normalized.split(',').map((part) => part.trim());
  if (!parts.length || parts.some((part) => !/^\d+(?:-\d+)?$/.test(part))) return [];
  for (const part of parts) {
    const range = part.match(/^(\d+)(?:-(\d+))?$/);
    const start = Number(range[1]);
    const end = Number(range[2] || range[1]);
    if (start < 1 || end < start || end > 52) return [];
    for (let week = start; week <= end; week += 1) weeks.add(week);
  }
  return [...weeks].sort((a, b) => a - b);
}

export function parsePeriodSpec(text, { allowBareRange = false } = {}) {
  const compact = normalizeText(text);
  const hasPeriodMarker = /[节季]/.test(compact);
  if (!hasPeriodMarker && !allowBareRange) return null;
  const cleaned = compact.replace(/[oO]/g, '0').replace(/[Il|]/g, '1');
  const bareMatch = allowBareRange
    ? (cleaned.match(/[\[\(]\s*(\d{1,2}(?:-\d{1,2}){1,3})[^\d\u4e00-\u9fff]{0,4}[\]\)]?/) || cleaned.match(/(\d{1,2}(?:-\d{1,2}){1,3})[^\d\u4e00-\u9fff]{0,4}[\]\)]/))
    : null;
  const match = (hasPeriodMarker ? cleaned.match(/(\d{1,2}(?:-\d{1,2}){0,3})\s*[\]\)]?\s*[节季]/) : null) ||
    (hasPeriodMarker ? cleaned.match(/[节季]\s*[\[\(]?\s*(\d{1,2}(?:-\d{1,2}){0,3})/) : null) ||
    bareMatch;
  if (!match) return null;
  const periods = match[1].split('-').map(Number).filter((period) => Number.isInteger(period) && period >= 1 && period <= 20);
  if (!periods.length) return null;
  return {
    sectionStart: Math.min(...periods),
    sectionEnd: Math.max(...periods)
  };
}

export function parseWeekSpec(text) {
  let compact = normalizeText(text).replace(/[oO]/g, '0').replace(/(\d{1,2})\.(\d{1,2})(?=\s*\[?\s*(?:周|同))/g, (_, start, end) => start + '-' + end);
  compact = compact.replace(/^(\d{1,2})-(\d{1,2})(\d{2})-(\d{1,2})(?=\s*\[?\s*(?:周|同))/, (whole, a, b, c, d) => Number(b) < Number(c) && Number(c) <= 52 ? `${a}-${b},${c}-${d}` : whole);
  const match = compact.match(/^(\d{1,2}(?:-\d{1,2})?(?:,\d{1,2}(?:-\d{1,2})?)*)\s*(?:\[?\s*(?:单周|双周|周|同)\s*\]?|\[\])/) ||
    compact.match(/^(\d{1,2}(?:-\d{1,2})?(?:,\d{1,2}(?:-\d{1,2})?)*)\s*\[[^\]]{0,3}\]/);
  if (!match) return null;
  const hasSingle = /单周|\(单\)|\[单\]/.test(compact);
  const hasDouble = /双周|\(双\)|\[双\]/.test(compact);
  const weekMode = hasSingle ? '单周' : hasDouble ? '双周' : '';
  return {
    weeks: `${match[1]}${weekMode}`
  };
}

export function parseScheduleLine(line) {
  const week = parseWeekSpec(line);
  const period = parsePeriodSpec(line);
  if (!week || !period) return null;
  return { ...week, ...period };
}

function cleanLineText(text) {
  return String(text || '')
    .replace(/^[\s|｜/\-=_—–。.!！?？,，；;：:“”‘’"']+|[\s|｜/\-=_—–。.!！?？,，；;：:“”‘’"']+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isMetadataLine(text) {
  const raw = cleanLineText(text);
  const compact = normalizeText(raw);
  if (!compact || /^[\-_|｜=]+$/.test(compact) || /^[\-_—–一.。·、]+$/.test(compact)) return true;
  if (parseWeekSpec(raw) || parsePeriodSpec(raw)) return true;
  if (/楼|室|馆|校区|教室|班[)）]?|学院|专业|年级/.test(compact)) return true;
  if (/^[Pp]$/.test(compact)) return true;
  if (/^\d+(?:\.\d+)?$/.test(compact)) return true;
  return false;
}

function titleCandidates(lines) {
  return lines
    .map((line) => cleanLineText(line.text))
    .filter((text) => text.length >= 2 && !isMetadataLine(text))
    .filter((text) => /[\u4e00-\u9fffA-Za-z]/.test(text))
    .filter((text) => {
      if (/\d/.test(text) && /[\[\](){}%#|｜]/.test(text)) return false;
      if (/^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{5,12}$/.test(text)) return false;
      if (/^[A-Za-z0-9]{1,5}$/.test(text) && !/^(Web|Python|Java|Excel|Word|PPT|CAD|SQL|AI|UI|UX|HTML|CSS|JS)$/i.test(text)) return false;
      return true;
    });
}

function getCourseTitle(lines) {
  const candidates = titleCandidates(lines);
  if (!candidates.length) return '待确认课程';
  let title = candidates[0].replace(/[Pp]$/, '').trim();
  for (const next of candidates.slice(1, 4)) {
    if (title.length + next.length > 42) break;
    const isChinese = /^[\u4e00-\u9fff]+$/.test(next);
    const looksLikeContinuation = isChinese && next.length >= 4 && title.length >= 6 && /^[\u4e00-\u9fff]+$/.test(title);
    const looksLikeSuffix = /^(概论|导论|基础|原理|实验|技术|设计|教程)$/.test(next);
    if (!looksLikeContinuation && !looksLikeSuffix) break;
    title += next;
  }
  if (/^[\u4e00-\u9fff]{2,3}$/.test(title) && !/课程|数学|英语|物理|体育|思政|实验|设计|概论|原理|技术|基础|语言|写作|历史|化学|生物|地理|经济|管理|会计|法学|形势|政策/.test(title)) {
    return '待确认课程';
  }
  if (/^[A-Za-z0-9]{1,5}$/.test(title) && !/^(Web|Python|Java|Excel|Word|PPT|CAD|SQL|AI|UI|UX|HTML|CSS|JS)$/i.test(title)) {
    return '待确认课程';
  }
  if (/^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{5,12}$/.test(title)) {
    return '待确认课程';
  }
  return title || '待确认课程';
}

function findWeekSpec(lines) {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const parsed = parseWeekSpec(lines[index].text);
    if (parsed) return parsed;
  }
  for (let index = lines.length - 2; index >= 0; index -= 1) {
    const parsed = parseWeekSpec(`${lines[index].text}${lines[index + 1].text}`);
    if (parsed) return parsed;
  }
  return null;
}

function findRoom(lines) {
  for (const line of lines) {
    const text = cleanLineText(line.text);
    if (/楼|室|馆|校区|教室|D\d{2,}/i.test(text) || /^[\u4e00-\u9fff]{2,5}[A-Za-z]?\d{2,4}$/.test(normalizeText(text))) {
      return text;
    }
  }
  return '';
}

function groupWordsIntoRows(words) {
  const sorted = [...words].filter((word) => word.text && word.text.trim()).sort((a, b) => centerY(a) - centerY(b) || a.x0 - b.x0);
  if (!sorted.length) return [];
  const heights = sorted.map((word) => Math.max(1, word.y1 - word.y0));
  const tolerance = Math.max(4, median(heights) * 0.38);
  const rows = [];
  for (const word of sorted) {
    const cy = centerY(word);
    let best = null;
    let bestDistance = tolerance;
    for (const row of rows) {
      const distance = Math.abs(cy - row.cy);
      if (distance <= bestDistance) {
        best = row;
        bestDistance = distance;
      }
    }
    if (!best) {
      best = { cy, y0: word.y0, y1: word.y1, words: [] };
      rows.push(best);
    }
    best.words.push(word);
    const count = best.words.length;
    best.cy = (best.cy * (count - 1) + cy) / count;
    best.y0 = Math.min(best.y0, word.y0);
    best.y1 = Math.max(best.y1, word.y1);
  }
  rows.sort((a, b) => a.cy - b.cy);
  rows.forEach((row) => row.words.sort((a, b) => a.x0 - b.x0));
  return rows;
}

function headerDayForWord(word, rowWords) {
  const compact = normalizeText(word.text).replace(/[|｜]/g, '');
  const full = compact.match(/(?:星期|礼拜|周|期)([一二三四五六日天])/);
  if (full) return { day: DAY_CHAR_TO_INDEX[full[1]], x: centerX(word), confidence: 3 };
  if (!/^[一二三四五六日天]$/.test(compact)) return null;
  const day = DAY_CHAR_TO_INDEX[compact];
  let startX = word.x0;
  for (const other of rowWords) {
    if (other.x1 > word.x0 + 4) continue;
    if (word.x0 - other.x1 > 140) continue;
    if (/^(?:星|星期|礼拜|是|期|中)$/.test(normalizeText(other.text).replace(/[|｜]/g, ''))) {
      startX = Math.min(startX, other.x0);
    }
  }
  return { day, x: (startX + word.x1) / 2, confidence: 2 };
}

function fitGridFromAnchors(anchors, width) {
  const unique = [...anchors.values()];
  if (unique.length < 2) return null;
  const meanDay = unique.reduce((sum, item) => sum + item.day, 0) / unique.length;
  const meanX = unique.reduce((sum, item) => sum + item.x, 0) / unique.length;
  let numerator = 0;
  let denominator = 0;
  unique.forEach((item) => {
    numerator += (item.day - meanDay) * (item.x - meanX);
    denominator += (item.day - meanDay) ** 2;
  });
  if (!denominator) return null;
  const step = numerator / denominator;
  const origin = meanX - step * meanDay;
  if (step < width * 0.055 || step > width * 0.2) return null;
  const maxResidual = Math.max(...unique.map((item) => Math.abs(item.x - (origin + step * item.day))));
  if (maxResidual > width * 0.055) return null;
  return { origin, step, anchorCount: unique.length };
}

function clusterValues(points, tolerance) {
  const sorted = [...points].sort((a, b) => a.x - b.x);
  const clusters = [];
  for (const point of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && point.x - last.lastX <= tolerance) {
      last.points.push(point);
      last.x = last.points.reduce((sum, item) => sum + item.x, 0) / last.points.length;
      last.lastX = point.x;
    } else {
      clusters.push({ x: point.x, lastX: point.x, points: [point] });
    }
  }
  return clusters;
}

function inferColumnGrid(words, rows) {
  const width = Math.max(...words.map((word) => word.x1), 1);
  const maxY = Math.max(...words.map((word) => word.y1), 1);
  const headerScore = (row) => row.words.reduce((total, word) => {
    const compact = normalizeText(word.text).replace(/[|｜]/g, '');
    if (/(?:星期|礼拜|周|期)[一二三四五六日天]/.test(compact)) return total + 5;
    if (/^[一二三四五六日天]$/.test(compact)) return total + 3;
    if (/期|星|礼拜/.test(compact)) return total + 1;
    return total;
  }, 0);
  const headerCandidates = rows.filter((row) => row.cy < maxY * 0.35 && headerScore(row) >= 3);
  const headerRow = headerCandidates.sort((a, b) => headerScore(b) - headerScore(a) || a.cy - b.cy)[0] || null;

  const anchors = new Map();
  if (headerRow) {
    for (const word of headerRow.words) {
      const anchor = headerDayForWord(word, headerRow.words);
      if (!anchor) continue;
      const existing = anchors.get(anchor.day);
      if (!existing || anchor.confidence > existing.confidence) anchors.set(anchor.day, anchor);
    }
  }

  let grid = fitGridFromAnchors(anchors, width);
  if (grid) return { ...grid, headerRow };

  const periodPoints = [];
  for (const row of rows) {
    if (headerRow && row.cy <= headerRow.cy + Math.max(5, (headerRow.y1 - headerRow.y0) * 0.3)) continue;
    const compactWords = row.words.map((word) => normalizeText(word.text));
    const hasPeriodMarker = compactWords.some((text) => /[节季]/.test(text));
    const hasWeekMarker = compactWords.some((text) => /[周同]/.test(text));
    if (!hasPeriodMarker && (hasWeekMarker || compactWords.length < 2)) continue;
    const rowPeriods = [];
    row.words.forEach((word) => {
      const period = parsePeriodSpec(word.text, { allowBareRange: !hasWeekMarker });
      if (period) rowPeriods.push({ x: centerX(word), ...period });
    });
    if (rowPeriods.length >= 2 || (hasPeriodMarker && rowPeriods.length === 1)) {
      periodPoints.push(...rowPeriods);
    }
  }
  const clusters = clusterValues(periodPoints, width * 0.045).filter((cluster) => cluster.points.length > 0);
  if (!clusters.length) return grid ? { ...grid, headerRow } : null;

  const centers = clusters.map((cluster) => cluster.x).sort((a, b) => a - b);
  let step = 0;
  const diffs = centers.slice(1).map((x, index) => x - centers[index]).filter((diff) => diff >= width * 0.055 && diff <= width * 0.2);
  if (diffs.length) step = median(diffs);
  if (!step && anchors.size >= 2) {
    const anchorGrid = fitGridFromAnchors(anchors, width);
    if (anchorGrid) step = anchorGrid.step;
  }
  if (!step) return grid ? { ...grid, headerRow } : null;

  let origin = centers[0];
  if (anchors.size) {
    const implied = [...anchors.values()].map((anchor) => anchor.x - step * anchor.day);
    origin = median(implied);
  }
  const refined = fitGridFromAnchors(anchors, width);
  if (refined) return { ...refined, headerRow };
  return {
    origin,
    step,
    anchorCount: anchors.size,
    fromPeriods: true,
    headerRow
  };
}

const COURSE_KEYWORDS = [
  '语言', '程序', '设计', '英语', '数学', '物理', '化学', '生物', '历史', '地理', '政治',
  '思想', '理论', '概论', '原理', '实验', '数据结构', '计算机', '网络', '系统', '开发',
  '前端', '后端', '算法', '分析', '管理', '经济', '金融', '会计', '法律', '体育', '艺术',
  '音乐', '美术', '教育', '心理', '写作', '阅读', '翻译', '课程', '技术', '基础', '导论',
  '实践', '形势', '政策', 'Web', 'Python', 'Java', 'Excel'
];

function courseNameScore(name) {
  if (!name || name === '待确认课程') return -100;
  let score = Math.min(String(name).length, 20) * 0.4;
  COURSE_KEYWORDS.forEach((keyword) => {
    if (String(name).toLowerCase().includes(keyword.toLowerCase())) score += 6;
  });
  if (/[\u4e00-\u9fff]/.test(name)) score += 3;
  if (/[。|｜]/.test(name)) score -= 5;
  if (/^[A-Za-z0-9]{1,5}$/.test(name) && !/^(Web|Python|Java|Excel|Word|PPT|CAD|SQL|AI|UI|UX|HTML|CSS|JS)$/i.test(name)) score -= 12;
  return score;
}

function mergeDuplicateCourses(courses) {
  const merged = [];
  for (const course of courses) {
    const key = `${course.day}|${course.weeks}|${course.sectionStart}|${course.sectionEnd}`;
    const existing = merged.find((item) => item._mergeKey === key);
    if (!existing) {
      merged.push({ ...course, _mergeKey: key });
      continue;
    }
    if (courseNameScore(course.name) > courseNameScore(existing.name)) existing.name = course.name;
    if (!existing.room || (course.room && /楼|室|馆|D\d{2}/i.test(course.room) && !/楼|室|馆|D\d{2}/i.test(existing.room))) {
      existing.room = course.room;
    }
  }
  return merged.map(({ _mergeKey, ...course }) => course);
}

function parseCoursesForDay(lines, day) {
  const results = [];
  let previousPeriodIndex = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const period = parsePeriodSpec(line.text, { allowBareRange: true });
    if (!period) continue;
    const blockLines = lines.slice(previousPeriodIndex + 1, index);
    let weekSpec = findWeekSpec(blockLines) || parseWeekSpec(line.text);
    let trailingLines = [];
    if (!weekSpec) {
      const nextPeriodIndex = lines.findIndex((candidate, candidateIndex) => candidateIndex > index && parsePeriodSpec(candidate.text, { allowBareRange: true }));
      trailingLines = lines.slice(index + 1, nextPeriodIndex < 0 ? Math.min(lines.length, index + 5) : nextPeriodIndex);
      weekSpec = findWeekSpec(trailingLines);
    }
    if (!weekSpec) continue;
    const room = findRoom(lines.slice(index + 1, index + 4)) || findRoom([...blockLines].reverse());
    const titleLines = titleCandidates(blockLines).length ? blockLines : [...blockLines, ...trailingLines];
    results.push({
      name: getCourseTitle(titleLines),
      day,
      weeks: weekSpec.weeks,
      sectionStart: period.sectionStart,
      sectionEnd: period.sectionEnd,
      room
    });
    previousPeriodIndex = index;
  }

  const trailing = lines.slice(previousPeriodIndex + 1);
  if (previousPeriodIndex >= 0 && trailing.length) {
    const trailingWeek = findWeekSpec(trailing);
    const trailingTitle = getCourseTitle(trailing);
    const trailingCandidates = titleCandidates(trailing);
    const candidateCount = trailingCandidates.length;
    const strongSingleTitle = candidateCount === 1 && trailingCandidates[0].length >= 4;
    if (trailingTitle !== '待确认课程' && (trailingWeek || candidateCount >= 2 || strongSingleTitle)) {
      results.push({
        name: trailingTitle,
        day,
        weeks: trailingWeek?.weeks || '',
        sectionStart: 1,
        sectionEnd: 1,
        room: '',
        provisional: true
      });
    }
  }
  return mergeDuplicateCourses(results);
}

export function buildScheduleColumns(ocrWords) {
  if (!Array.isArray(ocrWords) || !ocrWords.length) return { grid: null, byDay: Array.from({ length: 7 }, () => []) };
  const rows = groupWordsIntoRows(ocrWords);
  const words = rows.flatMap((row) => row.words);
  const grid = inferColumnGrid(words, rows);
  const byDay = Array.from({ length: 7 }, () => []);
  if (!grid || !Number.isFinite(grid.origin) || !Number.isFinite(grid.step) || grid.step <= 0) return { grid, byDay };
  const headerBottom = grid.headerRow ? grid.headerRow.cy + Math.max(4, (grid.headerRow.y1 - grid.headerRow.y0) * 0.35) : -Infinity;
  const boundaries = Array.from({ length: 7 }, (_, day) => ({
    left: grid.origin + (day - 0.5) * grid.step,
    right: grid.origin + (day + 0.5) * grid.step
  }));
  for (const row of rows) {
    if (row.cy <= headerBottom) continue;
    boundaries.forEach((boundary, day) => {
      const columnWords = row.words.filter((word) => {
        const x = centerX(word);
        return x >= boundary.left && x < boundary.right;
      });
      if (!columnWords.length) return;
      byDay[day].push({
        text: columnWords.map((word) => word.text).join(''),
        y0: row.y0,
        y1: row.y1
      });
    });
  }
  byDay.forEach((lines) => lines.sort((a, b) => a.y0 - b.y0));
  return { grid, byDay };
}

export function parseScheduleLines(ocrWords) {
  const { byDay } = buildScheduleColumns(ocrWords);
  return byDay.flatMap((lines, day) => parseCoursesForDay(lines, day));
}
export function scoreParsedCourses(courses) {
  if (!Array.isArray(courses) || !courses.length) return -10000;
  let score = 0;
  for (const course of courses) {
    const hasName = course.name && course.name !== '待确认课程';
    const hasWeeks = getCourseWeeks(course).length > 0;
    const hasSections = Number.isInteger(course.sectionStart) && Number.isInteger(course.sectionEnd) &&
      course.sectionStart >= 1 && course.sectionEnd >= course.sectionStart && course.sectionEnd <= 20;
    score += hasName ? 8 : -4;
    score += hasWeeks ? 5 : -5;
    score += hasSections ? 4 : -5;
    if (course.room) score += 1;
    if (course.provisional) score -= 3;
  }
  return score;
}
export function getCourseWeeks(course) {
  const spec = String(course.weeks || '').replace(/[\s()[\]（）【】]/g, '');
  const weekMode = /单周|单\)|\(单\)/.test(spec) ? '单周' : /双周|双\)|\(双\)/.test(spec) ? '双周' : '';
  const weeks = parseWeekList(spec.replace(/单周|双周|单|双/g, ''));
  if (weekMode === '单周') return weeks.filter((week) => week % 2 === 1);
  if (weekMode === '双周') return weeks.filter((week) => week % 2 === 0);
  return weeks;
}

function normalizeClock(hourText, minuteText) {
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function parsePeriodTimes(value) {
  const periods = new Map();
  for (const rawLine of String(value || '').split(/\r?\n/)) {
    const line = rawLine.trim()
      .replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 65248))
      .replace(/[：]/g, ':')
      .replace(/[－–—~～]/g, '-');
    const match = line.match(/^(\d{1,2})\s*=\s*(\d{1,2}):(\d{1,2})\s*-\s*(\d{1,2}):(\d{1,2})$/);
    if (!match) continue;
    const period = Number(match[1]);
    const start = normalizeClock(match[2], match[3]);
    const end = normalizeClock(match[4], match[5]);
    if (period >= 1 && period <= 20 && start && end && start < end) {
      periods.set(period, { start, end });
    }
  }
  return periods;
}

function clockToMinutes(hourText, minuteText) {
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

function minutesToClock(totalMinutes) {
  const hour = Math.floor(totalMinutes / 60);
  const minute = totalMinutes % 60;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function extractTimeBands(ocrWords) {
  if (!Array.isArray(ocrWords) || !ocrWords.length) return [];
  const rows = groupWordsIntoRows(ocrWords);
  const found = [];
  const seen = new Set();
  for (const row of rows) {
    const text = row.words.map((word) => word.text).join('')
      .replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 65248))
      .replace(/[：]/g, ':')
      .replace(/[至到~～—–－]/g, '-');
    const pattern = /(\d{1,2}):(\d{1,2})\s*-\s*(\d{1,2}):(\d{1,2})/g;
    let match;
    while ((match = pattern.exec(text))) {
      const startMinutes = clockToMinutes(match[1], match[2]);
      const endMinutes = clockToMinutes(match[3], match[4]);
      if (startMinutes == null || endMinutes == null || endMinutes <= startMinutes) continue;
      const start = minutesToClock(startMinutes);
      const end = minutesToClock(endMinutes);
      const key = `${start}-${end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({ start, end, startMinutes, endMinutes, y: row.cy });
    }
  }
  return found.sort((a, b) => a.startMinutes - b.startMinutes || a.y - b.y)
    .map(({ start, end }) => ({ start, end }));
}

export function estimatePeriodTimes(bands, maxPeriod) {
  const limit = Math.max(0, Math.min(20, Math.floor(Number(maxPeriod) || 0)));
  if (!Array.isArray(bands) || !bands.length || !limit) return [];
  const valid = bands.map((band) => {
    const start = String(band.start || '').match(/^(\d{1,2}):(\d{2})$/);
    const end = String(band.end || '').match(/^(\d{1,2}):(\d{2})$/);
    const startMinutes = start ? clockToMinutes(start[1], start[2]) : null;
    const endMinutes = end ? clockToMinutes(end[1], end[2]) : null;
    return startMinutes != null && endMinutes != null && endMinutes > startMinutes
      ? { startMinutes, endMinutes, duration: endMinutes - startMinutes }
      : null;
  }).filter(Boolean);
  if (!valid.length) return [];

  const selected = valid.slice(0, limit);
  const totalDuration = selected.reduce((sum, band) => sum + band.duration, 0);
  const rawCounts = selected.map((band) => (band.duration / totalDuration) * limit);
  const counts = rawCounts.map((value) => Math.max(1, Math.floor(value)));
  let remainder = limit - counts.reduce((sum, count) => sum + count, 0);
  if (remainder > 0) {
    const order = rawCounts.map((value, index) => ({ index, fraction: value - Math.floor(value) }))
      .sort((a, b) => b.fraction - a.fraction);
    for (let index = 0; index < remainder; index += 1) counts[order[index % order.length].index] += 1;
  } else {
    while (remainder < 0) {
      let changed = false;
      for (let index = counts.length - 1; index >= 0 && remainder < 0; index -= 1) {
        if (counts[index] > 1) {
          counts[index] -= 1;
          remainder += 1;
          changed = true;
        }
      }
      if (!changed) break;
    }
  }

  const lines = [];
  let period = 1;
  selected.forEach((band, index) => {
    const count = counts[index];
    for (let offset = 1; offset <= count; offset += 1) {
      const startMinutes = offset === 1
        ? band.startMinutes
        : Math.round(band.startMinutes + (band.duration * (offset - 1)) / count);
      const endMinutes = offset === count
        ? band.endMinutes
        : Math.round(band.startMinutes + (band.duration * offset) / count);
      if (endMinutes <= startMinutes) continue;
      lines.push(`${period}=${minutesToClock(startMinutes)}-${minutesToClock(endMinutes)}`);
      period += 1;
    }
  });
  return lines;
}
export function extractTextLines(data) {
  return (data.blocks || []).flatMap((block) => block.paragraphs || [])
    .flatMap((paragraph) => paragraph.lines || [])
    .flatMap((line) => line.words || [])
    .map((word) => ({
      text: word.text,
      x0: word.bbox.x0,
      x1: word.bbox.x1,
      y0: word.bbox.y0,
      y1: word.bbox.y1
    })).filter((word) => word.text.trim());
}