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
const weekdays = ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'];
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

function normalizeText(text) {
  return text.replace(/\s+/g, '').replace(/[【（]/g, '[').replace(/[】）]/g, ']')
    .replace(/[－–—]/g, '-').replace(/[，、]/g, ',');
}

function parseWeekList(spec) {
  const weeks = new Set();
  const parts = spec.split(',').map((part) => part.trim());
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

function parseScheduleLine(line) {
  const compact = normalizeText(line);
  const weekMatch = compact.match(/^([\d,-]+)(?=周|\[|\()/);
  const periodMatch = compact.match(/\[(\d+(?:[-,]\d+)*)/);
  if (!weekMatch || !periodMatch) return null;
  const weekNumbers = parseWeekList(weekMatch[1]);
  const periods = periodMatch[1].split(/[-,]/).map(Number).filter((period) => period >= 1 && period <= 20);
  if (!weekNumbers.length || !periods.length) return null;
  const weekMode = compact.includes('单周') ? '单周' : compact.includes('双周') ? '双周' : '';
  return {
    weeks: `${weekMatch[1]}${weekMode}`,
    sectionStart: Math.min(...periods),
    sectionEnd: Math.max(...periods)
  };
}

function isMetadataLine(line) {
  const text = normalizeText(line);
  return !text || /^[\-—_]+$/.test(text) || /周|\d+节/.test(text) ||
    /楼|室|馆|校区|教室|班[)）]?/.test(text) || /^[Pp]$/.test(text);
}

function findRoom(lines, startIndex) {
  for (const line of lines.slice(startIndex, startIndex + 4)) {
    const text = line.text.trim();
    if (/楼|室|馆|D\d{2,}/i.test(text)) return text;
  }
  return '';
}

function getCourseTitle(lines) {
  const candidate = lines.find((line) => !isMetadataLine(line.text))?.text.trim().replace(/[Pp]$/, '').trim();
  if (!candidate || /^[\u4e00-\u9fff]{2,3}$/.test(candidate) || /^[A-Z]{2,}\d+$/i.test(candidate)) {
    return '待确认课程';
  }
  return candidate;
}

function parseScheduleLines(ocrLines) {
  const rows = [];
  for (const word of [...ocrLines].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)) {
    let row = rows.find((candidate) => word.y0 <= candidate.y1 + 4 && word.y1 >= candidate.y0 - 4);
    if (!row) {
      row = { y0: word.y0, y1: word.y1, words: [] };
      rows.push(row);
    }
    row.words.push(word);
    row.y0 = Math.min(row.y0, word.y0);
    row.y1 = Math.max(row.y1, word.y1);
  }
  const headerRow = rows.find((row) => row.words.some((word) => normalizeText(word.text).includes('星期')));
  const headerWords = headerRow?.words
    .map((word) => ({ ...word, compact: normalizeText(word.text) }))
    .filter((word) => /[一二三四五六日天]$/.test(word.compact))
    .sort((a, b) => a.x0 - b.x0) ?? [];
  const headers = headerWords.map((word, day) => ({
    day,
    x: (word.x0 + word.x1) / 2,
    bottom: headerRow.y1
  }));
  if (headers.length < 5) return [];

  const headerBottom = Math.max(...headers.map((header) => header.bottom));
  const sortedHeaders = headers.sort((a, b) => a.x - b.x);
  const boundaries = sortedHeaders.map((header, index) => {
    const previousGap = sortedHeaders[index].x - (sortedHeaders[index - 1]?.x ?? sortedHeaders[index + 1]?.x);
    const nextGap = (sortedHeaders[index + 1]?.x ?? sortedHeaders[index - 1]?.x) - sortedHeaders[index].x;
    const left = index === 0 ? header.x - nextGap / 2 : (sortedHeaders[index - 1].x + header.x) / 2;
    const right = index === sortedHeaders.length - 1 ? header.x + previousGap / 2 : (header.x + sortedHeaders[index + 1].x) / 2;
    return { ...header, left, right };
  });
  const byDay = Array.from({ length: 7 }, () => []);
  for (const row of rows) {
    if (row.y1 <= headerBottom + 5) continue;
    for (const column of boundaries) {
      const words = row.words.filter((word) => {
        const centerX = (word.x0 + word.x1) / 2;
        return centerX >= column.left && centerX < column.right;
      });
      if (words.length) {
        byDay[column.day].push({
          text: words.sort((a, b) => a.x0 - b.x0).map((word) => word.text).join(''),
          y0: row.y0,
          y1: row.y1
        });
      }
    }
  }

  const results = [];
  byDay.forEach((lines, day) => {
    lines.sort((a, b) => a.y0 - b.y0);
    let previousScheduleIndex = -1;
    lines.forEach((line, index) => {
      const schedule = parseScheduleLine(line.text);
      if (!schedule) return;
      const segment = lines.slice(previousScheduleIndex + 1, index);
      results.push({
        name: getCourseTitle(segment),
        day,
        ...schedule,
        room: findRoom(lines, index + 1)
      });
      previousScheduleIndex = index;
    });
  });
  return results;
}

function renderCourses() {
  courseList.replaceChildren();
  courses.forEach((course, index) => {
    const row = document.createElement('div');
    row.className = 'course-row';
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
        updateExportAvailability();
      });
    });
    day.addEventListener('change', () => {
      courses[index].day = Number(day.value);
      updateExportAvailability();
    });
    remove.addEventListener('click', () => {
      courses.splice(index, 1);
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
  courseCount.textContent = `${courses.length} 门课程`;
  coursePanel.hidden = false;
  updateExportAvailability();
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

function parsePeriodTimes() {
  const periods = new Map();
  for (const rawLine of periodTimesInput.value.split(/\n/)) {
    const match = rawLine.trim().match(/^(\d{1,2})\s*=\s*((?:[01]\d|2[0-3]):[0-5]\d)-((?:[01]\d|2[0-3]):[0-5]\d)$/);
    if (match) periods.set(Number(match[1]), { start: match[2], end: match[3] });
  }
  return periods;
}

function getCourseWeeks(course) {
  const spec = course.weeks.replace(/[\s()[\]（）【】]/g, '');
  const weekMode = spec.includes('单周') ? '单周' : spec.includes('双周') ? '双周' : '';
  const weeks = parseWeekList(spec.replace(/单周|双周/g, ''));
  if (weekMode === '单周') return weeks.filter((week) => week % 2 === 1);
  if (weekMode === '双周') return weeks.filter((week) => week % 2 === 0);
  return weeks;
}

function isExportReady() {
  if (!courses.length || !termStartInput.value) return false;
  const firstMonday = new Date(`${termStartInput.value}T00:00:00`);
  if (Number.isNaN(firstMonday.getTime()) || firstMonday.getDay() !== 1) return false;
  const periods = parsePeriodTimes();
  return courses.every((course) => {
    const weeks = getCourseWeeks(course);
    return course.name.trim() && weeks.length && course.sectionStart > 0 &&
      course.sectionEnd >= course.sectionStart && periods.has(course.sectionStart) && periods.has(course.sectionEnd);
  });
}

function updateExportAvailability() {
  downloadButton.disabled = !isExportReady();
}

function clearSelectedImage() {
  selectedFile = null;
  imageInput.value = '';
  preview.hidden = true;
  previewImage.removeAttribute('src');
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = '';
  recognizeButton.disabled = true;
  statusLabel.textContent = '等待选择图片';
  courses = [];
  coursePanel.hidden = true;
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

function extractTextLines(data) {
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

async function prepareImage(file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1.6, 2800 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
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
  coursePanel.hidden = true;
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
    const ocrImage = await prepareImage(selectedFile);
    const { data } = await worker.recognize(ocrImage, {}, { text: true, blocks: true });
    ocrText.textContent = data.text || '未识别到文字';
    const lines = extractTextLines(data);
    courses = parseScheduleLines(lines);
    if (!courses.length) {
      coursePanel.hidden = true;
      showError('没有识别到包含周次和节次的课程。请使用包含星期标题、文字清晰且未裁切的完整课表截图重试。');
      statusLabel.textContent = '识别完成，但没有解析出课程';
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
  courses.push({ name: '', day: 0, weeks: '', sectionStart: 1, sectionEnd: 1, room: '' });
  renderCourses();
  courseList.lastElementChild?.querySelector('input')?.focus();
});

termStartInput.addEventListener('input', updateExportAvailability);
periodTimesInput.addEventListener('input', updateExportAvailability);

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
  let eventIndex = 0;
  courses.forEach((course) => {
    const startTime = periods.get(Number(course.sectionStart)).start;
    const endTime = periods.get(Number(course.sectionEnd)).end;
    getCourseWeeks(course).forEach((week) => {
      const date = new Date(firstMonday);
      date.setDate(date.getDate() + (week - 1) * 7 + Number(course.day));
      const endDate = new Date(date);
      const start = `${compactDate(date)}T${startTime.replace(':', '')}00`;
      const end = `${compactDate(endDate)}T${endTime.replace(':', '')}00`;
      const uid = `course-${Date.now()}-${eventIndex++}@keli.local`;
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
    showError('请填写第 1 周周一日期和所用节次的准确起止时间，并核对课程周次。');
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
