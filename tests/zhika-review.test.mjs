import test from 'node:test';
import assert from 'node:assert/strict';
import { createSchedule, gradeCard, isDue, isWrong, cardsForMode, modeCounts, dateKey, addDays } from '../zhika/review-scheduler.mjs';

const DAY = new Date(2026, 11, 16, 9, 0, 0);

test('间隔复习：记住了会延长下次到期，没记住会当天重来', () => {
  let card = { question: 'Q', answer: 'A', known: false, schedule: createSchedule(DAY), reviews: [] };
  let graded = gradeCard(card, true, DAY, { mode: 'due' });
  card = { ...card, ...graded };
  assert.equal(card.schedule.interval, 1);
  assert.equal(card.schedule.due, '2026-12-17');
  assert.equal(card.schedule.lastResult, 'good');
  assert.equal(card.reviews.length, 1);

  const day2 = addDays(DAY, 1);
  graded = gradeCard(card, true, day2, { mode: 'due' });
  card = { ...card, ...graded };
  assert.equal(card.schedule.interval, 3);
  assert.equal(card.schedule.due, '2026-12-20');

  graded = gradeCard(card, false, day2, { mode: 'due' });
  card = { ...card, ...graded };
  assert.equal(card.schedule.interval, 0);
  assert.equal(card.schedule.lastResult, 'again');
  assert.equal(card.schedule.due, dateKey(day2));
  assert.equal(isWrong(card), true);
  assert.equal(card.schedule.lapses, 1);
});

test('复习范围：今日到期、错题、考试突击、未掌握', () => {
  const cards = [
    { question: 'new', answer: 'a', known: false, schedule: createSchedule(DAY) },
    { question: 'due-later', answer: 'b', known: true, schedule: { ...createSchedule(DAY), due: '2026-12-20', lastResult: 'good' } },
    { question: 'wrong', answer: 'c', known: false, schedule: { ...createSchedule(DAY), due: '2026-12-20', lastResult: 'again' } }
  ];
  assert.deepEqual(cardsForMode(cards, 'due', DAY).map((c) => c.question), ['new']);
  assert.deepEqual(cardsForMode(cards, 'wrong', DAY).map((c) => c.question), ['wrong']);
  assert.deepEqual(cardsForMode(cards, 'cram', DAY).map((c) => c.question).sort(), ['due-later', 'new', 'wrong']);
  assert.deepEqual(cardsForMode(cards, 'unmastered', DAY).map((c) => c.question).sort(), ['new', 'wrong']);
  assert.deepEqual(modeCounts(cards, DAY), { due: 1, wrong: 1, cram: 3, unmastered: 2 });
  assert.equal(isDue(cards[1], DAY), false);
});
