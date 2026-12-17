import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTimetableRows, normalizeWeekSpec, parseDay, parseSectionRange, parseTimetableHtml, parseTimetableArrayBuffer } from '../timetable-import.mjs';
import { createStoredZip } from '../zhika/anki-export.mjs';

test('CSV 课表行自动映射课程、星期、周次、节次和教室', () => {
  const rows = [
    ['课程名称', '星期', '周次', '节次', '教室'],
    ['高等数学', '周一', '1-16周', '1-2节', '教A101'],
    ['大学英语', '星期三', '1-16周(单)', '3-4节', '外语楼203'],
    ['大学物理', '星期五', '2-12周', '5节', '实验楼']
  ];
  const result = parseTimetableRows(rows);
  assert.equal(result.courses.length, 3);
  assert.deepEqual(result.courses.map((course) => [course.name, course.day, course.weeks, course.sectionStart, course.sectionEnd, course.room]), [
    ['高等数学', 0, '1-16', 1, 2, '教A101'],
    ['大学英语', 2, '1-16单周', 3, 4, '外语楼203'],
    ['大学物理', 4, '2-12', 5, 5, '实验楼']
  ]);
  assert.equal(result.warnings.length, 0);
});

test('星期、周次、节次解析支持常见写法', () => {
  assert.equal(parseDay('星期一'), 0);
  assert.equal(parseDay('周日'), 6);
  assert.equal(parseDay('Wednesday'), 2);
  assert.equal(parseDay('7'), 6);
  assert.equal(normalizeWeekSpec('第1至16周（双）'), '1-16双周');
  assert.deepEqual(parseSectionRange('第3-4节'), { sectionStart: 3, sectionEnd: 4 });
  assert.deepEqual(parseSectionRange('5'), { sectionStart: 5, sectionEnd: 5 });
});

test('HTML 表格和 XLSX 课表也能读取', async () => {
  const html = '<table><tr><th>课程</th><th>星期</th><th>周次</th><th>起始节</th><th>结束节</th><th>教室</th></tr><tr><td>线性代数</td><td>周二</td><td>1-8周</td><td>1</td><td>2</td><td>A201</td></tr></table>';
  const htmlRows = parseTimetableHtml(html);
  assert.equal(parseTimetableRows(htmlRows).courses[0].name, '线性代数');

  const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>课程</t></is></c><c r="B1" t="inlineStr"><is><t>星期</t></is></c><c r="C1" t="inlineStr"><is><t>周次</t></is></c><c r="D1" t="inlineStr"><is><t>节次</t></is></c><c r="E1" t="inlineStr"><is><t>教室</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>数据结构</t></is></c><c r="B2" t="inlineStr"><is><t>周四</t></is></c><c r="C2" t="inlineStr"><is><t>1-16周</t></is></c><c r="D2" t="inlineStr"><is><t>7-8节</t></is></c><c r="E2" t="inlineStr"><is><t>计算机楼301</t></is></c></row>
  </sheetData></worksheet>`;
  const zip = createStoredZip([{ name: 'xl/worksheets/sheet1.xml', content: sheet }]);
  const parsed = await parseTimetableArrayBuffer(zip.buffer, 'xlsx');
  assert.equal(parsed.courses.length, 1);
  assert.equal(parsed.courses[0].name, '数据结构');
  assert.equal(parsed.courses[0].day, 3);
  assert.equal(parsed.courses[0].sectionStart, 7);
  assert.equal(parsed.courses[0].sectionEnd, 8);
});
