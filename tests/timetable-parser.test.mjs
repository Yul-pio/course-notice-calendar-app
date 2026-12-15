import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePeriodSpec,
  parseWeekSpec,
  getCourseWeeks,
  parsePeriodTimes,
  extractTextLines,
  parseScheduleLines,
  extractTimeBands,
  estimatePeriodTimes,
  scoreParsedCourses
} from '../timetable-parser.mjs';

const word = (text, x0, x1, y0, y1) => ({ text, x0, x1, y0, y1 });

function timetableFixture({ onlySundayHeader = false } = {}) {
  const words = [
    word('广西民族师范学院学生个人课表', 500, 1300, 30, 70),
    word('学年学期:2026-2027-1', 120, 420, 110, 140),
    word('打印日期:2026-12-15', 1450, 1700, 110, 140)
  ];
  if (!onlySundayHeader) {
    words.push(
      word('星期', 267, 326, 140, 162), word('一', 326, 338, 150, 160),
      word('星期', 491, 550, 140, 162), word('二', 550, 562, 150, 160),
      word('三', 771, 785, 150, 160),
      word('星期', 1162, 1220, 140, 162), word('五', 1219, 1233, 150, 160),
      word('星期', 1386, 1442, 140, 162), word('六', 1441, 1457, 150, 160)
    );
  }
  words.push(word('星', 1614, 1640, 140, 162), word('日', 1676, 1708, 150, 160));

  // First period row: six non-empty columns make the column grid recoverable even if weekday headers are damaged.
  const periodLine = (x0, x1, text) => [
    word(text, x0, x1, 529, 552),
    word('节', x1 + 8, x1 + 30, 530, 552)
  ];
  words.push(
    ...periodLine(250, 320, '[01-02]'),
    ...periodLine(460, 540, '[01-02-03]'),
    ...periodLine(700, 765, '[01-02]'),
    ...periodLine(930, 995, '[01-02]'),
    ...periodLine(1130, 1210, '[01-02-03]'),
    ...periodLine(1380, 1439, '[01-02]')
  );

  // Monday: course and the same spanning course repeated in the next big row.
  words.push(
    word('体育III', 250, 345, 350, 374),
    word('黄华敏', 270, 320, 385, 405),
    word('2-15[', 260, 324, 470, 494), word('周', 325, 340, 470, 494), word(']', 341, 349, 470, 494),
    word('崇智楼506', 260, 345, 500, 524),
    word('体育III', 250, 345, 620, 644),
    word('2-15[', 260, 324, 700, 724), word('周', 325, 340, 700, 724), word(']', 341, 349, 700, 724),
    word('崇智楼506', 260, 345, 710, 734),
    word('[01-02]', 250, 320, 740, 760), word('节', 328, 348, 740, 760)
  );

  // Tuesday: two different courses in the same big period.
  words.push(
    word('Python语言程序设计', 470, 620, 350, 374),
    word('刘东起', 500, 550, 385, 405),
    word('1-13[', 470, 530, 470, 494), word('周', 531, 545, 470, 494),
    word('崇智楼506', 500, 580, 500, 524),
    word('Web前端开发', 470, 610, 620, 644),
    word('1-13[', 470, 530, 650, 674), word('周', 531, 545, 650, 674),
    word('崇智楼508', 500, 580, 680, 704),
    word('[04-05]', 470, 540, 740, 760), word('节', 548, 570, 740, 760)
  );

  // Friday: one complete course plus a bottom course whose period row was cut off in the screenshot.
  words.push(
    word('Web前端开发', 1140, 1280, 350, 374),
    word('韦金琼', 1170, 1230, 385, 405),
    word('1-13[', 1150, 1200, 470, 494), word('周', 1201, 1215, 470, 494),
    word('崇智楼502', 1150, 1250, 500, 524),
    word('形势与政策', 1140, 1260, 620, 646),
    word('韦柳飞', 1170, 1230, 655, 675)
  );
  return words;
}

test('parses bracketed week and period formats used by real exported timetables', () => {
  assert.deepEqual(parseWeekSpec('2-15[周]'), { weeks: '2-15' });
  assert.deepEqual(parseWeekSpec('1-8,10-14[周]'), { weeks: '1-8,10-14' });
  assert.deepEqual(parseWeekSpec('1.13[同'), { weeks: '1-13' });
  assert.deepEqual(parseWeekSpec('1-16单周'), { weeks: '1-16单周' });
  assert.deepEqual(parsePeriodSpec('[01-02]节'), { sectionStart: 1, sectionEnd: 2 });
  assert.deepEqual(parsePeriodSpec('01-02-03]节'), { sectionStart: 1, sectionEnd: 3 });
  assert.deepEqual(parsePeriodSpec('[03-04-05]季'), { sectionStart: 3, sectionEnd: 5 });
  assert.deepEqual(parseWeekSpec('1-13()[01-02-03%]'), { weeks: '1-13' });
  assert.deepEqual(parsePeriodSpec('1-13()[01-02-03%]', { allowBareRange: true }), { sectionStart: 1, sectionEnd: 3 });
  assert.deepEqual(parseWeekSpec('1-810-14(同)[01-02节]'), { weeks: '1-8,10-14' });
  assert.equal(parsePeriodSpec('2-15[周]'), null);
});

test('supports odd, even and comma-separated week lists', () => {
  assert.deepEqual(getCourseWeeks({ weeks: '1-8,10-14' }), [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14]);
  assert.deepEqual(getCourseWeeks({ weeks: '1-16单周' }), [1, 3, 5, 7, 9, 11, 13, 15]);
  assert.deepEqual(getCourseWeeks({ weeks: '2-16双周' }), [2, 4, 6, 8, 10, 12, 14, 16]);
});

test('parses period time settings and normalizes single-digit hours', () => {
  const periods = parsePeriodTimes('1=08:00-08:45\n2=08:55-09:40\nbad line');
  assert.deepEqual(periods.get(1), { start: '08:00', end: '08:45' });
  assert.deepEqual(periods.get(2), { start: '08:55', end: '09:40' });
  assert.equal(periods.size, 2);

  const typed = parsePeriodTimes('1=8:00-9:00\n2=9:30-10:20\n3=10:30-11:10\n4=11:20-12:00\n5=14:30-15:10\n6=15:20-16:00');
  assert.deepEqual(typed.get(1), { start: '08:00', end: '09:00' });
  assert.deepEqual(typed.get(2), { start: '09:30', end: '10:20' });
  assert.deepEqual(typed.get(6), { start: '15:20', end: '16:00' });
  assert.equal(typed.size, 6);
});

test('parses real-style split week/period lines, infers missing columns and removes spanning duplicates', () => {
  const courses = parseScheduleLines(timetableFixture());
  assert.equal(courses.length, 5);
  const monday = courses.filter((course) => course.day === 0);
  assert.equal(monday.length, 1);
  assert.equal(monday[0].name, '体育III');
  assert.equal(monday[0].weeks, '2-15');
  assert.deepEqual([monday[0].sectionStart, monday[0].sectionEnd], [1, 2]);
  assert.equal(monday[0].room, '崇智楼506');

  const tuesday = courses.filter((course) => course.day === 1);
  assert.deepEqual(tuesday.map((course) => [course.name, course.sectionStart, course.sectionEnd]), [
    ['Python语言程序设计', 1, 3],
    ['Web前端开发', 4, 5]
  ]);

  const friday = courses.filter((course) => course.day === 4);
  assert.equal(friday[0].name, 'Web前端开发');
  assert.equal(friday[0].room, '崇智楼502');
  const provisional = friday.find((course) => course.provisional);
  assert.equal(provisional.name, '形势与政策');
  assert.equal(provisional.weeks, '');
});

test('still recovers the grid from period rows when most weekday headers are damaged', () => {
  const courses = parseScheduleLines(timetableFixture({ onlySundayHeader: true }));
  assert.ok(courses.length >= 4);
  assert.ok(courses.some((course) => course.day === 0 && course.weeks === '2-15'));
  assert.ok(courses.some((course) => course.day === 1 && course.sectionStart === 4));
});

test('parses compact bracket timetable style with noisy weekday headers and inline week/period text', () => {
  const words = [
    word('是', 497, 516, 39, 59), word('期', 527, 547, 39, 58), word('二', 547, 561, 35, 67),
    word('是', 740, 773, 35, 68), word('期', 773, 796, 39, 59), word('三', 795, 809, 35, 68),
    word('期', 1021, 1040, 35, 68), word('四', 1039, 1057, 35, 68),
    word('中', 1239, 1266, 39, 59), word('期', 1265, 1289, 35, 68), word('五', 1288, 1300, 39, 59),

    word('体育III', 250, 360, 90, 112),
    word('2-15(周)', 260, 345, 180, 200),
    word('[01-02]节', 250, 350, 250, 272),

    word('Python语言程序设计', 470, 625, 90, 112),
    word('1-13()[01-02-03%]', 470, 625, 180, 200),
    word('崇智楼506', 500, 590, 215, 237),

    word('高等数学', 700, 800, 90, 112),
    word('1-16(周)', 720, 800, 180, 200),
    word('[03-04]节', 700, 810, 250, 272),

    word('Web前端开发', 1180, 1320, 90, 112),
    word('1-13(周)[01-02-03节]', 1180, 1330, 180, 200),
    word('崇智楼502', 1190, 1280, 215, 237)
  ];
  const courses = parseScheduleLines(words);
  assert.deepEqual(courses.map((c) => [c.day, c.name, c.weeks, c.sectionStart, c.sectionEnd]), [
    [0, '体育III', '2-15', 1, 2],
    [1, 'Python语言程序设计', '1-13', 1, 3],
    [2, '高等数学', '1-16', 3, 4],
    [4, 'Web前端开发', '1-13', 1, 3]
  ]);
  assert.equal(courses[1].room, '崇智楼506');
});
test('extracts left-column time bands and prefills estimated period times', () => {
  const words = [
    word('08:00-09:30', 20, 150, 180, 205),
    word('09:40-12:00', 20, 150, 520, 545),
    word('08:00-09:30', 20, 150, 190, 215)
  ];
  const bands = extractTimeBands(words);
  assert.deepEqual(bands, [
    { start: '08:00', end: '09:30' },
    { start: '09:40', end: '12:00' }
  ]);
  assert.deepEqual(estimatePeriodTimes(bands, 5), [
    '1=08:00-08:45',
    '2=08:45-09:30',
    '3=09:40-10:27',
    '4=10:27-11:13',
    '5=11:13-12:00'
  ]);
  assert.deepEqual(estimatePeriodTimes([
    { start: '08:00', end: '08:45' },
    { start: '08:55', end: '09:40' }
  ], 2), ['1=08:00-08:45', '2=08:55-09:40']);
});
test('scores complete courses higher than provisional or unreadable rows', () => {
  const complete = { name: '高等数学', day: 0, weeks: '1-16', sectionStart: 1, sectionEnd: 2, room: '崇智楼506' };
  const uncertain = { name: '待确认课程', day: 0, weeks: '', sectionStart: 1, sectionEnd: 1, room: '', provisional: true };
  assert.ok(scoreParsedCourses([complete]) > scoreParsedCourses([uncertain]));
  assert.ok(scoreParsedCourses([complete, complete]) > scoreParsedCourses([complete]));
});
test('extracts word boxes from Tesseract blocks output', () => {
  const words = extractTextLines({
    blocks: [{ paragraphs: [{ lines: [{ words: [
      { text: '星期', bbox: { x0: 1, y0: 2, x1: 11, y1: 12 } },
      { text: '一', bbox: { x0: 12, y0: 2, x1: 22, y1: 12 } }
    ] }] }] }]
  });
  assert.equal(words.length, 2);
  assert.deepEqual(words[0], { text: '星期', x0: 1, x1: 11, y0: 2, y1: 12 });
});