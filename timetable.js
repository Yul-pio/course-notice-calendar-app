const imageInput = document.querySelector('#timetable-image');
const preview = document.querySelector('#image-preview');
const previewImage = document.querySelector('#preview-image');
const refShot = document.querySelector('#ref-shot');
const refShotImg = document.querySelector('#ref-shot-img');
const recognizeButton = document.querySelector('#recognize-button');
const statusLabel = document.querySelector('#ocr-status');
const errorBox = document.querySelector('#timetable-error');
const coursePanel = document.querySelector('#course-panel');
const courseList = document.querySelector('#course-list');
const courseCount = document.querySelector('#course-count');
const downloadButton = document.querySelector('#download-timetable');
const termStartInput = document.querySelector('#term-start');
const termWeeksInput = document.querySelector('#term-weeks');
const periodTimesInput = document.querySelector('#period-times');
const ocrText = document.querySelector('#ocr-text');
const reviewSummary = document.querySelector('#review-summary');
const reviewConfirmed = document.querySelector('#review-confirmed');
const draftStatus = document.querySelector('#draft-status');
const gridContainer = document.querySelector('#week-grid');
const reminderSelect = document.querySelector('#timetable-reminder');
const viewButtons = document.querySelectorAll('[data-view]');
const exportJsonButton = document.querySelector('#export-json');
const importJsonInput = document.querySelector('#import-json');

const weekdays = ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'];
const draftStorageKey = 'keli-timetable-draft-v2';
const ocrScript = 'vendor/tesseract/tesseract.min.js';
const workerPath = 'vendor/tesseract/worker.min.js';
const corePath = 'vendor/tesseract/core';
const langPath = 'vendor/tesseract/lang';

const COURSE_COLORS = ['#4265e8', '#0f9d8f', '#c2414f', '#a8690b', '#7c4dcc', '#2b7fb8', '#b05574', '#4d7c2f'];

let selectedFile = null;
let previewUrl = '';
let courses = [];
let currentView = 'grid';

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

function createCourseId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `c-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function colorFor(name) {
  let hash = 0;
  for (const ch of String(name)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return COURSE_COLORS[hash % COURSE_COLORS.length];
}

/* ---------- OCR 解析 ---------- */

function parseScheduleLine(line) {
  const compact = normalizeText(line);
  const bracketPeriod = compact.match(/\[(\d+(?:[-,]\d+)*)/);
  const anchoredWeek = compact.match(/^([\d,-]+)(?=周|\[|\()/);
  let weekToken = '';
  let periodToken = '';
  if (anchoredWeek && bracketPeriod) {
    weekToken = anchoredWeek[1];
    periodToken = bracketPeriod[1];
  } else {
    // 课程名和节次挤在同一行时（如「高数 1-16周[1-2节]」），周次不在行首
    // 「周」常被 OCR 识成「同」，或干脆丢掉，这里只认紧贴方括号前的那段数字
    const looseWeek = compact.match(/(\d[\d,-]*)(?:周|同)?(?=\[)/) || compact.match(/(\d[\d,-]*)周/);
    const loosePeriod = bracketPeriod || compact.match(/第?(\d+(?:[-,]\d+)*)节/);
    if (!looseWeek || !loosePeriod) return null;
    weekToken = looseWeek[1];
    periodToken = loosePeriod[1];
  }
  const weekNumbers = Keli.parseWeekList(weekToken);
  const periods = periodToken.split(/[-,]/).map(Number).filter((period) => period >= 1 && period <= 20);
  if (!weekNumbers.length || !periods.length) return null;
  const weekMode = compact.includes('单周') ? '单周' : compact.includes('双周') ? '双周' : '';
  return {
    weeks: `${weekToken}${weekMode}`,
    sectionStart: Math.min(...periods),
    sectionEnd: Math.max(...periods)
  };
}

function isMetadataLine(line) {
  const text = normalizeText(line);
  // 不含中文的行（%A203% 这类 OCR 噪声、纯英文编号）不当课程名
  return !text || !/[\u4e00-\u9fff]/.test(text) || /^[\-—_]+$/.test(text) || /周|\d+节/.test(text) ||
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

function toScheduleLines(items) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return [];
  if (Array.isArray(list[0].words)) return list;
  // 兼容旧式单词数组：按纵向中心聚成行，避免个别词框高度异常把几行粘在一起
  const sorted = [...list].sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
  const lines = [];
  for (const word of sorted) {
    const centerY = (word.y0 + word.y1) / 2;
    let line = lines.find((candidate) => centerY >= candidate.y0 - 4 && centerY <= candidate.y1 + 4);
    if (!line) {
      line = { x0: word.x0, x1: word.x1, y0: word.y0, y1: word.y1, words: [] };
      lines.push(line);
    }
    line.words.push(word);
    line.x0 = Math.min(line.x0, word.x0);
    line.x1 = Math.max(line.x1, word.x1);
    line.y0 = Math.min(line.y0, word.y0);
    line.y1 = Math.max(line.y1, word.y1);
  }
  return lines.map((line) => ({
    ...line,
    text: line.words.slice().sort((a, b) => a.x0 - b.x0).map((word) => word.text).join('')
  }));
}

function parseScheduleLines(ocrLines) {
  const lines = toScheduleLines(ocrLines);
  const headerLine = lines.find((line) => normalizeText(line.text).includes('星期'));
  if (!headerLine) return [];

  // 表头常被切成「星期」+「一」两个词，先拼回「星期一」再取列中心，否则整张表的列都会向右偏
  const headerTokens = [];
  [...headerLine.words].sort((a, b) => a.x0 - b.x0)
    .map((word) => ({ ...word, compact: normalizeText(word.text) }))
    .forEach((word) => {
      const last = headerTokens[headerTokens.length - 1];
      if (last && /^[一二三四五六日天]$/.test(word.compact) && /星期$/.test(last.compact)) {
        last.compact += word.compact;
        last.x1 = Math.max(last.x1, word.x1);
        return;
      }
      headerTokens.push({ ...word });
    });
  const headerWords = headerTokens.filter((word) => /^(?:星期|周)[一二三四五六日天]$/.test(word.compact));
  const headers = headerWords.map((word, day) => ({
    day,
    x: (word.x0 + word.x1) / 2,
    bottom: headerLine.y1
  }));
  if (headers.length < 5) return [];

  const headerBottom = headerLine.y1;
  const sortedHeaders = [...headers].sort((a, b) => a.x - b.x);
  const boundaries = sortedHeaders.map((header, index) => {
    const previousGap = sortedHeaders[index].x - (sortedHeaders[index - 1]?.x ?? sortedHeaders[index + 1]?.x);
    const nextGap = (sortedHeaders[index + 1]?.x ?? sortedHeaders[index - 1]?.x) - sortedHeaders[index].x;
    const left = index === 0 ? header.x - nextGap / 2 : (sortedHeaders[index - 1].x + header.x) / 2;
    const right = index === sortedHeaders.length - 1 ? header.x + previousGap / 2 : (header.x + sortedHeaders[index + 1].x) / 2;
    return { ...header, left, right };
  });
  const byDay = Array.from({ length: 7 }, () => []);
  for (const line of lines) {
    if (line.y1 <= headerBottom + 5) continue;
    for (const column of boundaries) {
      const words = line.words.filter((word) => {
        const centerX = (word.x0 + word.x1) / 2;
        return centerX >= column.left && centerX < column.right;
      });
      if (words.length) {
        byDay[column.day].push({
          text: words.slice().sort((a, b) => a.x0 - b.x0).map((word) => word.text).join(''),
          y0: line.y0,
          y1: line.y1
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
        id: createCourseId(),
        name: getCourseTitle(segment),
        day,
        ...schedule,
        room: findRoom(lines, index + 1),
        teacher: '',
        skips: [],
        moves: []
      });
      previousScheduleIndex = index;
    });
  });
  return results;
}

/* ---------- 校验 ---------- */

function getCourseWeeks(course) { return Keli.getCourseWeeks(course.weeks); }

function getCourseWarnings() {
  const warnings = [];
  const periods = Keli.parsePeriodTimes(periodTimesInput.value);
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

  const weekStart = termStartInput.value ? Keli.parseDateInput(termStartInput.value) : null;
  if (!weekStart) warnings.push('尚未设置第 1 周周一日期');
  else if (weekStart.getDay() !== 1) warnings.push('第 1 周日期需要选择周一');

  const termWeeks = Number(termWeeksInput.value);
  const outOfRange = courses.filter((course) => {
    const weeks = getCourseWeeks(course);
    return weeks.length && weeks[weeks.length - 1] > termWeeks;
  }).length;
  if (outOfRange) warnings.push(`${outOfRange} 条课程的周次超出学期总周数 ${termWeeks}`);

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
    const startMinutes = Keli.minutesOf(start);
    const endMinutes = Keli.minutesOf(end);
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
  Keli.findScheduleGaps(courses).forEach((gap) => warnings.push(gap));
  return warnings;
}

function isExportReady() {
  if (!reviewConfirmed.checked || !courses.length || !termStartInput.value) return false;
  const firstMonday = Keli.parseDateInput(termStartInput.value);
  if (!firstMonday || firstMonday.getDay() !== 1) return false;
  const periods = Keli.parsePeriodTimes(periodTimesInput.value);
  return courses.every((course) => {
    const weeks = getCourseWeeks(course);
    return course.name.trim() && course.name.trim() !== '待确认课程' && weeks.length && course.sectionStart > 0 &&
      course.sectionEnd >= course.sectionStart && course.sectionEnd <= 20 &&
      periods.has(course.sectionStart) && periods.has(course.sectionEnd);
  });
}

function updateReviewSummary() {
  const warnings = getCourseWarnings();
  reviewSummary.classList.toggle('has-warnings', warnings.length > 0);
  reviewSummary.textContent = warnings.length
    ? `检查提示：${warnings.join('；')}。导出前请逐条核对。`
    : '暂未发现明显的重复记录或时间冲突。仍请对照原课表核对，因为 OCR 可能漏课或认错课程。';
}

function updateExportAvailability() {
  downloadButton.disabled = !isExportReady();
}

/* ---------- 周视图网格 ---------- */

function renderGrid() {
  gridContainer.replaceChildren();
  if (!courses.length) {
    gridContainer.hidden = true;
    return;
  }
  gridContainer.hidden = false;

  const maxSection = Math.min(20, Math.max(8, ...courses.map((course) => Number(course.sectionEnd) || 0)));
  const periods = Keli.parsePeriodTimes(periodTimesInput.value);

  const head = document.createElement('div');
  head.className = 'grid-row grid-head';
  head.append(document.createElement('span'));
  for (let day = 0; day < 7; day += 1) {
    const cell = document.createElement('span');
    cell.textContent = weekdays[day].replace('星期', '周');
    head.append(cell);
  }
  gridContainer.append(head);

  for (let section = 1; section <= maxSection; section += 1) {
    const row = document.createElement('div');
    row.className = 'grid-row';
    const label = document.createElement('span');
    label.className = 'grid-section';
    const time = periods.get(section);
    label.innerHTML = '';
    const strong = document.createElement('strong');
    strong.textContent = String(section);
    label.append(strong);
    if (time) {
      const small = document.createElement('small');
      small.textContent = time.start;
      label.append(small);
    }
    row.append(label);

    for (let day = 0; day < 7; day += 1) {
      const cell = document.createElement('div');
      cell.className = 'grid-cell';
      const hits = courses.filter((course) => Number(course.day) === day &&
        Number(course.sectionStart) <= section && section <= Number(course.sectionEnd));
      if (hits.length > 1) cell.classList.add('is-conflict');
      hits.forEach((course) => {
        const block = document.createElement('div');
        block.className = 'grid-course';
        if (course.name.trim() === '待确认课程') block.classList.add('needs-review');
        block.style.setProperty('--course-color', colorFor(course.name));
        if (Number(course.sectionStart) === section) {
          const name = document.createElement('strong');
          name.textContent = course.name;
          const meta = document.createElement('small');
          meta.textContent = [course.weeks, course.room].filter(Boolean).join(' · ');
          block.append(name, meta);
        } else {
          block.classList.add('is-continuation');
          block.textContent = '↓';
        }
        block.title = `${course.name}｜${weekdays[course.day]} 第 ${course.sectionStart}-${course.sectionEnd} 节｜${course.weeks}`;
        block.addEventListener('click', () => focusCourseRow(course.id));
        cell.append(block);
      });
      row.append(cell);
    }
    gridContainer.append(row);
  }
}

function focusCourseRow(id) {
  if (currentView !== 'list') setView('list');
  const row = courseList.querySelector(`[data-course-id="${id}"]`);
  if (!row) return;
  row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  row.classList.add('is-flash');
  setTimeout(() => row.classList.remove('is-flash'), 1200);
}

function setView(view) {
  currentView = view;
  viewButtons.forEach((button) => {
    const active = button.dataset.view === view;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  gridContainer.hidden = view !== 'grid' || !courses.length;
  courseList.hidden = view !== 'list';
}

/* ---------- 课程列表 ---------- */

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
  wrapper.className = 'field-cell';
  const caption = document.createElement('span');
  caption.textContent = label;
  wrapper.append(caption, field);
  return wrapper;
}

function renderCourses() {
  courses.forEach((course) => {
    if (!course.id) course.id = createCourseId();
    if (!Array.isArray(course.skips)) course.skips = [];
    if (!Array.isArray(course.moves)) course.moves = [];
    if (typeof course.teacher !== 'string') course.teacher = '';
  });

  courseList.replaceChildren();
  courses.forEach((course, index) => {
    const row = document.createElement('div');
    row.className = 'course-row';
    row.dataset.courseId = course.id;
    row.style.setProperty('--course-color', colorFor(course.name));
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
    const teacher = makeCourseField('教师（可选）', 'text', course.teacher);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove-button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `删除${course.name || '课程'}`);

    const keys = ['name', 'weeks', 'sectionStart', 'sectionEnd', 'room', 'teacher'];
    [name, weeks, sectionStart, sectionEnd, room, teacher].forEach((field, fieldIndex) => {
      field.addEventListener('input', () => {
        course[keys[fieldIndex]] = field.type === 'number' ? Number(field.value) : field.value;
        if (fieldIndex === 0) {
          row.classList.toggle('needs-review', field.value.trim() === '待确认课程');
          row.style.setProperty('--course-color', colorFor(field.value));
        }
        afterEdit();
      });
    });
    day.addEventListener('change', () => {
      course.day = Number(day.value);
      afterEdit();
    });
    remove.addEventListener('click', () => {
      courses.splice(index, 1);
      reviewConfirmed.checked = false;
      renderCourses();
    });

    // 停课 / 调课
    const exceptionBox = document.createElement('details');
    exceptionBox.className = 'exception-box';
    const summary = document.createElement('summary');
    const exceptionCount = (course.skips?.length || 0) + (course.moves?.length || 0);
    summary.textContent = exceptionCount ? `停课 / 调课（${exceptionCount} 条）` : '停课 / 调课';
    exceptionBox.append(summary);

    const skipList = document.createElement('div');
    skipList.className = 'exception-list';
    const renderSkips = () => {
      skipList.replaceChildren();
      course.skips.forEach((dateInput, skipIndex) => {
        const item = document.createElement('div');
        item.className = 'exception-item';
        const label = document.createElement('span');
        label.textContent = `停课 ${dateInput}`;
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'text-button';
        del.textContent = '删除';
        del.addEventListener('click', () => {
          course.skips.splice(skipIndex, 1);
          renderSkips();
          afterEdit();
        });
        item.append(label, del);
        skipList.append(item);
      });
    };
    renderSkips();

    const skipControls = document.createElement('div');
    skipControls.className = 'exception-controls';
    const skipDate = document.createElement('input');
    skipDate.type = 'date';
    skipDate.setAttribute('aria-label', '停课日期');
    const skipAdd = document.createElement('button');
    skipAdd.type = 'button';
    skipAdd.className = 'secondary-button';
    skipAdd.textContent = '加一条停课';
    skipAdd.addEventListener('click', () => {
      if (!Keli.parseDateInput(skipDate.value)) return;
      if (!course.skips.includes(skipDate.value)) course.skips.push(skipDate.value);
      course.skips.sort();
      skipDate.value = '';
      renderSkips();
      afterEdit();
    });
    skipControls.append(skipDate, skipAdd);

    const moveControls = document.createElement('div');
    moveControls.className = 'exception-controls';
    const moveFrom = document.createElement('input');
    moveFrom.type = 'date';
    moveFrom.setAttribute('aria-label', '原上课日期');
    const moveTo = document.createElement('input');
    moveTo.type = 'date';
    moveTo.setAttribute('aria-label', '调整后日期');
    const moveAdd = document.createElement('button');
    moveAdd.type = 'button';
    moveAdd.className = 'secondary-button';
    moveAdd.textContent = '加一条调课';
    moveAdd.addEventListener('click', () => {
      if (!Keli.parseDateInput(moveFrom.value) || !Keli.parseDateInput(moveTo.value)) return;
      course.moves.push({ date: moveFrom.value, toDate: moveTo.value });
      moveFrom.value = '';
      moveTo.value = '';
      afterEdit();
    });
    moveControls.append(moveFrom, moveTo, moveAdd);

    const moveList = document.createElement('div');
    moveList.className = 'exception-list';
    const renderMoves = () => {
      moveList.replaceChildren();
      course.moves.forEach((move, moveIndex) => {
        const item = document.createElement('div');
        item.className = 'exception-item';
        const label = document.createElement('span');
        label.textContent = `${move.date} → ${move.toDate}`;
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'text-button';
        del.textContent = '删除';
        del.addEventListener('click', () => {
          course.moves.splice(moveIndex, 1);
          renderMoves();
          afterEdit();
        });
        item.append(label, del);
        moveList.append(item);
      });
    };
    renderMoves();

    exceptionBox.append(skipList, skipControls, moveList, moveControls);

    const grid = document.createElement('div');
    grid.className = 'course-grid';
    grid.append(
      makeLabeledField('课程', name),
      makeLabeledField('星期', day),
      makeLabeledField('周次', weeks),
      makeLabeledField('起始节', sectionStart),
      makeLabeledField('结束节', sectionEnd),
      makeLabeledField('教室', room),
      makeLabeledField('教师', teacher),
      remove
    );

    row.append(grid, exceptionBox);
    courseList.append(row);
  });

  courseCount.textContent = `${courses.length} 条记录`;
  coursePanel.hidden = false;
  renderGrid();
  setView(currentView);
  updateReviewSummary();
  updateExportAvailability();
  saveDraft();
}

function afterEdit() {
  reviewConfirmed.checked = false;
  updateReviewSummary();
  updateExportAvailability();
  if (currentView === 'grid') renderGrid();
  saveDraft();
}

/* ---------- 草稿 ---------- */

function saveDraft() {
  const draft = {
    version: 2,
    termStart: termStartInput.value,
    termWeeks: termWeeksInput.value,
    periodTimes: periodTimesInput.value,
    courses: courses.map(({ id, name, day, weeks, sectionStart, sectionEnd, room, teacher, skips, moves }) => ({
      id, name, day, weeks, sectionStart, sectionEnd, room, teacher, skips, moves
    }))
  };
  try {
    localStorage.setItem(draftStorageKey, JSON.stringify(draft));
    draftStatus.textContent = '草稿已保存在当前浏览器（不含截图）';
  } catch {
    draftStatus.textContent = '浏览器无法保存草稿；下载前请勿关闭此页面';
  }
}

function isValidCourse(course) {
  return course && typeof course.name === 'string' && course.name.length <= 100 &&
    typeof course.weeks === 'string' && course.weeks.length <= 100 &&
    typeof course.room === 'string' && course.room.length <= 100 &&
    (course.teacher === undefined || (typeof course.teacher === 'string' && course.teacher.length <= 100)) &&
    Number.isInteger(course.day) && course.day >= 0 && course.day <= 6 &&
    Number.isInteger(course.sectionStart) && Number.isInteger(course.sectionEnd) &&
    course.sectionStart >= 0 && course.sectionStart <= 20 &&
    course.sectionEnd >= 0 && course.sectionEnd <= 20 &&
    (course.skips === undefined || (Array.isArray(course.skips) && course.skips.length <= 60 &&
      course.skips.every((date) => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)))) &&
    (course.moves === undefined || (Array.isArray(course.moves) && course.moves.length <= 60 &&
      course.moves.every((move) => move && typeof move.date === 'string' && typeof move.toDate === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(move.date) && /^\d{4}-\d{2}-\d{2}$/.test(move.toDate))));
}

function applyDraft(draft) {
  termStartInput.value = typeof draft.termStart === 'string' ? draft.termStart : '';
  termWeeksInput.value = typeof draft.termWeeks === 'string' ? draft.termWeeks : '20';
  periodTimesInput.value = typeof draft.periodTimes === 'string' ? draft.periodTimes : '';
  courses = draft.courses.map((course) => ({
    ...course,
    teacher: course.teacher || '',
    skips: course.skips || [],
    moves: course.moves || [],
    id: typeof course.id === 'string' && /^[a-z0-9-]{1,64}$/i.test(course.id) ? course.id : createCourseId()
  }));
  if (courses.length) renderCourses();
}

function restoreDraft() {
  let rawDraft;
  try {
    rawDraft = localStorage.getItem(draftStorageKey) || localStorage.getItem('keli-timetable-draft-v1');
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
  if (!draft || !Array.isArray(draft.courses) || draft.courses.length > 200 ||
      !draft.courses.every(isValidCourse)) {
    showError('本机保存的课表草稿格式不正确。清除草稿后可以重新开始。');
    return;
  }
  applyDraft(draft);
  draftStatus.textContent = '已恢复本机保存的草稿（不含截图）';
}

/* ---------- 图片与 OCR ---------- */

function clearSelectedImage({ persist = true } = {}) {
  selectedFile = null;
  imageInput.value = '';
  preview.hidden = true;
  previewImage.removeAttribute('src');
  refShot.hidden = true;
  refShotImg.removeAttribute('src');
  refShot.classList.remove('is-zoomed');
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

function extractTextLines(data) {
  return (data.blocks || [])
    .flatMap((block) => block.paragraphs || [])
    .flatMap((paragraph) => paragraph.lines || [])
    .map((line) => {
      const words = (line.words || [])
        .filter((word) => word.text.trim())
        .map((word) => ({
          text: word.text,
          x0: word.bbox.x0,
          x1: word.bbox.x1,
          y0: word.bbox.y0,
          y1: word.bbox.y1
        }));
      if (!words.length) return null;
      return {
        text: words.map((word) => word.text).join(''),
        x0: Math.min(...words.map((word) => word.x0)),
        x1: Math.max(...words.map((word) => word.x1)),
        y0: Math.min(...words.map((word) => word.y0)),
        y1: Math.max(...words.map((word) => word.y1)),
        words
      };
    })
    .filter(Boolean);
}

async function prepareImage(file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(2, 3200 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  // 提对比度：课表截图常有浅色网格线和彩色底色，灰度化后 OCR 更稳
  const data = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = data.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const gray = pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114;
    const boosted = Math.max(0, Math.min(255, (gray - 128) * 1.35 + 128));
    pixels[i] = boosted;
    pixels[i + 1] = boosted;
    pixels[i + 2] = boosted;
  }
  context.putImageData(data, 0, 0);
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
  refShotImg.src = previewUrl;
  refShot.hidden = false;
  refShot.classList.remove('is-zoomed');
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

// 核对区常驻原图：边看原截图边改格子，不用来回滚动
refShot.addEventListener('click', () => {
  refShot.classList.toggle('is-zoomed');
  refShot.setAttribute('aria-expanded', refShot.classList.contains('is-zoomed') ? 'true' : 'false');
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
  courses.push({
    id: createCourseId(), name: '', day: 0, weeks: '', sectionStart: 1, sectionEnd: 1,
    room: '', teacher: '', skips: [], moves: []
  });
  reviewConfirmed.checked = false;
  setView('list');
  renderCourses();
  courseList.lastElementChild?.querySelector('input')?.focus();
});

[termStartInput, termWeeksInput, periodTimesInput].forEach((field) => {
  field.addEventListener('input', () => {
    updateReviewSummary();
    updateExportAvailability();
    if (currentView === 'grid') renderGrid();
    saveDraft();
  });
});
reviewConfirmed.addEventListener('change', updateExportAvailability);
viewButtons.forEach((button) => {
  button.addEventListener('click', () => {
    setView(button.dataset.view);
    if (button.dataset.view === 'grid') renderGrid();
  });
});

document.querySelector('#clear-draft').addEventListener('click', () => {
  if (!window.confirm('清除这台设备浏览器中保存的课程和作息？此操作不能撤销。')) return;
  try {
    localStorage.removeItem(draftStorageKey);
    localStorage.removeItem('keli-timetable-draft-v1');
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
  gridContainer.replaceChildren();
  gridContainer.hidden = true;
  courseCount.textContent = '0 条记录';
  reviewSummary.textContent = '';
  coursePanel.hidden = true;
  clearError();
  draftStatus.textContent = '本机草稿已清除';
  updateExportAvailability();
});

/* ---------- 导出 ---------- */

downloadButton.addEventListener('click', () => {
  if (!isExportReady()) {
    showError('请补全课程、填写周一日期和所用节次时间，并勾选已核对确认。');
    return;
  }
  try {
    const ics = Keli.buildTimetableCalendar(courses, {
      termStart: termStartInput.value,
      periodTimes: periodTimesInput.value,
      calendarName: '课历 · 课程表',
      reminderMinutes: Number(reminderSelect.value)
    });
    Keli.downloadIcs(ics, 'course-timetable.ics');
    draftStatus.textContent = `已导出 ${Keli.countEvents(ics)} 个课程事件（含调课）。`;
  } catch (error) {
    showError(error instanceof Error ? error.message : '导出失败');
  }
});

exportJsonButton.addEventListener('click', () => {
  const payload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    termStart: termStartInput.value,
    termWeeks: termWeeksInput.value,
    periodTimes: periodTimesInput.value,
    courses
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'course-timetable-backup.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

importJsonInput.addEventListener('change', async () => {
  const file = importJsonInput.files?.[0];
  importJsonInput.value = '';
  if (!file) return;
  if (file.size > 1024 * 1024) {
    showError('备份文件过大，请选择本工具导出的 JSON 文件。');
    return;
  }
  try {
    const draft = JSON.parse(await file.text());
    if (!draft || !Array.isArray(draft.courses) || draft.courses.length > 200 || !draft.courses.every(isValidCourse)) {
      showError('备份文件格式不正确，未导入。');
      return;
    }
    clearError();
    applyDraft(draft);
    reviewConfirmed.checked = false;
    saveDraft();
    draftStatus.textContent = `已从备份恢复 ${courses.length} 条课程，请重新核对后导出。`;
  } catch {
    showError('备份文件无法读取，未导入。');
  }
});

window.addEventListener('beforeunload', () => {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
});

setView('grid');
restoreDraft();
