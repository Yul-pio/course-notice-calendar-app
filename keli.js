/*
 * 课历核心引擎 keli.js
 * 纯函数、无依赖、无 DOM。浏览器里挂在 window.Keli，Node 里可 require 做单元测试。
 *
 * 职责：
 *   1. 中文日期 / 时间解析（修复旧版「下周五」算错一周的 bug）
 *   2. 通知文本 → 结构化事件（分类、截止判定、地点、课程名、提醒建议）
 *   3. 生成符合 RFC 5545 的 .ics：稳定 UID、VTIMEZONE、VALARM、RRULE/EXDATE、75 字节折行
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Keli = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TZID = 'Asia/Shanghai';
  const WEEKDAY_CN = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const WEEKDAY_BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  const WEEKDAY_MAP = { '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 };

  // 低置信度日期写法（6/12、12日）只在同句出现事项语境词时才采纳，避免把「占比 1/2」当成日期
  const EVENT_CONTEXT = /交|提交|上传|截止|截至|最晚|之前|以前|前完成|考试|测验|小测|作业|报告|论文|实验|上机|答辩|会议|班会|讲座|宣讲|开会|开始|举行|安排|时间|日期|ddl|due/i;

  /* ---------- 基础工具 ---------- */

  function pad(value) { return String(value).padStart(2, '0'); }

  function toDateInput(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function parseDateInput(text) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(text || ''))) return null;
    const [y, m, d] = text.split('-').map(Number);
    return validDate(y, m, d);
  }

  function validDate(year, month, day) {
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
  }

  function startOfDay(date) { return new Date(date.getFullYear(), date.getMonth(), date.getDate()); }

  function addDays(date, days) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  }

  function diffDays(a, b) { return Math.round((startOfDay(a) - startOfDay(b)) / 86400000); }

  function lastDayOfMonth(year, month) { return new Date(year, month, 0).getDate(); }

  /* ---------- 日期解析 ---------- */

  /**
   * 收集一行文本里所有可能的日期候选。
   * 每个候选：{ start, end, token, date, specificity, kind, past }
   * specificity 越高越优先；重叠时保留更具体的那一个。
   */
  function findDates(text, options = {}) {
    const now = options.now || new Date();
    const today = startOfDay(now);
    const termStart = options.termStart ? startOfDay(options.termStart) : null;
    const candidates = [];

    // 没有学期起始日时，「第8周周三」不能退化成「最近的周三」——那会给出错误日期。
    // 用等长空格屏蔽掉这段文本，让它落到 unmatched 提醒用户补全学期信息。
    if (!termStart) {
      text = text.replace(/第\s*\d{1,2}\s*周\s*(?:周|星期|礼拜)?[一二三四五六日天]?/g, (m) => ' '.repeat(m.length));
    }
    const push = (match, date, specificity, kind) => {
      if (!date) return;
      candidates.push({
        start: match.index,
        end: match.index + match[0].length,
        token: match[0],
        date,
        specificity,
        kind,
        past: diffDays(date, today) < 0
      });
    };

    // 1. 完整年月日：2026-06-12 / 2026年6月12日 / 2026.6.12
    for (const m of text.matchAll(/(20\d{2})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})\s*[日号]?/g)) {
      push(m, validDate(Number(m[1]), Number(m[2]), Number(m[3])), 100, 'absolute');
    }

    // 2. 月日：6月12日 / 6月12号
    for (const m of text.matchAll(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/g)) {
      const month = Number(m[1]);
      const day = Number(m[2]);
      let year = today.getFullYear();
      let date = validDate(year, month, day);
      if (!date) continue;
      if (diffDays(date, today) < -90) date = validDate(year + 1, month, day);
      push(m, date, 90, 'monthday');
    }

    // 3. 下月X日 / 下个月X日
    for (const m of text.matchAll(/下个?月\s*(\d{1,2})\s*[日号]/g)) {
      const year = today.getMonth() === 11 ? today.getFullYear() + 1 : today.getFullYear();
      const month = (today.getMonth() + 1) % 12 + 1;
      push(m, validDate(year, month, Number(m[1])), 85, 'nextmonth');
    }

    // 4. 第N周周X（需要学期第 1 周周一日期）
    for (const m of text.matchAll(/第\s*(\d{1,2})\s*周\s*(?:周|星期|礼拜)?([一二三四五六日天])/g)) {
      if (!termStart) continue;
      const week = Number(m[1]);
      if (week < 1 || week > 52) continue;
      const idx = (WEEKDAY_MAP[m[2]] + 6) % 7;
      push(m, addDays(termStart, (week - 1) * 7 + idx), 85, 'weekofterm');
    }

    // 5. 相对日：今天 / 明天 / 后天 / 大后天
    for (const m of text.matchAll(/(大后天|后天|明天|明日|今天|今日)/g)) {
      const offset = m[0] === '大后天' ? 3 : m[0] === '后天' ? 2 : /明/.test(m[0]) ? 1 : 0;
      push(m, addDays(today, offset), 80, 'relative');
    }

    // 6. N天后 / N日内 / N天之内
    for (const m of text.matchAll(/(\d{1,3})\s*(?:天|日)\s*(?:之后|以内|之内|后|内)/g)) {
      push(m, addDays(today, Number(m[1])), 80, 'relative');
    }

    // 7. 带前缀的星期：本周五 / 这周五 / 下周五 / 下下周一
    for (const m of text.matchAll(/(下下周|下周|本周|这周|这个?星期|周|星期|礼拜)([一二三四五六日天])/g)) {
      const prefix = m[1];
      const target = WEEKDAY_MAP[m[2]];
      const mondayOffset = (today.getDay() + 6) % 7;
      const idx = (target + 6) % 7;
      const shift = prefix === '下下周' ? 14 : prefix === '下周' ? 7 : 0;
      let offset = shift - mondayOffset + idx;
      const hasPrefix = shift > 0 || prefix === '本周' || prefix === '这周' || prefix === '这个星期';
      // 裸「周五」：已过去的那天顺延到下一次；「本周五」即使在过去也按字面保留并标记 past
      if (!hasPrefix && offset < 0) offset += 7;
      push(m, addDays(today, offset), hasPrefix ? 75 : 70, 'weekday');
    }

    // 8. 周末
    for (const m of text.matchAll(/(下周末|本周末|周末)/g)) {
      const mondayOffset = (today.getDay() + 6) % 7;
      const shift = m[1] === '下周末' ? 7 : 0;
      push(m, addDays(today, shift - mondayOffset + 5), 70, 'weekend');
    }

    // 9. 月底 / 下月底
    for (const m of text.matchAll(/(下个?月月底|月底|月末)/g)) {
      const isNext = /下/.test(m[1]);
      const year = isNext && today.getMonth() === 11 ? today.getFullYear() + 1 : today.getFullYear();
      const month = isNext ? (today.getMonth() + 1) % 12 + 1 : today.getMonth() + 1;
      push(m, validDate(year, month, lastDayOfMonth(year, month)), 70, 'monthend');
    }

    // 10. 斜杠 / 点号月日：6/12、6.12
    // 歧义大（"占比 1/2"），只在同句出现事项语境词时才认
    const hasEventContext = EVENT_CONTEXT.test(text);
    if (hasEventContext) {
      for (const m of text.matchAll(/(?<![\d./-])(\d{1,2})\s*[/.]\s*(\d{1,2})(?![\d./-])/g)) {
        const month = Number(m[1]);
        const day = Number(m[2]);
        if (month < 1 || month > 12 || day < 1 || day > 31) continue;
        let year = today.getFullYear();
        let date = validDate(year, month, day);
        if (!date) continue;
        if (diffDays(date, today) < -90) date = validDate(year + 1, month, day);
        push(m, date, 60, 'slash');
      }
    }

    // 11. 单独的日：12日（不能紧跟「月」），同样要求事项语境
    if (hasEventContext) {
      for (const m of text.matchAll(/(?<![\d月])(\d{1,2})\s*[日号](?![\d])/g)) {
        const day = Number(m[1]);
        if (day < 1 || day > 31) continue;
        let year = today.getFullYear();
        let month = today.getMonth() + 1;
        if (day < today.getDate()) {
          month += 1;
          if (month > 12) { month = 1; year += 1; }
        }
        if (day > lastDayOfMonth(year, month)) continue;
        push(m, validDate(year, month, day), 50, 'dayonly');
      }
    }

    // 去重：按具体度从高到低，丢弃与已选区间重叠的候选
    candidates.sort((a, b) => b.specificity - a.specificity || a.start - b.start);
    const accepted = [];
    for (const c of candidates) {
      if (accepted.some((a) => c.start < a.end && a.start < c.end)) continue;
      accepted.push(c);
    }
    accepted.sort((a, b) => a.start - b.start);
    return accepted;
  }

  /* ---------- 时间解析 ---------- */

  const PERIODS = ['凌晨', '早上', '早晨', '上午', '中午', '下午', '傍晚', '晚上', '晚'];

  function normalizeHour(hour, period) {
    if (period === '下午' || period === '傍晚' || period === '晚上' || period === '晚') {
      return hour < 12 ? hour + 12 : hour;
    }
    if (period === '中午') return hour < 11 ? hour + 12 : hour;
    if (period === '凌晨' || period === '早上' || period === '早晨' || period === '上午') {
      return hour === 12 ? 0 : hour;
    }
    return hour;
  }

  const TIME_PATTERNS = [
    // 23:59 / 9：05
    new RegExp(`(?<period>${PERIODS.join('|')})?\\s*(?<hour>\\d{1,2})\\s*(?::|：)\\s*(?<minute>\\d{1,2})`, 'g'),
    // 2点 / 9点半 / 2点30分 / 14时
    new RegExp(`(?<period>${PERIODS.join('|')})?\\s*(?<hour>\\d{1,2})\\s*(?:点|时)\\s*(?:(?<half>半)|(?<minute>\\d{1,2})\\s*分?)?`, 'g')
  ];

  /** 找出文本里所有时间点：{ start, end, token, time:'HH:MM' } */
  function findTimes(text) {
    const found = [];
    for (const pattern of TIME_PATTERNS) {
      for (const m of text.matchAll(pattern)) {
        const g = m.groups;
        let hour = Number(g.hour);
        let minute = g.half ? 30 : g.minute !== undefined ? Number(g.minute) : 0;
        hour = normalizeHour(hour, g.period || '');
        if (hour > 23 || minute > 59) continue;
        found.push({
          start: m.index,
          end: m.index + m[0].length,
          token: m[0],
          time: `${pad(hour)}:${pad(minute)}`
        });
      }
    }
    return found.sort((a, b) => a.start - b.start);
  }

  /** 解析起止时间；只有一个时间点时 endTime 为空 */
  function parseTimeRange(text) {
    const times = findTimes(text);
    if (!times.length) return { startTime: '', endTime: '' };
    const startTime = times[0].time;
    let endTime = '';
    if (times.length > 1) {
      const gap = text.slice(times[0].end, times[1].start);
      if (/^\s*[-~–—至到]\s*$/.test(gap) || /^\s*$/.test(gap)) {
        if (times[1].time > startTime) endTime = times[1].time;
      }
    }
    return { startTime, endTime };
  }

  /* ---------- 语义识别 ---------- */

  const TYPE_RULES = [
    { type: '考试', pattern: /考试|测验|小测|随堂测|期中|期末|补考|quiz|exam/i },
    { type: '答辩', pattern: /答辩|开题|预答辩/ },
    { type: '实验', pattern: /实验(?!报告)|上机|实训|机考/ },
    { type: '作业', pattern: /作业|报告|论文|提交|上交|交.{0,4}(?:电子版|纸质版|材料)|上传|心得|综述/ },
    { type: '会议', pattern: /会议|班会|例会|组会|讨论课|研讨会/ },
    { type: '讲座', pattern: /讲座|宣讲|分享会|报告会|沙龙/ }
  ];

  const DEADLINE_PATTERN = /截止|截至|最晚|最迟|之前|以前|前提交|前完成|前交|前上传|deadline|due/i;
  const LOCATION_LABEL = /(?:地点|教室|位置|地址|考场)\s*[:：]\s*([^\s，,。；;（）()]{1,24}(?:\s+[A-Za-z0-9\u4e00-\u9fff-]{1,12})?)/;
  const LOCATION_INLINE = /(?:在|到|于)\s*([^\s，,。；;]{2,14}?(?:楼|室|馆|厅|教室|中心|实验室|机房))/;
  const PLATFORM = /(学习通|雨课堂|超星|智慧树|知到|钉钉|腾讯会议|企业微信|飞书|QQ群|微信群|钉钉群|canvas|moodle|blackboard|github|gitlab)/i;
  const COURSE_BRACKET = /[《【「]([^》】」]{2,20})[》】」]/;

  function detectType(text) {
    for (const rule of TYPE_RULES) if (rule.pattern.test(text)) return rule.type;
    return '其他';
  }

  function detectLocation(text) {
    const labeled = text.match(LOCATION_LABEL);
    if (labeled) return labeled[1];
    const inline = text.match(LOCATION_INLINE);
    if (inline) return inline[1];
    const platform = text.match(PLATFORM);
    return platform ? platform[1] : '';
  }

  function detectCourse(text) {
    const bracketed = text.match(COURSE_BRACKET);
    return bracketed ? bracketed[1] : '';
  }

  function cleanTitle(line, tokens) {
    let title = line;
    for (const token of tokens) {
      if (token) title = title.replace(token, ' ');
    }
    title = title
      // 课程名与地点/平台已经单独提取成字段，标题里不再重复
      .replace(/[《【「][^》】」]{2,20}[》】」]/g, ' ')
      .replace(/(?:提交|上传|交|发送|发)?(?:至|到|在)\s*(?:学习通|雨课堂|超星|智慧树|知到|钉钉|腾讯会议|企业微信|飞书|QQ群|微信群|钉钉群|canvas|moodle|blackboard|github|gitlab)/gi, ' ')
      .replace(/(?:地点|教室|位置|地址|考场)\s*[:：]\s*[^\s，,。；;（）()]{1,24}(?:\s+[A-Za-z0-9\u4e00-\u9fff-]{1,12})?/g, ' ')
      .replace(/(?:在|到|于)\s*[^\s，,。；;]{2,14}?(?:楼|室|馆|厅|教室|中心|实验室|机房)/g, ' ')
      // 「需在…前提交」「请于…前完成」这类骨架词整体清掉，只留事项本身
      .replace(/(?:需|需要|请|务必|必须)?(?:要)?(?:在|于)?\s*(?:截止时间?|截至|最晚|最迟|之前|以前|前)/g, ' ')
      .replace(/(?:提交|上传|交|完成|截止)/g, ' ')
      .replace(/^[\s\-—–•·*#：:，,。.!！?？、需应要]+|[\s\-—–•·*#：:，,。.!！?？、]+$/g, '')
      .replace(/[\s\-—–•·*#：:，,。.!！?？、]{2,}/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return title;
  }

  /* ---------- 通知 → 事件 ---------- */

  const STRONG_SPLIT = /[；;。！!？?\n]+/;

  /**
   * 把一段通知文本解析成事件数组。
   * 返回 { events, unmatched }。
   * event: { title, date, startTime, endTime, allDay, deadline, type, location, course, source }
   */
  function parseNotice(text, options = {}) {
    const events = [];
    const unmatched = [];
    const now = options.now || new Date();

    for (const rawLine of String(text || '').split(/\n+/)) {
      const line = rawLine.replace(/^\s*(?:[-*•·]|\d+[.)、])\s*/, '').trim();
      if (!line) continue;

      // 一行里有多句话时先按强标点切开，再各自尝试
      const clauses = line.split(STRONG_SPLIT).map((part) => part.trim()).filter(Boolean);
      const pieces = clauses.length ? clauses : [line];
      let matchedAny = false;

      for (const clause of pieces) {
        const dates = findDates(clause, options);
        if (!dates.length) continue;

        if (dates.length === 1) {
          const built = buildEvent(clause, dates[0], options);
          if (built) { events.push(built); matchedAny = true; }
          continue;
        }

        // 多个日期：每个日期带自己后面那一段文字，直到下一个日期开始
        dates.forEach((dateMatch, index) => {
          const stop = index + 1 < dates.length ? dates[index + 1].start : clause.length;
          const segment = clause.slice(dateMatch.start, stop);
          const built = buildEvent(segment, dateMatch, options);
          if (built) { events.push(built); matchedAny = true; }
        });
      }

      if (!matchedAny) unmatched.push(line);
    }

    // 去重：同标题同日期同时间只保留一条
    const seen = new Set();
    const unique = events.filter((event) => {
      const key = `${event.title}|${event.date}|${event.startTime}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    unique.sort((a, b) => a.date.localeCompare(b.date) || (a.startTime || '99:99').localeCompare(b.startTime || '99:99'));
    return { events: unique, unmatched };
  }

  function buildEvent(segment, dateMatch, options) {
    const now = options.now || new Date();
    const text = segment.trim();
    const range = parseTimeRange(text);
    const type = detectType(text);
    // 明确写了「截止 / 前 / 之前」，或「作业类 + 指定了具体时刻」都当作截止时间
    const deadline = DEADLINE_PATTERN.test(text) ||
      (type === '作业' && Boolean(range.startTime));
    const times = findTimes(text);
    const title = cleanTitle(text, [dateMatch.token, ...times.map((t) => t.token)]);
    const allDay = !range.startTime;
    return {
      title: title || type || '课程安排',
      date: toDateInput(dateMatch.date),
      startTime: range.startTime,
      endTime: range.endTime,
      allDay,
      deadline: Boolean(deadline),
      type,
      location: detectLocation(text),
      course: detectCourse(text),
      source: text,
      past: Boolean(dateMatch.past),
      daysLeft: diffDays(dateMatch.date, startOfDay(now))
    };
  }

  /* ---------- ICS 生成 ---------- */

  const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

  function byteLength(text) {
    if (encoder) return encoder.encode(text).length;
    let bytes = 0;
    for (const ch of text) {
      const code = ch.codePointAt(0);
      bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    }
    return bytes;
  }

  /** RFC 5545：单行不超过 75 字节，续行以空格开头，且不能切断多字节字符 */
  function foldLine(line) {
    if (byteLength(line) <= 75) return line;
    const parts = [];
    let current = '';
    let currentBytes = 0;
    let limit = 75;
    for (const ch of line) {
      const size = byteLength(ch);
      if (currentBytes + size > limit) {
        parts.push(current);
        current = ch;
        currentBytes = size;
        limit = 74; // 续行开头还要占一个空格
      } else {
        current += ch;
        currentBytes += size;
      }
    }
    if (current) parts.push(current);
    return parts.map((part, index) => (index === 0 ? part : ` ${part}`)).join('\r\n');
  }

  function escapeIcs(value) {
    return String(value ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/\r?\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  }

  function toIcsDate(dateInput) { return dateInput.replaceAll('-', ''); }

  function toIcsDateTime(dateInput, time) { return `${toIcsDate(dateInput)}T${time.replace(':', '')}00`; }

  function stampNow() {
    return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  }

  /** 稳定哈希：同一内容多次导出得到同一个 UID，日历里表现为「更新」而不是「重复」 */
  function hashUid(seed) {
    let h1 = 0xdeadbeef ^ seed.length;
    let h2 = 0x41c6ce57 ^ seed.length;
    for (let i = 0; i < seed.length; i += 1) {
      const code = seed.charCodeAt(i);
      h1 = Math.imul(h1 ^ code, 2654435761);
      h2 = Math.imul(h2 ^ code, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return `${(h2 >>> 0).toString(36)}${(h1 >>> 0).toString(36)}`;
  }

  function durationTrigger(minutes) {
    const abs = Math.abs(minutes);
    if (abs % 1440 === 0) return `${minutes < 0 ? '-' : ''}P${abs / 1440}D`;
    if (abs % 60 === 0) return `${minutes < 0 ? '-' : ''}PT${abs / 60}H`;
    return `${minutes < 0 ? '-' : ''}PT${abs}M`;
  }

  function alarmBlock(trigger, description) {
    return [
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcs(description)}`,
      `TRIGGER${trigger}`,
      'END:VALARM'
    ];
  }

  function calendarHeader(name) {
    return [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Keli//Course Notice Calendar//ZH-CN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeIcs(name)}`,
      `X-WR-TIMEZONE:${TZID}`,
      'BEGIN:VTIMEZONE',
      `TZID:${TZID}`,
      'BEGIN:STANDARD',
      'DTSTART:19700101T000000',
      'TZOFFSETFROM:+0800',
      'TZOFFSETTO:+0800',
      'TZNAME:CST',
      'END:STANDARD',
      'END:VTIMEZONE'
    ];
  }

  /**
   * 生成一次性事件的 .ics。
   * events: [{ title, date, startTime, endTime, allDay, deadline, type, location, course,
   *            source, reminders: [分钟数] }]
   * options: { calendarName, reminderMinutes, includeSource }
   */
  function buildEventCalendar(events, options = {}) {
    const calendarName = options.calendarName || '课历 · 课程事项';
    const defaultReminders = options.reminderMinutes ?? [1440, 120];
    const includeSource = options.includeSource !== false;
    const stamp = stampNow();
    const lines = calendarHeader(calendarName);

    events.forEach((event, index) => {
      const title = (event.title || '').trim();
      if (!title || !parseDateInput(event.date)) return;
      const startTime = event.startTime || '';
      const reminders = Array.isArray(event.reminders) ? event.reminders : defaultReminders;
      const summary = event.course ? `${event.course} ${title}` : title;
      const uid = `keli-${hashUid(`${title}|${event.date}|${startTime}|${event.location || ''}|${index}`)}@keli.local`;

      lines.push('BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${stamp}`, `SEQUENCE:0`);
      lines.push(`SUMMARY:${escapeIcs(summary)}`);

      const description = [
        event.type ? `类型：${event.type}` : '',
        event.deadline ? '性质：截止时间' : '',
        event.course ? `课程：${event.course}` : '',
        includeSource && event.source ? `原文：${event.source}` : ''
      ].filter(Boolean).join('\n');
      if (description) lines.push(`DESCRIPTION:${escapeIcs(description)}`);
      if (event.location) lines.push(`LOCATION:${escapeIcs(event.location)}`);

      if (startTime) {
        const endTime = event.endTime || addMinutesToTime(startTime, event.deadline ? 30 : 60);
        const endDate = endTime <= startTime ? toDateInput(addDays(parseDateInput(event.date), 1)) : event.date;
        lines.push(
          `DTSTART;TZID=${TZID}:${toIcsDateTime(event.date, startTime)}`,
          `DTEND;TZID=${TZID}:${toIcsDateTime(endDate, endTime)}`
        );
        reminders.forEach((minutes) => {
          if (minutes === null || minutes === undefined) return;
          lines.push(...alarmBlock(`:${durationTrigger(-Math.abs(minutes))}`, summary));
        });
      } else {
        const next = addDays(parseDateInput(event.date), 1);
        lines.push(
          `DTSTART;VALUE=DATE:${toIcsDate(event.date)}`,
          `DTEND;VALUE=DATE:${toIcsDate(toDateInput(next))}`
        );
        // 全天事件：当天 09:00 与前一天 20:00 提醒
        if (reminders.length) {
          lines.push(...alarmBlock(';RELATED=START:PT9H', summary));
          lines.push(...alarmBlock(';RELATED=START:-PT4H', summary));
        }
      }

      lines.push('END:VEVENT');
    });

    lines.push('END:VCALENDAR');
    return lines.map(foldLine).join('\r\n');
  }

  function addMinutesToTime(time, minutes) {
    const [h, m] = time.split(':').map(Number);
    const total = h * 60 + m + minutes;
    const wrapped = ((total % 1440) + 1440) % 1440;
    return `${pad(Math.floor(wrapped / 60))}:${pad(wrapped % 60)}`;
  }

  /* ---------- 课表：周次与节次 ---------- */

  function parseWeekList(spec) {
    const weeks = new Set();
    const parts = String(spec || '').split(',').map((part) => part.trim()).filter(Boolean);
    if (!parts.length || parts.some((part) => !/^\d+(?:\s*-\s*\d+)?$/.test(part))) return [];
    for (const part of parts) {
      const range = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
      const start = Number(range[1]);
      const end = Number(range[2] || range[1]);
      if (start < 1 || end < start || end > 52) return [];
      for (let week = start; week <= end; week += 1) weeks.add(week);
    }
    return [...weeks].sort((a, b) => a - b);
  }

  /** 支持「1-16周」「1-8,10-14」「1-16单周」「双周」等写法 */
  function getCourseWeeks(spec) {
    const cleaned = String(spec || '').replace(/[\s()[\]（）【】周]/g, '');
    const mode = /单周|单/.test(cleaned) && !/双/.test(cleaned) ? 'odd'
      : /双/.test(cleaned) ? 'even' : '';
    const weeks = parseWeekList(cleaned.replace(/单周|双周|单|双/g, ''));
    if (mode === 'odd') return weeks.filter((week) => week % 2 === 1);
    if (mode === 'even') return weeks.filter((week) => week % 2 === 0);
    return weeks;
  }

  function parsePeriodTimes(text) {
    const periods = new Map();
    for (const rawLine of String(text || '').split(/\n/)) {
      const match = rawLine.trim().match(/^(\d{1,2})\s*[=＝:：]\s*((?:[01]\d|2[0-3]):[0-5]\d)\s*[-~–—至到]\s*((?:[01]\d|2[0-3]):[0-5]\d)$/);
      if (match && match[2] < match[3]) periods.set(Number(match[1]), { start: match[2], end: match[3] });
    }
    return periods;
  }

  function minutesOf(time) { return Number(time.slice(0, 2)) * 60 + Number(time.slice(3)); }

  /**
   * 生成课表 .ics。
   * courses: [{ name, day(0=周一), weeks, sectionStart, sectionEnd, room, teacher, skips:[YYYY-MM-DD], moves:[{date,toDate,toStart,toEnd}] }]
   * options: { termStart:'YYYY-MM-DD', periodTimes:'1=08:00-08:45\n...', calendarName, reminderMinutes }
   */
  function buildTimetableCalendar(courses, options) {
    const termStart = parseDateInput(options.termStart);
    const periods = options.periodTimes instanceof Map ? options.periodTimes : parsePeriodTimes(options.periodTimes);
    if (!termStart || termStart.getDay() !== 1) throw new Error('第 1 周日期必须是周一');
    const reminderMinutes = options.reminderMinutes ?? 30;
    const stamp = stampNow();
    const lines = calendarHeader(options.calendarName || '课历 · 课程表');

    courses.forEach((course) => {
      const startPeriod = periods.get(Number(course.sectionStart));
      const endPeriod = periods.get(Number(course.sectionEnd));
      const weeks = getCourseWeeks(course.weeks);
      if (!startPeriod || !endPeriod || !weeks.length) return;

      const firstDate = addDays(termStart, (weeks[0] - 1) * 7 + Number(course.day));
      const firstDateInput = toDateInput(firstDate);
      const summary = course.name.trim();
      const description = [
        `周次：${course.weeks}`,
        `节次：第 ${course.sectionStart}-${course.sectionEnd} 节`,
        course.teacher ? `教师：${course.teacher}` : '',
        `教室：${course.room || '未填写'}`
      ].filter(Boolean).join('\n');
      const uid = `keli-course-${hashUid(`${summary}|${course.day}|${course.weeks}|${course.sectionStart}|${course.sectionEnd}|${course.room || ''}|${options.termStart}`)}@keli.local`;

      const skips = new Set((course.skips || []).filter(Boolean));
      const span = weeks[weeks.length - 1] - weeks[0] + 1;
      const isContiguous = weeks.length === span;
      const isEveryOther = weeks.length > 1 && weeks.every((week, index) => index === 0 || week - weeks[index - 1] === 2);

      lines.push('BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${stamp}`, `SEQUENCE:0`);
      lines.push(`SUMMARY:${escapeIcs(summary)}`);
      lines.push(`DESCRIPTION:${escapeIcs(description)}`);
      if (course.room) lines.push(`LOCATION:${escapeIcs(course.room)}`);
      lines.push(
        `DTSTART;TZID=${TZID}:${toIcsDateTime(firstDateInput, startPeriod.start)}`,
        `DTEND;TZID=${TZID}:${toIcsDateTime(firstDateInput, endPeriod.end)}`
      );

      if (weeks.length > 1) {
        const rule = isContiguous
          ? `FREQ=WEEKLY;BYDAY=${WEEKDAY_BYDAY[(Number(course.day) + 1) % 7]};COUNT=${weeks.length}`
          : isEveryOther
            ? `FREQ=WEEKLY;INTERVAL=2;BYDAY=${WEEKDAY_BYDAY[(Number(course.day) + 1) % 7]};COUNT=${weeks.length}`
            : `FREQ=WEEKLY;BYDAY=${WEEKDAY_BYDAY[(Number(course.day) + 1) % 7]};COUNT=${span}`;
        lines.push(`RRULE:${rule}`);

        // 不规则周次：把跳过的周写成 EXDATE
        if (!isContiguous && !isEveryOther) {
          const missing = [];
          for (let week = weeks[0]; week <= weeks[weeks.length - 1]; week += 1) {
            if (weeks.includes(week)) continue;
            const date = addDays(termStart, (week - 1) * 7 + Number(course.day));
            missing.push(`EXDATE;TZID=${TZID}:${toIcsDateTime(toDateInput(date), startPeriod.start)}`);
          }
          lines.push(...missing);
        }
      }

      // 停课：EXDATE（去重，避免和调课的原日期重复）
      const excluded = new Set(skips);
      (course.moves || []).forEach((move) => { if (parseDateInput(move.date)) excluded.add(move.date); });
      excluded.forEach((dateInput) => {
        if (!parseDateInput(dateInput)) return;
        lines.push(`EXDATE;TZID=${TZID}:${toIcsDateTime(dateInput, startPeriod.start)}`);
      });

      if (reminderMinutes) {
        lines.push(...alarmBlock(`:-PT${Math.abs(reminderMinutes)}M`, summary));
      }
      lines.push('END:VEVENT');

      // 调课：单独的一次性事件
      (course.moves || []).forEach((move) => {
        if (!parseDateInput(move.toDate)) return;
        const start = move.toStart || startPeriod.start;
        const end = move.toEnd || endPeriod.end;
        lines.push(
          'BEGIN:VEVENT',
          `UID:${uid}-move-${hashUid(`${move.date}|${move.toDate}|${start}`)}@keli.local`,
          `DTSTAMP:${stamp}`,
          'SEQUENCE:0',
          `SUMMARY:${escapeIcs(`${summary}（调课）`)}`,
          `DESCRIPTION:${escapeIcs(`原 ${move.date} 的课调整到 ${move.toDate}\n${description}`)}`,
          `DTSTART;TZID=${TZID}:${toIcsDateTime(move.toDate, start)}`,
          `DTEND;TZID=${TZID}:${toIcsDateTime(move.toDate, end)}`,
          ...(course.room ? [`LOCATION:${escapeIcs(course.room)}`] : []),
          ...(reminderMinutes ? alarmBlock(`:-PT${Math.abs(reminderMinutes)}M`, summary) : []),
          'END:VEVENT'
        );
      });
    });

    lines.push('END:VCALENDAR');
    return lines.map(foldLine).join('\r\n');
  }

  /* ---------- 导出辅助 ---------- */

  /**
   * 检测识别结果里的「空档」——OCR 漏行最常见的三种表现：
   * 1. 节次中间断了一截（前后都有课，中间空着）
   * 2. 周次中间缺了某一周
   * 3. 周一到周五里有一整天完全没识别到课
   * 只做提示，不替用户下结论，false positive 由用户对照原图判断。
   */
  /** 课程记录里的 day 以 0 = 星期一，和 Date.getDay() 不同，单独维护一张表 */
  const COURSE_DAY_CN = ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'];

  function findScheduleGaps(courses) {
    const gaps = [];
    const list = Array.isArray(courses) ? courses : [];
    if (!list.length) return gaps;

    // 1. 节次空档：必须按天算——别的天有课，不等于这一天没漏
    const byDay = new Map();
    list.forEach((course) => {
      const day = Number(course.day);
      const start = Number(course.sectionStart);
      const end = Number(course.sectionEnd);
      if (!Number.isInteger(day) || day < 0 || day > 6) return;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) return;
      if (!byDay.has(day)) byDay.set(day, new Set());
      const covered = byDay.get(day);
      for (let section = start; section <= end; section += 1) covered.add(section);
    });
    [...byDay.keys()].sort((a, b) => a - b).forEach((day) => {
      const covered = byDay.get(day);
      const max = Math.max(...covered);
      let runStart = null;
      for (let section = 1; section <= max + 1; section += 1) {
        if (section <= max && !covered.has(section)) {
          if (runStart === null) runStart = section;
          continue;
        }
        if (runStart !== null) {
          // 只有前后两侧都有课时才可疑；整段晚间没课属于正常
          if (covered.has(runStart - 1) && covered.has(section)) {
            const label = runStart === section - 1 ? `第 ${runStart} 节` : `第 ${runStart}-${section - 1} 节`;
            gaps.push(`${COURSE_DAY_CN[day]}${label}前后都有课、中间没有识别到课程，请对照原图确认是否漏行`);
          }
          runStart = null;
        }
      }
    });

    // 2. 周次空档：整个学期有某一周一条课都没有，才值得怀疑
    const weeks = new Set();
    list.forEach((course) => {
      getCourseWeeks(course.weeks).forEach((week) => weeks.add(week));
    });
    if (weeks.size > 1) {
      const min = Math.min(...weeks);
      const max = Math.max(...weeks);
      const missing = [];
      for (let week = min; week <= max; week += 1) {
        if (!weeks.has(week)) missing.push(week);
      }
      if (missing.length && missing.length <= 6) {
        gaps.push(`第 ${missing.join('、')} 周没有任何课程，请确认原表那几周本来就没课`);
      }
    }

    // 3. 周一到周五某天整天空着
    const usedDays = new Set(list.map((course) => Number(course.day)));
    const emptyWeekdays = [0, 1, 2, 3, 4].filter((day) => !usedDays.has(day));
    if (emptyWeekdays.length && emptyWeekdays.length <= 2) {
      gaps.push(`${emptyWeekdays.map((day) => COURSE_DAY_CN[day]).join('、')}一整天没有识别到课程，请确认是本来没课还是漏识别`);
    }

    return gaps;
  }

  function downloadIcs(content, filename) {
    const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** 统计 .ics 里的事件数量，用于导出前自检 */
  function countEvents(ics) { return (ics.match(/BEGIN:VEVENT/g) || []).length; }

  return {
    TZID,
    WEEKDAY_CN,
    pad,
    toDateInput,
    parseDateInput,
    validDate,
    startOfDay,
    addDays,
    diffDays,
    findDates,
    findTimes,
    parseTimeRange,
    parseNotice,
    detectType,
    detectLocation,
    detectCourse,
    parseWeekList,
    getCourseWeeks,
    parsePeriodTimes,
    minutesOf,
    foldLine,
    escapeIcs,
    hashUid,
    buildEventCalendar,
    buildTimetableCalendar,
    findScheduleGaps,
    downloadIcs,
    countEvents
  };
});
