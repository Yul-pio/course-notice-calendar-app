import { normalizeText, parseScheduleLines, getCourseWeeks, parsePeriodTimes, extractTextLines } from './timetable-parser.mjs';

const imageInput = document.querySelector('#timetable-image');
const preview = document.querySelector('#image-preview');
const previewImage = document.querySelector('#preview-image');
const recognizeButton = document.querySelector('#recognize-button');
const statusLabel = document.querySelector('#ocr-status');
const errorBox = document.querySelector('#timetable-error');
const coursePanel = document.querySelector('#course-panel');
const courseList = document.querySelector('#course-list');
const courseCount = document.querySelector('#course-count');
const downloadButton = document.querySelector('#download-timetable');
const termStartInput = document.querySelector('#term-start');
const periodTimesInput = document.querySelector('#period-times');
const ocrText = document.querySelector('#ocr-text');
const reviewSummary = document.querySelector('#review-summary');
const reviewConfirmed = document.querySelector('#review-confirmed');
const draftStatus = document.querySelector('#draft-status');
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

function renderCourses() {
  courses.forEach((course) => { if (!course.id) course.id = createCourseId(); });
  courseList.replaceChildren();
  courses.forEach((course, index) => {
    const row = document.createElement('div');
    row.className = 'course-row';
    if (course.name === '待确认课程') row.classList.add('needs-review');
    const name = makeCourseField('课程名称', 'text', course.name);
    const day = document.createElement('select');
    day.setAttribute('aria-label', '上课星期');
    weekdays.forEach((label, value) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      day.append(option);
    });
    day.value = String(course.day);
    const weeks = makeCourseField('周次（例：1-8,10-14）', 'text', course.weeks);
    const sectionStart = makeCourseField('起始节次', 'number', course.sectionStart);
    sectionStart.min = '1';
    sectionStart.max = '20';
    const sectionEnd = makeCourseField('结束节次', 'number', course.sectionEnd);
    sectionEnd.min = '1';
    sectionEnd.max = '20';
    const room = makeCourseField('教室（可选）', 'text', course.room);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove-button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `删除${course.name || '课程'}`);
    [name, weeks, sectionStart, sectionEnd, room].forEach((field, fieldIndex) => {
      field.addEventListener('input', () => {
        const keys = ['name', 'weeks', 'sectionStart', 'sectionEnd', 'room'];
        courses[index][keys[fieldIndex]] = field.type === 'number' ? Number(field.value) : field.value;
        if (fieldIndex === 0) row.classList.toggle('needs-review', field.value.trim() === '待确认课程');
        reviewConfirmed.checked = false;
        updateReviewSummary();
        updateExportAvailability();
        saveDraft();
      });
    });
    day.addEventListener('change', () => {
      courses[index].day = Number(day.value);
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
    row.append(
      makeLabeledField('课程', name),
      makeLabeledField('星期', day),
      makeLabeledField('周次', weeks),
      makeLabeledField('起始节', sectionStart),
      makeLabeledField('结束节', sectionEnd),
      makeLabeledField('教室', room),
      remove
    );
    courseList.append(row);
  });
  courseCount.textContent = `${courses.length} 条记录`;
  coursePanel.hidden = false;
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

function makeLabeledField(label, field) {
  const wrapper = document.createElement('label');
  wrapper.append(document.createTextNode(label), field);
  return wrapper;
}

function isExportReady() {
  if (!reviewConfirmed.checked || !courses.length || !termStartInput.value) return false;
  const firstMonday = new Date(`${termStartInput.value}T00:00:00`);
  if (Number.isNaN(firstMonday.getTime()) || firstMonday.getDay() !== 1) return false;
  const periods = parsePeriodTimes();
  return courses.every((course) => {
    const weeks = getCourseWeeks(course);
    return course.name.trim() && course.name.trim() !== '待确认课程' && weeks.length && course.sectionStart > 0 &&
      course.sectionEnd >= course.sectionStart && course.sectionEnd <= 20 &&
      periods.has(course.sectionStart) && periods.has(course.sectionEnd);
  });
}

function getCourseWarnings() {
  const warnings = [];
  const periods = parsePeriodTimes();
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
  const missingTimeCount = [...missingTimes].filter((section) => !periods.has(section)).length;
  if (missingTimeCount) warnings.push(`${missingTimeCount} 个课程节次还没有填写上课时间`);
  const weekStart = termStartInput.value ? new Date(`${termStartInput.value}T00:00:00`) : null;
  if (!weekStart) warnings.push('尚未设置第 1 周周一日期');
  else if (Number.isNaN(weekStart.getTime()) || weekStart.getDay() !== 1) warnings.push('第 1 周日期需要选择周一');
  const invalidWeekCount = courses.filter((course) => !getCourseWeeks(course).length).length;
  if (invalidWeekCount) warnings.push(`${invalidWeekCount} 条课程的周次格式无效`);

  const duplicateKeys = new Set();
  let duplicateCount = 0;
  courses.forEach((course) => {
    const key = [
      normalizeText(course.name).toLowerCase(),
      course.day,
      getCourseWeeks(course).join(','),
      course.sectionStart,
      course.sectionEnd,
      normalizeText(course.room).toLowerCase()
    ].join('|');
    if (duplicateKeys.has(key)) duplicateCount += 1;
    duplicateKeys.add(key);
  });
  if (duplicateCount) warnings.push(`${duplicateCount} 条完全重复的课程记录，请检查并删除多余项`);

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
  const conflicts = new Set();
  const conflictExamples = new Set();
  occurrences.forEach((entries) => {
    entries.forEach((first, index) => {
      entries.slice(index + 1).forEach((second) => {
        if (first.courseIndex === second.courseIndex) return;
        if (first.startMinutes < second.endMinutes && second.startMinutes < first.endMinutes) {
          conflicts.add(`${first.courseIndex}:${second.courseIndex}:${first.week}`);
          conflictExamples.add(`第${first.week}周${weekdays[first.course.day]}：${first.course.name} / ${second.course.name}`);
        }
      });
    });
  });
  if (conflicts.size) {
    const examples = [...conflictExamples].slice(0, 2).join('；');
    warnings.push(`有 ${conflicts.size} 处上课时间重叠${examples ? `（如：${examples}）` : ''}，请确认是否识别错误`);
  }
  return warnings;
}

function updateReviewSummary() {
  if (!courses.length) {
    reviewSummary.classList.remove('has-warnings');
    reviewSummary.textContent = '还没有课程记录。可以点击“手动添加课程”逐门录入，或换一张更清晰的完整课表截图后重试。';
    return;
  }
  const warnings = getCourseWarnings();
  reviewSummary.classList.toggle('has-warnings', warnings.length > 0);
  reviewSummary.textContent = warnings.length
    ? `检查提示：${warnings.join('；')}。导出前请逐条核对。`
    : '暂未发现明显的重复记录或时间冲突。仍请对照原课表核对，因为 OCR 可能漏课或认错课程。';
}

function updateExportAvailability() {
  downloadButton.disabled = !isExportReady();
}

function saveDraft() {
  const draft = {
    version: 1,
    termStart: termStartInput.value,
    periodTimes: periodTimesInput.value,
    courses: courses.map(({ id, name, day, weeks, sectionStart, sectionEnd, room }) => ({
      id, name, day, weeks, sectionStart, sectionEnd, room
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

async function prepareImage(file) {
  const image = await createImageBitmap(file);
  const longEdge = Math.max(image.width, image.height);
  const scale = Math.min(2, Math.max(0.85, 3400 / longEdge));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas;
}

imageInput.addEventListener('change', () => {
  clearError();
  const file = imageInput.files?.[0];
  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    clearSelectedImage();
    showError('请选择 PNG、JPG 或 WebP 图片。');
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    clearSelectedImage();
    showError('图片不能超过 20 MB，请先裁剪或压缩后再试。');
    return;
  }
  selectedFile = file;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(file);
  previewImage.src = previewUrl;
  document.querySelector('#image-name').textContent = file.name;
  document.querySelector('#image-size').textContent = `${(file.size / 1024 / 1024).toFixed(1)} MB`;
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
    const ocrImage = await prepareImage(selectedFile);
    const { data } = await worker.recognize(ocrImage, {}, { text: true, blocks: true });
    ocrText.textContent = data.text || '未识别到文字';
    const lines = extractTextLines(data);
    courses = parseScheduleLines(lines);
    if (!courses.length) {
      renderCourses();
      showError('这张截图的表格版式比较复杂，暂时没有自动解析出课程。你可以换一张更清晰的完整课表截图重试，或直接点击“手动添加课程”继续录入。');
      statusLabel.textContent = '识别完成，但需要手动补充';
      return;
    }
    renderCourses();
    statusLabel.textContent = `识别完成，找到 ${courses.length} 条课程记录；请逐项核对。`;
  } catch (error) {
    showError(error instanceof Error ? error.message : '识别失败，请换一张清晰截图后重试。');
    statusLabel.textContent = '识别失败';
  } finally {
    if (worker) await worker.terminate();
    recognizeButton.disabled = !selectedFile;
  }
});

document.querySelector('#add-course').addEventListener('click', () => {
  courses.push({ id: createCourseId(), name: '', day: 0, weeks: '', sectionStart: 1, sectionEnd: 1, room: '' });
  reviewConfirmed.checked = false;
  renderCourses();
  courseList.lastElementChild?.querySelector('input')?.focus();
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
  updateExportAvailability();
});

function escapeIcs(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function compactDate(date) {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
}

function buildCalendar() {
  const periods = parsePeriodTimes();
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
