/*
 * 课历核心引擎单元测试。运行：node tests/keli.test.js
 * 不依赖任何测试框架，失败时 process.exitCode = 1。
 */
const assert = require('node:assert/strict');
const Keli = require('../keli.js');

const NOW = new Date(2026, 11, 16, 10, 0, 0); // 2026-12-16 周三
let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`  ✗ ${name}`);
    console.error(`    ${error.message.split('\n')[0]}`);
  }
}

function dateOf(text, now = NOW) {
  const result = Keli.parseNotice(text, { now });
  assert.equal(result.events.length, 1, `期望恰好 1 条事件，实际 ${result.events.length} 条：${text}`);
  return result.events[0];
}

console.log('\n[1] 星期与相对日期（回归：旧版「下周五」会错算一周）');

test('下周五 = 本周之后的周五（2026-12-25）', () => {
  const e = dateOf('下周五前交实验报告');
  assert.equal(e.date, '2026-12-25');
});

test('本周五 = 2026-12-18', () => {
  assert.equal(dateOf('本周五下午2点英语口语测验').date, '2026-12-18');
});

test('裸「周五」= 最近一个未来的周五', () => {
  assert.equal(dateOf('周五交作业').date, '2026-12-18');
});

test('下周一 = 2026-12-21', () => {
  assert.equal(dateOf('下周一交报告').date, '2026-12-21');
});

test('本周一已过去仍按字面解析并标记 past', () => {
  const e = dateOf('本周一交作业');
  assert.equal(e.date, '2026-12-14');
  assert.equal(e.past, true);
});

test('今天 / 明天 / 后天 / 大后天', () => {
  assert.equal(dateOf('今天交').date, '2026-12-16');
  assert.equal(dateOf('明天交').date, '2026-12-17');
  assert.equal(dateOf('后天交').date, '2026-12-18');
  assert.equal(dateOf('大后天交').date, '2026-12-19');
});

test('3天后', () => {
  assert.equal(dateOf('3天内提交').date, '2026-12-19');
});

test('星期日与周日等价', () => {
  assert.equal(dateOf('星期日交作业').date, Keli.parseNotice('周日交作业', { now: NOW }).events[0].date);
});

test('下周五在周日说 = 2026-12-25', () => {
  const sunday = new Date(2026, 11, 20, 9, 0, 0);
  assert.equal(dateOf('下周五交作业', sunday).date, '2026-12-25');
});

console.log('\n[2] 绝对日期');

test('完整年月日', () => {
  assert.equal(dateOf('2026-06-12 23:59 前提交实验报告').date, '2026-06-12');
});

test('中文年月日', () => {
  assert.equal(dateOf('2026年6月12日提交').date, '2026-06-12');
});

test('月日（未来）', () => {
  assert.equal(dateOf('12月25日交作业').date, '2026-12-25');
});

test('月日（已过去 90 天以上 → 顺延到明年）', () => {
  assert.equal(dateOf('6月12日交作业').date, '2027-06-12');
});

test('非法日期不产生事件', () => {
  const result = Keli.parseNotice('2月30日交作业', { now: NOW });
  assert.equal(result.events.length, 0);
  assert.equal(result.unmatched.length, 1);
});

test('斜杠月日 12/25', () => {
  assert.equal(dateOf('12/25 交作业').date, '2026-12-25');
});

test('比例不会被误认成日期', () => {
  const result = Keli.parseNotice('成绩占比 1/2 请注意', { now: NOW });
  assert.equal(result.events.length, 0);
});

test('月底', () => {
  assert.equal(dateOf('月底前提交').date, '2026-12-31');
});

console.log('\n[3] 时间解析');

test('23:59', () => {
  const e = dateOf('6月12日 23:59 前提交实验报告');
  assert.equal(e.startTime, '23:59');
  assert.equal(e.allDay, false);
});

test('下午2点 → 14:00', () => {
  assert.equal(dateOf('明天下午2点：英语口语测验').startTime, '14:00');
});

test('9点半 → 09:30', () => {
  assert.equal(dateOf('明天 9点半 交小组作业').startTime, '09:30');
});

test('晚上8点 → 20:00', () => {
  assert.equal(dateOf('明天晚上8点开会').startTime, '20:00');
});

test('上午12点 → 00:00', () => {
  assert.equal(dateOf('明天上午12点截止').startTime, '00:00');
});

test('时间范围 14:00-16:00', () => {
  const e = dateOf('明天 14:00-16:00 上机实验');
  assert.equal(e.startTime, '14:00');
  assert.equal(e.endTime, '16:00');
});

test('无时间 → 全天事件', () => {
  const e = dateOf('周五前完成第三章阅读');
  assert.equal(e.startTime, '');
  assert.equal(e.allDay, true);
});

test('非法时间不产生时间', () => {
  const e = dateOf('明天 25:99 交作业');
  assert.equal(e.startTime, '');
});

console.log('\n[4] 语义识别');

test('类型：作业', () => {
  assert.equal(dateOf('6月12日 23:59 前提交实验报告').type, '作业');
});

test('类型：考试', () => {
  assert.equal(dateOf('下周五下午2点：英语口语测验').type, '考试');
});

test('类型：实验', () => {
  assert.equal(dateOf('明天 14:00-16:00 上机实验').type, '实验');
});

test('截止判定', () => {
  assert.equal(dateOf('6月12日 23:59 前提交实验报告').deadline, true);
  assert.equal(dateOf('下周五下午2点：英语口语测验').deadline, false);
});

test('地点识别（标注式，含教室号）', () => {
  assert.equal(dateOf('明天 14:00 实验 地点：信息楼 B203').location, '信息楼 B203');
});

test('地点识别（标注式，单词）', () => {
  assert.equal(dateOf('明天 14:00 实验 地点：信息楼').location, '信息楼');
});

test('地点识别（平台）', () => {
  assert.equal(dateOf('6月12日 23:59 前提交到学习通').location, '学习通');
});

test('课程名识别', () => {
  assert.equal(dateOf('《数据结构》6月12日 23:59 前交作业').course, '数据结构');
});

test('标题清洗后不含日期时间与截止词', () => {
  const e = dateOf('6月12日 23:59 前提交实验报告');
  assert.equal(e.title, '实验报告');
});

console.log('\n[5] 多事件与去重');

test('一行多个日期拆成多个事件', () => {
  const result = Keli.parseNotice('12月20日交报告，12月25日考试', { now: NOW });
  assert.equal(result.events.length, 2);
  assert.deepEqual(result.events.map((e) => e.date), ['2026-12-20', '2026-12-25']);
});

test('分号分隔的多句', () => {
  const result = Keli.parseNotice('12月20日交报告；12月25日考试', { now: NOW });
  assert.equal(result.events.length, 2);
});

test('重复行只保留一条', () => {
  const result = Keli.parseNotice('12月20日交报告\n12月20日交报告', { now: NOW });
  assert.equal(result.events.length, 1);
});

test('无日期的行进 unmatched', () => {
  const result = Keli.parseNotice('请同学们互相转告\n12月20日交报告', { now: NOW });
  assert.equal(result.events.length, 1);
  assert.deepEqual(result.unmatched, ['请同学们互相转告']);
});

test('事件按日期排序', () => {
  const result = Keli.parseNotice('12月25日考试\n12月20日交报告', { now: NOW });
  assert.deepEqual(result.events.map((e) => e.date), ['2026-12-20', '2026-12-25']);
});

test('daysLeft 计算正确', () => {
  assert.equal(dateOf('明天交作业').daysLeft, 1);
  assert.equal(dateOf('今天交作业').daysLeft, 0);
});

console.log('\n[6] 第 N 周（需要学期起始日）');

const TERM = { now: NOW, termStart: new Date(2026, 8, 7) }; // 2026-09-07 周一

test('第8周周三', () => {
  const result = Keli.parseNotice('第8周周三交作业', TERM);
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].date, '2026-10-28');
});

test('没有学期起始日时第N周不解析', () => {
  const result = Keli.parseNotice('第8周周三交作业', { now: NOW });
  assert.equal(result.events.length, 0);
});

console.log('\n[7] ICS 生成（RFC 5545）');

const sampleEvents = [{
  title: '实验报告', date: '2026-06-12', startTime: '23:59', endTime: '',
  allDay: false, deadline: true, type: '作业', location: '学习通', course: '数据结构',
  source: '6月12日 23:59 前提交实验报告'
}];

test('包含必需的头部字段', () => {
  const ics = Keli.buildEventCalendar(sampleEvents);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.includes('VERSION:2.0'));
  assert.ok(ics.includes('PRODID:'));
  assert.ok(ics.includes('BEGIN:VTIMEZONE'));
  assert.ok(ics.includes('TZID:Asia/Shanghai'));
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
});

test('行尾是 CRLF', () => {
  const ics = Keli.buildEventCalendar(sampleEvents);
  assert.ok(ics.includes('\r\n'));
  const lines = ics.split('\r\n');
  assert.ok(lines.every((line) => !line.includes('\n')));
});

test('每行不超过 75 字节', () => {
  const long = Keli.buildEventCalendar([{
    ...sampleEvents[0],
    title: '这是一个非常非常非常长的课程事项标题用来测试折行是否正确处理中文字符不会切断多字节',
    source: '原文'.repeat(60)
  }]);
  for (const line of long.split('\r\n')) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `超长行：${line.slice(0, 40)}...`);
  }
});

test('折行后的续行以空格开头', () => {
  const ics = Keli.buildEventCalendar([{ ...sampleEvents[0], title: '长'.repeat(80) }]);
  const lines = ics.split('\r\n');
  const index = lines.findIndex((line) => line.startsWith('SUMMARY:'));
  assert.ok(index >= 0);
  assert.ok(lines[index + 1].startsWith(' '));
});

test('包含提醒 VALARM', () => {
  const ics = Keli.buildEventCalendar(sampleEvents, { reminderMinutes: [1440, 120] });
  assert.ok(ics.includes('BEGIN:VALARM'));
  assert.ok(ics.includes('TRIGGER:-P1D'));
  assert.ok(ics.includes('TRIGGER:-PT2H'));
});

test('可以关闭提醒', () => {
  const ics = Keli.buildEventCalendar(sampleEvents, { reminderMinutes: [] });
  assert.ok(!ics.includes('BEGIN:VALARM'));
});

test('带时区的时间', () => {
  const ics = Keli.buildEventCalendar(sampleEvents);
  assert.ok(ics.includes('DTSTART;TZID=Asia/Shanghai:20260612T235900'));
});

test('全天事件用 VALUE=DATE', () => {
  const ics = Keli.buildEventCalendar([{ title: '阅读', date: '2026-06-12', allDay: true }]);
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20260612'));
  assert.ok(ics.includes('DTEND;VALUE=DATE:20260613'));
});

test('全天事件提醒落在当天 9 点与前一晚 8 点', () => {
  const ics = Keli.buildEventCalendar([{ title: '阅读', date: '2026-06-12', allDay: true }]);
  assert.ok(ics.includes('TRIGGER;RELATED=START:PT9H'));
  assert.ok(ics.includes('TRIGGER;RELATED=START:-PT4H'));
});

test('逗号分号被转义', () => {
  const ics = Keli.buildEventCalendar([{ ...sampleEvents[0], course: '', title: 'A,B;C' }]);
  assert.ok(ics.includes('SUMMARY:A\\,B\\;C'));
});

test('UID 稳定：同样内容两次导出结果一致', () => {
  const a = Keli.buildEventCalendar(sampleEvents);
  const b = Keli.buildEventCalendar(sampleEvents);
  const uidA = a.match(/UID:([^\r\n]+)/)[1];
  const uidB = b.match(/UID:([^\r\n]+)/)[1];
  assert.equal(uidA, uidB);
});

test('UID 不同：内容不同则 UID 不同', () => {
  const a = Keli.buildEventCalendar(sampleEvents);
  const b = Keli.buildEventCalendar([{ ...sampleEvents[0], title: '另一个' }]);
  assert.notEqual(a.match(/UID:([^\r\n]+)/)[1], b.match(/UID:([^\r\n]+)/)[1]);
});

test('空标题或非法日期被跳过', () => {
  const ics = Keli.buildEventCalendar([
    { title: '', date: '2026-06-12' },
    { title: '有效', date: '2026-06-12' },
    { title: '坏日期', date: '2026-13-45' }
  ]);
  assert.equal(Keli.countEvents(ics), 1);
});

test('事件数量统计', () => {
  const ics = Keli.buildEventCalendar([sampleEvents[0], { ...sampleEvents[0], title: 'B', date: '2026-06-13' }]);
  assert.equal(Keli.countEvents(ics), 2);
});

test('全天事件的跨天结束时间正确', () => {
  const ics = Keli.buildEventCalendar([{ title: '月末', date: '2026-12-31', allDay: true }]);
  assert.ok(ics.includes('DTEND;VALUE=DATE:20270101'));
});

test('深夜事件跨天：23:00-01:00', () => {
  const ics = Keli.buildEventCalendar([{
    title: '跨天', date: '2026-06-12', startTime: '23:00', endTime: '01:00'
  }]);
  assert.ok(ics.includes('DTSTART;TZID=Asia/Shanghai:20260612T230000'));
  assert.ok(ics.includes('DTEND;TZID=Asia/Shanghai:20260613T010000'));
});

console.log('\n[8] 课表 ICS');

const PERIODS = '1=08:00-08:45\n2=08:55-09:40\n3=10:00-10:45\n4=10:55-11:40';
const baseCourse = {
  name: '数据结构', day: 0, weeks: '1-16', sectionStart: 1, sectionEnd: 2, room: 'B203'
};

test('连续周次生成 RRULE', () => {
  const ics = Keli.buildTimetableCalendar([baseCourse], { termStart: '2026-09-07', periodTimes: PERIODS });
  assert.ok(ics.includes('RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=16'));
  assert.ok(ics.includes('DTSTART;TZID=Asia/Shanghai:20260907T080000'));
  assert.ok(ics.includes('DTEND;TZID=Asia/Shanghai:20260907T094000'));
});

test('单周课程用 INTERVAL=2', () => {
  const ics = Keli.buildTimetableCalendar([{ ...baseCourse, weeks: '1-16单周' }], {
    termStart: '2026-09-07', periodTimes: PERIODS
  });
  assert.ok(ics.includes('INTERVAL=2'));
  assert.ok(ics.includes('COUNT=8'));
});

test('不规则周次用 EXDATE 补洞', () => {
  const ics = Keli.buildTimetableCalendar([{ ...baseCourse, weeks: '1-4,6-8' }], {
    termStart: '2026-09-07', periodTimes: PERIODS
  });
  assert.ok(ics.includes('RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=8'));
  assert.ok(ics.includes('EXDATE;TZID=Asia/Shanghai:20261005T080000'));
});

test('停课生成 EXDATE', () => {
  const ics = Keli.buildTimetableCalendar([{ ...baseCourse, skips: ['2026-09-14'] }], {
    termStart: '2026-09-07', periodTimes: PERIODS
  });
  assert.ok(ics.includes('EXDATE;TZID=Asia/Shanghai:20260914T080000'));
});

test('调课生成独立事件', () => {
  const ics = Keli.buildTimetableCalendar([{
    ...baseCourse, moves: [{ date: '2026-09-14', toDate: '2026-09-16', toStart: '10:00', toEnd: '11:40' }]
  }], { termStart: '2026-09-07', periodTimes: PERIODS });
  assert.ok(ics.includes('（调课）'));
  assert.ok(ics.includes('DTSTART;TZID=Asia/Shanghai:20260916T100000'));
});

test('调课会排除原日期，避免那天出现两节课', () => {
  const ics = Keli.buildTimetableCalendar([{
    ...baseCourse, moves: [{ date: '2026-09-14', toDate: '2026-09-16' }]
  }], { termStart: '2026-09-07', periodTimes: PERIODS });
  assert.ok(ics.includes('EXDATE;TZID=Asia/Shanghai:20260914T080000'));
});

test('停课与调课的原日期都只排除一次', () => {
  const ics = Keli.buildTimetableCalendar([{
    ...baseCourse,
    skips: ['2026-09-14'],
    moves: [{ date: '2026-09-14', toDate: '2026-09-16' }]
  }], { termStart: '2026-09-07', periodTimes: PERIODS });
  const matches = ics.match(/EXDATE;TZID=Asia\/Shanghai:20260914T080000/g) || [];
  assert.equal(matches.length, 1);
});

test('课前提醒', () => {
  const ics = Keli.buildTimetableCalendar([baseCourse], {
    termStart: '2026-09-07', periodTimes: PERIODS, reminderMinutes: 30
  });
  assert.ok(ics.includes('TRIGGER:-PT30M'));
});

test('学期起始日不是周一会报错', () => {
  assert.throws(() => Keli.buildTimetableCalendar([baseCourse], {
    termStart: '2026-09-08', periodTimes: PERIODS
  }), /周一/);
});

test('缺少节次时间的课程被跳过', () => {
  const ics = Keli.buildTimetableCalendar([{ ...baseCourse, sectionStart: 9, sectionEnd: 10 }], {
    termStart: '2026-09-07', periodTimes: PERIODS
  });
  assert.equal(Keli.countEvents(ics), 0);
});

test('课表每行不超过 75 字节', () => {
  const ics = Keli.buildTimetableCalendar([{ ...baseCourse, name: '课程'.repeat(30) }], {
    termStart: '2026-09-07', periodTimes: PERIODS
  });
  for (const line of ics.split('\r\n')) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75);
  }
});

test('课表 UID 稳定', () => {
  const opts = { termStart: '2026-09-07', periodTimes: PERIODS };
  const a = Keli.buildTimetableCalendar([baseCourse], opts).match(/UID:([^\r\n]+)/)[1];
  const b = Keli.buildTimetableCalendar([baseCourse], opts).match(/UID:([^\r\n]+)/)[1];
  assert.equal(a, b);
});

console.log('\n[9] 周次与节次解析');

test('1-16', () => assert.deepEqual(Keli.getCourseWeeks('1-16'), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]));
test('1-8,10-14', () => assert.deepEqual(Keli.getCourseWeeks('1-8,10-14'), [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14]));
test('单周', () => assert.deepEqual(Keli.getCourseWeeks('1-6单周'), [1, 3, 5]));
test('双周', () => assert.deepEqual(Keli.getCourseWeeks('1-6双周'), [2, 4, 6]));
test('带「周」字', () => assert.deepEqual(Keli.getCourseWeeks('1-3周'), [1, 2, 3]));
test('非法周次', () => assert.deepEqual(Keli.getCourseWeeks('abc'), []));
test('节次时间解析（等号）', () => {
  const map = Keli.parsePeriodTimes(PERIODS);
  assert.equal(map.get(1).start, '08:00');
  assert.equal(map.get(2).end, '09:40');
});
test('节次时间解析（中文到）', () => {
  const map = Keli.parsePeriodTimes('1=08:00到08:45');
  assert.equal(map.get(1).end, '08:45');
});
test('结束早于开始的节次被丢弃', () => {
  assert.equal(Keli.parsePeriodTimes('1=09:00-08:00').size, 0);
});

/* ---------- 漏行检测 ---------- */
console.log('\n[9] 漏行检测（OCR 漏课的三种表现）');

function course(sectionStart, sectionEnd, day = 0, weeks = '1-16') {
  return { name: '课程', day, weeks, sectionStart, sectionEnd, room: '' };
}

test('连续排课不误报', () => {
  const gaps = Keli.findScheduleGaps([
    course(1, 2, 0), course(3, 4, 0), course(5, 6, 0),
    course(1, 2, 1), course(3, 4, 1), course(5, 6, 1),
    course(1, 2, 2), course(3, 4, 2), course(5, 6, 2),
    course(1, 2, 3), course(3, 4, 3), course(5, 6, 3),
    course(1, 2, 4), course(3, 4, 4), course(5, 6, 4)
  ]);
  assert.deepEqual(gaps, []);
});

test('节次中间断档会被提示', () => {
  const gaps = Keli.findScheduleGaps([
    course(1, 2, 0), course(5, 6, 0),
    course(1, 2, 1), course(3, 4, 1), course(5, 6, 1),
    course(1, 2, 2), course(3, 4, 2), course(5, 6, 2),
    course(1, 2, 3), course(3, 4, 3), course(5, 6, 3),
    course(1, 2, 4), course(3, 4, 4), course(5, 6, 4)
  ]);
  assert.ok(gaps.some((g) => g.includes('第 3-4 节') && g.includes('漏行')), gaps.join('|'));
});

test('整段晚间没课不算漏行（不误报）', () => {
  // 只排 1-4 节，第 5-6 节之后本来就没课
  const gaps = Keli.findScheduleGaps([
    course(1, 2, 0), course(3, 4, 0),
    course(1, 2, 1), course(3, 4, 1),
    course(1, 2, 2), course(3, 4, 2),
    course(1, 2, 3), course(3, 4, 3),
    course(1, 2, 4), course(3, 4, 4)
  ]);
  assert.equal(gaps.filter((g) => g.includes('节')).length, 0, gaps.join('|'));
});

test('全学期某周一条课都没有会被提示', () => {
  const gaps = Keli.findScheduleGaps([
    course(1, 2, 0, '1-8,10-16'),
    course(3, 4, 0, '1-8,10-16'),
    course(1, 2, 1, '1-8,10-16')
  ]);
  assert.ok(gaps.some((g) => g.includes('第 9 周')), gaps.join('|'));
});

test('只是一门课单独跳过某周不误报', () => {
  // 单双周、前八周结课这类写法很常见，不能当成漏行
  const gaps = Keli.findScheduleGaps([
    course(1, 2, 0, '1-8,10-16'),
    course(3, 4, 0, '1-16'),
    course(1, 2, 1, '1-16')
  ]);
  assert.ok(!gaps.some((g) => g.includes('周')), gaps.join('|'));
});

test('周一到周五某天整天空会被提示', () => {
  const gaps = Keli.findScheduleGaps([
    course(1, 2, 0), course(3, 4, 0),
    course(1, 2, 1), course(3, 4, 1),
    course(1, 2, 2), course(3, 4, 2),
    course(1, 2, 3), course(3, 4, 3)
    // 周五(4)整天没有课
  ]);
  assert.ok(gaps.some((g) => g.includes('星期五')), gaps.join('|'));
});

test('周末没课不误报', () => {
  const gaps = Keli.findScheduleGaps([
    course(1, 2, 0), course(3, 4, 0),
    course(1, 2, 1), course(3, 4, 1),
    course(1, 2, 2), course(3, 4, 2),
    course(1, 2, 3), course(3, 4, 3),
    course(1, 2, 4), course(3, 4, 4)
  ]);
  assert.ok(!gaps.some((g) => g.includes('星期六') || g.includes('星期日')), gaps.join('|'));
});

test('空课程表不抛错', () => {
  assert.deepEqual(Keli.findScheduleGaps([]), []);
  assert.deepEqual(Keli.findScheduleGaps(null), []);
});

console.log(`\n结果：${passed} 通过，${failed} 失败\n`);
process.exitCode = failed ? 1 : 0;
