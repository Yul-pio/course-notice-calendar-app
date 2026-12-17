import { normalizeText, parseScheduleLines, getCourseWeeks, parsePeriodTimes, extractTextLines, scoreParsedCourses, extractTimeBands, estimatePeriodTimes } from './timetable-parser.mjs';
import { parseTimetableFile } from './timetable-import.mjs';

const imageInput = document.querySelector('#timetable-image');
const preview = document.querySelector('#image-preview');
const previewImage = document.querySelector('#preview-image');
const recognizeButton = document.querySelector('#recognize-button');
const statusLabel = document.querySelector('#ocr-status');
const errorBox = document.querySelector('#timetable-error');
const coursePanel = document.querySelector('#course-panel');
const courseList = document.querySelector('#course-list');
const timetablePreview = document.querySelector('#timetable-preview');
const timetableVisual = document.querySelector('#timetable-visual');
const courseCount = document.querySelector('#course-count');
const downloadButton = document.querySelector('#download-timetable');
const termStartInput = document.querySelector('#term-start');
const periodTimesInput = document.querySelector('#period-times');
const ocrText = document.querySelector('#ocr-text');
const reviewSummary = document.querySelector('#review-summary');
const reviewConfirmed = document.querySelector('#review-confirmed');
const exportBlocker = document.querySelector('#export-blocker');
const autoTimeNote = document.querySelector('#auto-time-note');
const draftStatus = document.querySelector('#draft-status');
const sampleTimetableButton = document.querySelector('#sample-timetable');
const weekdays = ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'];
const draftStorageKey = 'keli-timetable-draft-v1';
const ocrScript = 'vendor/tesseract/tesseract.min.js';
const workerPath = 'vendor/tesseract/worker.min.js';
const corePath = 'vendor/tesseract/core';
const langPath = 'vendor/tesseract/lang';
let selectedFile = null;
let previewUrl = '';
let courses = [];

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

function clearError() {
  errorBox.textContent = '';
  errorBox.hidden = true;
}

function createCourseId() {
  return crypto.randomUUID();
}

function sectionsAreInvalid(course) {
  return !Number.isInteger(course.sectionStart) || !Number.isInteger(course.sectionEnd) ||
    course.sectionStart < 1 || course.sectionEnd < course.sectionStart || course.sectionEnd > 20;
}

function courseHasBasicIssue(course) {
  return !course.name.trim() || course.name.trim() === '待确认课程' || !getCourseWeeks(course).length || sectionsAreInvalid(course);
}

function updateCourseRowIssues(row, course) {
  row.classList.toggle('needs-review', !course.name.trim() || course.name.trim() === '待确认课程');
  row.classList.toggle('weeks-invalid', !getCourseWeeks(course).length);
  row.classList.toggle('sections-invalid', sectionsAreInvalid(course));
}

function analyzeCourseConflicts() {
  const duplicateIndexes = new Set();
  const conflictIndexes = new Set();
  const duplicateKeys = new Map();
  let duplicateCount = 0;
  courses.forEach((course, index) => {
    const key = [
      normalizeText(course.name).toLowerCase(),
      course.day,
      getCourseWeeks(course).join(','),
      course.sectionStart,
      course.sectionEnd,
      normalizeText(course.room).toLowerCase()
    ].join('|');
    if (duplicateKeys.has(key)) {
      duplicateCount += 1;
      duplicateIndexes.add(index);
      duplicateIndexes.add(duplicateKeys.get(key));
    } else {
      duplicateKeys.set(key, index);
    }
  });

  const periods = parsePeriodTimes(periodTimesInput.value);
  const occurrences = new Map();
  courses.forEach((course, courseIndex) => {
    const start = periods.get(Number(course.sectionStart))?.start;
    const end = periods.get(Number(course.sectionEnd))?.end;
    if (!start || !end) return;
    const startMinutes = Number(start.slice(0, 2)) * 60 + Number(start.slice(3));
    const endMinutes = Number(end.slice(0, 2)) * 60 + Number(end.slice(3));
    if (endMinutes <= startMinutes) return;
    getCourseWeeks(course).forEach((week) => {
      const key = `${week}:${course.day}`;
      const entries = occurrences.get(key) ?? [];
      entries.push({ courseIndex, course, startMinutes, endMinutes, week });
      occurrences.set(key, entries);
    });
  });

  const conflictKeys = new Set();
  const conflictExamples = new Set();
  occurrences.forEach((entries) => {
    entries.forEach((first, index) => {
      entries.slice(index + 1).forEach((second) => {
        if (first.courseIndex === second.courseIndex) return;
        if (first.startMinutes < second.endMinutes && second.startMinutes < first.endMinutes) {
          conflictKeys.add(`${first.courseIndex}:${second.courseIndex}:${first.week}`);
          conflictIndexes.add(first.courseIndex);
          conflictIndexes.add(second.courseIndex);
          conflictExamples.add(`第${first.week}周${weekdays[first.course.day]}：${first.course.name} / ${second.course.name}`);
        }
      });
    });
  });

  return {
    duplicateIndexes,
    conflictIndexes,
    duplicateCount,
    conflictCount: conflictKeys.size,
    conflictExamples: [...conflictExamples]
  };
}

function refreshCourseCount() {
  if (!courses.length) {
    courseCount.textContent = '0 条记录';
    return;
  }
  const analysis = analyzeCourseConflicts();
  const flaggedIndexes = new Set([
    ...analysis.duplicateIndexes,
    ...analysis.conflictIndexes
  ]);
  courses.forEach((course, index) => {
    if (courseHasBasicIssue(course)) flaggedIndexes.add(index);
  });
  courseCount.textContent = flaggedIndexes.size
    ? `${courses.length} 条记录 · ${flaggedIndexes.size} 条待重点核对`
    : `${courses.length} 条记录 · 字段已填完整`;
}

const COURSE_PALETTE = [
  { color: '#4c6fe8', bg: '#eef2ff' },
  { color: '#23835f', bg: '#eaf7f1' },
  { color: '#b46624', bg: '#fff3e7' },
  { color: '#7159c9', bg: '#f3f0ff' },
  { color: '#b24d8d', bg: '#fff0fa' },
  { color: '#217f99', bg: '#ebf8fb' },
  { color: '#4452b5', bg: '#eef0ff' }
];

function coursePalette(name) {
  let hash = 0;
  for (const char of String(name || '未填写课程')) hash = ((hash * 31) + char.codePointAt(0)) >>> 0;
  return COURSE_PALETTE[hash % COURSE_PALETTE.length];
}

function renderTimetablePreview() {
  if (!timetablePreview || !timetableVisual) return;
  timetablePreview.hidden = courses.length === 0;
  if (!courses.length) {
    timetableVisual.replaceChildren();
    return;
  }
  const analysis = analyzeCourseConflicts();
  const week = document.createElement('div');
  week.className = 'timetable-week';
  weekdays.forEach((label, day) => {
    const column = document.createElement('section');
    column.className = 'timetable-day';
    const heading = document.createElement('div');
    heading.className = 'visual-day-title';
    const dayName = document.createElement('span');
    dayName.textContent = label;
    const count = document.createElement('small');
    const dayCourses = courses
      .map((course, index) => ({ course, index }))
      .filter(({ course }) => Number(course.day) === day)
      .sort((a, b) => (Number(a.course.sectionStart) || 0) - (Number(b.course.sectionStart) || 0));
    count.textContent = dayCourses.length ? `${dayCourses.length} 门` : '';
    heading.append(dayName, count);
    column.append(heading);

    if (!dayCourses.length) {
      const empty = document.createElement('div');
      empty.className = 'visual-empty';
      empty.textContent = '无课';
      column.append(empty);
    }

    dayCourses.forEach(({ course, index }) => {
      const card = document.createElement('article');
      card.className = 'visual-course';
      if (courseHasBasicIssue(course)) card.classList.add('is-issue');
      if (analysis.conflictIndexes.has(index) || analysis.duplicateIndexes.has(index)) card.classList.add('has-conflict');
      const palette = coursePalette(course.name);
      card.style.setProperty('--course-color', palette.color);
      card.style.setProperty('--course-bg', palette.bg);
      const name = document.createElement('strong');
      name.textContent = course.name.trim() || '未填写课程';
      const weeks = document.createElement('span');
      weeks.textContent = `周次 ${course.weeks.trim() || '待补'}`;
      const sections = document.createElement('span');
      sections.textContent = `第 ${course.sectionStart || '?'}-${course.sectionEnd || '?'} 节`;
      card.append(name, weeks, sections);
      if (course.room && course.room.trim()) {
        const room = document.createElement('small');
        room.textContent = course.room.trim();
        card.append(room);
      }
      column.append(card);
    });
    week.append(column);
  });
  timetableVisual.replaceChildren(week);
}

function updateConflictRowClasses() {
  const analysis = analyzeCourseConflicts();
  courseList.querySelectorAll('.course-row').forEach((row, index) => {
    const hasConflict = analysis.conflictIndexes.has(index);
    const hasDuplicate = analysis.duplicateIndexes.has(index);
    row.classList.toggle('has-conflict', hasConflict);
    row.classList.toggle('has-duplicate', hasDuplicate);
    const flag = row.querySelector('.course-row-flag');
    if (flag) {
      flag.title = hasConflict
        ? '与同一天其他课程时间重叠'
        : hasDuplicate ? '可能是重复的课程记录' : '这一行有需要重点核对的内容';
    }
  });
}
function renderCourses() {
  courses.forEach((course) => { if (!course.id) course.id = createCourseId(); });
  const wrapper = document.createElement('div');
  wrapper.className = 'course-table-wrap';
  const table = document.createElement('table');
  table.className = 'course-table';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  ['序号', '课程', '星期', '周次', '起始节', '结束节', '教室', '操作'].forEach((label) => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    headRow.append(th);
  });
  thead.append(headRow);

  const tbody = document.createElement('tbody');
  courses.forEach((course, index) => {
    const row = document.createElement('tr');
    row.className = 'course-row';

    const indexCell = document.createElement('td');
    indexCell.className = 'course-index-cell';
    const indexBadge = document.createElement('span');
    indexBadge.className = 'course-index';
    indexBadge.textContent = index + 1;
    const flag = document.createElement('span');
    flag.className = 'course-row-flag';
    flag.textContent = '!';
    flag.title = '这一行有需要重点核对的内容';
    indexCell.append(indexBadge, flag);

    const name = makeCourseField('课程名称', 'text', course.name);
    name.className = 'course-input course-name-input';
    name.placeholder = '输入课程名称';
    const day = document.createElement('select');
    day.className = 'course-select';
    day.setAttribute('aria-label', '上课星期');
    weekdays.forEach((label, value) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      day.append(option);
    });
    day.value = String(course.day);
    const weeks = makeCourseField('周次（例：1-8,10-14）', 'text', course.weeks);
    weeks.className = 'course-input course-weeks-input';
    weeks.placeholder = '如 1-13 或 1-16单周';
    const sectionStart = makeCourseField('起始节次', 'number', course.sectionStart);
    sectionStart.className = 'course-input course-period-input';
    sectionStart.min = '1';
    sectionStart.max = '20';
    const sectionEnd = makeCourseField('结束节次', 'number', course.sectionEnd);
    sectionEnd.className = 'course-input course-period-input';
    sectionEnd.min = '1';
    sectionEnd.max = '20';
    const room = makeCourseField('教室（可选）', 'text', course.room);
    room.className = 'course-input course-room-input';
    room.placeholder = '如 崇智楼506';

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'table-remove';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `删除${course.name || '课程'}`);

    [name, weeks, sectionStart, sectionEnd, room].forEach((field, fieldIndex) => {
      field.addEventListener('input', () => {
        const keys = ['name', 'weeks', 'sectionStart', 'sectionEnd', 'room'];
        const key = keys[fieldIndex];
        courses[index][key] = field.type === 'number' ? Number(field.value) : field.value;
        if (fieldIndex >= 1) courses[index].provisional = false;
        updateCourseRowIssues(row, courses[index]);
        updateConflictRowClasses();
        reviewConfirmed.checked = false;
        refreshCourseCount();
        updateReviewSummary();
        updateExportAvailability();
        saveDraft();
      });
    });
    day.addEventListener('change', () => {
      courses[index].day = Number(day.value);
      updateConflictRowClasses();
      reviewConfirmed.checked = false;
      updateReviewSummary();
      updateExportAvailability();
      saveDraft();
    });
    remove.addEventListener('click', () => {
      courses.splice(index, 1);
      reviewConfirmed.checked = false;
      renderCourses();
    });

    const makeCell = (field) => {
      const cell = document.createElement('td');
      cell.append(field);
      return cell;
    };
    const actionCell = document.createElement('td');
    actionCell.append(remove);

    row.append(indexCell, makeCell(name), makeCell(day), makeCell(weeks), makeCell(sectionStart), makeCell(sectionEnd), makeCell(room), actionCell);
    updateCourseRowIssues(row, course);
    tbody.append(row);
  });

  table.append(thead, tbody);
  wrapper.append(table);
  courseList.replaceChildren(wrapper);
  coursePanel.hidden = false;
  updateConflictRowClasses();
  renderTimetablePreview();
  refreshCourseCount();
  updateReviewSummary();
  updateExportAvailability();
  saveDraft();
}

function makeCourseField(label, type, value) {
  const field = document.createElement('input');
  field.type = type;
  field.value = value ?? '';
  field.setAttribute('aria-label', label);
  if (type === 'text') field.maxLength = 100;
  return field;
}
function isExportReady() {
  return getExportBlocker() === '';
}

function getCourseWarnings() {
  const warnings = [];
  const periods = parsePeriodTimes(periodTimesInput.value);
  const uncertain = courses.filter((course) => course.name.trim() === '待确认课程').length;
  if (uncertain) warnings.push(`${uncertain} 条课程名称尚未确认，请按截图补全`);
  const incomplete = courses.filter((course) => !course.name.trim() ||
    !Number.isInteger(course.sectionStart) || !Number.isInteger(course.sectionEnd) ||
    course.sectionStart < 1 || course.sectionEnd < course.sectionStart || course.sectionEnd > 20).length;
  if (incomplete) warnings.push(`${incomplete} 条记录缺少课程名或有效节次`);
  const missingTimes = new Set();
  courses.forEach((course) => {
    if (course.sectionStart > 0) missingTimes.add(Number(course.sectionStart));
    if (course.sectionEnd > 0) missingTimes.add(Number(course.sectionEnd));
  });
  const missingSections = [...missingTimes].filter((section) => !periods.has(section)).sort((a, b) => a - b);
  if (missingSections.length) {
    warnings.push(`第 ${missingSections.join('、')} 节还没有填写有效时间（小时可写 8:00 或 08:00）`);
  }
  const weekStart = termStartInput.value ? new Date(`${termStartInput.value}T00:00:00`) : null;
  if (!weekStart) warnings.push('尚未设置第 1 周周一日期');
  else if (Number.isNaN(weekStart.getTime()) || weekStart.getDay() !== 1) warnings.push('第 1 周日期需要选择周一');
  const invalidWeekCount = courses.filter((course) => !getCourseWeeks(course).length).length;
  if (invalidWeekCount) warnings.push(`${invalidWeekCount} 条课程的周次格式无效`);

  const analysis = analyzeCourseConflicts();
  if (analysis.duplicateCount) warnings.push(`${analysis.duplicateCount} 条完全重复的课程记录，请检查并删除多余项`);
  if (analysis.conflictCount) {
    const examples = analysis.conflictExamples.slice(0, 2).join('；');
    warnings.push(`有 ${analysis.conflictCount} 处上课时间重叠${examples ? `（如：${examples}）` : ''}，请确认是否识别错误`);
  }  return warnings;
}

function updateReviewSummary() {
  renderTimetablePreview();
  refreshCourseCount();
  if (!courses.length) {
    reviewSummary.classList.remove('has-warnings');
    reviewSummary.textContent = '还没有课程记录。可以点击“手动添加一行”逐门录入，或换一张更清晰的完整课表截图后重试。';
    return;
  }
  const warnings = getCourseWarnings();
  reviewSummary.classList.toggle('has-warnings', warnings.length > 0);
  reviewSummary.textContent = warnings.length
    ? `检查提示：${warnings.join('；')}。导出前请逐条核对。`
    : '暂未发现明显的重复记录或时间冲突。仍请对照原课表核对，因为 OCR 可能漏课或认错课程。';
}

function getExportBlocker() {
  if (!courses.length) return '还没有课程记录，请先识别或手动添加一行。';
  const basicIssues = courses.filter(courseHasBasicIssue).length;
  if (basicIssues) return `还有 ${basicIssues} 条课程存在标黄项，请先把标黄内容修正。`;
  const conflictInfo = analyzeCourseConflicts();
  const redIssues = conflictInfo.conflictCount + conflictInfo.duplicateCount;
  if (redIssues) return `发现 ${redIssues} 处时间冲突或重复记录，请先把红色行修正后再导出。`;
  if (!termStartInput.value) return '请填写第 1 周周一日期。';
  const weekStart = new Date(`${termStartInput.value}T00:00:00`);
  if (Number.isNaN(weekStart.getTime()) || weekStart.getDay() !== 1) return '第 1 周日期需要选择周一。';
  const periods = parsePeriodTimes(periodTimesInput.value);
  const usedSections = new Set();
  courses.forEach((course) => {
    if (course.sectionStart > 0) usedSections.add(Number(course.sectionStart));
    if (course.sectionEnd > 0) usedSections.add(Number(course.sectionEnd));
  });
  const missingSections = [...usedSections].filter((section) => !periods.has(section)).sort((a, b) => a - b);
  if (missingSections.length) return `请补全第 ${missingSections.join('、')} 节的有效时间（例如 1=8:00-9:00）。`;
  if (!reviewConfirmed.checked) return '表格无误后，请勾选“我已对照截图核对整张表”，再下载日历文件。';
  return '';
}

function updateExportAvailability() {
  const blocker = getExportBlocker();
  downloadButton.disabled = Boolean(blocker);
  if (exportBlocker) exportBlocker.textContent = blocker;
}

function saveDraft() {
  const draft = {
    version: 1,
    termStart: termStartInput.value,
    periodTimes: periodTimesInput.value,
    courses: courses.map(({ id, name, day, weeks, sectionStart, sectionEnd, room, provisional }) => ({
      id, name, day, weeks, sectionStart, sectionEnd, room, provisional: Boolean(provisional)
    }))
  };
  try {
    localStorage.setItem(draftStorageKey, JSON.stringify(draft));
    draftStatus.textContent = '草稿已保存在当前浏览器（不含截图）';
  } catch {
    draftStatus.textContent = '浏览器无法保存草稿；下载前请勿关闭此页面';
  }
}

function restoreDraft() {
  let rawDraft;
  try {
    rawDraft = localStorage.getItem(draftStorageKey);
  } catch {
    draftStatus.textContent = '浏览器不允许读取本机草稿';
    return;
  }
  if (!rawDraft) return;
  let draft;
  try {
    draft = JSON.parse(rawDraft);
  } catch {
    showError('本机保存的课表草稿无法读取。清除草稿后可以重新开始。');
    return;
  }
  if (draft.version !== 1 || !Array.isArray(draft.courses) ||
      draft.courses.length > 200 ||
      !draft.courses.every((course) => course && typeof course.name === 'string' &&
        course.name.length <= 100 && typeof course.weeks === 'string' && course.weeks.length <= 100 &&
        typeof course.room === 'string' && course.room.length <= 100 &&
        Number.isInteger(course.day) && course.day >= 0 &&
        course.day <= 6 && Number.isInteger(course.sectionStart) && Number.isInteger(course.sectionEnd) &&
        course.sectionStart <= 20 && course.sectionEnd <= 20)) {
    showError('本机保存的课表草稿格式不正确。清除草稿后可以重新开始。');
    return;
  }
  termStartInput.value = typeof draft.termStart === 'string' ? draft.termStart : '';
  periodTimesInput.value = typeof draft.periodTimes === 'string' ? draft.periodTimes : '';
  courses = draft.courses.map((course) => ({
    ...course,
    id: typeof course.id === 'string' && /^[a-z0-9-]{1,64}$/i.test(course.id) ? course.id : createCourseId()
  }));
  if (courses.length) renderCourses();
  draftStatus.textContent = '已恢复本机保存的草稿（不含截图）';
}

function clearSelectedImage({ persist = true } = {}) {
  selectedFile = null;
  imageInput.value = '';
  preview.hidden = true;
  previewImage.removeAttribute('src');
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = '';
  recognizeButton.disabled = true;
  statusLabel.textContent = courses.length ? '图片已移除，识别结果保留在本机' : '等待选择图片';
  if (persist) saveDraft();
}

function loadOcrScript() {
  if (window.Tesseract) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = ocrScript;
    script.onload = resolve;
    script.onerror = () => reject(new Error('本地 OCR 组件加载失败，请刷新页面后重试。'));
    document.head.append(script);
  });
}

async function prepareImage(file, { mode = 'enhanced' } = {}) {
  const image = await createImageBitmap(file);
  const longEdge = Math.max(image.width, image.height);
  const scale = Math.min(2, Math.max(0.85, 3400 / longEdge));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  if (mode === 'enhanced') context.filter = 'grayscale(1) contrast(1.15)';
  else if (mode === 'color') context.filter = 'contrast(1.15) saturate(0.9)';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  context.filter = 'none';
  image.close();
  return canvas;
}

function applyDetectedTimeBands(ocrLines) {
  if (!autoTimeNote) return;
  const bands = extractTimeBands(ocrLines);
  if (!bands.length) {
    autoTimeNote.hidden = true;
    autoTimeNote.textContent = '';
    return;
  }
  const labels = bands.map((band) => `${band.start}-${band.end}`).join('、');
  const maxPeriod = Math.max(0, ...courses.map((course) => Math.max(Number(course.sectionStart) || 0, Number(course.sectionEnd) || 0)));
  const existing = periodTimesInput.value.trim();
  if (!existing && maxPeriod > 0) {
    const generated = estimatePeriodTimes(bands, maxPeriod);
    if (generated.length) {
      periodTimesInput.value = generated.join('\n');
      autoTimeNote.hidden = false;
      autoTimeNote.textContent = `已从截图左侧识别到时间：${labels}，并自动生成 ${generated.length} 节参考作息。小节课间如有固定铃点，可直接在下方修改。`;
      return;
    }
  }
  autoTimeNote.hidden = false;
  autoTimeNote.textContent = existing
    ? `已从截图左侧识别到时间：${labels}；当前保留你之前填写的作息。`
    : `已从截图左侧识别到时间：${labels}。请按课程用到的节次补充下方作息。`;
}
function shouldRetryOcr(parsedCourses) {
  if (!parsedCourses.length) return true;
  const flagged = parsedCourses.filter((course) => course.name === '待确认课程' || !getCourseWeeks(course).length).length;
  return parsedCourses.length < 4 || flagged >= Math.ceil(parsedCourses.length / 2);
}

imageInput.addEventListener('change', async () => {
  clearError();
  const file = imageInput.files?.[0];
  if (!file) return;
  const extension = String(file.name || '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  if (['csv', 'tsv', 'xlsx', 'html', 'htm'].includes(extension)) {
    clearSelectedImage();
    statusLabel.textContent = '正在读取课表表格，请稍候……';
    recognizeButton.disabled = true;
    try {
      const result = await parseTimetableFile(file);
      courses = result.courses;
      reviewConfirmed.checked = false;
      if (autoTimeNote) { autoTimeNote.hidden = true; autoTimeNote.textContent = ''; }
      preview.hidden = true;
      const columnSummary = Object.entries(result.columns).map(([key, index]) => key + '=第' + (index + 1) + '列').join('，');
      ocrText.textContent = '数据来源：' + file.name + '（' + result.kind + '）\n表头映射：' + columnSummary + '\n\n' + result.courses.map((course, index) => (index + 1) + '. ' + course.name + ' | ' + (weekdays[course.day] || '星期?') + ' | ' + (course.weeks || '周次?') + ' | 第' + course.sectionStart + '-' + course.sectionEnd + '节 | ' + (course.room || '教室?')).join('\n');
      renderCourses();
      statusLabel.textContent = '已从' + result.kind + '读取 ' + courses.length + ' 条课程' + (result.warnings.length ? '，' + result.warnings.length + ' 行需核对' : '，字段完整');
      if (result.warnings.length) {
        showError('有 ' + result.warnings.length + ' 行存在无法识别的字段，请在下方表格中修正：' + result.warnings.slice(0, 3).join('；'));
      }
      draftStatus.textContent = '表格导入完成，草稿已保存在当前浏览器';
    } catch (error) {
      courses = [];
      coursePanel.hidden = true;
      statusLabel.textContent = '表格读取失败';
      showError(error instanceof Error ? error.message : '课表表格读取失败。');
    }
    imageInput.value = '';
    return;
  }
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) && !['png', 'jpg', 'jpeg', 'webp'].includes(extension)) {
    clearSelectedImage();
    showError('请选择 PNG、JPG、WebP 图片，或 CSV / XLSX / HTML 课表文件。');
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    clearSelectedImage();
    showError('图片不能超过 20 MB，请先裁剪或压缩后再试。');
    return;
  }
  selectedFile = file;
  if (autoTimeNote) autoTimeNote.hidden = true;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(file);
  previewImage.src = previewUrl;
  document.querySelector('#image-name').textContent = file.name;
  document.querySelector('#image-size').textContent = (file.size / 1024 / 1024).toFixed(1) + ' MB';
  preview.hidden = false;
  recognizeButton.disabled = false;
  statusLabel.textContent = '图片已选择';
  courses = [];
  reviewConfirmed.checked = false;
  coursePanel.hidden = true;
  reviewSummary.textContent = '';
  saveDraft();
});

document.querySelector('#remove-image').addEventListener('click', () => {
  clearSelectedImage();
});

recognizeButton.addEventListener('click', async () => {
  if (!selectedFile) return;
  clearError();
  recognizeButton.disabled = true;
  preview.classList.add('is-scanning');
  statusLabel.textContent = '正在准备本机 OCR…';
  let worker;
  try {
    await loadOcrScript();
    worker = await window.Tesseract.createWorker(['chi_sim', 'eng'], 1, {
      workerPath,
      corePath,
      langPath,
      gzip: true,
      logger: (message) => {
        if (message.status === 'recognizing text' && Number.isFinite(message.progress)) {
          statusLabel.textContent = `本机识别中 ${Math.round(message.progress * 100)}%`;
        } else if (message.status === 'loading language traineddata') {
          statusLabel.textContent = '正在加载中文识别模型（首次使用较久）…';
        } else if (message.status) {
          statusLabel.textContent = `正在准备：${message.status}`;
        }
      }
    });
    await worker.setParameters({ tessedit_pageseg_mode: window.Tesseract.PSM.AUTO });
    const firstImage = await prepareImage(selectedFile, { mode: 'enhanced' });
    const firstPass = await worker.recognize(firstImage, {}, { text: true, blocks: true });
    let bestData = firstPass.data;
    let bestCourses = parseScheduleLines(extractTextLines(bestData));

    if (shouldRetryOcr(bestCourses)) {
      statusLabel.textContent = '第一次结果不完整，正在用备用模式再识别一次…';
      const fallbackImage = await prepareImage(selectedFile, { mode: 'color' });
      const secondPass = await worker.recognize(fallbackImage, {}, { text: true, blocks: true });
      const secondCourses = parseScheduleLines(extractTextLines(secondPass.data));
      if (scoreParsedCourses(secondCourses) > scoreParsedCourses(bestCourses)) {
        bestCourses = secondCourses;
        bestData = secondPass.data;
      }
    }

    ocrText.textContent = bestData.text || '未识别到文字';
    courses = bestCourses;
    if (!courses.length) {
      renderCourses();
      showError('这张截图的表格版式比较复杂，暂时没有自动解析出课程。你可以换一张更清晰的完整课表截图重试，或直接点击“手动添加一行”继续录入。');
      statusLabel.textContent = '识别完成，但需要手动补充';
      return;
    }
    applyDetectedTimeBands(extractTextLines(bestData));
    renderCourses();
    statusLabel.textContent = `识别完成，找到 ${courses.length} 条课程记录；请逐项核对。`;
  } catch (error) {
    showError(error instanceof Error ? error.message : '识别失败，请换一张清晰截图后重试。');
    statusLabel.textContent = '识别失败';
  } finally {
    if (worker) await worker.terminate();
    preview.classList.remove('is-scanning');
    recognizeButton.disabled = !selectedFile;
  }
});

document.querySelector('#add-course').addEventListener('click', () => {
  courses.push({ id: createCourseId(), name: '', day: 0, weeks: '', sectionStart: 1, sectionEnd: 1, room: '' });
  reviewConfirmed.checked = false;
  renderCourses();
  const rows = courseList.querySelectorAll('.course-row');
  const lastRow = rows[rows.length - 1];
  lastRow?.scrollIntoView({ block: 'nearest' });
  lastRow?.querySelector('input')?.focus();
});

termStartInput.addEventListener('input', () => {
  updateReviewSummary();
  updateExportAvailability();
  saveDraft();
});
periodTimesInput.addEventListener('input', () => {
  updateReviewSummary();
  updateExportAvailability();
  saveDraft();
});
reviewConfirmed.addEventListener('change', updateExportAvailability);

document.querySelector('#clear-draft').addEventListener('click', () => {
  if (!window.confirm('清除这台设备浏览器中保存的课程和作息？此操作不能撤销。')) return;
  try {
    localStorage.removeItem(draftStorageKey);
  } catch {
    showError('无法清除浏览器中的草稿。请检查浏览器存储权限。');
    return;
  }
  clearSelectedImage({ persist: false });
  courses = [];
  termStartInput.value = '';
  periodTimesInput.value = '';
  ocrText.textContent = '';
  reviewConfirmed.checked = false;
  courseList.replaceChildren();
  courseCount.textContent = '0 条记录';
  reviewSummary.textContent = '';
  coursePanel.hidden = true;
  clearError();
  draftStatus.textContent = '本机草稿已清除';
  if (autoTimeNote) {
    autoTimeNote.hidden = true;
    autoTimeNote.textContent = '';
  }
  updateExportAvailability();
});

sampleTimetableButton.addEventListener('click', () => {
  if (courses.length && !window.confirm('试用示例会替换当前课表草稿，继续吗？')) return;
  clearError();
  clearSelectedImage({ persist: false });
  const now = new Date();
  const mondayOffset = (now.getDay() + 6) % 7;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - mondayOffset);
  const pad = (value) => String(value).padStart(2, '0');
  termStartInput.value = `${monday.getFullYear()}-${pad(monday.getMonth() + 1)}-${pad(monday.getDate())}`;
  periodTimesInput.value = [
    '1=08:00-08:45', '2=08:55-09:40', '3=10:00-10:45', '4=10:55-11:40',
    '5=14:00-14:45', '6=14:55-15:40', '7=16:00-16:45', '8=16:55-17:40'
  ].join('\n');
  courses = [
    { name: '高等数学', day: 0, weeks: '1-16', sectionStart: 1, sectionEnd: 2, room: '教A101' },
    { name: '数据结构', day: 0, weeks: '1-16', sectionStart: 3, sectionEnd: 4, room: '计算机楼301' },
    { name: '大学英语', day: 1, weeks: '1-16', sectionStart: 3, sectionEnd: 4, room: '外语楼203' },
    { name: '大学物理', day: 3, weeks: '1-8', sectionStart: 7, sectionEnd: 8, room: '实验楼205' },
    { name: '程序设计实验', day: 4, weeks: '2-16', sectionStart: 5, sectionEnd: 6, room: '实验楼402' },
    { name: '体育', day: 2, weeks: '1-16', sectionStart: 5, sectionEnd: 6, room: '田径场' }
  ].map((course) => ({ ...course, id: createCourseId(), provisional: false }));
  reviewConfirmed.checked = false;
  ocrText.textContent = '示例课表（非真实课表，仅用于体验核对流程）：6 条课程，已填入本周周一和参考作息。';
  if (autoTimeNote) { autoTimeNote.hidden = true; autoTimeNote.textContent = ''; }
  renderCourses();
  statusLabel.textContent = '已填入 6 条示例课程，向下查看表格与周视图；导出前请勾选已核对确认';
  coursePanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

function escapeIcs(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function compactDate(date) {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
}

function buildCalendar() {
  const periods = parsePeriodTimes(periodTimesInput.value);
  const firstMonday = new Date(`${termStartInput.value}T00:00:00`);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Keli//Course Timetable//ZH-CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH'
  ];
  courses.forEach((course) => {
    const startTime = periods.get(Number(course.sectionStart)).start;
    const endTime = periods.get(Number(course.sectionEnd)).end;
    getCourseWeeks(course).forEach((week) => {
      const date = new Date(firstMonday);
      date.setDate(date.getDate() + (week - 1) * 7 + Number(course.day));
      const start = `${compactDate(date)}T${startTime.replace(':', '')}00`;
      const end = `${compactDate(date)}T${endTime.replace(':', '')}00`;
      const uid = `course-${course.id}-${termStartInput.value}-${week}@keli.local`;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${start}`,
        `DTEND:${end}`,
        `SUMMARY:${escapeIcs(course.name.trim())}（第${week}周·${weekdays[course.day]}·第${course.sectionStart}-${course.sectionEnd}节）`
      );
      if (course.room.trim()) lines.push(`LOCATION:${escapeIcs(course.room.trim())}`);
      lines.push('END:VEVENT');
    });
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

downloadButton.addEventListener('click', () => {
  if (!isExportReady()) {
    showError('请补全课程、填写周一日期和所用节次时间，并勾选已核对确认。');
    return;
  }
  const blob = new Blob([buildCalendar()], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'course-timetable.ics';
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
});

window.addEventListener('beforeunload', () => {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
});

restoreDraft();
