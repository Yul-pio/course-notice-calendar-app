const input = document.querySelector('#notice-input');
const parseButton = document.querySelector('#parse-button');
const sampleButton = document.querySelector('#sample-button');
const resultPanel = document.querySelector('#result-panel');
const eventsContainer = document.querySelector('#events');
const eventCount = document.querySelector('#event-count');
const unmatchedPanel = document.querySelector('#unmatched');
const unmatchedList = document.querySelector('#unmatched-list');
const downloadButton = document.querySelector('#download-button');

const sampleNotice = `6月12日 23:59 前提交实验报告\n下周五下午2点：英语口语测验\n明天 9:00 交小组作业\n周一前完成第三章阅读`;
const weekdays = { '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 };
let events = [];

function pad(value) { return String(value).padStart(2, '0'); }
function toDateInput(date) { return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; }
function validDate(year, month, day) {
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

function parseDate(text, now = new Date()) {
  let match;
  if ((match = text.match(/(20\d{2})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})\s*日?/))) {
    const date = validDate(Number(match[1]), Number(match[2]), Number(match[3]));
    return date ? { date, token: match[0] } : null;
  }
  if ((match = text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日?/)) || (match = text.match(/(?:^|\s)(\d{1,2})\s*\/\s*(\d{1,2})(?=\s|$|[，,:：])/))) {
    const month = Number(match[1]);
    const day = Number(match[2]);
    let year = now.getFullYear();
    let date = validDate(year, month, day);
    if (!date) return null;
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const daysFromToday = Math.round((date - today) / 86400000);
    if (daysFromToday < -90) date = validDate(++year, month, day);
    return date ? { date, token: match[0] } : null;
  }
  if ((match = text.match(/(今天|今日|明天|明日|后天)/))) {
    const offset = /后天/.test(match[0]) ? 2 : /明/.test(match[0]) ? 1 : 0;
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return { date, token: match[0] };
  }
  if ((match = text.match(/(下周|本周|这周|周|星期)([一二三四五六日天])/))) {
    const target = weekdays[match[2]];
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const mondayOffset = (today.getDay() + 6) % 7;
    let offset = target - today.getDay();
    if (match[1] === '下周') offset += 7 - mondayOffset;
    else if (offset <= 0) offset += 7;
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    return { date, token: match[0] };
  }
  return null;
}

function parseTime(text) {
  const match = text.match(/(上午|下午|晚上|中午)?\s*(\d{1,2})(?::([0-5]\d)|点(?:半|(\d{1,2})分?)?)/);
  if (!match) return null;
  let hour = Number(match[2]);
  const minute = match[3] ? Number(match[3]) : match[0].includes('半') ? 30 : match[4] ? Number(match[4]) : 0;
  const period = match[1];
  if ((period === '下午' || period === '晚上') && hour < 12) hour += 12;
  if (period === '中午' && hour < 11) hour += 12;
  if (period === '上午' && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return null;
  return { time: `${pad(hour)}:${pad(minute)}`, token: match[0] };
}

function cleanTitle(line, dateToken, timeToken) {
  let title = line;
  if (dateToken) title = title.replace(dateToken, ' ');
  if (timeToken) title = title.replace(timeToken, ' ');
  title = title.replace(/(?:截止时间?|截至|最晚|请于|于|前完成|前提交|截止于)/g, ' ')
    .replace(/^[\s\-—–•·*#：:，,。.!！?？]+|[\s\-—–•·*#：:，,。.!！?？]+$/g, '')
    .replace(/[\s\-—–•·*#：:，,。.!！?？]{2,}/g, ' ')
    .trim();
  return title || '课程安排';
}

function parseNotice(text) {
  const parsed = [];
  const unmatched = [];
  for (const rawLine of text.split(/\n+/)) {
    const line = rawLine.replace(/^\s*(?:[-*•·]|\d+[.)、])\s*/, '').trim();
    if (!line) continue;
    const dateMatch = parseDate(line);
    if (!dateMatch) { unmatched.push(line); continue; }
    const timeMatch = parseTime(line);
    parsed.push({
      title: cleanTitle(line, dateMatch.token, timeMatch?.token),
      date: toDateInput(dateMatch.date),
      time: timeMatch?.time ?? ''
    });
  }
  return { parsed, unmatched };
}

function makeField(type, value, label) {
  const field = document.createElement('input');
  field.type = type;
  field.value = value;
  field.setAttribute('aria-label', label);
  return field;
}

function renderEvents() {
  eventsContainer.replaceChildren();
  events.forEach((event, index) => {
    const row = document.createElement('div');
    row.className = 'event-row';
    const title = makeField('text', event.title, '事项名称');
    title.maxLength = 120;
    title.placeholder = '事项名称';
    const date = makeField('date', event.date, '事项日期');
    const time = makeField('time', event.time, '事项时间（可选）');
    title.addEventListener('input', () => { events[index].title = title.value; });
    date.addEventListener('input', () => { events[index].date = date.value; });
    time.addEventListener('input', () => { events[index].time = time.value; });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove-button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `删除${event.title || '事项'}`);
    remove.addEventListener('click', () => { events.splice(index, 1); renderEvents(); });
    row.append(title, date, time, remove);
    eventsContainer.append(row);
  });
  eventCount.textContent = `${events.length} 项`;
  downloadButton.disabled = events.length === 0;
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

sampleButton.addEventListener('click', () => { input.value = sampleNotice; input.focus(); });
parseButton.addEventListener('click', () => {
  if (!input.value.trim()) { input.focus(); return; }
  const result = parseNotice(input.value);
  events = result.parsed;
  renderEvents();
  showUnmatched(result.unmatched);
  resultPanel.hidden = false;
  resultPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

document.querySelector('#add-button').addEventListener('click', () => {
  events.push({ title: '', date: toDateInput(new Date()), time: '' });
  renderEvents();
  const titleField = eventsContainer.lastElementChild?.querySelector('input');
  titleField?.focus();
});

function escapeIcs(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}
function compactDate(date) { return date.replaceAll('-', ''); }
function compactDateTime(date, time) { return `${compactDate(date)}T${time.replace(':', '')}00`; }

function makeCalendar() {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Keli//Course Notice Calendar//ZH-CN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  events.forEach((event, index) => {
    if (!event.title.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(event.date)) return;
    const uid = `${Date.now()}-${index}-${Math.random().toString(36).slice(2)}@keli.local`;
    lines.push('BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${stamp}`, `SUMMARY:${escapeIcs(event.title.trim())}`);
    if (event.time) {
      const start = new Date(`${event.date}T${event.time}:00`);
      if (Number.isNaN(start.getTime())) return;
      const end = new Date(start.getTime() + 60 * 60 * 1000);
      const endDate = `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`;
      const endTime = `${pad(end.getHours())}:${pad(end.getMinutes())}`;
      lines.push(`DTSTART:${compactDateTime(event.date, event.time)}`, `DTEND:${compactDateTime(endDate, endTime)}`);
    } else {
      const next = new Date(`${event.date}T00:00:00`);
      next.setDate(next.getDate() + 1);
      lines.push(`DTSTART;VALUE=DATE:${compactDate(event.date)}`, `DTEND;VALUE=DATE:${compactDate(toDateInput(next))}`);
    }
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

downloadButton.addEventListener('click', () => {
  if (events.length === 0) return;
  const calendar = makeCalendar();
  const blob = new Blob([calendar], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'course-events.ics';
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
});
