const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseNotice } = require('../notice-parser.js');

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'notice-regression.json'), 'utf8'));

function parseLocalDate(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

test('30 条校园通知回归集：逐字段统计日期、时间、标题和角色准确率', () => {
  const options = { noticeDate: parseLocalDate(fixture.noticeDate), semesterStart: parseLocalDate(fixture.semesterStart) };
  let total = 0;
  let dateHits = 0;
  let timeHits = 0;
  let titleHits = 0;
  let roleHits = 0;
  let countHits = 0;
  const failures = [];

  for (const item of fixture.cases) {
    const result = parseNotice(item.input, options.noticeDate, options);
    const expected = item.expected;
    const actual = result.parsed;
    if (expected.length === actual.length) countHits += 1;
    const length = Math.max(expected.length, actual.length);
    for (let index = 0; index < length; index += 1) {
      total += 1;
      const exp = expected[index] || {};
      const got = actual[index] || {};
      const dateOk = exp.date === got.date;
      const timeOk = exp.time === got.time;
      const titleOk = exp.title === got.title;
      const roleOk = exp.role === got.dateRole;
      if (dateOk) dateHits += 1;
      if (timeOk) timeHits += 1;
      if (titleOk) titleHits += 1;
      if (roleOk) roleHits += 1;
      if (!dateOk || !timeOk || !titleOk || !roleOk) {
        failures.push({ case: item.name, index, expected: exp, actual: { date: got.date, time: got.time, title: got.title, role: got.dateRole } });
      }
    }
  }

  const metrics = {
    cases: fixture.cases.length,
    events: total,
    countAccuracy: Number((countHits / fixture.cases.length).toFixed(3)),
    dateAccuracy: Number((dateHits / total).toFixed(3)),
    timeAccuracy: Number((timeHits / total).toFixed(3)),
    titleAccuracy: Number((titleHits / total).toFixed(3)),
    roleAccuracy: Number((roleHits / total).toFixed(3))
  };
  console.log('notice regression metrics', JSON.stringify(metrics));
  if (failures.length) console.log('notice regression misses', JSON.stringify(failures, null, 2));

  assert.ok(metrics.dateAccuracy >= 0.95, `date accuracy too low: ${metrics.dateAccuracy}`);
  assert.ok(metrics.timeAccuracy >= 0.95, `time accuracy too low: ${metrics.timeAccuracy}`);
  assert.ok(metrics.titleAccuracy >= 0.9, `title accuracy too low: ${metrics.titleAccuracy}`);
  assert.ok(metrics.roleAccuracy >= 0.9, `role accuracy too low: ${metrics.roleAccuracy}`);
});
