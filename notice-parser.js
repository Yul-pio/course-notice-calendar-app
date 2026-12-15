(function initNoticeParser(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KeliNoticeParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createNoticeParser() {
  'use strict';

  const WEEKDAY_INDEX = { '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 };
  const DAY_MS = 24 * 60 * 60 * 1000;

  function normalizeText(value) {
    return String(value)
      .replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 65248))
      .replace(/[：]/g, ':')
      .replace(/[／]/g, '/')
      .replace(/\u00a0/g, ' ');
  }

  function pad(value) { return String(value).padStart(2, '0'); }

  function toDateInput(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function validDate(year, month, day) {
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
  }

  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  function parseDate(text, now = new Date()) {
    const source = normalizeText(text);
    const today = startOfDay(now);
    let match;

    if ((match = source.match(/(20\d{2})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})\s*[日号]?/))) {
      const date = validDate(Number(match[1]), Number(match[2]), Number(match[3]));
      return date ? { date, token: match[0], dateLabel: '已识别完整日期' } : null;
    }

    if ((match = source.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/)) ||
        (match = source.match(/(?:^|[^\d])(\d{1,2})\s*[\/.]\s*(\d{1,2})(?=\s|$|[，,:：。；;前截交提考上完])/))) {
      const month = Number(match[1]);
      const day = Number(match[2]);
      let year = today.getFullYear();
      let date = validDate(year, month, day);
      if (!date) date = validDate(year + 1, month, day);
      if (!date) return null;
      if (Math.round((date - today) / DAY_MS) < -90) {
        date = validDate(year + 1, month, day);
      }
      const rawToken = match[0].trim();
      const token = rawToken.slice(Math.max(0, rawToken.search(/\d/)));
      return date ? {
        date,
        token,
        dateLabel: '未写年份，已按最近日期换算，请核对'
      } : null;
    }

    if ((match = source.match(/(大后天|后天|明天|明日|今天|今日)/))) {
      const offset = { '今天': 0, '今日': 0, '明天': 1, '明日': 1, '后天': 2, '大后天': 3 }[match[1]];
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
      return { date, token: match[0], dateLabel: `按“${match[0]}”自动换算，请核对` };
    }

    if ((match = source.match(/(下周|本周|这周|周|星期|礼拜)([一二三四五六日天])/))) {
      const prefix = match[1];
      const target = (WEEKDAY_INDEX[match[2]] + 6) % 7;
      const mondayOffset = (today.getDay() + 6) % 7;
      let offset;
      if (prefix === '下周') {
        offset = (7 - mondayOffset) + target;
      } else if (prefix === '本周' || prefix === '这周') {
        offset = target - mondayOffset;
      } else {
        offset = target - mondayOffset;
        if (offset < 0) offset += 7;
      }
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
      return { date, token: match[0], dateLabel: `按“${match[0]}”自动换算，请核对` };
    }

    return null;
  }

  function parseTime(text) {
    const source = normalizeText(text);
    const match = source.match(/(凌晨|上午|下午|晚上|中午)?\s*(\d{1,2})(?::([0-5]\d)|[点时](?:半|(\d{1,2})分?)?)/);
    if (!match) return null;
    let hour = Number(match[2]);
    const minute = match[3] ? Number(match[3]) : match[0].includes('半') ? 30 : match[4] ? Number(match[4]) : 0;
    const period = match[1];
    if ((period === '下午' || period === '晚上') && hour < 12) hour += 12;
    if (period === '中午' && hour < 11) hour += 12;
    if (period === '上午' && hour === 12) hour = 0;
    if (period === '凌晨' && hour === 12) hour = 0;
    if (hour > 23 || minute > 59) return null;
    return { time: `${pad(hour)}:${pad(minute)}`, token: match[0] };
  }

  function cleanTitle(line, dateToken, timeToken) {
    let title = line;
    if (dateToken) title = title.replace(dateToken, ' ');
    if (timeToken) title = title.replace(timeToken, ' ');
    title = title
      .replace(/(?:截止(?:时间|日期)?|截至|最晚|请于|务必于|前完成|前提交|前上传|前交)/g, ' ')
      .replace(/^[\s\-—–•·*#：:，,。.!！?？；;]+|[\s\-—–•·*#：:，,。.!！?？；;]+$/g, '')
      .replace(/[\s\-—–•·*#：:，,。.!！?？；;]{2,}/g, ' ')
      .replace(/^(?:完成|提交|上传|上交|交|到|至)\s*/, '')
      .trim();
    return title || '课程安排';
  }

  function splitSegments(line) {
    return line
      .split(/(?<=[。；;])\s*(?=(?:20\d{2}|\d{1,2}\s*月|\d{1,2}\s*[\/.]\d{1,2}|今天|今日|明天|明日|后天|大后天|下周|本周|这周|周[一二三四五六日天]|星期[一二三四五六日天]|礼拜[一二三四五六日天]))/)
      .map((part) => part.trim())
      .filter(Boolean);
  }

  function parseNotice(text, now = new Date()) {
    const parsed = [];
    const unmatched = [];
    for (const rawLine of String(text).split(/\r?\n+/)) {
      const line = rawLine.replace(/^\s*(?:[-*•·]|\d+[.)、])\s*/, '').trim();
      if (!line) continue;
      for (const segment of splitSegments(line)) {
        const dateMatch = parseDate(segment, now);
        if (!dateMatch) {
          unmatched.push(segment);
          continue;
        }
        const timeMatch = parseTime(segment);
        parsed.push({
          title: cleanTitle(segment, dateMatch.token, timeMatch?.token),
          date: toDateInput(dateMatch.date),
          time: timeMatch?.time ?? '',
          source: segment,
          dateLabel: dateMatch.dateLabel,
          relativeDate: /自动换算|最近日期/.test(dateMatch.dateLabel)
        });
      }
    }
    return { parsed, unmatched };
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
    isPastEvent,
    generateCalendar,
    normalizeReminders
  };
});