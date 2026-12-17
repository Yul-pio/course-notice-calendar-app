import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackup, parseBackup, normalizeDeck } from '../zhika/storage.mjs';

test('卡组备份可导出并恢复卡片、复习记录和来源文字', () => {
  const deck = {
    name: '期末复习',
    sourceText: '间隔练习是指把练习分散到不同时间段。',
    cards: [{ id: 'c1', type: 'definition', question: '间隔练习是什么？', answer: '分散练习时间', schedule: { due: '2026-12-20', interval: 3, ease: 2.7, repetitions: 2, lastResult: 'good' }, reviews: [{ at: '2026-12-16T01:00:00.000Z', remembered: true }] }],
    filter: 'definition',
    studyMode: 'due'
  };
  const raw = createBackup(deck);
  const parsed = JSON.parse(raw);
  assert.equal(parsed.format, 'zhika-backup');
  assert.equal(parsed.version, 1);
  const restored = parseBackup(raw);
  assert.equal(restored.cards.length, 1);
  assert.equal(restored.cards[0].reviews.length, 1);
  assert.equal(restored.sourceText, deck.sourceText);
  assert.equal(restored.studyMode, 'due');
});

test('损坏或不含 cards 的备份会给出明确错误', () => {
  assert.throws(() => parseBackup('not json'), /JSON/);
  assert.throws(() => parseBackup('{"cards":null}'), /没有找到卡组数据/);
  assert.equal(normalizeDeck({}).cards.length, 0);
});
