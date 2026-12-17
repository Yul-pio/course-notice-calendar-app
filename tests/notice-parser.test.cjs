const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseNotice,
  parseTime,
  isPastEvent,
  generateCalendar,
  normalizeReminders
} = require('../notice-parser.js');

const TUESDAY = new Date(2026, 11, 15, 10, 0, 0);

test('parses messy Chinese notices and labels relative dates', () => {
  const input = [
    '6月12日 23:59 前提交实验报告',
    '下周五下午2点：英语口语测验',
    '明天 9:00 交小组作业',
    '周一前完成第三章阅读'
  ].join('\n');
  const { parsed, unmatched } = parseNotice(input, TUESDAY);
  assert.equal(unmatched.length, 0);
  assert.equal(parsed.length, 4);
  assert.deepEqual(
    parsed.map(({ title, date, time }) => ({ title, date, time })),
    [
      { title: '实验报告', date: '2027-06-12', time: '23:59' },
      { title: '英语口语测验', date: '2026-12-25', time: '14:00' },
      { title: '小组作业', date: '2026-12-16', time: '09:00' },
      { title: '第三章阅读', date: '2026-12-21', time: '' }
    ]
  );
  assert.match(parsed[0].dateLabel, /未写年份/);
  assert.match(parsed[1].dateLabel, /下周五/);
  assert.equal(parsed[2].relativeDate, true);
});

test('handles week expressions and year rollover accurately', () => {
  const monday = new Date(2026, 11, 14, 10, 0, 0);
  assert.equal(parseNotice('下周日 10:00 交项目', monday).parsed[0].date, '2026-12-27');
  assert.equal(parseNotice('本周五 18:00 前提交', TUESDAY).parsed[0].date, '2026-12-18');
  assert.equal(parseNotice('下周一 9:00 考试', TUESDAY).parsed[0].date, '2026-12-21');
  const yearEnd = new Date(2026, 11, 30, 10, 0, 0);
  assert.equal(parseNotice('1月2日 23:59 前提交', yearEnd).parsed[0].date, '2027-01-02');
});

test('parses common time formats', () => {
  assert.equal(parseTime('下午2:30 开始').time, '14:30');
  assert.equal(parseTime('9点半交作业').time, '09:30');
  assert.equal(parseTime('晚上8点测验').time, '20:00');
  assert.equal(parseTime('23:59 截止').time, '23:59');
  assert.equal(parseTime('只有事项没有时间'), null);
});

test('splits multiple dated sentences and keeps unmatched lines visible', () => {
  const input = '6月18日23:59前提交报告；6月20日上午9点考试\n请查看附件';
  const { parsed, unmatched } = parseNotice(input, TUESDAY);
  assert.equal(parsed.length, 2);
  assert.deepEqual(parsed.map((event) => event.date), ['2027-06-18', '2027-06-20']);
  assert.equal(parsed[1].time, '09:00');
  assert.deepEqual(unmatched, ['请查看附件']);
});

test('supports compact slash dates attached to Chinese text', () => {
  const result = parseNotice('截止6/18前提交实验报告；6/20上午9点考试', TUESDAY).parsed;
  assert.equal(result.length, 2);
  assert.equal(result[0].date, '2027-06-18');
  assert.equal(result[0].time, '');
  assert.equal(result[0].title, '实验报告');
  assert.equal(result[1].time, '09:00');
});

test('marks past events for manual review', () => {
  assert.equal(isPastEvent({ date: '2026-12-14', time: '23:59' }, TUESDAY), true);
  assert.equal(isPastEvent({ date: '2026-12-15', time: '23:59' }, TUESDAY), false);
  assert.equal(isPastEvent({ date: '2026-12-15', time: '' }, TUESDAY), false);
});

test('generates calendar reminders for timed events and safe all-day reminders', () => {
  const events = [
    { title: '实验报告, 终稿', date: '2026-12-20', time: '23:59' },
    { title: '阅读任务', date: '2026-12-21', time: '' }
  ];
  const calendar = generateCalendar(events, { reminders: ['1d', '1h'], now: TUESDAY });
  assert.equal((calendar.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.equal((calendar.match(/BEGIN:VALARM/g) || []).length, 3);
  assert.equal((calendar.match(/TRIGGER:-P1D/g) || []).length, 2);
  assert.equal((calendar.match(/TRIGGER:-PT1H/g) || []).length, 1);
  assert.match(calendar, /SUMMARY:实验报告\\, 终稿/);
  assert.match(calendar, /DTSTART;VALUE=DATE:20261221/);
  assert.match(calendar, /X-WR-CALNAME:课历提醒/);
});

test('supports disabling reminders and normalizes choices', () => {
  const calendar = generateCalendar([{ title: '作业', date: '2026-12-20', time: '23:59' }], { reminders: 'none', now: TUESDAY });
  assert.doesNotMatch(calendar, /BEGIN:VALARM/);
  assert.deepEqual(normalizeReminders('1d,1d,bad,30m'), ['1d', '30m']);
});
test('ignores publish date and keeps the real deadline title', () => {
  const noticeDate = new Date(2026, 5, 9, 10, 0, 0);
  const result = parseNotice('各位同学，6月10日发布通知，6月18日23:59前提交实验报告，请相互转告。', noticeDate, { noticeDate });
  assert.equal(result.parsed.length, 1);
  assert.equal(result.parsed[0].date, '2026-06-18');
  assert.equal(result.parsed[0].time, '23:59');
  assert.equal(result.parsed[0].title, '实验报告');
  assert.equal(result.parsed[0].dateRole, 'deadline');
  assert.equal(result.parsed[0].needsReview, false);
  assert.equal(result.ignored.length, 1);
  assert.equal(result.ignored[0].role, 'publish');
});

test('uses semester start to resolve academic weeks', () => {
  const noticeDate = new Date(2026, 11, 16, 10, 0, 0);
  const semesterStart = new Date(2026, 8, 7, 0, 0, 0);
  const result = parseNotice('第16周周五前提交课程论文，下周一上午9点答辩。', noticeDate, { noticeDate, semesterStart });
  assert.equal(result.parsed.length, 2);
  assert.equal(result.parsed[0].date, '2026-12-25');
  assert.equal(result.parsed[0].time, '');
  assert.equal(result.parsed[0].dateRole, 'deadline');
  assert.equal(result.parsed[1].date, '2026-12-21');
  assert.equal(result.parsed[1].time, '09:00');
  assert.equal(result.parsed[1].dateRole, 'defense');
});

test('marks academic week as needing review when semester start is missing', () => {
  const result = parseNotice('第16周周五前提交课程论文。', new Date(2026, 11, 16), { noticeDate: new Date(2026, 11, 16) });
  assert.equal(result.parsed.length, 1);
  assert.equal(result.parsed[0].date, '');
  assert.equal(result.parsed[0].needsReview, true);
  assert.match(result.parsed[0].dateLabel, /第 1 周周一/);
});

test('evening midnight rolls to next day 00:00', () => {
  const result = parseNotice('请于12月24日（下周四）晚上12点前完成学习通测验。', new Date(2026, 11, 16), { noticeDate: new Date(2026, 11, 16) });
  assert.equal(result.parsed.length, 1);
  assert.equal(result.parsed[0].date, '2026-12-25');
  assert.equal(result.parsed[0].time, '00:00');
  assert.equal(result.parsed[0].title, '学习通测验');
});

test('expands a contiguous date range into per-day events', () => {
  const result = parseNotice('6月18日—6月20日每天下午2点至4点进行课程设计答辩。', new Date(2026, 5, 16), { noticeDate: new Date(2026, 5, 16) });
  assert.equal(result.parsed.length, 3);
  assert.deepEqual(result.parsed.map((event) => event.date), ['2026-06-18', '2026-06-19', '2026-06-20']);
  assert.ok(result.parsed.every((event) => event.time === '14:00' && event.title === '课程设计答辩' && event.dateRole === 'range'));
});

test('uses the editable notice date for relative expressions', () => {
  const input = '明天 9:00 交小组作业。';
  const today = new Date(2026, 11, 16);
  const oldNotice = new Date(2026, 11, 10);
  assert.equal(parseNotice(input, today, { noticeDate: today }).parsed[0].date, '2026-12-17');
  assert.equal(parseNotice(input, today, { noticeDate: oldNotice }).parsed[0].date, '2026-12-11');
});
