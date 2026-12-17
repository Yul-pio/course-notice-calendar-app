(function initNoticeParser(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KeliNoticeParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createNoticeParser() {
  'use strict';

  const WEEKDAY_INDEX = { '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 };
  const DAY_MS = 24 * 60 * 60 * 1000;
  const ROLE_LABELS = { deadline: '截止时间', publish: '发布日', start: '开始时间', exam: '考试/测验', defense: '答辩/展示', event: '事项日期', range: '连续日期' };

  function normalizeText(value) {
    return String(value)
      .replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 65248))
      .replace(/[：]/g, ':')
      .replace(/[／]/g, '/')
      .replace(/\u00a0/g, ' ');
  }

  function pad(value) { return String(value).padStart(2, '0'); }
  function startOfDay(date) { return new Date(date.getFullYear(), date.getMonth(), date.getDate()); }
  function addDays(date, days) { const result = startOfDay(date); result.setDate(result.getDate() + days); return result; }
  function toDateInput(date) { return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; }
  function validDate(year, month, day) {
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
  }
  function asDate(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return startOfDay(value);
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [year, month, day] = value.split('-').map(Number);
      return validDate(year, month, day);
    }
    return null;
  }

  function resolveAcademicWeek(week, weekday, semesterStart, token) {
    const start = asDate(semesterStart);
    if (!start) {
      return {
        date: null,
        token,
        dateLabel: `需先填写“第 1 周周一日期”，才能换算“${token}”`,
        needsReview: true,
        relativeDate: true,
        kind: 'academic-week'
      };
    }
    const weekdayOffset = weekday ? (WEEKDAY_INDEX[weekday] + 6) % 7 : 0;
    const date = addDays(start, (week - 1) * 7 + weekdayOffset);
    return {
      date,
      token,
      dateLabel: `按第 1 周周一 ${toDateInput(start)} 换算${weekday ? '' : '（未写星期，暂按周一）'}`,
      needsReview: !weekday,
      relativeDate: true,
      kind: 'academic-week'
    };
  }

  function collectDateCandidates(text, referenceDate, semesterStart) {
    const source = normalizeText(text);
    const matches = [];
    const push = (index, raw, length, resolved) => {
      if (!resolved) return;
      const leading = raw.search(/\d|今天|今日|明天|明日|后天|大后天|第/);
      const offset = leading > 0 ? leading : 0;
      matches.push({ ...resolved, index: index + offset, end: index + length, raw });
    };

    let match;
    const fullRe = /(20\d{2})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})\s*[日号]?/g;
    while ((match = fullRe.exec(source))) {
      const date = validDate(Number(match[1]), Number(match[2]), Number(match[3]));
      if (date) push(match.index, match[0], match[0].length, { date, token: match[0].trim(), dateLabel: '已识别完整日期', needsReview: false, relativeDate: false, kind: 'absolute' });
    }

    const monthDayRe = /(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/g;
    while ((match = monthDayRe.exec(source))) {
      if (matches.some((item) => match.index >= item.index && match.index < item.end)) continue;
      const month = Number(match[1]); const day = Number(match[2]);
      let year = referenceDate.getFullYear();
      let date = validDate(year, month, day);
      if (!date) date = validDate(year + 1, month, day);
      let rolled = false;
      if (date && Math.round((date - referenceDate) / DAY_MS) < -90) { date = validDate(year + 1, month, day); rolled = true; }
      if (!date) continue;
      push(match.index, match[0], match[0].length, {
        date,
        token: match[0].trim(),
        dateLabel: rolled ? `未写年份，按通知日期 ${toDateInput(referenceDate)} 推算为 ${toDateInput(date)}` : '未写年份，按通知日期推算',
        needsReview: rolled,
        relativeDate: rolled,
        kind: 'month-day'
      });
    }

    const slashRe = /(?:^|[^\d])(\d{1,2})\s*[\/.]\s*(\d{1,2})(?=\s|$|[，,:。；;前截交提考上完（(至到—–~\-])/g;
    while ((match = slashRe.exec(source))) {
      const raw = match[0];
      const digitPos = raw.search(/\d/);
      const start = match.index + digitPos;
      if (matches.some((item) => start >= item.index && start < item.end)) continue;
      const month = Number(match[1]); const day = Number(match[2]);
      let year = referenceDate.getFullYear();
      let date = validDate(year, month, day);
      if (!date) date = validDate(year + 1, month, day);
      let rolled = false;
      if (date && Math.round((date - referenceDate) / DAY_MS) < -90) { date = validDate(year + 1, month, day); rolled = true; }
      if (!date) continue;
      const token = source.slice(start, start + match[0].length - digitPos);
      push(start, token, token.length, {
        date,
        token,
        dateLabel: rolled ? `未写年份，按通知日期 ${toDateInput(referenceDate)} 推算为 ${toDateInput(date)}` : '未写年份，按通知日期推算',
        needsReview: rolled,
        relativeDate: rolled,
        kind: 'month-day'
      });
    }

    const relativeRe = /(大后天|后天|明天|明日|今天|今日)/g;
    while ((match = relativeRe.exec(source))) {
      const offset = { '今天': 0, '今日': 0, '明天': 1, '明日': 1, '后天': 2, '大后天': 3 }[match[1]];
      const date = addDays(referenceDate, offset);
      push(match.index, match[0], match[0].length, {
        date,
        token: match[0],
        dateLabel: `按通知日期 ${toDateInput(referenceDate)} 和“${match[0]}”换算`,
        needsReview: false,
        relativeDate: true,
        kind: 'relative'
      });
    }

    const academicRe = /第\s*(\d{1,2})\s*周\s*(?:周|星期|礼拜)?\s*([一二三四五六日天])?/g;
    while ((match = academicRe.exec(source))) {
      const resolved = resolveAcademicWeek(Number(match[1]), match[2] || '', semesterStart, match[0].trim());
      push(match.index, match[0], match[0].length, resolved);
    }

    const weekRe = /(下下周|下周|本周|这周|下星期|本星期|这星期|下礼拜|本礼拜|这礼拜|周|星期|礼拜)([一二三四五六日天])/g;
    while ((match = weekRe.exec(source))) {
      const start = match.index;
      if (matches.some((item) => start >= item.index && start < item.end)) continue;
      const prefix = match[1];
      const target = (WEEKDAY_INDEX[match[2]] + 6) % 7;
      const mondayOffset = (referenceDate.getDay() + 6) % 7;
      let offset;
      if (/^下/.test(prefix) && prefix !== '下周') offset = (prefix.includes('下下周') ? 14 - mondayOffset : 7 - mondayOffset) + target;
      else if (/^(本周|这周|本星期|这星期|本礼拜|这礼拜)$/.test(prefix)) offset = target - mondayOffset;
      else if (prefix === '下下周') offset = 14 - mondayOffset + target;
      else if (prefix === '下周') offset = 7 - mondayOffset + target;
      else { offset = target - mondayOffset; if (offset < 0) offset += 7; }
      const date = addDays(referenceDate, offset);
      push(match.index, match[0], match[0].length, {
        date,
        token: match[0],
        dateLabel: `按通知日期 ${toDateInput(referenceDate)} 和“${match[0]}”换算`,
        needsReview: prefix === '下下周' && !match[0].startsWith('下下周') && match[0].length > 2 ? true : false,
        relativeDate: true,
        kind: 'week'
      });
    }

    matches.sort((a, b) => a.index - b.index || (b.end - b.index) - (a.end - a.index));
    const deduped = [];
    for (const item of matches) {
      const overlap = deduped.find((prev) => item.index < prev.end && item.end > prev.index);
      if (overlap) continue;
      const unresolvedFirst = deduped[deduped.length - 1];
      if (unresolvedFirst && item.date && unresolvedFirst.date && toDateInput(item.date) === toDateInput(unresolvedFirst.date) && item.index - unresolvedFirst.end <= 8) continue;
      deduped.push(item);
    }
    return deduped.sort((a, b) => a.index - b.index);
  }

  function parseDate(text, now = new Date(), options = {}) {
    const referenceDate = asDate(options.noticeDate) || asDate(now) || startOfDay(new Date());
    const semesterStart = options.semesterStart || null;
    const first = collectDateCandidates(text, referenceDate, semesterStart)[0];
    return first || null;
  }

  function parseTime(text) {
    const source = normalizeText(text);
    const fullRe = /(凌晨|上午|下午|晚上|夜里|中午)?\s*(\d{1,2})(?::([0-5]\d)|[点时](?:半|(\d{1,2})分?)?)/g;
    let match = fullRe.exec(source);
    if (!match) return null;
    let hour = Number(match[2]);
    let minute = match[3] ? Number(match[3]) : match[0].includes('半') ? 30 : match[4] ? Number(match[4]) : 0;
    const period = match[1] || '';
    let dayOffset = 0;
    if ((period === '晚上' || period === '夜里') && hour === 12) { hour = 0; dayOffset = 1; }
    else if (period === '晚上' || period === '夜里') { if (hour < 12) hour += 12; }
    else if (period === '下午' && hour < 12) hour += 12;
    else if (period === '中午' && hour < 11) hour += 12;
    else if (period === '上午' && hour === 12) hour = 0;
    else if (period === '凌晨' && hour === 12) hour = 0;
    if (hour === 24) { hour = 0; dayOffset = 1; }
    if (hour > 23 || minute > 59) return null;
    const rest = source.slice(match.index + match[0].length);
    let endTime = '';
    const range = rest.match(/^\s*(?:至|到|-|—|~|～)\s*(凌晨|上午|下午|晚上|夜里|中午)?\s*(\d{1,2})(?::([0-5]\d)|[点时](?:半|(\d{1,2})分?)?)?/);
    if (range) {
      let endHour = Number(range[2]);
      let endMinute = range[3] ? Number(range[3]) : range[0].includes('半') ? 30 : range[4] ? Number(range[4]) : 0;
      const endPeriod = range[1] || period;
      if ((endPeriod === '晚上' || endPeriod === '夜里') && endHour === 12) endHour = 0;
      else if (endPeriod === '晚上' || endPeriod === '夜里' || endPeriod === '下午') { if (endHour < 12) endHour += 12; }
      else if (endPeriod === '中午' && endHour < 11) endHour += 12;
      if (endHour <= 23 && endMinute <= 59) endTime = `${pad(endHour)}:${pad(endMinute)}`;
    }
    return {
      time: `${pad(hour)}:${pad(minute)}`,
      token: match[0],
      endTime,
      dayOffset,
      needsReview: false
    };
  }

  function roleForDate(clause, dateMatch) {
    const before = clause.slice(Math.max(0, dateMatch.index - 12), dateMatch.index);
    const after = clause.slice(dateMatch.end, Math.min(clause.length, dateMatch.end + 18));
    if (/发布|公布|印发|下发/.test(after.slice(0, 10)) || /发布|公布|印发|下发/.test(before)) return 'publish';
    if (/截止|截至|最晚|之前|前提交|前完成|前上传|前交|提交|上传|上交|完成|交作业|deadline/i.test(after) || /截止|截至|最晚/.test(before)) return 'deadline';
    if (/开始|启动|开幕|开班/.test(after.slice(0, 10)) || /开始|启动/.test(before)) return 'start';
    if (/答辩|汇报|展示|路演/.test(clause)) return 'defense';
    if (/考试|测验|测试|面试|笔试|比赛|竞赛/.test(clause)) return 'exam';
    return 'event';
  }

  function cleanTitle(clause, dateTokens, timeToken) {
    let title = String(clause || '');
    for (const token of [...dateTokens].filter(Boolean).sort((a, b) => b.length - a.length)) {
      title = title.split(token).join(' ');
    }
    title = title
      .replace(/(?:下下周|下周|本周|这周|下星期|本星期|这星期|下礼拜|本礼拜|这礼拜|周|星期|礼拜)[一二三四五六日天]/g, ' ')
      .replace(/第\s*\d{1,2}\s*周\s*(?:周|星期|礼拜)?\s*[一二三四五六日天]?/g, ' ')
      .replace(/(?:凌晨|上午|下午|晚上|夜里|中午)?\s*\d{1,2}(?::[0-5]\d|[点时](?:半|\d{1,2}分?)?)(?:\s*(?:至|到|-|—|~|～)\s*(?:凌晨|上午|下午|晚上|夜里|中午)?\s*\d{1,2}(?::[0-5]\d|[点时](?:半|\d{1,2}分?)?)?)?/g, ' ')
      .replace(/(?:截止(?:时间|日期)?|截至|最晚|请于|务必于|之前|前完成|前提交|前上传|前交|发布通知|通知发布|印发|下发|每天|每日)/g, ' ')
      .replace(/[（(]\s*[）)]/g, ' ')
      .replace(/^[\s\-—–•·*#：:，,。.!！?？；;（）()]+|[\s\-—–•·*#：:，,。.!！?？；;（）()]+$/g, ' ')
      .replace(/^[\s\-—–•·*#：:，,。.!！?？；;（）()]{2,}|[\s\-—–•·*#：:，,。.!！?？；;（）()]{2,}$/g, ' ')
      .replace(/[\s\-—–•·*#：:，,。.!！?？；;（）()]{2,}/g, ' ')
      .trim();
    title = title.replace(/^(?:前|请|务必|记得|注意|各位同学|同学们|大家|开始|完成|提交|上传|上交|交|到|至|进行|举行|参加)\s*/, '').trim();
    title = title.replace(/^(?:前|请|开始|完成|提交|上传|上交|交|进行|举行)\s*/, '').trim();
    title = title.replace(/[—–~～至到\-]+$/g, '').trim();
    return title || '课程安排';
  }

  function splitClauses(line) {
    const clauses = [];
    const re = /[^，,。；;！？!?]+/g;
    let match;
    while ((match = re.exec(line))) {
      const text = match[0].trim();
      if (text) clauses.push({ text, start: match.index, end: match.index + match[0].length });
    }
    return clauses;
  }

  function segmentForMatch(clause, matches, index) {
    const current = matches[index];
    if (current.rangeWithNext || (index > 0 && matches[index - 1].rangeWithNext)) return clause;
    if (matches.length === 1) return clause;
    const start = current.index;
    const end = index === matches.length - 1 ? clause.length : matches[index + 1].index;
    const segment = clause.slice(start, end).trim();
    return segment || clause;
  }

  function parseNotice(text, now = new Date(), options = {}) {
    const referenceDate = asDate(options.noticeDate) || asDate(now) || startOfDay(new Date());
    const semesterStart = options.semesterStart || null;
    const parsed = [];
    const unmatched = [];
    const ignored = [];

    for (const rawLine of String(text).split(/\r?\n+/)) {
      const line = rawLine.replace(/^\s*(?:[-*•·]|\d+[.)、](?=\s))\s*/, '').trim();
      if (!line) continue;
      const clauses = splitClauses(line);
      let lineHadDate = false;
      let lineProducedEvent = false;

      for (const clauseInfo of clauses) {
        const clause = normalizeText(clauseInfo.text);
        const dateMatches = collectDateCandidates(clause, referenceDate, semesterStart);
        if (!dateMatches.length) continue;
        lineHadDate = true;
        for (let i = 0; i < dateMatches.length; i += 1) {
          const current = dateMatches[i];
          const next = dateMatches[i + 1];
          if (next) {
            const between = clause.slice(current.end, next.index).trim();
            if (/^[—–\-~～至到]+$/.test(between)) { current.rangeWithNext = true; next.rangeIsEnd = true; }
          }
        }
        const timeMatch = parseTime(clause);
        const dateTokens = dateMatches.map((item) => item.raw);

        for (let i = 0; i < dateMatches.length; i += 1) {
          const current = dateMatches[i];
          const role = current.rangeWithNext || current.rangeIsEnd ? 'range' : roleForDate(clause, current);
          if (role === 'publish') {
            ignored.push({ role, date: current.date ? toDateInput(current.date) : '', token: current.token, source: clause });
            if (current.rangeWithNext) i += 1;
            continue;
          }
          const segment = segmentForMatch(clause, dateMatches, i);
          const title = cleanTitle(segment, dateTokens, timeMatch?.token);
          const baseLabel = `${ROLE_LABELS[role] || '事项日期'}${current.dateLabel ? ' · ' + current.dateLabel : ''}`;
          if (current.rangeWithNext && dateMatches[i + 1]) {
            const endMatch = dateMatches[i + 1];
            const startDate = current.date;
            const endDate = endMatch.date;
            if (startDate && endDate && endDate >= startDate && Math.round((endDate - startDate) / DAY_MS) <= 14) {
              for (let date = new Date(startDate); date <= endDate; date = addDays(date, 1)) {
                const actual = timeMatch?.dayOffset ? addDays(date, timeMatch.dayOffset) : date;
                parsed.push({
                  title,
                  date: toDateInput(actual),
                  time: timeMatch?.time || '',
                  source: clause,
                  dateLabel: `${ROLE_LABELS.range} · ${current.token}—${endMatch.token}`,
                  relativeDate: Boolean(current.relativeDate || endMatch.relativeDate),
                  dateRole: 'range',
                  needsReview: Boolean(current.needsReview || endMatch.needsReview),
                  confidence: current.needsReview || endMatch.needsReview ? 'low' : 'high'
                });
                lineProducedEvent = true;
              }
            } else if (startDate) {
              const actual = timeMatch?.dayOffset ? addDays(startDate, timeMatch.dayOffset) : startDate;
              parsed.push({ title, date: toDateInput(actual), time: timeMatch?.time || '', source: clause, dateLabel: `${ROLE_LABELS.range} · ${current.dateLabel}`, relativeDate: Boolean(current.relativeDate), dateRole: 'range', needsReview: true, confidence: 'low' });
              lineProducedEvent = true;
            }
            i += 1;
            continue;
          }
          const actualDate = current.date && timeMatch?.dayOffset ? addDays(current.date, timeMatch.dayOffset) : current.date;
          parsed.push({
            title,
            date: actualDate ? toDateInput(actualDate) : '',
            time: timeMatch?.time || '',
            source: clause,
            dateLabel: baseLabel,
            relativeDate: Boolean(current.relativeDate),
            dateRole: role === 'range' ? 'event' : role,
            needsReview: Boolean(current.needsReview || (!actualDate)),
            confidence: current.needsReview || !actualDate ? 'low' : 'high'
          });
          lineProducedEvent = true;
        }
      }

      if (!lineHadDate) unmatched.push(line);
      else if (!lineProducedEvent && !ignored.some((item) => item.source === normalizeText(line))) {
        // A line with only a publish date is intentionally ignored, not treated as an unmatched task.
      }
    }
    return { parsed, unmatched, ignored, meta: { noticeDate: toDateInput(referenceDate), semesterStart: semesterStart ? toDateInput(asDate(semesterStart) || referenceDate) : '' } };
  }

  function isPastEvent(event, now = new Date()) {
    if (!event?.date || !/^\d{4}-\d{2}-\d{2}$/.test(event.date)) return false;
    if (event.time) {
      const dateTime = new Date(`${event.date}T${event.time}:00`);
      return !Number.isNaN(dateTime.getTime()) && dateTime.getTime() < now.getTime();
    }
    return new Date(`${event.date}T23:59:59`).getTime() < now.getTime();
  }

  function escapeIcs(value) {
    return String(value)
      .replace(/\\/g, '\\\\')
      .replace(/\r?\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  }

  function compactDate(date) { return date.replaceAll('-', ''); }
  function compactDateTime(date, time) { return `${compactDate(date)}T${time.replace(':', '')}00`; }

  function normalizeReminders(reminders) {
    if (reminders === 'none' || reminders == null) return [];
    const values = Array.isArray(reminders) ? reminders : String(reminders).split(',');
    const allowed = new Set(['1d', '2h', '1h', '30m', '15m']);
    return [...new Set(values.map((value) => value.trim()).filter((value) => allowed.has(value)))];
  }

  function triggerFor(code) {
    const map = { '1d': '-P1D', '2h': '-PT2H', '1h': '-PT1H', '30m': '-PT30M', '15m': '-PT15M' };
    return map[code] || '';
  }

  function foldIcsLines(lines) {
    if (typeof TextEncoder !== 'function') return lines;
    const encoder = new TextEncoder();
    const output = [];
    for (const line of lines) {
      let current = '';
      let bytes = 0;
      for (const char of line) {
        const charBytes = encoder.encode(char).length;
        if (current && bytes + charBytes > 73) {
          output.push(current);
          current = ` ${char}`;
          bytes = 1 + charBytes;
        } else {
          current += char;
          bytes += charBytes;
        }
      }
      output.push(current);
    }
    return output;
  }

  function generateCalendar(events, options = {}) {
    const now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
    const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const reminders = normalizeReminders(options.reminders === undefined ? ['1d', '1h'] : options.reminders);
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Keli//Course Notice Calendar//ZH-CN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:课历提醒'
    ];

    events.forEach((event, index) => {
      if (!event || !String(event.title || '').trim() || !/^\d{4}-\d{2}-\d{2}$/.test(event.date || '')) return;
      const uid = `keli-${stamp}-${index}-${Math.random().toString(36).slice(2, 8)}@local`;
      const allDay = !event.time;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${stamp}`,
        `SUMMARY:${escapeIcs(String(event.title).trim())}`,
        'TRANSP:OPAQUE'
      );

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

      reminders.forEach((code) => {
        if (allDay && !/^\d+d$/.test(code)) return;
        const trigger = triggerFor(code);
        if (!trigger) return;
        lines.push(
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          `DESCRIPTION:${escapeIcs(`课历提醒：${String(event.title).trim()}`)}`,
          `TRIGGER:${trigger}`,
          'END:VALARM'
        );
      });

      lines.push('END:VEVENT');
    });

    lines.push('END:VCALENDAR');
    return foldIcsLines(lines).join('\r\n');
  }

  return {
    parseDate,
    parseTime,
    cleanTitle,
    parseNotice,
    resolveAcademicWeek,
    isPastEvent,
    generateCalendar,
    normalizeReminders
  };
});
