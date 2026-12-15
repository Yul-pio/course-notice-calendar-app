const input = document.querySelector('#notice-input');
const parseButton = document.querySelector('#parse-button');
const sampleButton = document.querySelector('#sample-button');
const clearButton = document.querySelector('#clear-button');
const resultPanel = document.querySelector('#result-panel');
const eventsContainer = document.querySelector('#events');
const eventCount = document.querySelector('#event-count');
const unmatchedPanel = document.querySelector('#unmatched');
const unmatchedList = document.querySelector('#unmatched-list');
const downloadButton = document.querySelector('#download-button');
const addButton = document.querySelector('#add-button');
const termStartInput = document.querySelector('#notice-term-start');
const reminderSelect = document.querySelector('#reminder-preset');
const calendarNameInput = document.querySelector('#calendar-name');
const exportSummary = document.querySelector('#export-summary');
const summaryRow = document.querySelector('#result-summary');

const sampleNotice = [
  '《数据结构》明天 23:59 前提交实验报告到学习通',
  '下周五下午2点：英语口语测验 地点：外语楼 A201',
  '后天 9:00 交小组作业',
  '本周三 14:00-16:00 上机实验',
  '月底交课程论文，下月15日期末考试',
  '请同学们互相转告，不要迟到'
].join('\n');

const TYPE_OPTIONS = ['作业', '考试', '实验', '答辩', '会议', '讲座', '其他'];
const REMINDER_PRESETS = {
  none: [],
  day: [1440],
  day2h: [1440, 120],
  day2h30m: [1440, 120, 30]
};

let events = [];
let lastUnmatched = [];

function createId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function makeField(type, value, label) {
  const field = document.createElement('input');
  field.type = type;
  field.value = value ?? '';
  field.setAttribute('aria-label', label);
  return field;
}

function makeSelect(options, value, label) {
  const select = document.createElement('select');
  select.setAttribute('aria-label', label);
  options.forEach((optionText) => {
    const option = document.createElement('option');
    option.value = optionText;
    option.textContent = optionText;
    select.append(option);
  });
  select.value = value;
  return select;
}

function makeLabeled(label, field) {
  const wrapper = document.createElement('label');
  wrapper.className = 'field-cell';
  const caption = document.createElement('span');
  caption.textContent = label;
  wrapper.append(caption, field);
  return wrapper;
}

function relativeLabel(daysLeft) {
  if (daysLeft < 0) return { text: `已过 ${Math.abs(daysLeft)} 天`, tone: 'is-past' };
  if (daysLeft === 0) return { text: '今天', tone: 'is-today' };
  if (daysLeft === 1) return { text: '明天', tone: 'is-soon' };
  if (daysLeft <= 3) return { text: `${daysLeft} 天后`, tone: 'is-soon' };
  return { text: `${daysLeft} 天后`, tone: '' };
}

function renderSummary() {
  const deadlines = events.filter((event) => event.deadline).length;
  const soon = events.filter((event) => {
    const days = Keli.diffDays(Keli.parseDateInput(event.date) || new Date(), Keli.startOfDay(new Date()));
    return days >= 0 && days <= 3;
  }).length;
  const past = events.filter((event) => event.past).length;
  summaryRow.hidden = events.length === 0;
  summaryRow.replaceChildren();
  if (!events.length) return;

  const chips = [
    { label: '共', value: `${events.length} 项`, tone: '' },
    { label: '截止', value: `${deadlines} 项`, tone: deadlines ? 'is-deadline' : '' },
    { label: '3 天内', value: `${soon} 项`, tone: soon ? 'is-soon' : '' }
  ];
  if (past) chips.push({ label: '已过期', value: `${past} 项`, tone: 'is-past' });
  chips.forEach((chip) => {
    const element = document.createElement('span');
    element.className = `chip ${chip.tone}`;
    element.textContent = `${chip.label} ${chip.value}`;
    summaryRow.append(element);
  });
}

function renderEvents() {
  eventsContainer.replaceChildren();
  events.forEach((event, index) => {
    const row = document.createElement('div');
    row.className = 'event-row';
    if (event.past) row.classList.add('is-past');
    if (event.deadline) row.classList.add('is-deadline');

    const title = makeField('text', event.title, '事项名称');
    title.maxLength = 120;
    title.placeholder = '事项名称';
    const date = makeField('date', event.date, '事项日期');
    const startTime = makeField('time', event.startTime, '开始时间（留空为全天）');
    const endTime = makeField('time', event.endTime, '结束时间（可选）');
    const type = makeSelect(TYPE_OPTIONS, event.type || '其他', '事项类型');
    const location = makeField('text', event.location, '地点或平台（可选）');
    location.maxLength = 60;
    location.placeholder = '地点 / 平台';

    const deadlineLabel = document.createElement('label');
    deadlineLabel.className = 'inline-check';
    const deadlineBox = document.createElement('input');
    deadlineBox.type = 'checkbox';
    deadlineBox.checked = Boolean(event.deadline);
    deadlineBox.setAttribute('aria-label', '这是截止时间');
    const deadlineText = document.createElement('span');
    deadlineText.textContent = '截止';
    deadlineLabel.append(deadlineBox, deadlineText);

    const meta = document.createElement('div');
    meta.className = 'event-meta';
    const badge = document.createElement('span');
    const relative = relativeLabel(event.daysLeft ?? 0);
    badge.className = `badge ${relative.tone}`;
    badge.textContent = relative.text;
    meta.append(badge);
    if (event.source && event.source !== event.title) {
      const source = document.createElement('span');
      source.className = 'event-source';
      source.textContent = event.source;
      source.title = event.source;
      meta.append(source);
    }

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove-button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `删除${event.title || '事项'}`);

    const sync = () => {
      event.title = title.value;
      event.date = date.value;
      event.startTime = startTime.value;
      event.endTime = endTime.value;
      event.type = type.value;
      event.location = location.value;
      event.deadline = deadlineBox.checked;
      event.allDay = !startTime.value;
      const parsed = Keli.parseDateInput(event.date);
      event.past = parsed ? Keli.diffDays(parsed, Keli.startOfDay(new Date())) < 0 : false;
      event.daysLeft = parsed ? Keli.diffDays(parsed, Keli.startOfDay(new Date())) : 0;
      row.classList.toggle('is-past', event.past);
      row.classList.toggle('is-deadline', event.deadline);
      const next = relativeLabel(event.daysLeft);
      badge.className = `badge ${next.tone}`;
      badge.textContent = next.text;
      renderSummary();
      updateExportState();
    };

    [title, date, startTime, endTime, location].forEach((field) => field.addEventListener('input', sync));
    type.addEventListener('change', sync);
    deadlineBox.addEventListener('change', sync);
    remove.addEventListener('click', () => {
      events.splice(index, 1);
      renderEvents();
    });

    const grid = document.createElement('div');
    grid.className = 'event-grid';
    grid.append(
      makeLabeled('事项', title),
      makeLabeled('日期', date),
      makeLabeled('开始', startTime),
      makeLabeled('结束', endTime),
      makeLabeled('类型', type),
      makeLabeled('地点', location)
    );

    const foot = document.createElement('div');
    foot.className = 'event-foot';
    foot.append(meta, deadlineLabel, remove);

    row.append(grid, foot);
    eventsContainer.append(row);
  });

  eventCount.textContent = `${events.length} 项`;
  renderSummary();
  updateExportState();
}

function showUnmatched(lines) {
  unmatchedList.replaceChildren();
  lines.forEach((line) => {
    const item = document.createElement('li');
    item.textContent = line;
    unmatchedList.append(item);
  });
  unmatchedPanel.hidden = lines.length === 0;
}

function updateExportState() {
  const valid = events.filter((event) => event.title.trim() && Keli.parseDateInput(event.date));
  downloadButton.disabled = valid.length === 0;
  if (!events.length) {
    exportSummary.textContent = '';
    return;
  }
  const skipped = events.length - valid.length;
  const preset = reminderSelect.value;
  const reminderText = preset === 'none' ? '不带提醒'
    : `提前 ${REMINDER_PRESETS[preset].map((m) => (m >= 1440 ? `${m / 1440} 天` : m >= 60 ? `${m / 60} 小时` : `${m} 分钟`)).join('、')} 提醒`;
  exportSummary.textContent = skipped
    ? `将导出 ${valid.length} 项（${skipped} 项缺少标题或日期被跳过），${reminderText}。`
    : `将导出 ${valid.length} 项，${reminderText}。`;
}

function runParse() {
  if (!input.value.trim()) { input.focus(); return; }
  const termStart = Keli.parseDateInput(termStartInput.value);
  const result = Keli.parseNotice(input.value, { termStart });
  events = result.events.map((event) => ({ ...event, id: createId() }));
  lastUnmatched = result.unmatched;
  renderEvents();
  showUnmatched(result.unmatched);
  resultPanel.hidden = false;
  resultPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

sampleButton.addEventListener('click', () => {
  input.value = sampleNotice;
  termStartInput.value = Keli.toDateInput(Keli.addDays(Keli.startOfDay(new Date()), -((new Date().getDay() + 6) % 7)));
  input.focus();
});

clearButton.addEventListener('click', () => {
  input.value = '';
  events = [];
  lastUnmatched = [];
  renderEvents();
  showUnmatched([]);
  resultPanel.hidden = true;
  input.focus();
});

parseButton.addEventListener('click', runParse);

addButton.addEventListener('click', () => {
  const today = Keli.startOfDay(new Date());
  events.push({
    id: createId(), title: '', date: Keli.toDateInput(today), startTime: '', endTime: '',
    allDay: true, deadline: false, type: '其他', location: '', course: '', source: '',
    past: false, daysLeft: 0
  });
  renderEvents();
  eventsContainer.lastElementChild?.querySelector('input')?.focus();
});

reminderSelect.addEventListener('change', updateExportState);
calendarNameInput.addEventListener('input', updateExportState);

downloadButton.addEventListener('click', () => {
  const valid = events.filter((event) => event.title.trim() && Keli.parseDateInput(event.date));
  if (!valid.length) return;
  const reminders = REMINDER_PRESETS[reminderSelect.value] ?? REMINDER_PRESETS.day2h;
  const ics = Keli.buildEventCalendar(valid, {
    calendarName: calendarNameInput.value.trim() || '课历 · 课程事项',
    reminderMinutes: reminders
  });
  Keli.downloadIcs(ics, 'course-events.ics');
  exportSummary.textContent = `已下载 ${Keli.countEvents(ics)} 个事项。打开文件即可导入日历；重复导入不会产生重复日程。`;
});

input.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') runParse();
});

// 粘贴后自动解析，省一次点击
input.addEventListener('paste', () => {
  setTimeout(() => { if (input.value.trim().length > 12) runParse(); }, 50);
});
