(() => {
  'use strict';

  const parserApi = globalThis.KeliNoticeParser;
  if (!parserApi) {
    console.error('Notice parser failed to load.');
    return;
  }

  const { parseNotice, generateCalendar, isPastEvent } = parserApi;
  const input = document.querySelector('#notice-input');
  const parseButton = document.querySelector('#parse-button');
  const sampleButton = document.querySelector('#sample-button');
  const heroDemoButton = document.querySelector('#hero-demo-button');
  const resultPanel = document.querySelector('#result-panel');
  const eventsContainer = document.querySelector('#events');
  const eventCount = document.querySelector('#event-count');
  const resultStatus = document.querySelector('#result-status');
  const unmatchedPanel = document.querySelector('#unmatched');
  const unmatchedList = document.querySelector('#unmatched-list');
  const downloadButton = document.querySelector('#download-button');
  const reminderSelect = document.querySelector('#reminder-select');
  const noticeDateInput = document.querySelector('#notice-date');
  const semesterStartInput = document.querySelector('#semester-start');
  const downloadSuccess = document.querySelector('#download-success');
  const downloadDetail = document.querySelector('#download-detail');
  const importGuide = document.querySelector('#import-guide');
  const statOverdue = document.querySelector('#stat-overdue');
  const statWeek = document.querySelector('#stat-week');
  const statNext = document.querySelector('#stat-next');
  const statLater = document.querySelector('#stat-later');
  const announcementScope = document.querySelector('#announcement-scope');
  const announcementOutput = document.querySelector('#announcement-output');
  const copyAnnouncementButton = document.querySelector('#copy-announcement');
  const copyAnnouncementStatus = document.querySelector('#copy-announcement-status');

  function pad(value) { return String(value).padStart(2, '0'); }
  function toDateInput(date) { return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; }

  function buildSampleNotice(now = new Date()) {
    const upcoming = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3);
    return [
      `${upcoming.getMonth() + 1}月${upcoming.getDate()}日 23:59 前提交实验报告`,
      '下周五下午2点：英语口语测验',
      '明天 9:00 交小组作业',
      '周一前完成第三章阅读'
    ].join('\n');
  }

  const sampleNotice = buildSampleNotice();
  let events = [];
  let ignoredDates = [];

  function hideDownloadFeedback() {
    if (downloadSuccess) downloadSuccess.hidden = true;
    if (copyAnnouncementStatus) copyAnnouncementStatus.textContent = '';
  }

  function makeField(type, value, label, className = '') {
    const field = document.createElement('input');
    field.type = type;
    field.value = value || '';
    field.setAttribute('aria-label', label);
    field.className = className;
    return field;
  }

  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  function addDays(date, days) {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
  }

  function currentWeekBounds(now = new Date()) {
    const today = startOfDay(now);
    const monday = addDays(today, -((today.getDay() + 6) % 7));
    return { monday, nextMonday: addDays(monday, 7), nextNextMonday: addDays(monday, 14) };
  }

  function eventBucket(event, now = new Date()) {
    if (!eventIsValid(event)) return 'later';
    if (isPastEvent(event, now)) return 'overdue';
    const date = startOfDay(new Date(`${event.date}T00:00:00`));
    const { monday, nextMonday, nextNextMonday } = currentWeekBounds(now);
    if (date >= monday && date < nextMonday) return 'week';
    if (date >= nextMonday && date < nextNextMonday) return 'next';
    return 'later';
  }

  function formatMonthDay(date) {
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }

  function weekdayLabel(date) {
    return `周${['日', '一', '二', '三', '四', '五', '六'][date.getDay()]}`;
  }

  function updateDeadlineOverview() {
    if (!statOverdue || !statWeek || !statNext || !statLater) return;
    const counts = { overdue: 0, week: 0, next: 0, later: 0 };
    events.forEach((event) => { counts[eventBucket(event, new Date())] += 1; });
    statOverdue.textContent = counts.overdue;
    statWeek.textContent = counts.week;
    statNext.textContent = counts.next;
    statLater.textContent = counts.later;
  }

  function buildAnnouncement(scope = 'unfinished', now = new Date()) {
    const validEvents = events.filter(eventIsValid).sort((a, b) => `${a.date}T${a.time || '23:59'}`.localeCompare(`${b.date}T${b.time || '23:59'}`));
    const todayText = toDateInput(startOfDay(now));
    const filtered = validEvents.filter((event) => {
      const bucket = eventBucket(event, now);
      if (scope === 'week') return bucket === 'week';
      if (scope === 'next') return bucket === 'next';
      if (scope === 'today') return event.date === todayText && !isPastEvent(event, now);
      return !isPastEvent(event, now);
    });
    const titles = {
      unfinished: '近期截止提醒',
      week: '本周截止提醒',
      next: '下周截止提醒',
      today: '今日截止提醒'
    };
    const lines = [`【课历 · ${titles[scope] || titles.unfinished}】`];
    if (scope === 'week' || scope === 'next') {
      const { monday, nextMonday, nextNextMonday } = currentWeekBounds(now);
      const start = scope === 'week' ? monday : nextMonday;
      const end = scope === 'week' ? nextMonday : nextNextMonday;
      lines.push(`${formatMonthDay(start)}—${formatMonthDay(addDays(end, -1))}`);
    }
    lines.push('');
    if (!filtered.length) {
      lines.push('当前范围没有需要提醒的截止事项。');
    } else {
      lines.push('请同学们对照以下事项，按时提交：', '');
      filtered.forEach((event, index) => {
        const date = new Date(`${event.date}T00:00:00`);
        const timeText = event.time ? ` ${event.time}` : ' 全天';
        lines.push(`${index + 1}. ${formatMonthDay(date)}（${weekdayLabel(date)}）${timeText}｜${event.title.trim() || '未命名事项'}`);
      });
      lines.push('', '请提前安排，最终以老师通知为准。');
    }
    return lines.join('\n');
  }

  function renderAnnouncement() {
    if (!announcementOutput) return;
    announcementOutput.value = buildAnnouncement(announcementScope?.value || 'unfinished', new Date());
  }

  async function copyTextFromElement(text, element) {
    if (!text) return false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {}
    try {
      element.focus();
      element.select();
      return document.execCommand('copy');
    } catch {
      return false;
    }
  }
  function eventIsValid(event) {
    return Boolean(event.title.trim()) && /^\d{4}-\d{2}-\d{2}$/.test(event.date) && !Number.isNaN(new Date(`${event.date}T00:00:00`).getTime());
  }

  function updateRowState(row, event) {
    const past = isPastEvent(event, new Date());
    const needsReview = Boolean(event.needsReview) || !eventIsValid(event);
    const state = row.querySelector('.event-state');
    row.classList.toggle('is-edited', Boolean(event.edited) && !past);
    row.classList.toggle('is-past', past);
    row.classList.toggle('needs-review', needsReview && !event.edited && !past);
    row.classList.toggle('is-confident', !needsReview && !event.edited && !past);
    if (state) {
      state.textContent = past ? '日期已过，请核对' : event.edited ? '已手动校正' : needsReview ? '请核对' : '已识别';
    }
  }

  function updateResultStatus() {
    const valid = events.filter(eventIsValid).length;
    const edited = events.filter((event) => event.edited).length;
    const parts = [`${events.length} 个事项`];
    if (edited) parts.push(`${edited} 项已手动校正`);
    if (valid !== events.length) parts.push(`${events.length - valid} 项还需补全`);
    if (!edited && valid === events.length) parts.push('每个字段都可以直接修改');
    if (ignoredDates.length) parts.push('已自动排除 ' + ignoredDates.length + ' 个发布日');
    if (resultStatus) resultStatus.textContent = parts.join(' · ');
    eventCount.textContent = `${events.length} 项`;
    downloadButton.disabled = valid === 0;
    updateDeadlineOverview();
    renderAnnouncement();
  }

  function createEventField(labelText, inputElement, extraClass = '') {
    const label = document.createElement('label');
    label.className = `event-field ${extraClass}`.trim();
    const caption = document.createElement('span');
    caption.textContent = labelText;
    label.append(caption, inputElement);
    return label;
  }

  function renderEvents() {
    eventsContainer.replaceChildren();
    events.forEach((event, index) => {
      const row = document.createElement('article');
      row.className = 'event-row';

      const top = document.createElement('div');
      top.className = 'event-row-top';
      const number = document.createElement('span');
      number.className = 'event-index';
      number.textContent = `事项 ${index + 1}`;
      const state = document.createElement('span');
      state.className = 'event-state';
      state.textContent = '请核对';
      top.append(number, state);

      const fields = document.createElement('div');
      fields.className = 'event-fields';
      const title = makeField('text', event.title, '事项名称');
      title.maxLength = 120;
      title.placeholder = '例如：提交实验报告';
      const date = makeField('date', event.date, '事项日期');
      const time = makeField('time', event.time, '事项时间（可选）');
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'remove-button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `删除${event.title || '事项'}`);

      const markEdited = (field) => {
        event[field] = field === 'title' ? title.value : field === 'date' ? date.value : time.value;
        event.edited = true;
        updateRowState(row, event);
        updateResultStatus();
        hideDownloadFeedback();
      };
      title.addEventListener('input', () => markEdited('title'));
      date.addEventListener('input', () => markEdited('date'));
      time.addEventListener('input', () => markEdited('time'));
      remove.addEventListener('click', () => {
        events.splice(index, 1);
        renderEvents();
        hideDownloadFeedback();
      });

      fields.append(
        createEventField('事项名称', title, 'event-field-title'),
        createEventField('日期', date, 'event-field-date'),
        createEventField('时间（可空）', time, 'event-field-time'),
        remove
      );

      const source = document.createElement('p');
      source.className = 'event-source';
      if (event.source) {
        const original = document.createElement('span');
        original.textContent = `原文：${event.source}`;
        source.append(original);
        if (event.dateLabel) {
          const note = document.createElement('span');
          note.className = 'event-date-note';
          note.textContent = ` · ${event.dateLabel}`;
          source.append(note);
        }
      } else {
        source.textContent = '手动添加的事项，请补全名称和日期。';
      }

      row.append(top, fields, source);
      updateRowState(row, event);
      eventsContainer.append(row);
    });
    updateResultStatus();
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

  function parseCurrentNotice({ scroll = true } = {}) {
    if (!input.value.trim()) {
      input.focus();
      input.setAttribute('aria-invalid', 'true');
      return;
    }
    input.removeAttribute('aria-invalid');
    const noticeDate = noticeDateInput?.value || toDateInput(new Date());
    const semesterStart = semesterStartInput?.value || null;
    const result = parseNotice(input.value, new Date(), { noticeDate, semesterStart });
    events = result.parsed.map((event) => ({ ...event, edited: false }));
    ignoredDates = result.ignored || [];
    renderEvents();
    showUnmatched(result.unmatched);
    resultPanel.hidden = false;
    hideDownloadFeedback();
    if (scroll) resultPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function runDemo() {
    input.value = sampleNotice;
    input.removeAttribute('aria-invalid');
    parseCurrentNotice();
  }

  sampleButton.addEventListener('click', runDemo);
  if (heroDemoButton) heroDemoButton.addEventListener('click', runDemo);
  parseButton.addEventListener('click', () => parseCurrentNotice());
  input.addEventListener('input', () => {
    input.removeAttribute('aria-invalid');
  });
  if (noticeDateInput) {
    noticeDateInput.value = toDateInput(new Date());
    noticeDateInput.addEventListener('change', hideDownloadFeedback);
  }
  if (semesterStartInput) semesterStartInput.addEventListener('change', hideDownloadFeedback);

  document.querySelector('#add-button').addEventListener('click', () => {
    events.push({
      title: '',
      date: toDateInput(new Date()),
      time: '',
      source: '',
      dateLabel: '',
      relativeDate: false,
      edited: true
    });
    renderEvents();
    hideDownloadFeedback();
    const titleField = eventsContainer.lastElementChild?.querySelector('input');
    titleField?.focus();
  });

  if (reminderSelect) {
    reminderSelect.addEventListener('change', hideDownloadFeedback);
  }
  if (announcementScope) {
    announcementScope.addEventListener('change', () => {
      renderAnnouncement();
      if (copyAnnouncementStatus) copyAnnouncementStatus.textContent = '';
    });
  }
  if (copyAnnouncementButton) {
    copyAnnouncementButton.addEventListener('click', async () => {
      const copied = await copyTextFromElement(announcementOutput?.value.trim() || '', announcementOutput);
      if (copyAnnouncementStatus) {
        copyAnnouncementStatus.textContent = copied
          ? '已复制，可直接粘贴到班级群、学习小组或备忘录。'
          : '复制失败，请手动长按文本框复制。';
      }
    });
  }

  downloadButton.addEventListener('click', () => {
    const validEvents = events.filter(eventIsValid);
    if (validEvents.length === 0) return;
    const reminders = reminderSelect ? reminderSelect.value : '1d,1h';
    const calendar = generateCalendar(validEvents, { reminders, now: new Date() });
    const blob = new Blob([calendar], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'keli-reminders.ics';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);

    const reminderLabel = reminderSelect ? reminderSelect.options[reminderSelect.selectedIndex].textContent : '提前 1 天 + 1 小时';
    if (downloadDetail) {
      downloadDetail.textContent = reminders === 'none'
        ? `${validEvents.length} 个事项已写入日历文件，本次未设置提醒。`
        : `${validEvents.length} 个事项已写入日历文件，提醒：${reminderLabel}。`;
    }
    if (downloadSuccess) {
      downloadSuccess.hidden = false;
      if (importGuide) importGuide.open = true;
      downloadSuccess.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });

  if (new URLSearchParams(window.location.search).get('demo') === '1') {
    runDemo();
  }
})();