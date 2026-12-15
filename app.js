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
  const downloadSuccess = document.querySelector('#download-success');
  const downloadDetail = document.querySelector('#download-detail');
  const importGuide = document.querySelector('#import-guide');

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

  function hideDownloadFeedback() {
    if (downloadSuccess) downloadSuccess.hidden = true;
  }

  function makeField(type, value, label, className = '') {
    const field = document.createElement('input');
    field.type = type;
    field.value = value || '';
    field.setAttribute('aria-label', label);
    field.className = className;
    return field;
  }

  function eventIsValid(event) {
    return Boolean(event.title.trim()) && /^\d{4}-\d{2}-\d{2}$/.test(event.date) && !Number.isNaN(new Date(`${event.date}T00:00:00`).getTime());
  }

  function updateRowState(row, event) {
    const past = isPastEvent(event, new Date());
    const state = row.querySelector('.event-state');
    row.classList.toggle('is-edited', Boolean(event.edited) && !past);
    row.classList.toggle('is-past', past);
    if (state) {
      state.textContent = past ? '日期已过，请核对' : event.edited ? '已手动校正' : '请核对';
    }
  }

  function updateResultStatus() {
    const valid = events.filter(eventIsValid).length;
    const edited = events.filter((event) => event.edited).length;
    const parts = [`${events.length} 个事项`];
    if (edited) parts.push(`${edited} 项已手动校正`);
    if (valid !== events.length) parts.push(`${events.length - valid} 项还需补全`);
    if (!edited && valid === events.length) parts.push('每个字段都可以直接修改');
    if (resultStatus) resultStatus.textContent = parts.join(' · ');
    eventCount.textContent = `${events.length} 项`;
    downloadButton.disabled = valid === 0;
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
    const result = parseNotice(input.value, new Date());
    events = result.parsed.map((event) => ({ ...event, edited: false }));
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