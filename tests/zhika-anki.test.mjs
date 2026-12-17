import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAnkiQaText, buildAnkiClozeText, buildAnkiPackageEntries, buildAnkiPackageZip, createStoredZip, crc32 } from '../zhika/anki-export.mjs';
import { readZipEntries } from '../zhika/wordlist.mjs';

const cards = [
  { type: 'vocab', question: 'focus', answer: '专注', phonetic: '/ˈfəʊkəs/', example: 'Focus on your study.', source: '词表' },
  { type: 'qa', question: '什么是间隔练习？', answer: '分散练习时间', source: '原文' },
  { type: 'cloze', question: '间隔练习有助于____。', answer: '长期记忆', source: '原文' }
];

test('Anki 问答/单词/定义文件带标准文件头与 Tab 字段', () => {
  const text = buildAnkiQaText(cards);
  assert.ok(text.includes('#separator:Tab'));
  assert.ok(text.includes('#notetype:Basic'));
  assert.ok(text.includes('#columns:Front\tBack\tTags'));
  assert.ok(text.includes('focus<br><span style="color:#666">/ˈfəʊkəs/</span>'));
  assert.ok(text.includes('知卡 单词卡'));
  assert.ok(!text.includes('{{c1::'));
});

test('Anki 填空文件使用 Cloze 类型与 {{c1::答案}} 语法', () => {
  const text = buildAnkiClozeText(cards);
  assert.ok(text.includes('#notetype:Cloze'));
  assert.ok(text.includes('{{c1::长期记忆}}'));
  assert.ok(text.includes('知卡 填空卡'));
  assert.ok(text.includes('Text\tBack Extra\tTags'));
});

test('Anki 导入包 ZIP 包含文件与说明，并可由本地解压器读回', async () => {
  const entries = buildAnkiPackageEntries(cards);
  assert.deepEqual(entries.map((entry) => entry.name), ['问答卡.txt', '填空卡.txt', '导入说明.txt']);
  assert.ok(entries[2].content.includes('Front → Front'));
  assert.ok(entries[2].content.includes('{{c1::答案}}'));
  const zip = buildAnkiPackageZip(cards);
  const parsed = await readZipEntries(zip);
  assert.ok(parsed.has('问答卡.txt'));
  assert.ok(parsed.has('填空卡.txt'));
  assert.ok(parsed.has('导入说明.txt'));
  assert.ok(new TextDecoder().decode(parsed.get('问答卡.txt')).includes('#notetype:Basic'));
  assert.ok(crc32(new TextEncoder().encode('test')) > 0);
});

test('createStoredZip 支持 UTF-8 文件名和空文件', async () => {
  const zip = createStoredZip([{ name: '说明.txt', content: '中文内容' }, { name: 'empty.txt', content: '' }]);
  const entries = await readZipEntries(zip);
  assert.equal(new TextDecoder().decode(entries.get('说明.txt')), '中文内容');
  assert.equal(entries.get('empty.txt').length, 0);
});
